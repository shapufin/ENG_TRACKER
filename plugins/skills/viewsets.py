"""ViewSets for the Skills Matrix plugin.

Permission design (see plan Gap 4 / Contract C6):
- ``view`` is public=True (all authenticated users, including legacy).
- ``UserSkillViewSet`` maps ALL actions to ``view`` via
  ``permission_action_map`` so self-service writes work under public view.
  Actual scoping (self/TL/HR) is enforced at the queryset + object level.
- ``SkillCategoryViewSet`` and ``SkillViewSet`` use default mapping
  (writes → ``manage``, HR-only) for catalog CRUD.
- Matrix/gap/export/history viewsets are read-only (GET → ``view``).
"""
import datetime
import math
import re
from collections.abc import Mapping
from core.utils.timezone_local import business_tz
from drf_spectacular.utils import extend_schema
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.negotiation import DefaultContentNegotiation
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response
from django.db import IntegrityError, transaction
from django.db.models import Count, Prefetch, ProtectedError, Q
from django.utils import timezone
from rest_framework.generics import get_object_or_404
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from core.mixins.permissions import PluginPermissionMixin, is_hr_only
from core.pagination import StandardResultsPagination
from apps.plugins.models import Plugin
from apps.users.models import Tech, TechLevel, UserTech
from apps.users.services.pm_scope import is_pm
from apps.users.services.team_leaders import albanian_tl_user_ids, italian_tl_user_ids

from .models import (
    SkillCategory,
    Skill,
    UserSkill,
    SkillRatingHistory,
    SkillLevelLabels,
    SkillStandard,
    SkillStandardRevision,
)
from .serializers import (
    SkillCategorySerializer,
    SkillSerializer,
    UserSkillSerializer,
    UserSkillCreateSerializer,
    UserSkillUpdateSerializer,
    SkillRatingHistorySerializer,
    TeamMatrixRowSerializer,
    SkillCoverageSerializer,
    SkillLevelLabelsSerializer,
    CategoryFieldBindingSerializer,
    SkillFieldSerializer,
    SkillStandardPublishSerializer,
    SkillStandardRevisionSerializer,
    StandardsIdField,
)
from .services.team_query import (
    matrix_user_ids,
    visible_user_ids,
    can_edit_user_skill,
    can_delete_user_skill,
)
from .services.matrix import (
    MatrixPagination,
    build_matrix_queryset,
    build_matrix_rows,
    build_coverage_stats,
)
from .services.gap_report import build_gap_report
from .services.rating_evidence import confirm_rating
from .services.readiness import person_readiness, team_fields, team_readiness
from .services.progression import MAX_MONTHS, build_personal_skill_timeline, build_progression
from apps.permissions.services.role_service import has_role
from apps.users.services.hbpr_scope import get_hbpr_scope, is_hbpr
from django.contrib.auth.models import User
from .services.export import export_matrix_csv, export_matrix_xlsx
from .services.standards import (
    StandardsConflict,
    bind_category_to_tech,
    locked_skill_update,
    publish_standard_revision,
    skill_move_error,
)


def _require_standards_author(user):
    if not (user.is_staff or user.is_superuser):
        raise PermissionDenied('Only staff can author Skills Standards.')


def _standards_query_ids(request, allowed):
    params = request.query_params
    if params.keys() - allowed:
        raise ValidationError('Unknown query parameter.')
    result = {}
    for key in params:
        values = params.getlist(key)
        if len(values) != 1 or not re.fullmatch(r'[0-9]{1,19}', values[0]):
            raise ValidationError({key: 'Provide one positive integer.'})
        result[key] = StandardsIdField().run_validation(int(values[0]))
    return result


class StandardsAuthorViewSet(PluginPermissionMixin, viewsets.GenericViewSet):
    plugin_name = 'skills'
    permission_classes = [permissions.IsAuthenticated]
    permission_action_map = {'list': 'configure', 'create': 'configure'}

    def check_permissions(self, request):
        super().check_permissions(request)
        _require_standards_author(request.user)


class SkillFieldViewSet(StandardsAuthorViewSet):
    serializer_class = SkillFieldSerializer
    pagination_class = StandardResultsPagination

    def list(self, request):
        _standards_query_ids(request, {'page', 'page_size'})
        fields = Tech.objects.filter(is_active=True).order_by('name', 'pk').prefetch_related(
            'skill_categories',
            Prefetch(
                'levels', queryset=TechLevel.objects.filter(is_active=True).order_by('rank', 'pk'),
                to_attr='active_standard_levels',
            ),
        )
        page = self.paginate_queryset(fields)
        return self.get_paginated_response(self.get_serializer(page, many=True).data)


class SkillStandardViewSet(StandardsAuthorViewSet):
    serializer_class = SkillStandardRevisionSerializer
    queryset = SkillStandardRevision.objects.select_related('published_by').prefetch_related(
        Prefetch('requirements', queryset=SkillStandard.objects.select_related(
            'skill__category',
        ).order_by('skill__name', 'skill_id')),
    )

    def list(self, request):
        level_id = _standards_query_ids(request, {'tech_level_id'}).get('tech_level_id')
        if level_id is None:
            raise ValidationError({'tech_level_id': 'This query parameter is required.'})
        get_object_or_404(TechLevel, pk=level_id)
        revisions = self.get_queryset().filter(tech_level_id=level_id)
        return Response(self.get_serializer(revisions, many=True).data)

    def create(self, request):
        _standards_query_ids(request, set())
        serializer = SkillStandardPublishSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        revision = publish_standard_revision(**serializer.validated_data, actor=request.user)
        return Response(
            self.get_serializer(self.get_queryset().get(pk=revision.pk)).data,
            status=status.HTTP_201_CREATED,
        )


def _parse_top_n(request):
    """Parse the optional ``?top_n=N`` query param (S3 payload limit).

    Returns a positive int, or ``None`` if absent / non-positive.
    Raises ``ValidationError`` (400) if the value is present but not a
    valid integer.
    """
    raw = request.query_params.get('top_n')
    if not raw:
        return None
    try:
        value = int(raw)
    except (TypeError, ValueError):
        from rest_framework.exceptions import ValidationError
        raise ValidationError("top_n must be a positive integer.")
    return value if value > 0 else None


# ============================================================================
# CATALOG: SkillCategory + Skill (admin/HR write, all read)
# ============================================================================

def _save_or_400(serializer, what):
    """Two simultaneous creates can both pass validation (``name`` is uppercased into ``code``
    only at save time) and then collide on the unique constraint; that is a 400, not a 500."""
    try:
        return serializer.save()
    except IntegrityError:
        raise ValidationError({"name": f"A {what} with this name already exists."})


class SkillCategoryViewSet(PluginPermissionMixin, viewsets.ModelViewSet):
    """Admin/HR CRUD for skill categories. All authenticated users can list."""
    queryset = SkillCategory.objects.all().order_by('name')
    serializer_class = SkillCategorySerializer
    permission_action_map = {'field': 'configure'}
    plugin_name = 'skills'
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = super().get_queryset()
        # Annotate skill_count to avoid N+1 in the serializer.
        qs = qs.annotate(_skill_count=Count('skills'))
        if self.action == 'list':
            active_only = self.request.query_params.get('active')
            if active_only == 'true':
                qs = qs.filter(is_active=True)
        return qs

    def perform_create(self, serializer):
        _save_or_400(serializer, "category")

    @transaction.atomic
    def perform_update(self, serializer):
        # Save against the current binding even if it changed during validation.
        serializer.instance = get_object_or_404(
            SkillCategory.objects.select_for_update(), pk=serializer.instance.pk,
        )
        _save_or_400(serializer, "category")

    @action(detail=True, methods=['put'], url_path='field')
    def field(self, request, pk=None):
        _require_standards_author(request.user)
        _standards_query_ids(request, set())
        serializer = CategoryFieldBindingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        category, tech = bind_category_to_tech(self.get_object().pk, serializer.validated_data['tech_id'])
        return Response({
            'category_id': category.pk, 'tech_id': category.tech_id,
            'tech_name': tech.name if tech else None, 'tech_code': tech.code if tech else None,
        })

    def perform_destroy(self, instance):
        try:
            instance.delete()
        except ProtectedError as exc:
            if instance.skills.exists():
                raise ValidationError(
                    "Cannot delete this category because it has skills. "
                    "Remove or reassign the skills first."
                ) from exc
            raise StandardsConflict("This category is referenced by records that must be kept.") from exc


class SkillViewSet(PluginPermissionMixin, viewsets.ModelViewSet):
    """Admin/HR CRUD for skills. All authenticated users can list/search."""
    queryset = Skill.objects.select_related('category').all().order_by(
        'category__name', 'name'
    )
    serializer_class = SkillSerializer
    plugin_name = 'skills'
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = super().get_queryset()
        params = self.request.query_params
        if self.action == 'list':
            category = params.get('category')
            search = params.get('search')
            active = params.get('active')
            if category:
                qs = qs.filter(category__code=category)
            if search:
                qs = qs.filter(
                    Q(name__icontains=search) | Q(code__icontains=search)
                )
            if active in ('true', 'false'):
                qs = qs.filter(is_active=(active == 'true'))
        return qs

    def perform_create(self, serializer):
        _save_or_400(serializer, "skill")

    def perform_update(self, serializer):
        target = serializer.validated_data.get('category')
        with locked_skill_update(serializer.instance.pk, target.pk if target else None) as (skill, category):
            if target and not category.is_active:
                raise ValidationError({'category': 'Cannot assign a skill to an inactive category.'})
            if error := skill_move_error(skill, category):
                raise StandardsConflict(error)
            serializer.instance = skill
            _save_or_400(serializer, "skill")

    @transaction.atomic
    def perform_destroy(self, instance):
        """Reject deletion when active UserSkill ratings reference the skill.

        Deleting a Skill cascades to all UserSkill rows (CASCADE), which
        would erase every employee's rating for that skill. Admins should
        deactivate the skill (``is_active=False``) instead. A Skill with no
        ratings can be deleted normally. Matches the category PROTECT
        pattern (F2-v4).
        """
        instance = get_object_or_404(Skill.objects.select_for_update(), pk=instance.pk)
        if instance.standard_requirements.exists():
            raise StandardsConflict("This skill is in a published Standard. Deactivate it instead.")
        if UserSkill.objects.filter(skill=instance).exists():
            raise ValidationError(
                "Cannot delete a skill that has active ratings. "
                "Deactivate it (set is_active=false) instead."
            )
        try:
            instance.delete()
        except ProtectedError as exc:
            raise StandardsConflict("This skill is referenced by records that must be kept.") from exc


# ============================================================================
# USER SKILLS: self-service + TL re-rate
# ============================================================================

class UserSkillViewSet(PluginPermissionMixin, viewsets.ModelViewSet):
    """Self-service skill ratings for employees; TL re-rate via `rate` action.

    Permission mapping (Contract C6): ALL actions map to ``view`` (public)
    so employees can self-service and TLs can re-rate. Actual scoping is
    enforced at the queryset + object level:
    - ``perform_create``: self-only (or admin/HR for admin-created entries)
    - ``perform_destroy``: self/HR/admin only (TLs cannot add/remove)
    - ``perform_update``: self-only (level + notes)
    - ``rate`` action: self/TL/HR (level only, TL-scoped)
    """
    queryset = UserSkill.objects.select_related(
        'user', 'skill', 'skill__category', 'last_updated_by'
    ).all()
    plugin_name = 'skills'
    permission_classes = [permissions.IsAuthenticated]
    permission_action_map = {
        'create': 'view',
        'update': 'view',
        'partial_update': 'view',
        'destroy': 'view',
        'rate': 'view',
        'confirm': 'view',
    }

    def get_serializer_class(self):
        if self.action == 'create':
            return UserSkillCreateSerializer
        if self.action in ('update', 'partial_update', 'rate'):
            return UserSkillUpdateSerializer
        return UserSkillSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if is_pm(self.request.user):
            context['notes_visible_user_ids'] = visible_user_ids(self.request.user, include_pm=False)
        return context

    def get_queryset(self):
        qs = super().get_queryset()
        user = self.request.user
        visible = visible_user_ids(user)
        qs = qs.filter(user_id__in=visible)

        params = self.request.query_params
        user_id = params.get('user_id')
        skill_id = params.get('skill_id')
        category = params.get('category')
        min_level = params.get('min_level')
        max_level = params.get('max_level')
        if user_id:
            qs = qs.filter(user_id=user_id)
        if skill_id:
            qs = qs.filter(skill_id=skill_id)
        if category:
            qs = qs.filter(skill__category__code=category)
        for lookup, raw in (('level__gte', min_level), ('level__lte', max_level)):
            if raw:
                if not raw.isdigit():
                    raise ValidationError({'error': 'min_level and max_level must be whole numbers.'})
                qs = qs.filter(**{lookup: int(raw)})
        return qs

    def perform_create(self, serializer):
        """Self-only creation: ``user`` is always ``request.user``.

        The ``user`` field is read-only in ``UserSkillCreateSerializer``,
        so any client-supplied value is ignored. Cross-user admin creation
        is not supported via this endpoint (F1 Option A). Duplicate
        (user, skill) POSTs return a clean 400 (S2 invariant preserved).
        """
        from rest_framework.exceptions import ValidationError
        user = self.request.user
        skill = serializer.validated_data['skill']
        if UserSkill.objects.filter(user=user, skill=skill).exists():
            raise ValidationError("You already have this skill rated.")
        serializer.save(user=user, last_updated_by=user)

    def perform_update(self, serializer):
        """Self-only: employees update their own level + notes.

        TLs must use the ``rate`` action (level only). HR/admin can update
        via this action too (broad management access).
        """
        user = self.request.user
        instance = serializer.instance
        is_self = instance.user_id == user.id
        is_admin = user.is_superuser or user.is_staff
        profile = getattr(user, 'profile', None)
        is_hr = profile is not None and profile.is_hr and not is_hr_only(user)
        if not (is_self or is_admin or is_hr):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied(
                "You can only edit your own skill ratings. "
                "Team leaders must use the rate action."
            )
        serializer.save(last_updated_by=user)

    def perform_destroy(self, instance):
        user = self.request.user
        if not can_delete_user_skill(user, instance):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied(
                "You can only remove skills from your own profile. "
                "Team leaders can re-rate but not add/remove skills."
            )
        instance.delete()

    @action(detail=True, methods=['post'])
    def rate(self, request, pk=None):
        """TL/HR/Admin re-rate a team member's skill level.

        Body: ``{"level": 1-5, "notes": "optional"}``
        Only ``level`` and ``notes`` are updated; ``user`` and ``skill``
        are read-only in ``UserSkillUpdateSerializer``.
        """
        instance = self.get_object()
        if not can_edit_user_skill(request.user, instance):
            return Response(
                {'error': 'You can only rate skills for your team members.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        serializer = self.get_serializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save(last_updated_by=request.user)
        return Response(UserSkillSerializer(instance).data)

    @action(detail=True, methods=['post'])
    def confirm(self, request, pk=None):
        """Reviewer confirms another person's rating at its current level."""
        instance = self.get_object()
        level = request.data.get('expected_level') if isinstance(request.data, Mapping) else None
        if type(level) is not int or not 1 <= level <= 5:
            raise ValidationError({'expected_level': 'Provide a level from 1 to 5.'})
        confirmation = confirm_rating(instance.pk, request.user, level)
        return Response({
            'confirmed_level': confirmation.confirmed_level,
            'confirmed_at': confirmation.confirmed_at,
        }, status=status.HTTP_201_CREATED)


# ============================================================================
# MATRIX: TL/HR team view
# ============================================================================

class SkillMatrixViewSet(PluginPermissionMixin, viewsets.GenericViewSet):
    """TL/HR team matrix view with paginated rows and coverage stats."""
    queryset = UserSkill.objects.all()
    plugin_name = 'skills'
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = MatrixPagination

    @action(detail=False, methods=['get'])
    def matrix(self, request):
        """Paginated matrix: one row per user with their skills embedded."""
        visible = matrix_user_ids(request.user)
        # The frontend joins multi-skill filters as ``skill_id=1,2,3`` (one
        # query param). Split on comma so __in receives a real int list;
        # ``getlist`` alone returns ["1,2,3"] which matches nothing (S1).
        raw_skill_ids = request.query_params.get('skill_id', '')
        skill_id_list = [
            s.strip() for s in raw_skill_ids.split(',') if s.strip()
        ] if raw_skill_ids else []
        filters = {
            'skill_id': skill_id_list,
            'category': request.query_params.get('category'),
            'min_level': request.query_params.get('min_level'),
            'max_level': request.query_params.get('max_level'),
            'search': request.query_params.get('search'),
            'italian_tl': request.query_params.get('italian_tl'),
            'albanian_tl': request.query_params.get('albanian_tl'),
            'tech': request.query_params.get('tech'),
        }
        # Clean up empty values
        filters = {k: v for k, v in filters.items() if v}
        category_code = filters.get('category')

        users_qs = build_matrix_queryset(visible, filters)
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(users_qs, request)
        if page is not None:
            rows = build_matrix_rows(page, category_code)
            serializer = TeamMatrixRowSerializer(rows, many=True)
            return paginator.get_paginated_response(serializer.data)
        rows = build_matrix_rows(list(users_qs), category_code)
        serializer = TeamMatrixRowSerializer(rows, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'])
    def coverage(self, request):
        """Per-skill team coverage stats.

        Optional ``?top_n=N`` truncates the payload to the first N skills
        by display order (S3 payload limit). Non-integer → 400.
        """
        visible = matrix_user_ids(request.user)
        category_code = request.query_params.get('category')
        top_n = _parse_top_n(request)
        stats = build_coverage_stats(visible, category_code, top_n=top_n)
        serializer = SkillCoverageSerializer(stats, many=True)
        return Response(serializer.data)


# ============================================================================
# GAP REPORT: TL/HR skill gap analysis
# ============================================================================

class SkillGapReportViewSet(PluginPermissionMixin, viewsets.GenericViewSet):
    """TL/HR skill gap report."""
    queryset = UserSkill.objects.all()
    plugin_name = 'skills'
    permission_classes = [permissions.IsAuthenticated]

    @action(detail=False, methods=['get'])
    def gaps(self, request):
        """Rated skills where team average proficiency is below a threshold.

        Optional ``?top_n=N`` returns only the N worst gaps (lowest
        average proficiency). Non-integer → 400 (S3 payload limit).
        """
        visible = matrix_user_ids(request.user)
        category_code = request.query_params.get('category')
        threshold_str = request.query_params.get('threshold')
        threshold = None
        if threshold_str:
            error_message = "threshold must be a finite number between 1 and 5."
            try:
                threshold = float(threshold_str)
            except ValueError as exc:
                raise ValidationError(error_message) from exc
            if not math.isfinite(threshold) or not 1.0 <= threshold <= 5.0:
                raise ValidationError(error_message)
        top_n = _parse_top_n(request)
        gaps = build_gap_report(visible, category_code, threshold, top_n=top_n)
        serializer = SkillCoverageSerializer(gaps, many=True)
        return Response(serializer.data)


# ============================================================================
# EXPORT: CSV download
# ============================================================================

class SkillExportViewSet(PluginPermissionMixin, viewsets.GenericViewSet):
    """TL/HR CSV export of team skill matrix."""
    queryset = UserSkill.objects.all()
    plugin_name = 'skills'
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = 'export'
    # Revoking the 'export' grant must stop exports (GET would map to 'view').
    permission_action_map = {'export': 'export', 'export_xlsx': 'export'}

    @action(detail=False, methods=['get'])
    def export(self, request):
        """Stream the team skill matrix as a CSV download."""
        visible = matrix_user_ids(request.user)
        category_code = request.query_params.get('category')
        search = request.query_params.get('search')
        notes_visible = visible_user_ids(request.user, include_pm=False) if is_pm(request.user) else None
        return export_matrix_csv(visible, category_code, search=search, notes_visible_user_ids=notes_visible)

    @action(detail=False, methods=['get'], url_path='export-xlsx')
    def export_xlsx(self, request):
        """Download the team skill matrix as a wide XLSX workbook.

        Same scoping and filters as ``export``, different shape: one row per
        person, one column per skill. Both stay available — the CSV is the long
        format some scripts already consume.
        """
        visible = matrix_user_ids(request.user)
        category_code = request.query_params.get('category')
        search = request.query_params.get('search')
        return export_matrix_xlsx(visible, category_code, search=search)


# ============================================================================
# HISTORY: audit log
# ============================================================================

class SkillRatingHistoryViewSet(PluginPermissionMixin, viewsets.ReadOnlyModelViewSet):
    """Audit history for skill rating changes (self/TL/HR scoped)."""
    queryset = SkillRatingHistory.objects.select_related('user', 'skill', 'changed_by').all()
    serializer_class = SkillRatingHistorySerializer
    plugin_name = 'skills'
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = super().get_queryset()
        visible = visible_user_ids(self.request.user)
        qs = qs.filter(user_id__in=visible)

        params = self.request.query_params
        user_id = params.get('user_id')
        skill_id = params.get('skill_id')
        if user_id:
            qs = qs.filter(user_id=user_id)
        if skill_id:
            qs = qs.filter(skill_id=skill_id)
        date_from = params.get('date_from')
        date_to = params.get('date_to')
        # Days are business days in Europe/Tirane (core.utils.timezone_local), not the
        # UTC date of the timestamp: an entry made after midnight Tirane is that day's.
        if date_from:
            try:
                start = datetime.date.fromisoformat(date_from)
                qs = qs.filter(changed_at__gte=datetime.datetime.combine(start, datetime.time.min, tzinfo=business_tz()))
            except (ValueError, TypeError):
                pass  # malformed date — silently ignore
        if date_to:
            try:
                end = datetime.date.fromisoformat(date_to) + datetime.timedelta(days=1)
                qs = qs.filter(changed_at__lt=datetime.datetime.combine(end, datetime.time.min, tzinfo=business_tz()))
            except (ValueError, TypeError):
                pass
        return qs


# ============================================================================
# LEVEL LABELS: singleton configuration for proficiency level display names
# ============================================================================

class _SummaryContentNegotiation(DefaultContentNegotiation):
    def select_renderer(self, request, renderers, format_suffix=None):
        # Let the summary action reject the format query parameter along with any other unknown key.
        return super().select_renderer(request, renderers, format_suffix or 'json')


class SkillProgressionViewSet(PluginPermissionMixin, viewsets.ViewSet):
    """Personal and team skill progression, scoped to the viewer.

    The leader must be a team leader. The viewer must be staff, the leader
    themself, or an HBPR assigned to that leader. Members are the leader's
    team intersected with the viewer's matrix visibility (no Managers).
    """
    plugin_name = 'skills'
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={200: dict})
    def list(self, request):
        leader_id = request.query_params.get('leader_id')
        try:
            leader_pk = int(leader_id)
        except (TypeError, ValueError):
            raise ValidationError({'leader_id': 'leader_id must be an integer.'})
        try:
            period_start = datetime.date.fromisoformat(request.query_params.get('period_start', ''))
            period_end = datetime.date.fromisoformat(request.query_params.get('period_end', ''))
        except ValueError:
            raise ValidationError({'period': 'period_start and period_end must be YYYY-MM-DD dates.'})
        if not (2000 <= period_start.year <= 2100 and 2000 <= period_end.year <= 2100):
            raise ValidationError({'period': 'Periods must fall between 2000 and 2100.'})
        if period_start > period_end:
            raise ValidationError({'period': 'period_start must be on or before period_end.'})

        viewer = request.user
        if not (viewer.is_staff or viewer.is_superuser or viewer.pk == leader_pk):
            scope = get_hbpr_scope(viewer) if is_hbpr(viewer) else None
            if scope is None or not scope.has_tl(leader_pk):
                raise PermissionDenied("You cannot view this team leader's skill progression.")
        leader = User.objects.select_related('profile').filter(pk=leader_pk).first()
        profile = getattr(leader, 'profile', None)
        if profile is None or not (has_role(leader, "italian_tl") or has_role(leader, "albanian_tl")):
            raise ValidationError({'leader_id': 'leader_id must belong to a team leader.'})

        team_ids = profile.get_team_member_ids()
        members = set(team_ids) & set(matrix_user_ids(viewer))
        try:
            payload = build_progression(sorted(members), period_start, period_end)
        except ValueError as exc:
            raise ValidationError({'period': str(exc)})
        people = {
            user_id: (username, f'{first} {last}'.strip() or username, code)
            for user_id, username, first, last, code in User.objects.filter(pk__in=members)
            .values_list('id', 'username', 'first_name', 'last_name', 'profile__code')
        }
        show_code = viewer.is_staff or viewer.is_superuser or viewer.pk == leader_pk
        for member in payload['members']:
            username, full_name, code = people.get(member['user_id'], ('', '', None))
            member['name'] = username
            member['username'] = username
            member['full_name'] = full_name
            member['code'] = code if show_code else None
        payload['leader_id'] = leader_pk
        return Response(payload)

    @extend_schema(responses={200: dict})
    @action(
        detail=False,
        methods=['get'],
        url_path='summary',
        content_negotiation_class=_SummaryContentNegotiation,
        renderer_classes=[JSONRenderer],
    )
    def summary(self, request, **kwargs):
        params = request.query_params
        unknown = set(params) - {'user_id', 'skill_id', 'months'}
        if unknown:
            raise ValidationError({'query': f"Unknown query parameters: {', '.join(sorted(unknown))}."})

        def positive_integer(field, raw):
            try:
                if raw and re.fullmatch(r'[0-9]+', raw):
                    value = int(raw)
                    if value > 0:
                        return value
            except ValueError:
                pass
            raise ValidationError({field: 'Must be a positive integer.'})

        skill_id = positive_integer('skill_id', params.get('skill_id'))
        months = positive_integer('months', params.get('months', '6'))
        if not 2 <= months <= MAX_MONTHS:
            raise ValidationError({'months': f"Must be between 2 and {MAX_MONTHS}."})
        target_user_id = positive_integer('user_id', params.get('user_id') or str(request.user.pk))

        if target_user_id not in visible_user_ids(request.user):
            raise NotFound("User not found.")
        target = User.objects.filter(pk=target_user_id, is_active=True).first()
        if target is None:
            raise NotFound("User not found.")
        skill = Skill.objects.select_related('category').filter(pk=skill_id).first()
        if skill is None:
            raise NotFound("Skill not found.")

        return Response({
            'user': {
                'id': target.pk,
                'username': target.username,
                'full_name': target.get_full_name() or target.username,
            },
            'skill': {
                'id': skill.pk,
                'name': skill.name,
                'category_name': skill.category.name,
                'is_active': skill.is_active,
            },
            **build_personal_skill_timeline(target_user_id, skill_id, months),
        })


class SkillReadinessViewSet(PluginPermissionMixin, viewsets.GenericViewSet):
    """Live readiness against published Standards, scoped to the viewer."""
    plugin_name = 'skills'
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = StandardResultsPagination

    @extend_schema(responses={200: dict})
    @action(detail=False, methods=['get'])
    def person(self, request):
        as_of = timezone.now()
        ids = _standards_query_ids(request, {'user_id', 'tech_id', 'page', 'page_size'})
        user_id = ids.get('user_id', request.user.pk)
        if user_id not in visible_user_ids(request.user):
            raise NotFound('User not found.')
        target = get_object_or_404(User, pk=user_id, is_active=True)
        assignments = UserTech.objects.filter(user_profile__user=target).select_related(
            'tech', 'level',
        ).order_by('tech__name', 'tech_id')
        if 'tech_id' in ids:
            assignments = assignments.filter(tech_id=ids['tech_id'])
        page = self.paginate_queryset(assignments)
        today, cards = person_readiness(target.pk, page, as_of)
        response = self.get_paginated_response(cards)
        response.data['as_of_date'] = today
        return response

    def _cohort(self, scope):
        """Active user IDs the viewer may aggregate for this scope."""
        viewer = self.request.user
        if scope == 'matrix':
            return set(matrix_user_ids(viewer))
        self.check_plugin_permission('tl_scorecard', 'view')
        if not Plugin.objects.filter(name='tl_scorecard', is_enabled=True).exists():
            raise PermissionDenied('The scorecard is not available.')
        profile = getattr(viewer, 'profile', None)
        if profile is None or not (has_role(viewer, 'italian_tl') or has_role(viewer, 'albanian_tl')):
            raise PermissionDenied('The scorecard cohort is for team leaders.')
        linked = profile.get_team_member_ids()
        linked -= albanian_tl_user_ids(among=linked) | italian_tl_user_ids(among=linked)
        return (linked & set(matrix_user_ids(viewer))) - {viewer.pk}

    def _scope(self, allowed):
        params = self.request.query_params
        if params.keys() - allowed - {'scope'}:
            raise ValidationError('Unknown query parameter.')
        if any(len(params.getlist(key)) != 1 for key in params):
            raise ValidationError('Provide each query parameter once.')
        scope = params.get('scope', 'matrix')
        if scope not in ('matrix', 'scorecard'):
            raise ValidationError({'scope': 'Use matrix or scorecard.'})
        numbers = {}
        for key in params.keys() - {'scope'}:
            raw = params.get(key)
            if not re.fullmatch(r'[0-9]{1,19}', raw):
                raise ValidationError({key: 'Provide one positive integer.'})
            numbers[key] = StandardsIdField().run_validation(int(raw))
        return scope, numbers

    @extend_schema(responses={200: dict})
    @action(detail=False, methods=['get'])
    def team(self, request):
        as_of = timezone.now()
        scope, ids = self._scope({'tech_id'})
        if 'tech_id' not in ids:
            raise ValidationError({'tech_id': 'This query parameter is required.'})
        cohort = self._cohort(scope)
        field = get_object_or_404(Tech, pk=ids['tech_id'])
        return Response({'scope': scope, **team_readiness(cohort, field, as_of)})

    @extend_schema(responses={200: dict})
    @action(detail=False, methods=['get'], url_path='team/fields')
    def fields(self, request):
        scope, _ = self._scope({'page', 'page_size'})
        page = self.paginate_queryset(team_fields(self._cohort(scope)))
        return self.get_paginated_response([
            {'id': row.pk, 'name': row.name, 'code': row.code, 'assigned_count': row.assigned_count}
            for row in page
        ])


class SkillLevelLabelsViewSet(PluginPermissionMixin, viewsets.ModelViewSet):
    """Singleton configuration. Only one row (pk=1)."""
    plugin_name = 'skills'
    queryset = SkillLevelLabels.objects.all()
    serializer_class = SkillLevelLabelsSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None
    permission_action_map = {
        'list': 'view', 'retrieve': 'view',
        'create': 'configure', 'update': 'configure', 'partial_update': 'configure',
        'destroy': 'configure',
    }

    def list(self, request, *args, **kwargs):
        """Return the singleton labels as an object, not a collection."""
        instance = SkillLevelLabels.get_singleton()
        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    def get_object(self):
        return SkillLevelLabels.get_singleton()

    def destroy(self, request, *args, **kwargs):
        return Response(
            {'detail': 'Skill level labels cannot be deleted.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )
