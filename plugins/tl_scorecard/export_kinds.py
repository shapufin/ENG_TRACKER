from datetime import date
from types import SimpleNamespace

from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.reports.export_registry import ExportKindSpec, register_export_kind
from apps.users.services.pm_scope import is_pm
from core.mixins.permissions import is_hbpr_only
from core.utils.timezone_local import business_today

from . import meeting_release
from .meeting_access import minutes_audience
from .meeting_minutes import shared_view
from .models import Meeting
from .names import display_name
from .report_kpis import kpi_rows, reviews_target
from .viewsets.evidence import HbprGovernanceEvidenceViewSet
from .viewsets.scorecard import TLScorecardViewSet, scorecard_report_filename


class _LeaderParams(serializers.Serializer):
    leader_id = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=2**63 - 1)


class _ReportParams(_LeaderParams):
    month = serializers.DateField(required=False, allow_null=True)
    scope = serializers.ChoiceField(choices=('month', 'year'), default='month')


class _VisualParams(_LeaderParams):
    year = serializers.IntegerField(required=False, min_value=2000, max_value=2100)


class _EvidenceParams(serializers.Serializer):
    assignment = serializers.IntegerField(min_value=1, max_value=2**63 - 1)
    year = serializers.IntegerField(min_value=1, max_value=9999)


class _MinutesParams(serializers.Serializer):
    meeting = serializers.IntegerField(min_value=1, max_value=2**63 - 1)


def _validate(serializer_class, params):
    serializer = serializer_class(data=params)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    if serializer_class is _ReportParams:
        month = data.get('month') or business_today()
        if not 2 <= month.year <= 9998:
            raise ValidationError({'month': 'Month is outside the supported reporting range.'})
        data['month'] = month.replace(day=1).isoformat()
    elif serializer_class is _VisualParams:
        today = business_today()
        data.setdefault('year', today.year)
        data['month'] = today.replace(day=1).isoformat()
    return data


def _view(view_class, user, params):
    view = view_class()
    view.request = SimpleNamespace(user=user, query_params=params)
    return view


def _leader(view):
    leader = view._resolve_leader(view.request)
    if not hasattr(leader, 'profile'):
        raise ValidationError('This user has no profile to resolve a team from.')
    return leader


def _check_report(user, params):
    view = _view(TLScorecardViewSet, user, params)
    view.check_plugin_permission(view.plugin_name, 'view')
    _leader(view)
    return True


def _check_visual(user, params):
    if is_hbpr_only(user):
        raise PermissionDenied('You cannot view the scorecard visualization.')
    return _check_report(user, params)


def _check_evidence(user, params):
    view = _view(HbprGovernanceEvidenceViewSet, user, params)
    view.check_plugin_permission(view.plugin_name, 'view')
    view._pack_assignment(user, params['assignment'])
    return True


def _minutes(user, params):
    """The meeting and the version ``user`` reads on their own page; both None without access."""
    meeting = Meeting.objects.filter(pk=params['meeting']).first()
    if meeting and meeting_release.locked(meeting) and not meeting.release_processed_at:
        meeting_release.release(meeting.pk)  # the first reader after the deadline releases it
        meeting.refresh_from_db()
    audience = meeting and minutes_audience(user, meeting)
    if not audience:
        return None, None
    # The pages of the author and the HBPR also ask for the plugin right; My Records and the PM's do not.
    if meeting.organizer_id == user.pk or (audience == 'partner' and not is_pm(user)):
        view = _view(TLScorecardViewSet, user, params)
        view.check_plugin_permission(view.plugin_name, 'view')
    return meeting, audience


def _check_minutes(user, params):
    return _minutes(user, params)[0] is not None


def _metadata(user, subject, period):
    return {
        'subject': subject, 'period': period, 'generated_at': timezone.now().isoformat(),
        'viewer': display_name(user),
    }


def _report_payload(user, params):
    view = _view(TLScorecardViewSet, user, params)
    leader = _leader(view)
    data = view._report_data(view.request, leader, date.fromisoformat(params['month']), params['scope'])
    include_restricted = data.pop('include_restricted')
    data['kpis'] = kpi_rows(
        data['scorecard'], include_restricted=include_restricted, extra_rows=data.pop('engagement_rows'),
    )
    if not include_restricted:
        for point in [data['scorecard'], *data['trend']]:
            point.pop('leave', None)
            point.pop('overtime', None)
    return {
        **_metadata(user, display_name(leader), data.pop('period_label')),
        **data,
        'review_targets': _review_targets(data['trend']),
    }


def _review_targets(points):
    return [reviews_target(point['month'], point.get('targets')) for point in points]


def _visual_payload(user, params):
    view = _view(TLScorecardViewSet, user, params)
    leader = _leader(view)
    month = date.fromisoformat(params['month'])
    points = view._trend_data(view.request, leader, 6, month)
    period = ' – '.join(date.fromisoformat(point['month']).strftime('%b %Y') for point in (points[0], points[-1]))
    return {
        **_metadata(user, display_name(leader), period),
        'scorecard': points[-1], 'trend': points,
        'review_targets': _review_targets(points),
        'epr': view._epr_progress_data(leader, params['year']),
    }


def _evidence_payload(user, params):
    view = _view(HbprGovernanceEvidenceViewSet, user, params)
    assignment = view._pack_assignment(user, params['assignment'])
    pack = view._pack_data(assignment, params['year'])
    return {**_metadata(user, pack['assignment']['albanian_tl_name'], str(pack['year'])), 'pack': pack}


def _open_minutes(user, params):
    """``_minutes`` after the check; access may have ended in between."""
    meeting, audience = _minutes(user, params)
    if meeting is None:
        raise PermissionDenied()
    return meeting, audience


def _minutes_payload(user, params):
    meeting, audience = _open_minutes(user, params)
    # As on the PM's page: why a task was not done is for them, not for the squad or the employee.
    minutes = shared_view(meeting, audience, reasons=audience == 'partner' and meeting.organizer_id != user.pk)
    names = minutes['header']
    unnamed = 'Squad meeting' if meeting.meeting_type == 'team_meeting' else ''
    subject = names.get('employee') or names.get('team') or unnamed
    return {**_metadata(user, subject, minutes['date']), 'minutes': minutes}


def _minutes_filename(user, params):
    return f'meeting-minutes-{_open_minutes(user, params)[0].occurred_on}.pdf'


def _report_filename(user, params):
    leader = _leader(_view(TLScorecardViewSet, user, params))
    return scorecard_report_filename(leader, date.fromisoformat(params['month']), params['scope'], 'pdf')


def register():
    for name, route, title, serializer, check, build, filename in (
        ('report', 'tl-scorecard-report', 'TL Scorecard Report', _ReportParams,
         _check_report, _report_payload, _report_filename),
        ('visual', 'tl-scorecard-visual', 'TL Scorecard Visual Report', _VisualParams,
         _check_visual, _visual_payload, lambda user, params: 'tl-scorecard-visual.pdf'),
        ('evidence', 'tl-scorecard-evidence', 'Year-end Evidence Pack', _EvidenceParams,
         _check_evidence, _evidence_payload,
         lambda user, params: f'tl-scorecard-evidence-{params["assignment"]}-{params["year"]}.pdf'),
        ('meeting', 'meeting-minutes', 'Meeting Minutes', _MinutesParams,
         _check_minutes, _minutes_payload, _minutes_filename),
    ):
        register_export_kind(ExportKindSpec(
            kind=f'tl_scorecard.{name}', route=route, plugin='tl_scorecard',
            check_permission=check, validate_params=lambda params, cls=serializer: _validate(cls, params),
            build_payload=build, filename=filename, title=lambda params, value=title: value,
            expected_marker=lambda params, value=title: value,
        ))
