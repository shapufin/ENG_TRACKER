"""Filter utilities for reports module."""

from django.db.models import Q
from django_filters import rest_framework as filters
from apps.overtime.models import OvertimeLog
from apps.standby.models import StandbyLog
from apps.leave_management.models import LeaveRequest
from apps.dashboard.models.calendar import CalendarWorkspace
from core.mixins.permissions import has_hr_role, has_team_leader_role
from apps.users.services.workforce import workforce_filter

REPORT_TYPE_CHOICES = (
    ('overtime', 'overtime'),
    ('standby', 'standby'),
    ('leave', 'leave'),
    ('combined', 'combined'),
)


def apply_visibility_constraints(queryset, user, team_only=False):
    """Scope a queryset by the caller's role-based visibility.

    Staff/superuser/HR: all records.
    Team leaders: own + team member records (via get_team_member_ids).
    Everyone else: own records only.
    ``team_only`` ignores the HR grant (Team Overview export); it can only narrow.

    This is the single source of truth for report/export row-level scoping.
    Both UnifiedReportFilter and the standalone export views (ExportOTStandbyView,
    ExportLeaveView) must use this to prevent data leakage to non-admin callers.
    """
    if not user or not user.is_authenticated:
        return queryset.none()

    profile = getattr(user, 'profile', None)
    if user.is_staff or user.is_superuser or (not team_only and has_hr_role(user)):
        return queryset

    if has_team_leader_role(user):
        if queryset.model._meta.model_name in ('overtimelog', 'standbylog'):
            # Owner rule (item 82): one leader owns each overtime/standby row, so a leader's
            # export matches their queue and no row is in two exports. Own rows stay too.
            from apps.users.services.leader_ownership import owned_by_leader_q
            return queryset.filter(Q(user_id=user.id) | owned_by_leader_q(user.id))
        visible_ids = profile.get_team_member_ids() if profile else set()
        visible_ids.add(user.id)
    else:
        visible_ids = {user.id}
    return queryset.filter(user_id__in=visible_ids)


def parse_int_list(value):
    if not value:
        return []
    result = []
    # Support both comma and colon separators for backwards compatibility
    for token in value.replace(',', ' ').replace(':', ' ').split():
        token = token.strip()
        if not token:
            continue
        try:
            result.append(int(token))
        except ValueError:
            continue
    return result


def workspace_user_ids_for_ids(workspace_ids):
    """Resolve user IDs belonging to the given CalendarWorkspace IDs.

    Shared by UnifiedReportFilter and the standalone export views so
    team-backed workspaces include their team members (not only allowed_users).
    """
    if not workspace_ids:
        return set()
    user_ids = set()
    for workspace in CalendarWorkspace.objects.filter(id__in=workspace_ids):
        user_ids.update(workspace.get_users_for_workspace().values_list('id', flat=True))
    return user_ids


def apply_team_filter(queryset, raw_team_ids):
    """Limit a user-owned queryset to members of the given teams (no-op when empty).

    Shared by the report filter and the export views so the HR Team filter means
    the same thing on screen and in the downloaded file.
    """
    team_ids = parse_int_list(raw_team_ids)
    if not team_ids:
        return queryset
    return queryset.filter(user__profile__teams__id__in=team_ids).distinct()


def apply_line_manager_filter(queryset, leader_ids):
    """Rows of the picked Line Managers' people, plus the Line Managers' own rows.

    A Line Manager never has a Line Manager of their own, so a link-only filter would hide their records.
    """
    return queryset.filter(Q(user__profile__albanian_tl_id__in=leader_ids) | Q(user_id__in=leader_ids))


class UnifiedReportFilter(filters.FilterSet):
    """Single entry point for validating and applying report query filters.

    NOTE: This filter is instantiated directly (not via DRF filter backend),
    so it uses self.data (raw params) instead of self.cleaned_data.
    Form-level validation is not applied — validation happens in viewsets.
    Meta.fields = [] because filters are cross-model (overtime, standby, leave),
    not bound to a single model's fields.
    """

    start_date = filters.DateFilter(required=False)
    end_date = filters.DateFilter(required=False)
    report_type = filters.ChoiceFilter(choices=REPORT_TYPE_CHOICES, required=False)
    italian_tl_id = filters.NumberFilter(required=False)
    albanian_tl_id = filters.NumberFilter(required=False)
    workspace_ids = filters.CharFilter(required=False)
    team_ids = filters.CharFilter(required=False)

    class Meta:
        model = OvertimeLog
        fields = []

    def __init__(self, data=None, queryset=None, *, user=None, request=None, **kwargs):
        self.user = user
        super().__init__(data=data, queryset=queryset or OvertimeLog.objects.none(), request=request, **kwargs)

    # Public API -----------------------------------------------------------------
    def get_filtered_querysets(self):
        # Org reports are about the workforce: soft-deleted rows, deactivated accounts and
        # staff/superusers are not part of it (the rule the data check and wages use).
        base = {'is_deleted': False, **workforce_filter('user__')}
        overtime_qs = OvertimeLog.objects.filter(**base)
        standby_qs = StandbyLog.objects.filter(**base)
        leave_qs = LeaveRequest.objects.filter(**base)

        overtime_qs = self._apply_temporal_filters(overtime_qs, 'date')
        standby_qs = self._apply_temporal_filters(standby_qs, 'date')
        leave_qs = self._apply_leave_temporal_filters(leave_qs)

        italian_tl_id = self.data.get('italian_tl_id')
        if italian_tl_id:
            overtime_qs = overtime_qs.filter(user__profile__italian_tl_id=italian_tl_id)
            standby_qs = standby_qs.filter(user__profile__italian_tl_id=italian_tl_id)
            leave_qs = leave_qs.filter(user__profile__italian_tl_id=italian_tl_id)

        albanian_tl_id = self.data.get('albanian_tl_id')
        if albanian_tl_id:
            overtime_qs = apply_line_manager_filter(overtime_qs, [albanian_tl_id])
            standby_qs = apply_line_manager_filter(standby_qs, [albanian_tl_id])
            leave_qs = apply_line_manager_filter(leave_qs, [albanian_tl_id])

        team_raw = self.data.get('team_ids')
        overtime_qs = apply_team_filter(overtime_qs, team_raw)
        standby_qs = apply_team_filter(standby_qs, team_raw)
        leave_qs = apply_team_filter(leave_qs, team_raw)

        overtime_qs = self._apply_visibility_constraints(overtime_qs)
        standby_qs = self._apply_visibility_constraints(standby_qs)
        leave_qs = self._apply_visibility_constraints(leave_qs)

        workspace_user_ids = self._get_workspace_user_ids()
        if workspace_user_ids is not None:
            overtime_qs = self._apply_workspace_scope(overtime_qs, workspace_user_ids)
            standby_qs = self._apply_workspace_scope(standby_qs, workspace_user_ids)
            leave_qs = self._apply_workspace_scope(leave_qs, workspace_user_ids)

        return {
            'overtime': overtime_qs,
            'standby': standby_qs,
            'leave': leave_qs,
        }

    def get_report_type(self):
        return self.data.get('report_type') or 'combined'

    # Internal helpers -----------------------------------------------------------
    def _apply_temporal_filters(self, queryset, field_name):
        start = self.data.get('start_date')
        end = self.data.get('end_date')
        if start:
            queryset = queryset.filter(**{f'{field_name}__gte': start})
        if end:
            queryset = queryset.filter(**{f'{field_name}__lte': end})
        return queryset

    def _apply_leave_temporal_filters(self, queryset):
        start = self.data.get('start_date')
        end = self.data.get('end_date')
        # Overlap, not containment: a request crossing the window edge is part of the window.
        if start:
            queryset = queryset.filter(end_date__gte=start)
        if end:
            queryset = queryset.filter(start_date__lte=end)
        return queryset

    def leave_window(self):
        """``(start, end)`` dates of the report window, for ``leave_days_in_window``."""
        from django.utils.dateparse import parse_date

        def as_date(value):
            return parse_date(value) if isinstance(value, str) else value

        return as_date(self.data.get('start_date')), as_date(self.data.get('end_date'))

    def _apply_visibility_constraints(self, queryset):
        return apply_visibility_constraints(queryset, self.user, self.data.get('team_only') == 'true')

    def _apply_workspace_scope(self, queryset, workspace_user_ids):
        if not workspace_user_ids:
            return queryset.none()
        return queryset.filter(user_id__in=workspace_user_ids)

    def _parse_int_list(self, value):
        return parse_int_list(value)

    def _get_workspace_user_ids(self):
        raw = self.data.get('workspace_ids')
        if raw is None:
            return None
        ids = self._parse_int_list(raw)
        return workspace_user_ids_for_ids(ids)
