"""The analytics report PDF, registered as the ``analytics.report`` export kind.

Two ways in. A user ticket carries the filters the download chose and needs the same
``analytics:export`` grant as the Excel and CSV download. A system ticket, minted in
process for a scheduled report, carries only ``scheduled_report_id``: its filters come
from the stored ``filter_preset`` of an active report, never from the ticket.
"""

from types import SimpleNamespace

from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied

from apps.reports.export_registry import ExportKindSpec, register_export_kind

from .models import ScheduledReport
from .reports import AnalyticsReportGenerator
from .viewsets import AnalyticsMetricViewSet

TITLE = "Analytics Report"
PERIODS = ("week", "month", "year")
STATUSES = ("pending", "approved", "rejected", "cancelled")
CATEGORIES = ("leave", "overtime", "standby")
MONTHLY_TREND_AFTER_DAYS = 62


class _Params(serializers.Serializer):
    period = serializers.ChoiceField(choices=PERIODS, default="month")
    date_from = serializers.DateField(required=False, allow_null=True, default=None)
    date_to = serializers.DateField(required=False, allow_null=True, default=None)
    teams = serializers.ListField(child=serializers.CharField(max_length=255), default=list, max_length=200)
    users = serializers.ListField(child=serializers.IntegerField(min_value=1), default=list, max_length=1000)
    statuses = serializers.ListField(child=serializers.ChoiceField(choices=STATUSES), default=list, max_length=10)
    categories = serializers.ListField(child=serializers.ChoiceField(choices=CATEGORIES), default=list, max_length=10)

    def validate(self, attrs):
        start, end = attrs["date_from"], attrs["date_to"]
        if start and end:
            if end < start:
                raise serializers.ValidationError("date_to must not be before date_from.")
            if (end - start).days > AnalyticsMetricViewSet.MAX_EXPORT_RANGE_DAYS:
                raise serializers.ValidationError(
                    f"Date range must not exceed {AnalyticsMetricViewSet.MAX_EXPORT_RANGE_DAYS} days."
                )
        return attrs


def _validate(params):
    serializer = _Params(data=params)
    serializer.is_valid(raise_exception=True)
    data = dict(serializer.validated_data)
    for key in ("date_from", "date_to"):
        data[key] = data[key].isoformat() if data[key] else None
    return data


def _check_permission(user, params):
    """``AnalyticsMetricViewSet.download_report``: staff, or the plugin's export grant."""
    if user.is_superuser or user.is_staff:
        return True
    view = AnalyticsMetricViewSet()
    view.request = SimpleNamespace(user=user)
    if not view._has_plugin_permission(user, "analytics", "export"):
        raise PermissionDenied()
    return True


def _filters(user, params):
    """The filters a render uses: the preset of an active scheduled report, or the validated user params."""
    if user is not None:
        return params, None
    report = ScheduledReport.objects.filter(pk=params.get("scheduled_report_id"), is_active=True).first()
    if report is None:
        raise NotFound("Scheduled report not found.")
    preset = report.filter_preset or {}
    return {
        "period": preset.get("period", "month"), "date_from": preset.get("date_from"), "date_to": preset.get("date_to"),
        "teams": preset.get("teams", []), "users": preset.get("users", []),
        "statuses": preset.get("statuses", []), "categories": preset.get("categories", []),
    }, report.name


def _trend(rows, start, end):
    """Per-day rows for a short window, per-month totals for a long one (a year is 12 points, not 365)."""
    key = (lambda d: d.strftime("%d %b")) if (end - start).days <= MONTHLY_TREND_AFTER_DAYS else (lambda d: d.strftime("%Y-%m"))
    buckets = {}
    for row in rows:
        bucket = buckets.setdefault(key(row["Date"]), {"label": key(row["Date"]), "leave_days": 0.0, "ot_hours": 0.0, "standby_hours": 0.0})
        bucket["leave_days"] += float(row["Leave Days"])
        bucket["ot_hours"] += float(row["OT Hours"])
        bucket["standby_hours"] += float(row["Standby Hours"])
    return list(buckets.values())


def _build_payload(user, params):
    filters, report_name = _filters(user, params)
    generator = AnalyticsReportGenerator
    (start, end, leave, overtime, standby, include_leave, include_overtime, include_standby) = generator._build_filtered_data(
        filters["period"], filters["date_from"], filters["date_to"], filters["teams"], filters["users"],
        filters["statuses"], filters["categories"],
    )
    flags = (include_leave, include_overtime, include_standby)
    breakdown = sorted(
        generator._user_summary_rows(leave, overtime, standby, *flags, (start, end)),
        key=lambda row: (-row["OT Hours"], -row["Standby Hours"], -row["Leave Days"], row["User"]),
    )
    daily = generator._daily_summary_rows(start, end, leave, overtime, standby, *flags)
    return {
        "title": TITLE,
        "generated_at": timezone.now().isoformat(),
        "viewer": (user.get_full_name() or user.username) if user is not None else None,
        "generated_by": None if user is not None else f"Scheduled report: {report_name}",
        "period": f"{start.isoformat()} to {end.isoformat()}",
        "filters": {key: filters[key] for key in ("teams", "statuses", "categories")} | {"user_count": len(filters["users"])},
        "kpis": {
            "leave_days": round(sum(row["Leave Days"] for row in breakdown), 2),
            "ot_hours": round(sum(row["OT Hours"] for row in breakdown), 2),
            "standby_hours": round(sum(row["Standby Hours"] for row in breakdown), 2),
            "records": (leave.count() if include_leave else 0) + (overtime.count() if include_overtime else 0)
            + (standby.count() if include_standby else 0),
        },
        "trend": _trend(daily, start, end),
        "breakdown": [
            {"user": row["User"], "team": row["Team"], "ot_hours": row["OT Hours"], "standby_hours": row["Standby Hours"],
             "leave_days": row["Leave Days"], "leave_count": row["Leave Count"]}
            for row in breakdown
        ],
    }


def _filename(user, params):
    return f"analytics_report_{params['period']}_{timezone.now().strftime('%Y%m%d')}.pdf"


def register():
    register_export_kind(ExportKindSpec(
        kind="analytics.report", route="analytics-report", plugin="analytics",
        check_permission=_check_permission, validate_params=_validate,
        build_payload=_build_payload, filename=_filename,
        title=lambda params: TITLE, expected_marker=lambda params: TITLE, system_allowed=True,
    ))
