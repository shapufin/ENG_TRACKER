"""Overtime hours by time of day for a Project Manager. Never wages, rates or amounts."""
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import permissions, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from apps.users.pm_permissions import IsProjectManager
from apps.users.services.pm_scope import get_pm_scope
from apps.users.viewsets_pm_workspace import _month_bounds, _parse_iso_month
from core.mixins.permissions import PluginEnabledMixin
from core.utils.timezone_local import business_today

from .pm_bands import build_overtime_bands


class PmOvertimeBandsViewSet(PluginEnabledMixin, viewsets.ViewSet):
    """Uses ``PluginEnabledMixin`` alone: a PM holds no payroll plugin grant."""
    plugin_name = 'payroll'
    permission_classes = [permissions.IsAuthenticated, IsProjectManager]

    @extend_schema(
        parameters=[OpenApiParameter('month', OpenApiTypes.STR, required=False, description='YYYY-MM')],
        responses={200: OpenApiTypes.OBJECT},
    )
    @action(detail=False, methods=['get'], url_path=r'line-managers/(?P<lm_id>\d+)/overtime-bands')
    def overtime_bands(self, request, lm_id: str):
        scope = get_pm_scope(request.user)
        line_manager_id = int(lm_id)
        if line_manager_id not in scope.line_manager_ids:
            raise NotFound('Line Manager not found in your paired scope.')
        year, month = _parse_iso_month(request.query_params.get('month'), business_today())
        return Response({
            'line_manager_id': line_manager_id,
            'month': f'{year:04d}-{month:02d}',
            **build_overtime_bands(
                line_manager_id, scope.members_by_lm.get(line_manager_id, set()), *_month_bounds(year, month),
            ),
        })
