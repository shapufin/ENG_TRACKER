"""Interactive exports and the single-use data endpoint for the renderer."""

import logging
from time import monotonic
from urllib.parse import urlencode

from django.conf import settings
from django.db import DatabaseError
from django.http import Http404, HttpResponse
from django.utils.http import content_disposition_header
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.reports.export_registry import get_export_kind
from apps.reports.models import log_audit_action
from core.maintenance.exceptions import MaintenanceModeActive
from core.maintenance.state import is_maintenance_active
from core.mixins.permissions import PluginEnabledMixin
from core.utils.export_token import (
    ExportTokenError, consume_export_ticket, delete_ticket_safe, mint_user_ticket,
)
from core.utils.pdf_render import (
    RendererBusy, RendererTimeout, RendererUnavailable, RenderFailed,
    render_url_to_pdf, render_url_to_png,
)

logger = logging.getLogger(__name__)

_RENDER_ERRORS = {
    RendererUnavailable: (503, 'pdf_renderer_unavailable', 'The export renderer is unavailable.', '30'),
    RendererBusy: (503, 'pdf_renderer_busy', 'The export renderer is busy.', '10'),
    RendererTimeout: (504, 'pdf_render_timeout', 'The export render timed out.', None),
    RenderFailed: (502, 'pdf_render_failed', 'The export could not be rendered.', None),
}


def _check_plugin_enabled(spec):
    if spec.plugin and PluginEnabledMixin._plugin_is_disabled(spec.plugin):
        raise Http404('Export kind not found.')


def _check_permission(spec, user, params):
    if not user.is_active or spec.check_permission(user, params) is not True:
        raise PermissionDenied()


def _audit(action, ticket, **extra):
    try:
        log_audit_action(
            ticket.user, action, 'export_render', ticket.pk, ticket.kind,
            extra_data={'kind': ticket.kind, **extra},
        )
    except DatabaseError:
        logger.warning('Could not record %s for export ticket %s', action, ticket.pk)


class _ExportView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = 'export'

    def post(self, request):
        if is_maintenance_active():
            raise MaintenanceModeActive()
        if not isinstance(request.data, dict):
            raise ValidationError('Expected an object with a kind and params.')
        kind = request.data.get('kind')
        params = request.data.get('params', {})
        return self.render_kind(request.user, kind, params)

    def render_kind(self, user, kind, params):
        if not isinstance(kind, str) or not (spec := get_export_kind(kind)):
            raise Http404('Export kind not found.')
        _check_plugin_enabled(spec)
        if not isinstance(params, dict):
            raise ValidationError({'params': 'Expected an object.'})
        params = spec.validate_params(params)
        _check_permission(spec, user, params)
        filename = spec.filename(user, params).removesuffix('.pdf').removesuffix('.png')

        ticket, token = mint_user_ticket(user, spec.kind, params)
        started = monotonic()
        outcome = 'failed'
        size_bytes = 0
        try:
            _audit(f'export_{self.extension}_minted', ticket)
            origin = settings.PDF_RENDER_ORIGIN.rstrip('/')
            url = f'{origin}/export/{spec.route}?{urlencode({"token": token})}'
            data = self.render(url, spec, params)
            response = HttpResponse(data, content_type=self.content_type)
            response['Content-Disposition'] = content_disposition_header(True, f'{filename}.{self.extension}')
            size_bytes = len(data)
            outcome = 'success'
            return response
        except (RendererUnavailable, RendererBusy, RendererTimeout, RenderFailed) as exc:
            status, outcome, detail, retry_after = _RENDER_ERRORS[type(exc)]
            headers = {'Retry-After': retry_after} if retry_after else None
            return Response({'detail': detail, 'code': outcome}, status=status, headers=headers)
        finally:
            delete_ticket_safe(ticket.pk)
            _audit(
                f'export_{self.extension}_rendered', ticket, outcome=outcome,
                size_bytes=size_bytes, duration_ms=round((monotonic() - started) * 1000),
            )


class ExportPdfView(_ExportView):
    extension = 'pdf'
    content_type = 'application/pdf'

    def render(self, url, spec, params):
        return render_url_to_pdf(
            url, title=spec.title(params), expected_marker=spec.expected_marker(params),
            landscape=spec.landscape,
        )


class ExportPngView(_ExportView):
    extension = 'png'
    content_type = 'image/png'

    def render(self, url, spec, params):
        return render_url_to_png(url, width=spec.png_width)


def render_pdf_export(user, kind, params):
    """Render a registered kind from an existing authenticated download action."""
    if is_maintenance_active():
        raise MaintenanceModeActive()
    return ExportPdfView().render_kind(user, kind, params)


class ExportDataView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    renderer_classes = [JSONRenderer]
    # Every Chromium request presents a capability from the same renderer IP.
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'export_render'

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        response['Referrer-Policy'] = 'no-referrer'
        return response

    def get(self, request):
        if is_maintenance_active():
            raise MaintenanceModeActive()
        try:
            ticket = consume_export_ticket(request.query_params.get('token'))
        except ExportTokenError:
            raise PermissionDenied('Invalid export ticket.') from None

        outcome = 'failed'
        try:
            spec = get_export_kind(ticket.kind)
            if spec is None:
                raise PermissionDenied('Invalid export ticket.')
            _check_plugin_enabled(spec)
            if ticket.system:
                if not spec.system_allowed:
                    raise PermissionDenied('Invalid export ticket.')
            else:
                _check_permission(spec, ticket.user, ticket.params)
            payload = spec.build_payload(ticket.user, ticket.params)
            outcome = 'success'
            return Response(payload)
        finally:
            _audit('export_data_consumed', ticket, outcome=outcome)
