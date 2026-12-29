"""The doors to template meetings and their action items: their author's, nobody else's."""
from django.db.models import Q
from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from core.mixins.permissions import PluginPermissionMixin
from core.utils.timezone_local import business_today

from . import meeting_actions, meeting_live, meeting_release
from .meeting_access import confirmed_reader
from .meeting_minutes import live_facts, own_audience, shared_text, shared_view
from .meeting_types import SQUAD, definition_of
from .models import Meeting, MeetingActionItem
from .serializers_live import (
    ActionItemSerializer,
    CloseActionItemSerializer,
    ConfidentialSerializer,
    CreateActionItemSerializer,
    DiscardPreviewSerializer,
    ErrorSerializer,
    LiveMeetingSerializer,
    ReviewActionItemSerializer,
    RevisionSerializer,
    SharedMinutesSerializer,
    ShareMeetingSerializer,
    StaleActionItemSerializer,
    StaleConfidentialSerializer,
    StaleMeetingSerializer,
    StartMeetingSerializer,
    StartOptionsSerializer,
    UnfinishedCountsSerializer,
    UnfinishedQuerySerializer,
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
        'employee_id', 'for_squad', 'team_id', 'opened_in__occurred_on', 'escalate'))
    meetings = list(_own_meetings(user).select_related('one_on_one_detail', 'team_detail'))
    # Recorded in the old form, outside the squad tab: it counts as it always has.
    old_form = Meeting.objects.filter(organizer=user, template_version=0).exclude(meeting_type='team_meeting')
    rows = {}
    for meeting in meetings:
        listed = [
            item for item in items
            if meeting_actions.covers(meeting, *item[:3])
            and (item[3] is None or item[3] <= meeting.occurred_on)]
        rows[str(meeting.pk)] = {
            'signals': live_facts(meeting),
            'open_actions': len(listed),
            'escalations': sum(1 for item in listed if item[4]),
            'minutes_due_at': meeting.minutes_due_at,
            'first_shared_at': meeting.first_shared_at,
            'finalised_at': meeting.finalised_at,
        }
    return {
        'totals': {
            'meetings': old_form.count() + sum(
                1 for meeting in meetings if meeting.shared_at or meeting.finalised_at),
            'shared': sum(1 for meeting in meetings if meeting.shared_at or meeting.finalised_at),
            'open_actions': len(items),
            'escalations': sum(1 for item in items if item[4]),
        },
        'meetings': rows,
    }


def _locked_meeting(user, pk):
    """The caller's meeting, held until the transaction ends, in a year that is still open.

    The person first, here and in every other write of meetings or tasks: one write changes several
    meetings, and two of them at once would each miss what the other one added.
    """
    at = meeting_release.write_lock(user.pk)
    meeting = get_object_or_404(_own_meetings(user).select_for_update(), pk=pk)
    meeting_live.refuse_closed_year(meeting.occurred_on)
    meeting.written_at = at
    return meeting


class LiveMeetingViewSet(PluginPermissionMixin, viewsets.GenericViewSet):
    """Staff and superusers get no bypass: they read shared minutes through ``meetings/``."""
    plugin_name = 'tl_scorecard'
    serializer_class = LiveMeetingSerializer
    lookup_value_regex = r'\d+'

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        meeting_release.release_due([request.user.pk])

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
        meeting_release.refuse_locked(meeting, meeting.written_at)
        serializer = UpdateMeetingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        changes = dict(serializer.validated_data)
        if changes.pop('revision') != meeting.revision:
            return _stale(LiveMeetingSerializer(meeting).data)
        meeting_live.update(meeting, changes)
        meeting_release.refresh(meeting, meeting.written_at)
        return Response(LiveMeetingSerializer(meeting).data)

    @extend_schema(
        request=ReviewActionItemSerializer, responses={200: LiveMeetingSerializer, 409: StaleActionItemSerializer})
    @action(detail=True, methods=['patch'], url_path=r'reviews/(?P<item_id>[0-9]+)')
    @transaction.atomic
    def review(self, request, pk=None, item_id=None):
        """What this meeting found about a task carried into it."""
        meeting = self._locked()
        meeting_release.refuse_locked(meeting, meeting.written_at)
        row = get_object_or_404(meeting.action_reviews, item_key=item_id, item__isnull=False)
        # The meetings before the item, in one order, as in an item write: each of their reports changes.
        listed = MeetingActionItem.objects.get(pk=row.item_id)
        listing = list(Meeting.objects.select_for_update().filter(
            pk__in=meeting_release.listing_ids(listed)).order_by('pk'))
        item = get_object_or_404(
            MeetingActionItem.objects.select_for_update(), pk=row.item_id, leader=request.user)
        serializer = ReviewActionItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data['revision'] != item.revision:
            return _stale(ActionItemSerializer(item).data)
        meeting_actions.review(meeting, row, item, data['outcome'], data['reason'])
        for other in listing:
            meeting_release.refresh(other, meeting.written_at)
        return Response(LiveMeetingSerializer(meeting).data)

    @extend_schema(responses={204: None, 409: ErrorSerializer})
    @transaction.atomic
    def destroy(self, request, pk=None):
        # Not `_locked()`: a closed year is one of the three reasons, all answered alike.
        at = meeting_release.write_lock(request.user.pk)
        found = get_object_or_404(self.get_queryset(), pk=pk)
        # All of them, in the order of an item's DELETE: none can be shared while its items go.
        list(meeting_live.same_target(found).select_for_update().order_by('pk').values_list('pk'))
        meeting = get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
        error = meeting_live.discard_error(meeting)
        if error:
            return Response({'detail': error}, status=status.HTTP_409_CONFLICT)
        touched = [
            pk for item in MeetingActionItem.objects.filter(Q(opened_in=meeting) | Q(closed_in=meeting))
            for pk in meeting_release.listing_ids(item)]
        meeting_live.discard(meeting)
        for other in Meeting.objects.filter(pk__in=touched):
            meeting_release.refresh(other, at)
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
        """Give the employee, or the squad and the paired Project Manager, the minutes as saved.
        Any text sent is ignored."""
        meeting = self._locked()  # also keeps their pairing as it is until this is saved
        serializer = ShareMeetingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data['revision'] != meeting.revision:
            return _stale(LiveMeetingSerializer(meeting).data)
        # A report released by time reaches the Project Manager at its deadline, not with the squad.
        is_squad = (definition_of(meeting.meeting_type).held_with == SQUAD
                    and not meeting_release.enrolled(meeting))
        reader = confirmed_reader(meeting, serializer.validated_data.get('expected_reader_id')) if is_squad else None
        meeting_live.share(meeting, reader, meeting.written_at)
        return Response(LiveMeetingSerializer(meeting).data)

    @extend_schema(responses=SharedMinutesSerializer)
    @action(detail=True, methods=['get'])
    def minutes(self, request, pk=None):
        """What the employee or the squad reads, for a copy. Never the live text."""
        meeting = self.get_object()
        audience = own_audience(meeting)
        return Response({
            'summary': shared_text(meeting, meeting.shared_summary, audience),
            'minutes': shared_view(meeting, audience),
        })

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

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        meeting_release.release_due([request.user.pk])  # nothing due may change under a later write

    def get_queryset(self):
        return MeetingActionItem.objects.filter(leader=self.request.user).select_related('owner', 'opened_in')

    def _changes(self, serializer_class) -> dict:
        serializer = serializer_class(data=self.request.data)
        serializer.is_valid(raise_exception=True)
        return dict(serializer.validated_data)

    def _write(self, changes, save, meeting=None, at=None):
        """Lock the item, refuse a stale ``revision``, then ``save(item, changes)``."""
        at = at or meeting_release.write_lock(self.request.user.pk)
        # No join here: PostgreSQL cannot lock the empty side of one.
        items = MeetingActionItem.objects.filter(leader=self.request.user).select_for_update()
        found = get_object_or_404(MeetingActionItem.objects.filter(leader=self.request.user), pk=self.kwargs['pk'])
        # The meetings before the item, as in a delete: a release cannot run between the two.
        listing = list(Meeting.objects.select_for_update().filter(
            pk__in=meeting_release.listing_ids(found) + ([meeting.pk] if meeting else [])).order_by('pk'))
        item = get_object_or_404(items, pk=self.kwargs['pk'])
        if changes.pop('revision') != item.revision:
            return _stale(ActionItemSerializer(item).data)
        save(item, changes)
        for meeting in listing:
            meeting_release.refresh(meeting, at)
        return Response(ActionItemSerializer(item).data)

    @extend_schema(parameters=[UnfinishedQuerySerializer], responses=UnfinishedCountsSerializer)
    @action(detail=False, methods=['get'], pagination_class=None)
    def unfinished(self, request):
        """How many of the caller's items a new meeting would list."""
        query = UnfinishedQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        counts = meeting_actions.unfinished_counts(request.user, query.validated_data.get('on') or business_today())
        return Response(UnfinishedCountsSerializer(counts).data)

    @extend_schema(request=CreateActionItemSerializer, responses={201: ActionItemSerializer})
    @transaction.atomic
    def create(self, request):
        changes = self._changes(CreateActionItemSerializer)
        meeting = _locked_meeting(request.user, changes.pop('meeting'))
        meeting_release.refuse_locked(meeting, meeting.written_at)
        item = meeting_actions.create(meeting, changes)
        for listing in Meeting.objects.filter(pk__in=meeting_release.listing_ids(item)):
            meeting_release.refresh(listing, meeting.written_at)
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
        at = meeting_release.write_lock(request.user.pk)
        found = get_object_or_404(self.get_queryset().select_related('opened_in'), pk=pk)
        # The meetings before the item, as in a share: none can publish it while it is deleted.
        list(meeting_actions.meetings_listing(found).select_for_update().order_by('pk').values_list('pk'))
        items = MeetingActionItem.objects.filter(leader=request.user).select_for_update()
        item = get_object_or_404(items, pk=pk)
        error = meeting_actions.delete_error(item)
        if error:
            return Response({'detail': error}, status=status.HTTP_409_CONFLICT)
        listing = list(Meeting.objects.filter(pk__in=meeting_release.listing_ids(item)))
        item.delete()
        for meeting in listing:
            meeting_release.refresh(meeting, at)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        request=CloseActionItemSerializer, responses={200: ActionItemSerializer, 409: StaleActionItemSerializer})
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def close(self, request, pk=None):
        changes = self._changes(CloseActionItemSerializer)
        at = meeting_release.write_lock(request.user.pk)  # before the deadline is checked
        meeting = None
        if changes['meeting'] is not None:
            # Locked in _write together with the others, in one order.
            meeting = get_object_or_404(_own_meetings(request.user), pk=changes['meeting'])
            meeting_live.refuse_closed_year(meeting.occurred_on)
            meeting_release.refuse_locked(meeting, at)
        return self._write(changes, lambda item, _changes: meeting_actions.close(item, meeting), meeting, at)

    @extend_schema(
        request=RevisionSerializer, responses={200: ActionItemSerializer, 409: StaleActionItemSerializer})
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def reopen(self, request, pk=None):
        return self._write(self._changes(RevisionSerializer), lambda item, _changes: meeting_actions.reopen(item))
