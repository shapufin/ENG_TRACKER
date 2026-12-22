"""Read-only 30-day ticket totals for a Project Manager's paired teams."""
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import permissions, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.users.pm_permissions import IsProjectManager
from apps.users.services.pm_scope import get_pm_scope
from core.mixins.permissions import PluginEnabledMixin

from .pm_tickets import build_pm_tickets


class PmTicketsViewSet(PluginEnabledMixin, viewsets.ViewSet):
    """Uses ``PluginEnabledMixin`` alone: the pairing is the only authority."""
    plugin_name = 'ticket_kpi'
    permission_classes = [permissions.IsAuthenticated, IsProjectManager]

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    @action(detail=False, methods=['get'], url_path='tickets')
    def tickets(self, request):
        return Response(build_pm_tickets(get_pm_scope(request.user)))
