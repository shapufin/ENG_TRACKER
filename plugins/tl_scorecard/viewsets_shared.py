"""The 1-on-1s a Line Manager shared with their HBPR: read-only, minutes only.

The one door through which an HBPR reads a 1-on-1 (owner ruling Q1, 2026-12-24). The rule
lives in ``meeting_access.py``. The fields are a fixed whitelist, so private notes, the note
for the Project Manager and the onboarding flag can never reach the HBPR by accident.
"""
from rest_framework import serializers, viewsets
from rest_framework.exceptions import PermissionDenied

from apps.users.services.hbpr_scope import is_hbpr
from core.mixins.permissions import PluginPermissionMixin

from .meeting_access import hbpr_shared_one_on_ones
from .meeting_minutes import shared_view
from .models import Meeting
from .names import display_name


class SharedOneOnOneSerializer(serializers.ModelSerializer):
    line_manager_name = serializers.SerializerMethodField()
    employee_name = serializers.SerializerMethodField()
    summary = serializers.SerializerMethodField(help_text='The minutes as text.')
    minutes = serializers.SerializerMethodField(help_text='The same in parts; null for an old row.')

    class Meta:
        model = Meeting
        fields = ['id', 'occurred_on', 'line_manager_name', 'employee_name', 'summary', 'minutes']

    def get_minutes(self, obj) -> dict | None:
        return shared_view(obj, 'partner')

    def get_summary(self, obj) -> str:
        # The same choice in SQL: `_meeting_minutes` in viewsets_pm.py.
        return obj.partner_summary or obj.shared_summary

    def get_line_manager_name(self, obj) -> str:
        return display_name(obj.organizer)

    def get_employee_name(self, obj) -> str:
        return display_name(obj.counterparty)


class SharedOneOnOneViewSet(PluginPermissionMixin, viewsets.ReadOnlyModelViewSet):
    plugin_name = 'tl_scorecard'
    serializer_class = SharedOneOnOneSerializer

    def _resolve_permission_action(self, request):
        # Nothing here writes, so a POST is answered 405 and not as a missing 'manage' right.
        return 'view'

    def check_permissions(self, request):
        super().check_permissions(request)
        # Staff included: they read meetings through ``MeetingViewSet``.
        if not is_hbpr(request.user):
            raise PermissionDenied('Only HR business partners can open this view.')

    def get_queryset(self):
        return (
            hbpr_shared_one_on_ones(self.request.user)
            .select_related('organizer', 'counterparty')
            .order_by('-occurred_on', '-id')
        )
