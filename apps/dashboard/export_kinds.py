"""The Admin Dashboard's PDF, registered as the ``admin_dashboard`` export kind.

The payload is the three admin aggregates the dashboard widgets read, built for the live
viewer: staff and superusers only, exactly like ``admin_overview``/``admin_trends``/``admin_people``.
"""

from types import SimpleNamespace

from django.utils import timezone
from rest_framework import serializers
from rest_framework.permissions import IsAdminUser

from apps.reports.export_registry import ExportKindSpec, register_export_kind
from core.utils.timezone_local import business_today

from .admin_overview import build_admin_overview
from .admin_people import build_admin_people
from .admin_trends import MAX_MONTHS, MIN_MONTHS, MONTHS, build_admin_trends

TITLE = "Admin Dashboard"


class _Params(serializers.Serializer):
    months = serializers.IntegerField(required=False, default=MONTHS, min_value=MIN_MONTHS, max_value=MAX_MONTHS)


def _validate(params):
    serializer = _Params(data=params)
    serializer.is_valid(raise_exception=True)
    return dict(serializer.validated_data)


def _check_permission(user, params):
    return IsAdminUser().has_permission(SimpleNamespace(user=user), None)


def _build_payload(user, params):
    return {
        "title": TITLE,
        "viewer": user.get_full_name() or user.username,
        "generated_at": timezone.now().isoformat(),
        "overview": build_admin_overview(user),
        "trends": build_admin_trends(user, months=params["months"]),
        "people": build_admin_people(user),
    }


def register():
    register_export_kind(ExportKindSpec(
        kind="admin_dashboard", route="admin-dashboard", plugin=None,
        check_permission=_check_permission, validate_params=_validate,
        build_payload=_build_payload,
        filename=lambda user, params: f"admin-dashboard-{business_today().isoformat()}.pdf",
        title=lambda params: TITLE, expected_marker=lambda params: TITLE,
    ))
