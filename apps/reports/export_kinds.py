"""The Hours Log and HR Report PDFs, registered as ``hours_log.report`` and ``hr.report``.

Neither kind has its own scope rules. ``hours_log.report`` drives the page's own list viewset
(permissions and ``get_queryset()``/``filter_queryset()``), so an employee reads own rows, a leader what
that page shows leaders, and staff/HR the company, exactly as the CSV export does. ``hr.report`` calls the
report views the HR page reads, so the PDF cannot disagree with the screen.
"""

from collections import Counter
from decimal import Decimal
from types import SimpleNamespace

from django.contrib.auth.models import User
from django.db.models import F
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.reports.export_registry import ExportKindSpec, register_export_kind
from core.mixins.permissions import has_hr_role, is_hbpr_only

ROW_CAP = 5000
LEAVE_LIST_CAP = 1000
TREND_MONTHS = 6
SOURCE_TITLES = {'overtime': 'Overtime Log', 'standby': 'Standby Log', 'leave': 'Leave Requests'}
STATUSES = ('pending', 'approved', 'rejected', 'cancelled')
HR_TITLE = 'HR Report'


def _id_list(value):
    """Ids from a list or a comma/space separated string; a malformed token is a 400, never a silent drop."""
    if value in (None, '', []):
        return []
    tokens = value if isinstance(value, list) else str(value).replace(',', ' ').split()
    try:
        return [int(token) for token in tokens]
    except (TypeError, ValueError):
        raise ValidationError('Expected a list of ids.') from None


class _IdListField(serializers.Field):
    def to_internal_value(self, data):
        return _id_list(data)

    def to_representation(self, value):
        return value


def _validated(serializer_class, params):
    serializer = serializer_class(data=params)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def _drive(view, request_user, query):
    """Bind ``view`` to a GET of ``query`` by ``request_user`` and run its permission checks."""
    request = APIRequestFactory().get('/', query)
    force_authenticate(request, user=request_user)
    view.args, view.kwargs, view.format_kwarg = (), {}, None
    view.request = view.initialize_request(request)
    view.check_permissions(view.request)
    return view


# --- Hours Log -------------------------------------------------------------------------------------------------


class _HoursParams(serializers.Serializer):
    source = serializers.ChoiceField(choices=tuple(SOURCE_TITLES))
    date_from = serializers.DateField()
    date_to = serializers.DateField()
    status = serializers.ChoiceField(choices=STATUSES, required=False)
    workspace_ids = _IdListField(required=False)
    user = serializers.IntegerField(required=False, min_value=1)

    def validate(self, attrs):
        if attrs['date_to'] < attrs['date_from']:
            raise serializers.ValidationError({'date_to': 'The end date is before the start date.'})
        return attrs


def _validate_hours(params):
    data = _validated(_HoursParams, params)
    result = {
        'source': data['source'],
        'date_from': data['date_from'].isoformat(),
        'date_to': data['date_to'].isoformat(),
    }
    if data.get('status'):
        result['status'] = data['status']
    if data.get('workspace_ids'):
        result['workspace_ids'] = data['workspace_ids']
    if data.get('user'):
        result['user'] = data['user']
    return result


def _hours_query(params):
    query = {'date_from': params['date_from'], 'date_to': params['date_to']}
    if 'status' in params:
        query['status'] = params['status']
    if 'workspace_ids' in params:
        query['workspace_ids'] = ','.join(str(i) for i in params['workspace_ids'])
    if 'user' in params:
        query['user'] = str(params['user'])
    return query


def _hours_queryset(user, params):
    """The rows the page's own list endpoint would export for ``user`` (a 403 for who may not see the page)."""
    source = params['source']
    query = _hours_query(params)
    if source == 'overtime':
        from apps.overtime.viewsets import OvertimeLogViewSet
        view = _drive_action(OvertimeLogViewSet(), user, 'export', query)
        return view.filter_queryset(view.get_queryset()).select_related('user', 'client').order_by(
            '-date', 'user_id', F('start_time').asc(nulls_first=True), 'id')
    if source == 'standby':
        from apps.standby.viewsets import StandbyLogViewSet
        from core.utils.shift_order import standby_order_by
        view = _drive_action(StandbyLogViewSet(), user, 'export', query)
        return view.filter_queryset(view.get_queryset()).select_related('user').order_by(
            '-date', 'user_id', *standby_order_by(), 'id')
    from apps.leave_management.viewsets import LeaveRequestViewSet
    view = _drive_action(LeaveRequestViewSet(), user, 'list', {k: v for k, v in query.items() if k not in ('user', 'workspace_ids')})
    queryset = view.get_queryset().filter(
        end_date__gte=params['date_from'], start_date__lte=params['date_to'],
    ).order_by('-start_date', 'user_id', 'id')
    if 'status' in params:
        queryset = queryset.filter(status=params['status'])
    if 'user' in params:
        queryset = queryset.filter(user_id=params['user'])
    return queryset


def _drive_action(view, user, action_name, query):
    view.action_map = {'get': action_name}
    return _drive(view, user, query)


def _check_hours(user, params):
    queryset = _hours_queryset(user, params)
    if queryset.count() > ROW_CAP:
        raise ValidationError('Narrow the date range: a PDF holds at most 5000 rows.')
    return True


def _number(value):
    """A whole number without a decimal point, a fraction kept (the CSV's hours format)."""
    value = Decimal(str(value or 0))
    return format(value.normalize(), 'f') if value != value.to_integral() else str(int(value))


def _overtime_table(queryset):
    from core.utils.hours import format_hours
    from core.utils.shift_order import OVERTIME_TYPE_LABEL, clock

    columns = ['User', 'Date', 'Day', 'Start Time', 'End Time', 'Total Hours', 'Type', 'Client',
               'Status', 'Evidence Type', 'Evidence', 'Reference Code', 'Description']
    rows, hours = [], []
    for ot in queryset.iterator(chunk_size=1000):
        if ot.evidence_type == 'ticket' and ot.ticket_references:
            refs = ', '.join(ot.ticket_references)
            evidence, reference = ot.evidence or refs, ot.reference_code or refs
        else:
            evidence, reference = ot.evidence or '', ot.reference_code or ''
        rows.append([
            ot.user.username if ot.user else '',
            ot.date.strftime('%d/%m/%Y') if ot.date else '',
            ot.date.strftime('%A') if ot.date else '',
            clock(ot.start_time), clock(ot.end_time), format_hours(ot.hours), OVERTIME_TYPE_LABEL,
            ot.client.name if ot.client else '', ot.status, ot.evidence_type or '', evidence, reference,
            ot.description or '',
        ])
        hours.append((ot.status, ot.hours or 0))
    return columns, rows, hours


def _standby_table(queryset):
    from core.utils.shift_order import STANDBY_TYPE_LABEL, clock

    columns = ['User', 'Date', 'Day', 'Start Time', 'End Time', 'Total Hours', 'Type', 'Status',
               'Description', 'Evidence']
    rows, hours = [], []
    for sb in queryset.iterator(chunk_size=1000):
        rows.append([
            (sb.user.get_full_name() or sb.user.username) if sb.user else '',
            sb.date.strftime('%d/%m/%Y') if sb.date else '',
            sb.date.strftime('%A') if sb.date else '',
            clock(sb.start_time), clock(sb.end_time), _number(sb.hours), STANDBY_TYPE_LABEL,
            sb.status, sb.description or '', sb.evidence or '',
        ])
        hours.append((sb.status, sb.hours or 0))
    return columns, rows, hours


def _leave_table(queryset, params, viewer):
    from datetime import date
    from types import SimpleNamespace

    from apps.leave_management.models import LeaveRequest, leave_days_in_window

    labels = {**dict(LeaveRequest._meta.get_field('request_type').flatchoices), 'leave': 'Leave'}  # 'leave' = masked
    window = (date.fromisoformat(params['date_from']), date.fromisoformat(params['date_to']))
    from apps.leave_management.services.pm_privacy import leave_visibility, mask_leave_type, redact_pm_leave_notes
    from core.utils.timezone_local import business_today

    columns = ['ID', 'User', 'Type', 'Start', 'End', 'Days in range', 'Status', 'Reason']
    rows, days = [], []
    visibility = leave_visibility(viewer)
    today = business_today()
    fields = ('id', 'user_id', 'user__username', 'user__first_name', 'user__last_name', 'request_type', 'is_half_day',
              'half_day_period', 'start_date', 'end_date', 'days_counted', 'status', 'reason')
    for row in queryset.values(*fields).iterator(chunk_size=1000):
        in_window = leave_days_in_window(row, *window)
        # The same masking the leave list applies, so a wider scope can never print a colleague's type or reason.
        if visibility is not None:
            visible, paired_only = visibility
            if row['user_id'] not in visible:
                mask_leave_type(row)
            elif row['user_id'] in paired_only:
                redact_pm_leave_notes(row, SimpleNamespace(**row), today)
        label = labels.get(row['request_type'], row['request_type'])
        if row['is_half_day']:
            label = f"{label} (half day, {row['half_day_period'] or 'morning'})"
        name = f"{row['user__first_name']} {row['user__last_name']}".strip() or row['user__username']
        rows.append([
            str(row['id']), name, label, row['start_date'].isoformat(), row['end_date'].isoformat(),
            _number(in_window), row['status'], row['reason'] or '',
        ])
        days.append((row['status'], in_window))
    return columns, rows, days


def _build_hours(user, params):
    source = params['source']
    queryset = _hours_queryset(user, params)
    if source == 'overtime':
        columns, rows, amounts = _overtime_table(queryset)
    elif source == 'standby':
        columns, rows, amounts = _standby_table(queryset)
    else:
        columns, rows, amounts = _leave_table(queryset, params, user)
    if len(rows) > ROW_CAP:
        raise ValidationError('Narrow the date range: a PDF holds at most 5000 rows.')
    by_status = Counter()
    for state, amount in amounts:
        by_status[state] += Decimal(str(amount))
    filters = []
    if params.get('status'):
        filters.append({'label': 'Status', 'value': params['status']})
    # Named only when the viewer's own rows show this person: an id alone must not reveal a name.
    if params.get('user') and queryset.filter(user_id=params['user']).exists():
        person = User.objects.get(pk=params['user'])
        filters.append({'label': 'Person', 'value': person.get_full_name() or person.username})
    # The leave list takes no workspace filter, so it must not claim one.
    if params.get('workspace_ids') and source != 'leave':
        filters.append({'label': 'Workspaces', 'value': ', '.join(str(i) for i in params['workspace_ids'])})
    total = sum(by_status.values(), Decimal(0))
    return {
        'title': SOURCE_TITLES[source],
        'source': source,
        'viewer': user.get_full_name() or user.username,
        'generated_at': timezone.now().isoformat(),
        'date_from': params['date_from'],
        'date_to': params['date_to'],
        'filters': filters,
        'unit': 'days' if source == 'leave' else 'hours',
        'columns': columns,
        'rows': rows,
        'totals': {
            'rows': len(rows),
            'total': _number(total),
            'approved': _number(by_status['approved']),
            'pending': _number(by_status['pending']),
        },
    }


# --- HR Report -------------------------------------------------------------------------------------------------


class _HrParams(serializers.Serializer):
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    italian_tl_ids = _IdListField(required=False)
    albanian_tl_ids = _IdListField(required=False)
    workspace_ids = _IdListField(required=False)
    team_ids = _IdListField(required=False)
    team_only = serializers.BooleanField(required=False)

    def validate(self, attrs):
        if attrs['end_date'] < attrs['start_date']:
            raise serializers.ValidationError({'end_date': 'The end date is before the start date.'})
        for key in ('italian_tl_ids', 'albanian_tl_ids'):
            if len(attrs.get(key, [])) > 1:
                raise serializers.ValidationError({key: 'The report filters on one leader at a time.'})
        return attrs


def _validate_hr(params):
    data = _validated(_HrParams, params)
    result = {'start_date': data['start_date'].isoformat(), 'end_date': data['end_date'].isoformat()}
    for key in ('italian_tl_ids', 'albanian_tl_ids', 'workspace_ids', 'team_ids'):
        if data.get(key):
            result[key] = data[key]
    if data.get('team_only'):
        result['team_only'] = True
    return result


def _check_hr(user, params):
    from apps.reports.viewsets import CanViewReports

    if is_hbpr_only(user):
        return False
    return CanViewReports().has_permission(SimpleNamespace(user=user), None)


def _trend_start(end_date):
    """First day of the month ``TREND_MONTHS - 1`` months before ``end_date``'s month (the page's trend window)."""
    from datetime import date

    index = end_date.year * 12 + (end_date.month - 1) - (TREND_MONTHS - 1)
    return date(index // 12, index % 12 + 1, 1)


def _view_data(view_class, user, query):
    """What ``view_class`` answers ``user`` for ``query``; its refusals stay refusals."""
    request = APIRequestFactory().get('/', query)
    force_authenticate(request, user=user)
    response = view_class.as_view(throttle_classes=[])(request)
    if response.status_code == 403:
        raise PermissionDenied()
    if response.status_code != 200:
        raise ValidationError(response.data)
    return response.data


def _build_hr(user, params):
    from datetime import date

    from apps.leave_management.models import leave_days_in_window
    from apps.reports.filters import UnifiedReportFilter
    from apps.reports.viewsets import DetailedReportView, InsightsView, SummaryReportView, TopTeamLeadersView

    query = {'start_date': params['start_date'], 'end_date': params['end_date']}
    if params.get('italian_tl_ids'):
        query['italian_tl_id'] = str(params['italian_tl_ids'][0])
    if params.get('albanian_tl_ids'):
        query['albanian_tl_id'] = str(params['albanian_tl_ids'][0])
    for key in ('team_ids', 'workspace_ids'):
        if params.get(key):
            query[key] = ','.join(str(i) for i in params[key])
    if params.get('team_only'):
        query['team_only'] = 'true'

    end = date.fromisoformat(params["end_date"])
    summary = _view_data(SummaryReportView, user, {**query, 'report_type': 'combined'})
    trend = _view_data(DetailedReportView, user, {
        **query, 'start_date': _trend_start(end).isoformat(), 'report_type': 'combined', 'group_by': 'month',
    })
    insights = _view_data(InsightsView, user, query)
    leaders = _view_data(TopTeamLeadersView, user, query)

    filterset = UnifiedReportFilter(query, user=user)
    querysets = filterset.get_filtered_querysets()
    leave_qs = querysets['leave'].order_by('start_date', 'user_id', 'id')
    leave_total = leave_qs.count()
    fields = ('id', 'user__username', 'user__first_name', 'user__last_name', 'request_type', 'start_date',
              'end_date', 'days_counted', 'status')
    window = filterset.leave_window()
    from apps.leave_management.models import LeaveRequest
    labels = dict(LeaveRequest._meta.get_field('request_type').flatchoices)
    leave_rows = [{
        'id': row['id'],
        'employee': f"{row['user__first_name']} {row['user__last_name']}".strip() or row['user__username'],
        'type': labels.get(row['request_type'], row['request_type']),
        'start_date': row['start_date'].isoformat(),
        'end_date': row['end_date'].isoformat(),
        'days': leave_days_in_window(row, *window),
        'status': row['status'],
    } for row in leave_qs.values(*fields)[:LEAVE_LIST_CAP]]

    return {
        'title': HR_TITLE,
        'viewer': user.get_full_name() or user.username,
        'generated_at': timezone.now().isoformat(),
        'start_date': params['start_date'],
        'end_date': params['end_date'],
        'filters': _hr_filter_labels(user, params, querysets.values()),
        'summary': summary,
        'trend': trend,
        'insights': insights,
        'top_leaders': leaders,
        'leave': {'rows': leave_rows, 'total': leave_total, 'truncated': leave_total > LEAVE_LIST_CAP},
    }


def _hr_filter_labels(user, params, querysets):
    """Names for the picked filters. A scoped viewer gets a name only when rows they can see match it."""
    from apps.reports.filters import apply_line_manager_filter
    from apps.users.models import Team, UserProfile

    org_wide = user.is_staff or user.is_superuser or (not params.get('team_only') and has_hr_role(user))

    def visible(key, narrow):
        ids = params.get(key, [])
        return ids if org_wide else [i for i in ids if any(narrow(qs, i).exists() for qs in querysets)]

    def names(ids):
        return ', '.join(
            (u.get_full_name() or u.username) for u in User.objects.filter(pk__in=ids).order_by('first_name', 'username'))

    filters = []
    managers = visible('italian_tl_ids', lambda qs, i: qs.filter(user__profile__italian_tl_id=i))
    if managers:
        filters.append({'label': 'Manager', 'value': names(managers)})
    line_managers = visible('albanian_tl_ids', lambda qs, i: apply_line_manager_filter(qs, [i]))
    if line_managers:
        filters.append({'label': 'Line Manager', 'value': names(line_managers)})
    team_ids = params.get('team_ids', [])
    if team_ids and not org_wide:
        # One query per source, however many ids were sent.
        seen = set()
        for qs in querysets:
            seen.update(UserProfile.objects.filter(user_id__in=qs.values('user_id'), teams__id__in=team_ids)
                        .values_list('teams__id', flat=True))
        team_ids = [i for i in team_ids if i in seen]
    if team_ids:
        teams = Team.objects.filter(pk__in=team_ids).order_by('name').values_list('name', flat=True)
        filters.append({'label': 'Team', 'value': ', '.join(teams)})
    if params.get('workspace_ids'):
        filters.append({'label': 'Workspaces', 'value': ', '.join(str(i) for i in params['workspace_ids'])})
    return filters


def register():
    register_export_kind(ExportKindSpec(
        kind='hours_log.report', route='hours-log', plugin=None,
        check_permission=_check_hours, validate_params=_validate_hours, build_payload=_build_hours,
        filename=lambda user, params: f"{params['source']}-log-{params['date_from']}-{params['date_to']}.pdf",
        title=lambda params: SOURCE_TITLES[params['source']],
        expected_marker=lambda params: SOURCE_TITLES[params['source']],
        landscape=True,
    ))
    register_export_kind(ExportKindSpec(
        kind='hr.report', route='hr-report', plugin=None,
        check_permission=_check_hr, validate_params=_validate_hr, build_payload=_build_hr,
        filename=lambda user, params: f"hr-report-{params['start_date']}-{params['end_date']}.pdf",
        title=lambda params: HR_TITLE, expected_marker=lambda params: HR_TITLE,
    ))
