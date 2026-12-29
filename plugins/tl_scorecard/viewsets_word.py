"""The Word download of shared minutes. Who may have it, and in which version, is the rule of
the PDF (``export_kinds``); only the author may add the private notes."""
import logging

from django.db import DatabaseError
from django.http import HttpResponse
from django.utils.http import content_disposition_header
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import permissions, serializers, viewsets
from rest_framework.exceptions import PermissionDenied

from apps.reports.models import log_audit_action
from core.maintenance.exceptions import MaintenanceModeActive
from core.maintenance.state import is_maintenance_active
from core.mixins.permissions import PluginEnabledMixin

from .export_kinds import _open_minutes
from .meeting_docx import build_docx
from .meeting_minutes import shared_view
from .meeting_types import definition_of
from .models import MeetingConfidential

logger = logging.getLogger(__name__)
DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'


class _Params(serializers.Serializer):
    private = serializers.BooleanField(default=False)


class MeetingWordViewSet(PluginEnabledMixin, viewsets.ViewSet):
    # No plugin grant of its own: employees and the PM hold none, as for the PDF.
    plugin_name = 'tl_scorecard'
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = 'export'

    @extend_schema(
        parameters=[OpenApiParameter('private', bool)], responses={(200, DOCX): OpenApiTypes.BINARY})
    def retrieve(self, request, pk=None):
        if is_maintenance_active():
            raise MaintenanceModeActive()
        params = _Params(data=request.query_params.dict())
        params.is_valid(raise_exception=True)
        private = params.validated_data['private']
        if not str(pk).isdecimal() or len(str(pk)) > 18:
            raise PermissionDenied()
        meeting, audience = _open_minutes(request.user, {'meeting': int(pk)})
        # Refused in the words of any refusal, so nobody learns there is something to ask for.
        if private and meeting.organizer_id != request.user.pk:
            raise PermissionDenied()
        private = private and definition_of(meeting.meeting_type).has_private_notes
        content = build_docx(
            meeting, shared_view(
                meeting, audience, reasons=audience == 'partner' and meeting.organizer_id != request.user.pk),
            private=private,
            confidential=MeetingConfidential.objects.filter(meeting=meeting).first() if private else None)
        try:
            # The same row with and without the private notes.
            log_audit_action(
                request.user, 'export_docx_downloaded', 'export_render', meeting.pk, 'tl_scorecard.meeting',
                extra_data={'kind': 'tl_scorecard.meeting'})
        except DatabaseError:
            logger.warning('Could not record the Word download of meeting %s', meeting.pk)
        response = HttpResponse(content, content_type=DOCX)
        suffix = '-PRIVATE' if private else ''
        response['Content-Disposition'] = content_disposition_header(
            True, f'meeting-minutes-{meeting.occurred_on}{suffix}.docx')
        response['Cache-Control'] = 'no-store'
        return response
