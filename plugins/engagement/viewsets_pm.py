"""Read-only decision deadlines for a Project Manager's paired Line Managers."""
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import permissions, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.users.pm_permissions import IsProjectManager
from apps.users.services.pm_scope import get_pm_scope
from core.mixins.permissions import PluginEnabledMixin

from .pm_sla import build_pm_sla


class PmSlaViewSet(PluginEnabledMixin, viewsets.ViewSet):
    """Uses ``PluginEnabledMixin`` alone: a PM holds no engagement plugin grant."""
    plugin_name = 'engagement'
    permission_classes = [permissions.IsAuthenticated, IsProjectManager]

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    @action(detail=False, methods=['get'], url_path='sla')
    def sla(self, request):
        return Response(build_pm_sla(request.user, get_pm_scope(request.user)))
