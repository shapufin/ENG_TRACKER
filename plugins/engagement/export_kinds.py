from datetime import date
from types import SimpleNamespace

from django.utils import timezone
from rest_framework import serializers

from apps.reports.export_registry import ExportKindSpec, register_export_kind

from .viewsets import TLEngagementMetricsViewSet, engagement_report_filename


class _ReportParams(serializers.Serializer):
    month = serializers.DateField()
    scope = serializers.ChoiceField(choices=('month', 'year'), default='month')

    def validate_month(self, month):
        if not 2 <= month.year <= 9998:
            raise serializers.ValidationError('Month is outside the supported reporting range.')
        return month


class _VisualParams(serializers.Serializer):
    month = serializers.DateField(required=False, allow_null=True, default=None)


def _validate(serializer_class, params):
    serializer = serializer_class(data=params)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    if data['month'] is not None:
        data['month'] = data['month'].replace(day=1).isoformat()
    return data


def _check_permission(user, params):
    view = TLEngagementMetricsViewSet()
    view.request = SimpleNamespace(user=user)
    view.check_plugin_permission(view.plugin_name, 'view')
    return True


def _metadata(user, rows, period):
    viewer = user.get_full_name() or user.username
    leaders = {row['leader']: row['leader_name'] for row in rows}
    if len(leaders) == 1:
        subject = next(iter(leaders.values())) or (viewer if user.pk in leaders else 'Team leader in scope')
    else:
        subject = 'All team leaders in scope' if user.is_staff or user.is_superuser else viewer
    return {'viewer': viewer, 'subject': subject, 'period': period, 'generated_at': timezone.now().isoformat()}


def _report_payload(user, params):
    request = SimpleNamespace(user=user)
    view = TLEngagementMetricsViewSet()
    month, scope = date.fromisoformat(params['month']), params['scope']
    rows, trend_rows, period = view._report_data(request, month, scope)
    breakdown = view._breakdown_payload(rows)
    return {
        **_metadata(user, breakdown, period),
        'scope': scope,
        'year': month.year,
        'summary': view._summary_payload(rows, False, month),
        'trend': view._trend_payload(trend_rows),
        'team_breakdown': breakdown,
    }


def _visual_payload(user, params):
    view = TLEngagementMetricsViewSet()
    month = date.fromisoformat(params['month']) if params['month'] else None
    data = view._dashboard_data(SimpleNamespace(user=user), month, 6)
    period = data['summary']['month']
    label = date.fromisoformat(period).strftime('%B %Y') if period else 'Latest available month'
    return {**_metadata(user, data['team_breakdown'], label), **data, 'scope': 'month'}


def register():
    report_title = 'TL Engagement Report'
    visual_title = 'TL Engagement Visual Report'
    register_export_kind(ExportKindSpec(
        kind='engagement.report', route='engagement-report', plugin='engagement',
        check_permission=_check_permission, validate_params=lambda params: _validate(_ReportParams, params),
        build_payload=_report_payload,
        filename=lambda user, params: engagement_report_filename(
            user, date.fromisoformat(params['month']), params['scope'], 'pdf',
        ),
        title=lambda params: report_title, expected_marker=lambda params: report_title,
    ))
    register_export_kind(ExportKindSpec(
        kind='engagement.visual', route='engagement-visual', plugin='engagement',
        check_permission=_check_permission, validate_params=lambda params: _validate(_VisualParams, params),
        build_payload=_visual_payload,
        filename=lambda user, params: f'engagement_visual_{params["month"] or "latest"}.pdf',
        title=lambda params: visual_title, expected_marker=lambda params: visual_title,
    ))
