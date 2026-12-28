"""
Users app serializers.

This module contains DRF serializers for User, UserProfile, and Team models.
"""

from datetime import date, timedelta
import time
from django.conf import settings
from django.db import transaction

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenObtainSerializer
from rest_framework_simplejwt.settings import api_settings
from django.contrib.auth.models import User, update_last_login
from apps.overtime.serializers import ClientSerializer
from apps.overtime.services.client_lifecycle import archived_client_error
from core.mixins.permissions import is_cr_admin
from core.maintenance import MaintenanceModeActive, is_maintenance_active, is_user_exempt
from .models import Tech, TechLevel, Team, UserProfile
from .models.core import _user_has_related, normalize_calendar_group
from .services import mfa as mfa_service
from .services.team_leaders import derive_team_tls
from .services.team_lifecycle import archived_team_error
from .services.tech_assignments import (
    TechAssignmentError,
    apply_tech_assignments,
    normalize_tech_payload,
    serialize_assignments,
    validate_tech_assignments,
)


class ApprovalPeriodSerializer(serializers.Serializer):
    period = serializers.DateField(required=False)


def _token_techs(profile):
    """Tech claims for the JWT itself.

    Deliberately flatter than ``serialize_assignments``: a ``level_code``
    string instead of a nested level object, because this payload is attached
    to the token sent on every single request. Response bodies use
    ``serialize_assignments`` instead.
    """
    assignments = (
        profile.tech_assignments
        .filter(tech__is_active=True)
        .select_related('tech', 'level')
        .order_by('tech__name')
    )
    return [
        {
            'id': assignment.tech.id,
            'name': assignment.tech.name,
            'code': assignment.tech.code,
            'level_code': (
                assignment.level.code
                if assignment.level_id and assignment.level.is_active
                else None
            ),
        }
        for assignment in assignments
    ]


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    """
    Custom JWT token serializer that includes additional user data.

    Adds user profile information and roles to the token claims.
    """

    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)

        # Add custom claims
        token['username'] = user.username
        token['email'] = user.email
        token['first_name'] = user.first_name
        token['last_name'] = user.last_name

        # Absolute session limit: 8h from authentication
        now = int(time.time())
        abs_timeout = int(getattr(settings, 'SESSION_ABSOLUTE_TIMEOUT', timedelta(hours=8)).total_seconds())
        token['session_exp'] = now + abs_timeout

        # Add profile data if available
        profile = getattr(user, 'profile', None)
        if profile is not None:
            token['albanian_tl_id'] = getattr(profile, 'albanian_tl_id', None)
            token['italian_tl_id'] = getattr(profile, 'italian_tl_id', None)
            token['is_italian_tl_role'] = bool(getattr(profile, 'is_italian_tl', False))
            token['is_albanian_tl_role'] = bool(getattr(profile, 'is_albanian_tl', False))
            # Computed property — required so clients that decode JWT claims
            # (or fall back to token payload) see TL authority from led_teams /
            # FK assignments, not only explicit role flags.
            token['is_team_leader'] = bool(getattr(profile, 'is_team_leader', False))
            token['is_hr'] = bool(getattr(profile, 'is_hr', False))
            hire_date = getattr(profile, 'hire_date', None)
            token['hire_date'] = str(hire_date) if hire_date else None
            # Use primary team property safely
            primary_team = getattr(profile, 'team', None)
            if primary_team is not None:
                token['team_id'] = primary_team.id
                token['team_name'] = primary_team.name
                token['team_code'] = primary_team.code
                token['calendar_group'] = primary_team.calendar_group
            # Include all teams (M2M) – prefetch if possible, else single query.
            token['teams'] = [
                {'id': t.id, 'name': t.name, 'code': t.code, 'calendar_group': t.calendar_group}
                for t in profile.teams.all()
            ]
            # level_code only, not a nested object: the token rides every
            # request, so keep it to one short string per tech.
            token['techs'] = _token_techs(profile)
            token['client_ids'] = list(profile.clients.values_list('id', flat=True))

        # Database role codes are the future capability authority.
        token['roles'] = sorted(
            getattr(getattr(user, 'profile', None), 'role_codes', []) or []
        )

        # CR admin role (scoped admin — not is_staff)
        token['is_cr_admin'] = is_cr_admin(user)

        # CR user flag (non-admin with active ControlRoomAccess). Lazy
        # import avoids a module-level plugin dependency. Used by the
        # frontend to hide standard employee nav and redirect to the CR
        # dashboard. See CONTEXT.md rule 11.
        token['has_control_room_access'] = cls._has_cr_access(user)

        return token

    @staticmethod
    def _has_cr_access(user) -> bool:
        """True if the user has an active ControlRoomAccess record."""
        try:
            from plugins.control_room.services.scope_service import get_access_for_user
            return bool(get_access_for_user(user))
        except Exception:
            return False

    def validate(self, attrs):
        # Authenticate only. Tokens are minted by ``issue`` after the second
        # factor (if any); minting here would leave an OutstandingToken row for
        # a login that never completed.
        TokenObtainSerializer.validate(self, attrs)
        # Site-wide maintenance: refuse before a challenge is issued, so a
        # non-staff account can never reach the second factor.
        if is_maintenance_active() and not is_user_exempt(self.user):
            raise MaintenanceModeActive()
        challenge = mfa_service.login_challenge(self.user)
        if challenge is not None:
            return challenge
        return self.issue(self.user)

    def issue(self, user):
        """Tokens plus the user payload the SPA hydrates from. One place for
        password-only logins and for logins finished by ``mfa-verify``."""
        refresh = self.get_token(user)
        data = {'refresh': str(refresh), 'access': str(refresh.access_token)}
        if api_settings.UPDATE_LAST_LOGIN:
            update_last_login(None, user)

        # Add user data to response
        data['user'] = {
            'id': user.id,
            'username': user.username,
            'email': user.email,
            'first_name': user.first_name,
            'last_name': user.last_name,
            'is_staff': user.is_staff,
            'is_superuser': user.is_superuser,
        }

        # Add profile data if available
        profile = getattr(user, 'profile', None)
        if profile is not None:
            data['user']['albanian_tl_id'] = getattr(profile, 'albanian_tl_id', None)
            data['user']['italian_tl_id'] = getattr(profile, 'italian_tl_id', None)
            data['user']['is_italian_tl_role'] = bool(getattr(profile, 'is_italian_tl', False))
            data['user']['is_albanian_tl_role'] = bool(getattr(profile, 'is_albanian_tl', False))
            data['user']['is_team_leader'] = getattr(profile, 'is_team_leader', False)
            data['user']['is_hr'] = getattr(profile, 'is_hr', False)
            hire_date = getattr(profile, 'hire_date', None)
            data['user']['hire_date'] = str(hire_date) if hire_date else None
            primary_team = getattr(profile, 'team', None)
            if primary_team is not None:
                data['user']['team'] = {
                    'id': primary_team.id,
                    'name': primary_team.name,
                    'code': primary_team.code,
                    'calendar_group': primary_team.calendar_group,
                }
            # Include all teams (M2M)
            data['user']['teams'] = [
                {'id': t.id, 'name': t.name, 'code': t.code, 'calendar_group': t.calendar_group}
                for t in profile.teams.all()
            ]
            # The response BODY uses the same nested shape as UserSerializer,
            # not the token's flat level_code. AuthContext hydrates from this on
            # login and from /users/users/me/ on reload — if the two disagreed,
            # the tech level would appear and vanish across a page refresh.
            data['user']['techs'] = serialize_assignments(profile)
            data['user']['client_ids'] = list(profile.clients.values_list('id', flat=True))

        data['user']['roles'] = sorted(
            getattr(getattr(user, 'profile', None), 'role_codes', []) or []
        )

        # CR admin role (scoped admin — not is_staff)
        data['user']['is_cr_admin'] = is_cr_admin(user)

        # CR user flag (non-admin with active ControlRoomAccess). Used
        # by the frontend to hide standard employee nav and redirect to
        # the CR dashboard. See CONTEXT.md rule 11.
        data['user']['has_control_room_access'] = self._has_cr_access(user)

        return data


class UserSerializer(serializers.ModelSerializer):
    """
    Serializer for Django's built-in User model.

    Provides basic user information without sensitive fields.
    """
    full_name = serializers.SerializerMethodField()
    is_italian_tl_role = serializers.SerializerMethodField()
    is_albanian_tl_role = serializers.SerializerMethodField()
    is_team_leader = serializers.SerializerMethodField()
    is_hr = serializers.SerializerMethodField()
    is_cr_admin = serializers.SerializerMethodField()
    roles = serializers.SerializerMethodField()
    has_control_room_access = serializers.SerializerMethodField()
    team = serializers.SerializerMethodField()
    teams = serializers.SerializerMethodField()
    techs = serializers.SerializerMethodField()
    client_ids = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id', 'username', 'email', 'first_name', 'last_name', 'full_name',
            'is_staff', 'is_superuser', 'is_italian_tl_role', 'is_albanian_tl_role',
            'is_team_leader', 'is_hr', 'is_cr_admin', 'roles', 'has_control_room_access',
            'team', 'teams', 'techs', 'client_ids',
        ]
        read_only_fields = ['id']

    def _guard_privilege_flag(self, field, value):
        """Only a superuser may change is_staff / is_superuser (SEC: N1)."""
        request = self.context.get('request')
        if request is None or request.user.is_superuser:
            return value
        current = bool(getattr(self.instance, field, False)) if self.instance else False
        if bool(value) != current:
            raise PermissionDenied(f'Only a superuser can change {field}.')
        return value

    def validate_is_staff(self, value):
        return self._guard_privilege_flag('is_staff', value)

    def validate_is_superuser(self, value):
        return self._guard_privilege_flag('is_superuser', value)

    def get_full_name(self, obj) -> str:
        """Return user's full name."""
        return f"{obj.first_name} {obj.last_name}".strip() or obj.username

    def get_is_italian_tl_role(self, obj) -> bool:
        """Check if user has the Manager role or assigned reports."""
        roles = getattr(getattr(obj, 'profile', None), 'role_codes', []) or []
        if 'italian_tl' in roles:
            return True
        return _user_has_related(obj, 'italian_team_members')

    def get_is_albanian_tl_role(self, obj) -> bool:
        """Check if user has the Line Manager role or assigned reports."""
        roles = getattr(getattr(obj, 'profile', None), 'role_codes', []) or []
        if 'albanian_tl' in roles:
            return True
        return _user_has_related(obj, 'albanian_team_members')

    def get_is_team_leader(self, obj) -> bool:
        """Check if user is any kind of TL (database role or legacy flag)."""
        roles = getattr(getattr(obj, 'profile', None), 'role_codes', []) or []
        if 'italian_tl' in roles or 'albanian_tl' in roles:
            return True
        if hasattr(obj, 'profile'):
            return obj.profile.is_team_leader
        return (
            _user_has_related(obj, 'italian_team_members')
            or _user_has_related(obj, 'albanian_team_members')
        )

    def get_is_hr(self, obj) -> bool:
        """Check if user has the HR role, with the legacy flag as fallback."""
        roles = getattr(getattr(obj, 'profile', None), 'role_codes', []) or []
        if 'hr' in roles:
            return True
        return False

    def get_is_cr_admin(self, obj) -> bool:
        """Check if user has the active cr_admin role (scoped CR admin)."""
        return is_cr_admin(obj)

    def get_roles(self, obj) -> list[str]:
        """Return active database role codes for the user."""
        return sorted(getattr(getattr(obj, 'profile', None), 'role_codes', []) or [])

    def get_has_control_room_access(self, obj) -> bool:
        """True if the user has an active ControlRoomAccess record.

        Used by the frontend to detect CR users (non-admin employees with
        ControlRoomAccess) and hide standard employee nav, redirecting
        them to /control-room/dashboard. Uses the prefetched
        ``control_room_access`` related object when available to avoid
        an N+1 query in list endpoints. See CONTEXT.md rule 11.
        """
        # List endpoints load the row with ``Prefetch(..., to_attr='prefetched_cr_access')``
        # (None when the user has no access row). The reverse OneToOne cache
        # itself is NOT trusted: creating a row populates it on the instance
        # and it then goes stale. Mirrors get_access_for_user: the account and
        # the row must both be active.
        if hasattr(obj, 'prefetched_cr_access'):
            access = obj.prefetched_cr_access
            return bool(access is not None and access.is_active and obj.is_active)
        # Fallback: fresh query via scope_service. Never use the cached reverse
        # OneToOne accessor (``getattr(obj, 'control_room_access')``) — Django
        # populates that cache when the related object is created/saved, so it
        # can return a stale ``is_active`` value after the record is updated
        # elsewhere. ``get_access_for_user`` filters ``is_active=True`` and
        # always hits the DB, so it reflects the current state.
        try:
            from plugins.control_room.services.scope_service import get_access_for_user
            return bool(get_access_for_user(obj))
        except Exception:
            return False

    def get_team(self, obj) -> dict | None:
        """Get user's primary team (backward compatibility)."""
        if hasattr(obj, 'profile'):
            team = obj.profile.get_primary_team()
            if team:
                return {
                    'id': team.id,
                    'name': team.name,
                    'code': team.code,
                    'calendar_group': team.calendar_group,
                }
        return None

    def get_teams(self, obj) -> list:
        """Get all user's teams (M2M)."""
        if hasattr(obj, 'profile'):
            return [
                {
                    'id': team.id,
                    'name': team.name,
                    'code': team.code,
                    'calendar_group': team.calendar_group,
                }
                for team in obj.profile.teams.all()
            ]
        return []

    def get_techs(self, obj) -> list:
        """Get active Tech assignments, each with the level held in it."""
        if hasattr(obj, 'profile'):
            return serialize_assignments(obj.profile)
        return []

    def get_client_ids(self, obj) -> list:
        """Get IDs of clients assigned to this user.

        Uses prefetched ``profile__clients`` when available to avoid N+1
        queries in list endpoints.
        """
        if hasattr(obj, 'profile'):
            profile = obj.profile
            # Use prefetched cache if present (no extra query)
            if hasattr(profile, '_prefetched_objects_cache') and 'clients' in profile._prefetched_objects_cache:
                return [c.id for c in profile.clients.all()]
            return list(profile.clients.values_list('id', flat=True))
        return []


class TechLevelSerializer(serializers.ModelSerializer):
    """Serializer for one grade within a Tech's ordered scale."""

    tech_code = serializers.CharField(source='tech.code', read_only=True)

    class Meta:
        model = TechLevel
        fields = [
            'id', 'tech', 'tech_code', 'name', 'code', 'rank',
            'description', 'is_active', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_code(self, value):
        """Match Tech.code semantics — the model upper-cases on save."""
        return value.upper() if value else value


class TechSerializer(serializers.ModelSerializer):
    """Serializer for the independent user technology catalog."""

    levels = TechLevelSerializer(many=True, read_only=True)
    members_count = serializers.SerializerMethodField()

    class Meta:
        model = Tech
        fields = [
            'id', 'name', 'code', 'description', 'is_active', 'levels',
            'members_count', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_members_count(self, obj) -> int:
        """Active users holding this Tech (annotated on list, counted otherwise)."""
        annotated = getattr(obj, 'members_count_annotated', None)
        if annotated is not None:
            return annotated
        return obj.assignments.filter(user_profile__user__is_active=True).count()


class TeamLeaderSerializer(serializers.ModelSerializer):
    """Display-only team leader: no email, flags or roles (any member can read teams)."""
    full_name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'username', 'first_name', 'last_name', 'full_name']
        read_only_fields = fields

    def get_full_name(self, obj) -> str:
        return f"{obj.first_name} {obj.last_name}".strip() or obj.username


class TeamSerializer(serializers.ModelSerializer):
    """
    Serializer for Team model.

    Includes team leader information and parent team reference.
    """
    team_leader = TeamLeaderSerializer(read_only=True)
    team_leader_id = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.all(),
        source='team_leader',
        write_only=True,
        required=False,
        allow_null=True
    )
    parent_team = serializers.PrimaryKeyRelatedField(read_only=True)
    parent_team_name = serializers.CharField(source='parent_team.name', read_only=True)
    parent_team_id = serializers.PrimaryKeyRelatedField(
        queryset=Team.objects.active(),
        source='parent_team',
        write_only=True,
        required=False,
        allow_null=True
    )
    sub_teams_count = serializers.SerializerMethodField()
    members_count = serializers.SerializerMethodField()
    italian_tl = serializers.SerializerMethodField()
    albanian_tl = serializers.SerializerMethodField()
    archive_blockers = serializers.SerializerMethodField()

    class Meta:
        model = Team
        fields = [
            'id', 'name', 'code', 'description', 'calendar_group', 'archive_blockers',
            'parent_team', 'parent_team_id', 'parent_team_name',
            'team_leader', 'team_leader_id', 'italian_tl', 'albanian_tl',
            'sub_teams_count', 'members_count',
            'is_active', 'archived_at', 'archived_by',
            'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'is_active', 'archived_at', 'archived_by', 'created_at', 'updated_at']

    def get_archive_blockers(self, obj):
        """Why the team cannot be archived yet. Only the list computes it (batched, see the viewset)."""
        return self.context.get('archive_blockers', {}).get(obj.id)

    def validate_calendar_group(self, value):
        return normalize_calendar_group(value)

    def validate_team_leader_id(self, value):
        # An edit that resends the sitting leader must not fail just because they were
        # deactivated since; only a new assignment has to be an active account.
        if value is not None and not value.is_active and not (self.instance and self.instance.team_leader_id == value.pk):
            raise serializers.ValidationError('Choose an active user as team leader.')
        return value

    def _derived_tls(self, obj):
        # List views pass one precomputed map (``derived_team_tls``); anything
        # else (create/retrieve) derives just this team.
        derived = self.context.get('derived_team_tls')
        if derived is None:
            derived = derive_team_tls([obj.pk])
        return derived.get(obj.pk, {})

    @extend_schema_field(TeamLeaderSerializer(allow_null=True))
    def get_italian_tl(self, obj):
        user = self._derived_tls(obj).get('italian_tl')
        return TeamLeaderSerializer(user).data if user else None

    @extend_schema_field(TeamLeaderSerializer(allow_null=True))
    def get_albanian_tl(self, obj):
        user = self._derived_tls(obj).get('albanian_tl')
        return TeamLeaderSerializer(user).data if user else None

    def _may_see_counts(self, obj):
        """Team confidentiality: counts for staff, HR and the TL of this team.

        No request in the context means an internal caller, never a viewer.
        """
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if user is None:
            return True
        if user.is_staff or user.is_superuser or user.profile.is_hr:
            return True
        tl_ids = {u.pk for u in self._derived_tls(obj).values() if u}
        return obj.team_leader_id == user.pk or user.pk in tl_ids

    def get_sub_teams_count(self, obj) -> int | None:
        """Count of direct sub-teams (masked for viewers who may not see counts)."""
        if not self._may_see_counts(obj):
            return None
        annotated = getattr(obj, 'sub_teams_count_annotated', None)
        if annotated is not None:
            return annotated
        return obj.sub_teams.count()

    def get_members_count(self, obj) -> int | None:
        """Count of team members (masked for viewers who may not see counts)."""
        if not self._may_see_counts(obj):
            return None
        annotated = getattr(obj, 'members_count_annotated', None)
        if annotated is not None:
            return annotated
        return obj.members.count()


# Raw schema (drf_spectacular.utils.extend_schema_field accepts a dict): input
# takes ids or {tech, level} objects; output is always a list of ids.
@extend_schema_field({
    'type': 'array',
    'items': {
        'oneOf': [
            {'type': 'integer'},
            {
                'type': 'object',
                'properties': {
                    'tech': {'type': 'integer'},
                    'level': {'type': 'integer', 'nullable': True},
                },
                'required': ['tech'],
            },
        ],
    },
})
class TechAssignmentField(serializers.Field):
    """Writable ``techs`` field accepting both payload shapes.

    ``[1, 2]`` (legacy, level left alone) and
    ``[{"tech": 1, "level": 3}]`` (level-aware). Parsing and validation live in
    ``services.tech_assignments`` so the bulk and member-dialog endpoints apply
    exactly the same rules.

    Reads back as a plain id list. Callers wanting levels use ``techs_detail``.
    """

    def to_representation(self, value):
        return [tech.id for tech in value.all()]

    def to_internal_value(self, data):
        try:
            entries = normalize_tech_payload(data)
            return validate_tech_assignments(entries, profile=self.parent.instance)
        except TechAssignmentError as exc:
            raise serializers.ValidationError(str(exc))


class UserProfileSerializer(serializers.ModelSerializer):
    """
    Serializer for UserProfile model.

    Includes nested user data and team information.
    """
    user = UserSerializer(read_only=True)
    # Derived from the UserRole grants (the cache role_codes); the legacy columns are gone.
    is_hr_user = serializers.SerializerMethodField()
    is_italian_tl_role = serializers.SerializerMethodField()
    is_albanian_tl_role = serializers.SerializerMethodField()
    team = serializers.SerializerMethodField()
    team_name = serializers.SerializerMethodField()
    team_code = serializers.SerializerMethodField()

    def get_is_hr_user(self, obj) -> bool:
        return 'hr' in (obj.role_codes or [])

    def get_is_italian_tl_role(self, obj) -> bool:
        return 'italian_tl' in (obj.role_codes or [])

    def get_is_albanian_tl_role(self, obj) -> bool:
        return 'albanian_tl' in (obj.role_codes or [])
    teams = serializers.PrimaryKeyRelatedField(many=True, read_only=True)

    def validate_teams(self, teams):
        message = archived_team_error(teams or [])
        if message:
            raise serializers.ValidationError(message)
        return teams

    teams_detail = serializers.SerializerMethodField()
    techs = TechAssignmentField(required=False)
    techs_detail = serializers.SerializerMethodField()

    @extend_schema_field(TeamSerializer(many=True))
    def get_teams_detail(self, obj):
        """Teams of this profile, each serialised once per request.

        ``TeamSerializer`` nests the team leader's full ``UserSerializer``
        (about ten queries). A page of members mostly shares a handful of
        teams, so the nested payload is memoised per team id on this
        serializer instance (one instance serves the whole ``many=True`` list).
        """
        cache = self.__dict__.setdefault('_teams_detail_cache', {})
        rows = []
        for team in obj.teams.all():
            if team.id not in cache:
                cache[team.id] = dict(TeamSerializer(team, context=self.context).data)
            rows.append(cache[team.id])
        return rows

    def get_techs_detail(self, obj) -> list:
        """Assigned Techs with the level held in each (Users-page badges)."""
        return serialize_assignments(obj)
    clients = serializers.PrimaryKeyRelatedField(
        many=True,
        queryset=ClientSerializer.Meta.model.objects.all(),
        required=False,
        allow_null=True
    )
    clients_detail = ClientSerializer(source='clients', many=True, read_only=True)

    def validate_clients(self, clients):
        # Only newly added clients are checked, so a profile that still carries
        # an inactive client can be saved without touching it.
        linked = set(self.instance.clients.values_list('pk', flat=True)) if self.instance else set()
        message = archived_client_error([c for c in clients or [] if c.pk not in linked])
        if message:
            raise serializers.ValidationError(message)
        return clients

    albanian_tl_name = serializers.SerializerMethodField()
    italian_tl_name = serializers.SerializerMethodField()
    groups = serializers.SerializerMethodField()
    current_month_overtime_hours = serializers.DecimalField(max_digits=7, decimal_places=2, read_only=True)
    current_month_standby_hours = serializers.DecimalField(max_digits=7, decimal_places=2, read_only=True)
    mfa_enabled = serializers.SerializerMethodField()

    def get_mfa_enabled(self, obj) -> bool:
        # Annotated by ``with_profile_list_loading``; staff-only (see to_representation).
        return bool(getattr(obj, 'mfa_enabled', False))

    class Meta:
        model = UserProfile
        fields = [
            'id', 'user', 'team', 'team_name', 'team_code', 'teams', 'teams_detail',
            'techs', 'techs_detail',
            'clients', 'clients_detail',
            'albanian_tl', 'albanian_tl_name', 'italian_tl', 'italian_tl_name',
            'is_hr_user', 'is_italian_tl_role', 'is_albanian_tl_role', 'phone', 'code', 'hire_date', 'groups',
            'employment_type', 'weekly_contract_hours',
            'mfa_required', 'mfa_enabled',
            'current_month_overtime_hours', 'current_month_standby_hours',
            'created_at', 'updated_at'
        ]
        # mfa_required is written only through UserViewSet.update_user, which
        # applies the staff-on-staff rule; this serializer must never set it.
        # Leader links, role flags and teams are written only through the guarded paths
        # (update_user, bulk_update, set_team_leader, importers): a direct write here would
        # skip the leader, HBPR-revoke and audit checks (audit 2026-11-13).
        read_only_fields = [
            'id', 'mfa_required', 'employment_type', 'weekly_contract_hours',
            'albanian_tl', 'italian_tl',
            'teams', 'created_at', 'updated_at',
        ]

    def validate_code(self, value):
        """Trim, store blank as NULL, and refuse a code another profile holds."""
        from apps.users.services.user_creation import UserValidationError, normalize_employee_code, validate_employee_code
        cleaned = normalize_employee_code(value)
        try:
            validate_employee_code(cleaned, exclude_profile_id=getattr(self.instance, 'pk', None))
        except UserValidationError as exc:
            raise serializers.ValidationError(str(exc))
        return cleaned

    def to_representation(self, instance):
        """Point ``user.profile`` back at the profile we already have.

        ``select_related('user')`` populates the forward side only; the reverse
        OneToOne stays cold, so the nested ``UserSerializer.get_techs`` call to
        ``obj.profile`` would refetch the profile — without its
        ``tech_assignments`` prefetch — once per row. Seeding the reverse cache
        keeps Tech reads flat as the list grows.
        """
        instance.user.profile = instance
        data = super().to_representation(instance)
        # Whether MFA is forced on someone is admin management data, not
        # something a teammate's profile row should reveal.
        request = self.context.get('request')
        if not getattr(getattr(request, 'user', None), 'is_staff', False):
            data.pop('mfa_required', None)
            data.pop('mfa_enabled', None)
        return data

    @transaction.atomic
    def create(self, validated_data):
        """``techs`` is a through-model M2M now, so ModelSerializer cannot
        assign it — hand the normalized entries to the service instead."""
        entries = validated_data.pop('techs', None)
        profile = super().create(validated_data)
        self._apply_tech_assignments(profile, entries)
        return profile

    @transaction.atomic
    def update(self, instance, validated_data):
        entries = validated_data.pop('techs', None)
        profile = super().update(instance, validated_data)
        self._apply_tech_assignments(profile, entries)
        return profile

    def _apply_tech_assignments(self, profile, entries):
        if entries is not None:
            try:
                apply_tech_assignments(profile, entries, assigned_by=self._request_user())
            except TechAssignmentError as exc:
                raise serializers.ValidationError({'techs': str(exc)}) from exc

    def _request_user(self):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        return user if getattr(user, 'is_authenticated', False) else None

    def get_team(self, obj) -> dict | None:
        """Safely get primary team info for backward compatibility."""
        team = obj.team
        if team:
            return {
                'id': team.id,
                'name': team.name,
                'code': team.code,
                'calendar_group': team.calendar_group,
            }
        return None

    def get_team_name(self, obj) -> str | None:
        """Safely get primary team name."""
        team = obj.team
        return team.name if team else None

    def get_team_code(self, obj) -> str | None:
        """Safely get primary team code."""
        team = obj.team
        return team.code if team else None

    def get_albanian_tl_name(self, obj) -> str | None:
        """Safely get Line Manager name."""
        if obj.albanian_tl:
            return obj.albanian_tl.get_full_name()
        return None

    def get_italian_tl_name(self, obj) -> str | None:
        """Safely get Manager name."""
        if obj.italian_tl:
            return obj.italian_tl.get_full_name()
        return None

    def get_groups(self, obj) -> list:
        """Return a list of group names for the user."""
        try:
            user = obj.user
            # Use cached prefetch if available; .all() hits the prefetch cache.
            return [ug.group.name for ug in user.user_groups.all()]
        except Exception:
            return []


class TeamHierarchySerializer(serializers.ModelSerializer):
    """
    Serializer for team hierarchy display.

    Includes recursive sub-teams.
    """
    sub_teams = serializers.SerializerMethodField()
    members = UserProfileSerializer(many=True, read_only=True)

    class Meta:
        model = Team
        fields = [
            'id', 'name', 'code', 'description',
            'team_leader', 'members', 'sub_teams'
        ]

    def get_sub_teams(self, obj) -> list:
        """Recursively serialize sub-teams."""
        sub_teams = obj.sub_teams.all()
        return TeamHierarchySerializer(sub_teams, many=True).data


class HbprAlbanianTlAssignmentSerializer(serializers.ModelSerializer):
    """Admin-managed HBPR ↔ Line Manager assignment with cadence state.

    ``last_meeting_on``/``evidence_count`` are annotated by the ViewSet from
    the TL-scorecard governance-evidence table; they are ``None``/0 when the
    plugin has not produced evidence yet, so the serializer never reaches
    across apps for them itself.
    """

    hbpr_detail = serializers.SerializerMethodField()
    albanian_tl_detail = serializers.SerializerMethodField()
    is_current = serializers.BooleanField(read_only=True)
    last_meeting_on = serializers.SerializerMethodField()
    next_due_on = serializers.SerializerMethodField()
    cadence_status = serializers.SerializerMethodField()
    evidence_count = serializers.SerializerMethodField()
    cadence_display = serializers.CharField(read_only=True)

    class Meta:
        from apps.users.models.hbpr import HbprAlbanianTlAssignment as _Model

        model = _Model
        fields = [
            "id", "hbpr", "albanian_tl",
            "hbpr_detail", "albanian_tl_detail",
            "cadence", "cadence_display", "cadence_day_of_week", "cadence_nth_week",
            "effective_from", "effective_to",
            "assigned_by", "ended_by",
            "is_current", "last_meeting_on", "next_due_on",
            "cadence_status", "evidence_count",
            "created_at", "updated_at",
        ]
        read_only_fields = [
            "assigned_by", "ended_by", "is_current", "last_meeting_on",
            "next_due_on", "cadence_status", "evidence_count", "cadence_display",
            "created_at", "updated_at",
        ]

    def update(self, instance, validated_data):
        # Identity and ending date are immutable via direct update:
        # Reassignment and ending go through dedicated actions (reassign/end).
        immutable = {"hbpr", "albanian_tl", "effective_to"}
        attempted = sorted(immutable & set(self.initial_data))
        if attempted:
            from rest_framework.exceptions import ValidationError as DRFValidationError

            raise DRFValidationError(
                {
                    field: (
                        "This field is immutable. End the assignment or use "
                        "the reassign action instead."
                    )
                    for field in attempted
                }
            )

        from apps.users.services.hbpr_assignments import (
            AssignmentError,
            update_assignment,
        )
        from django.core.exceptions import ValidationError as DjangoValidationError
        from rest_framework.exceptions import ValidationError as DRFValidationError

        # The schedule is read-only here: it is the Line Manager's squad plan.
        req = self.context.get("request")
        actor = req.user if req and getattr(req, "user", None) else None

        try:
            return update_assignment(
                assignment=instance,
                effective_from=validated_data.get("effective_from"),
                actor=actor,
            )
        except AssignmentError as e:
            raise DRFValidationError({"detail": str(e)})
        except DjangoValidationError as e:
            raise DRFValidationError(e.message_dict)

    def _squad(self):
        """``(states, held_by_assignment)`` of the rows being shown, loaded once."""
        cache = self.context.get("squad_rows")
        if cache is None:
            from django.apps import apps as django_apps

            if not django_apps.is_installed("plugins.tl_scorecard"):
                cache = ({}, {})
            else:
                from plugins.tl_scorecard import squad_cadence

                rows = self.parent.instance if self.parent else [self.instance]
                rows = list(rows)
                cache = (
                    squad_cadence.states({r.albanian_tl_id for r in rows}),
                    squad_cadence.held_by_assignment(rows),
                )
            self.context["squad_rows"] = cache
        return cache

    def _state(self, obj):
        """The schedule of an assignment not over yet; None shows the stored original."""
        return self._squad()[0].get(obj.albanian_tl_id) if obj.is_current else None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        state = self._state(instance)
        if state:
            for field in ("cadence", "cadence_display", "cadence_day_of_week", "cadence_nth_week"):
                data[field] = getattr(state, field)
        return data

    def get_hbpr_detail(self, obj) -> dict:
        user = obj.hbpr
        return {"id": user.id, "name": user.get_full_name() or user.username}

    def get_albanian_tl_detail(self, obj) -> dict:
        user = obj.albanian_tl
        return {"id": user.id, "name": user.get_full_name() or user.username}

    def get_last_meeting_on(self, obj) -> date | None:
        return self._squad()[1].get(obj.id)

    def get_next_due_on(self, obj) -> date | None:
        state = self._state(obj)
        return state.next_due_on if state else None

    def get_evidence_count(self, obj) -> int:
        return getattr(obj, "evidence_count", 0)

    def get_cadence_status(self, obj) -> str:
        if not obj.is_current:
            return "ended"
        state = self._state(obj)
        return state.status if state else "cadence_not_set"
