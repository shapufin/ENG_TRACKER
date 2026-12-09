"""The Performance year pack's PDF, registered as the ``ticket_kpi.year_pack`` export kind.

Who may print whose pack is the year-pack endpoint's rule (item 96), applied again when the
renderer fetches the data: the kind never widens what ``TicketKPIReportViewSet`` allows.
"""

from types import SimpleNamespace

from django.utils.text import slugify
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied

from apps.dashboard.year_pack import parse_year_pack_params
from apps.reports.export_registry import ExportKindSpec, register_export_kind
from core.mixins.permissions import is_hr_only
from core.utils.timezone_local import business_today

from .viewsets import TicketKPIReportViewSet, _check_cross_user_access
from .year_pack import subject_year_pack_payload

TITLE = "Personal year summary"


class _Params(serializers.Serializer):
    year = serializers.IntegerField(required=False, allow_null=True)
    user_id = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=2**63 - 1)


def _validate(params):
    serializer = _Params(data=params)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    year, _ = parse_year_pack_params({"year": data.get("year"), "file": "pdf"}, business_today())
    return {"year": year, "user_id": data.get("user_id")}


def _subject(user, params):
    """The account whose pack this is, with the endpoint's refusal for every miss."""
    if is_hr_only(user):
        raise PermissionDenied("This area is not available for your role.")
    view = TicketKPIReportViewSet()
    view.request = SimpleNamespace(user=user)
    view.check_plugin_permission(view.plugin_name, "view")
    user_id = params.get("user_id")
    if not user_id:
        return user
    subject, denied = _check_cross_user_access(view.request, user_id)
    if denied:
        raise PermissionDenied("You can export your own year pack or one of your team members.")
    return subject


def _check_permission(user, params):
    _subject(user, params)
    return True


def _build_payload(user, params):
    return subject_year_pack_payload(user, _subject(user, params), params["year"], business_today())


def _filename(user, params):
    subject = _subject(user, params)
    person = slugify(subject.get_full_name()) or slugify(subject.username) or str(subject.id)
    return f"year-pack-{person}-{params['year']}.pdf"


def register():
    register_export_kind(ExportKindSpec(
        kind="ticket_kpi.year_pack", route="performance-year", plugin="ticket_kpi",
        check_permission=_check_permission, validate_params=_validate,
        build_payload=_build_payload, filename=_filename,
        title=lambda params: f"{TITLE} {params['year']}", expected_marker=lambda params: TITLE,
    ))
