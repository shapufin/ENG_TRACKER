"""The doors to template meetings and their action items: their author's, nobody else's."""
from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from core.mixins.permissions import PluginPermissionMixin

from . import meeting_actions, meeting_live
from .meeting_minutes import live_facts, own_audience, shared_view
from .meeting_types import definition_of
from .models import Meeting, MeetingActionItem
from .serializers_live import (
    ActionItemSerializer,
    CloseActionItemSerializer,
    ConfidentialSerializer,
    CreateActionItemSerializer,
    DiscardPreviewSerializer,
    ErrorSerializer,
    LiveMeetingSerializer,
    RevisionSerializer,
    SharedMinutesSerializer,
    ShareMeetingSerializer,
    StaleActionItemSerializer,
    StaleConfidentialSerializer,
    StaleMeetingSerializer,
    StartMeetingSerializer,
    StartOptionsSerializer,
    UpdateActionItemSerializer,
    UpdateConfidentialSerializer,
    UpdateMeetingSerializer,
)


def _stale(current):
    return Response(
        {'detail': 'This was changed somewhere else. Nothing was saved.', 'current': current},
        status=status.HTTP_409_CONFLICT)


def _own_meetings(user):
    return Meeting.objects.filter(template_version__gte=1, organizer=user)


def _overview(user) -> dict:
    """The author's meetings in figures. An action counts while it is still open."""
    items = list(MeetingActionItem.objects.filter(leader=user).exclude(status='closed').values_list(
        'employee_id', 'team_id', 'opened_in__occurred_on', 'escalate'))
    meetings = list(_own_meetings(user).select_related('one_on_one_detail', 'team_detail'))
    rows = {}
    for meeting in meetings:
        field = definition_of(meeting.meeting_type).item_field
        column = 0 if field == 'employee' else 1
        target = getattr(meeting, f'{definition_of(meeting.meeting_type).target_field}_id')
        listed = [
            item for item in items
            if target is not None and item[column] == target
            and (item[2] is None or item[2] <= meeting.occurred_on)]
        rows[str(meeting.pk)] = {
            'signals': live_facts(meeting),
            'open_actions': len(listed),
            'escalations': sum(1 for item in listed if item[3]),
            'minutes_due_at': meeting.minutes_due_at,
            'first_shared_at': meeting.first_shared_at,
        }
    return {
        'totals': {
            'meetings': len(meetings),
            'shared': sum(1 for meeting in meetings if meeting.shared_at),
            'open_actions': len(items),
            'escalations': sum(1 for item in items if item[3]),
        },
        'meetings': rows,
    }


def _locked_meeting(user, pk):
    """The caller's meeting, held until the transaction ends, in a year that is still open."""
    meeting = get_object_or_404(_own_meetings(user).select_for_update(), pk=pk)
    meeting_live.refuse_closed_year(meeting.occurred_on)
    return meeting


class LiveMeetingViewSet(PluginPermissionMixin, viewsets.GenericViewSet):
    """Staff and superusers get no bypass: they read shared minutes through ``meetings/``."""
    plugin_name = 'tl_scorecard'
    serializer_class = LiveMeetingSerializer
    lookup_value_regex = r'\d+'

    def get_queryset(self):
        return _own_meetings(self.request.user)

    def _locked(self):
        return _locked_meeting(self.request.user, self.kwargs['pk'])

    @extend_schema(responses=LiveMeetingSerializer)
    def retrieve(self, request, pk=None):
        return Response(LiveMeetingSerializer(self.get_object()).data)

    @extend_schema(request=StartMeetingSerializer, responses={200: LiveMeetingSerializer, 201: LiveMeetingSerializer})
    @action(detail=False, methods=['post'])
    def start(self, request):
        serializer = StartMeetingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        meeting, created = meeting_live.start(
            request.user, meeting_type=data['meeting_type'], employee=data['counterparty'], team=data['team'],
            started_at=data['started_at'], frequency=data['frequency'])
        return Response(
            LiveMeetingSerializer(meeting).data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    @action(detail=False, methods=['get'])
    def overview(self, request):
        return Response(_overview(request.user))

    @extend_schema(responses=StartOptionsSerializer)
    @action(detail=False, methods=['get'], url_path='start-options')
    def start_options(self, request):
        return Response(StartOptionsSerializer(meeting_live.start_options(request.user)).data)

    @extend_schema(
        request=UpdateMeetingSerializer, responses={200: LiveMeetingSerializer, 409: StaleMeetingSerializer})
    @transaction.atomic
    def partial_update(self, request, pk=None):
        """Save only the fields sent. A stale ``revision`` saves nothing."""
        meeting = self._locked()
        serializer = UpdateMeetingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        changes = dict(serializer.validated_data)
        if changes.pop('revision') != meeting.revision:
            return _stale(LiveMeetingSerializer(meeting).data)
        meeting_live.update(meeting, changes)
        return Response(LiveMeetingSerializer(meeting).data)

    @extend_schema(responses={204: None, 409: ErrorSerializer})
    @transaction.atomic
    def destroy(self, request, pk=None):
        # Not `_locked()`: a closed year is one of the three reasons, all answered alike.
        found = get_object_or_404(self.get_queryset(), pk=pk)
        # All of them, in the order of an item's DELETE: none can be shared while its items go.
        list(meeting_live.same_target(found).select_for_update().order_by('pk').values_list('pk'))
        meeting = get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
        error = meeting_live.discard_error(meeting)
        if error:
            return Response({'detail': error}, status=status.HTTP_409_CONFLICT)
        meeting_live.discard(meeting)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(responses=DiscardPreviewSerializer)
    @action(detail=True, methods=['get'], url_path='discard-preview')
    def discard_preview(self, request, pk=None):
        """What the confirmation of a discard must say. Changes nothing."""
        return Response(meeting_live.discard_preview(self.get_object()))

    @extend_schema(request=ShareMeetingSerializer, responses={200: LiveMeetingSerializer, 409: StaleMeetingSerializer})
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def share(self, request, pk=None):
        """Give the employee or the squad the minutes as saved. Any text sent is ignored."""
        meeting = self._locked()
        serializer = ShareMeetingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data['revision'] != meeting.revision:
            return _stale(LiveMeetingSerializer(meeting).data)
        meeting_live.share(meeting)
        return Response(LiveMeetingSerializer(meeting).data)

    @extend_schema(responses=SharedMinutesSerializer)
    @action(detail=True, methods=['get'])
    def minutes(self, request, pk=None):
        """What the employee or the squad reads, for a copy. Never the live text."""
        meeting = self.get_object()
        return Response({'summary': meeting.shared_summary, 'minutes': shared_view(meeting, own_audience(meeting))})

    @extend_schema(responses=ConfidentialSerializer)
    @action(detail=True, methods=['get'])
    def confidential(self, request, pk=None):
        """What only the author reads. Never logged, and never kept by a browser or proxy."""
        block = meeting_live.confidential_block(self.get_object())
        return self._no_store(Response(ConfidentialSerializer(block).data))

    @extend_schema(
        request=UpdateConfidentialSerializer,
        responses={200: ConfidentialSerializer, 409: StaleConfidentialSerializer})
    @confidential.mapping.patch
    @transaction.atomic
    def save_confidential(self, request, pk=None):
        block = meeting_live.confidential_block(self._locked())
        serializer = UpdateConfidentialSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        changes = dict(serializer.validated_data)
        if 'revision' not in changes:
            raise ValidationError({'revision': 'This field is required.'})
        if changes.pop('revision') != block.revision:
            return self._no_store(_stale(ConfidentialSerializer(block).data))
        meeting_live.update_confidential(block, changes)
        return self._no_store(Response(ConfidentialSerializer(block).data))

    @staticmethod
    def _no_store(response):
        response['Cache-Control'] = 'no-store'
        return response


class ActionItemViewSet(PluginPermissionMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    """Every item of the caller, also when its employee or squad is gone, so it can be closed."""
    plugin_name = 'tl_scorecard'
    serializer_class = ActionItemSerializer
    lookup_value_regex = r'\d+'

    def get_queryset(self):
        return MeetingActionItem.objects.filter(leader=self.request.user).select_related('owner', 'opened_in')

    def _changes(self, serializer_class) -> dict:
        serializer = serializer_class(data=self.request.data)
        serializer.is_valid(raise_exception=True)
        return dict(serializer.validated_data)

    def _write(self, changes, save):
        """Lock the item, refuse a stale ``revision``, then ``save(item, changes)``."""
        # No join here: PostgreSQL cannot lock the empty side of one.
        items = MeetingActionItem.objects.filter(leader=self.request.user).select_for_update()
        item = get_object_or_404(items, pk=self.kwargs['pk'])
        if changes.pop('revision') != item.revision:
            return _stale(ActionItemSerializer(item).data)
        save(item, changes)
        return Response(ActionItemSerializer(item).data)

    @extend_schema(request=CreateActionItemSerializer, responses={201: ActionItemSerializer})
    @transaction.atomic
    def create(self, request):
        changes = self._changes(CreateActionItemSerializer)
        meeting = _locked_meeting(request.user, changes.pop('meeting'))
        item = meeting_actions.create(meeting, changes)
        return Response(ActionItemSerializer(item).data, status=status.HTTP_201_CREATED)

    @extend_schema(
        request=UpdateActionItemSerializer, responses={200: ActionItemSerializer, 409: StaleActionItemSerializer})
    @transaction.atomic
    def partial_update(self, request, pk=None):
        return self._write(self._changes(UpdateActionItemSerializer), meeting_actions.update)

    @extend_schema(responses={204: None, 409: ErrorSerializer})
    @transaction.atomic
    def destroy(self, request, pk=None):
        """Remove a typing mistake. An item somebody else may have read is closed instead."""
        found = get_object_or_404(self.get_queryset().select_related('opened_in'), pk=pk)
        # The meetings before the item, as in a share: none can publish it while it is deleted.
        list(meeting_actions.meetings_listing(found).select_for_update().order_by('pk').values_list('pk'))
        items = MeetingActionItem.objects.filter(leader=request.user).select_for_update()
        item = get_object_or_404(items, pk=pk)
        error = meeting_actions.delete_error(item)
        if error:
            return Response({'detail': error}, status=status.HTTP_409_CONFLICT)
        item.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        request=CloseActionItemSerializer, responses={200: ActionItemSerializer, 409: StaleActionItemSerializer})
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def close(self, request, pk=None):
        changes = self._changes(CloseActionItemSerializer)
        # The meeting before the item, as in a discard: two requests cannot block each other.
        meeting = None if changes['meeting'] is None else _locked_meeting(request.user, changes['meeting'])
        return self._write(changes, lambda item, _changes: meeting_actions.close(item, meeting))

    @extend_schema(
        request=RevisionSerializer, responses={200: ActionItemSerializer, 409: StaleActionItemSerializer})
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def reopen(self, request, pk=None):
        return self._write(self._changes(RevisionSerializer), lambda item, _changes: meeting_actions.reopen(item))
