"""A Line Manager's own recurring squad and Manager meetings."""
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from apps.users.models import Team
from core.mixins.permissions import PluginPermissionMixin

from . import meeting_plans
from .models import MeetingPlan


class MeetingPlanInputSerializer(serializers.Serializer):
    meeting_type = serializers.ChoiceField(choices=MeetingPlan.MEETING_TYPE_CHOICES)
    team = serializers.PrimaryKeyRelatedField(queryset=Team.objects.all(), allow_null=True, default=None)
    counterparty = serializers.PrimaryKeyRelatedField(queryset=User.objects.all(), allow_null=True, default=None)
    cadence = serializers.CharField()
    cadence_day_of_week = serializers.IntegerField(allow_null=True, default=None)
    cadence_nth_week = serializers.IntegerField(allow_null=True, default=None)
    effective_from = serializers.DateField(allow_null=True, default=None)


def expected_due_on(data):
    """The optional ``due_on`` of a skip: the date the caller saw."""
    value = data.get('due_on')
    if value is None:
        return None
    try:
        return serializers.DateField().run_validation(value)
    except ValidationError as exc:
        raise ValidationError({'due_on': exc.detail}) from exc


class MeetingPlanViewSet(PluginPermissionMixin, viewsets.ViewSet):
    """Everyone sees and changes only their own plans, administrators included."""
    plugin_name = 'tl_scorecard'

    def _own(self, pk):
        plan = MeetingPlan.objects.filter(leader=self.request.user, pk=pk).first() if str(pk).isdigit() else None
        if plan is None:
            raise NotFound('Meeting plan not found.')
        return plan

    def _payload(self, plan_id):
        return next(row for row in meeting_plans.plan_payloads(self.request.user) if row['id'] == plan_id)

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def list(self, request):
        return Response(meeting_plans.plan_payloads(request.user))

    @extend_schema(request=MeetingPlanInputSerializer, responses={200: OpenApiTypes.OBJECT})
    def create(self, request):
        """Create the plan for a squad or a Manager, or replace its schedule."""
        serializer = MeetingPlanInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            plan = meeting_plans.set_plan(
                request.user, meeting_type=data['meeting_type'], team=data['team'], counterparty=data['counterparty'],
                cadence=data['cadence'], day_of_week=data['cadence_day_of_week'], nth_week=data['cadence_nth_week'],
                effective_from=data['effective_from'],
            )
        except DjangoValidationError as exc:
            raise ValidationError(exc.message_dict) from exc
        return Response(self._payload(plan.id))

    @extend_schema(responses={204: None})
    @transaction.atomic
    def destroy(self, request, pk=None):
        """Remove the schedule; logged meetings and skips stay."""
        plan = self._own(pk)
        plan.delete()
        if plan.meeting_type == 'team_meeting':
            meeting_plans.keep_closing_schedule(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(request=OpenApiTypes.OBJECT, responses={200: OpenApiTypes.OBJECT})
    @action(detail=True, methods=['post'])
    def skip(self, request, pk=None):
        """Skip the slot now due; with ``all_due`` every slot up to today, for the same reason.

        ``due_on`` is the date the caller saw: 409 when another slot is due by now."""
        plan = self._own(pk)
        expected = expected_due_on(request.data)
        skip = meeting_plans.skip_all_due if request.data.get('all_due') is True else meeting_plans.skip_slot
        try:
            skip(plan, reason=request.data.get('reason'), expected=expected)
        except meeting_plans.StaleSlot as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_409_CONFLICT)
        except DjangoValidationError as exc:
            raise ValidationError(exc.message_dict) from exc
        return Response(self._payload(plan.id))
