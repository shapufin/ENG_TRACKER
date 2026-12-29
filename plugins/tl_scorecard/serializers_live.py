"""Shapes of the live meeting door. Only its author ever gets these answers."""
from datetime import date

from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.users.models import Team

from .meeting_actions import items_for
from .meeting_minutes import build_minutes, shared_view, without_retired
from .meeting_template import texts_of
from .meeting_types import MEETING_TYPES, definition_of
from .models import (
    FREQUENCY_CHOICES,
    Meeting,
    MeetingActionItem,
    MeetingAttendee,
    MeetingConfidential,
    OneOnOneDetail,
    TeamMeetingDetail,
    MeetingActionReview,
)
from .names import display_name

User = get_user_model()


class StartMeetingSerializer(serializers.Serializer):
    meeting_type = serializers.ChoiceField(choices=list(MEETING_TYPES))
    counterparty = serializers.PrimaryKeyRelatedField(queryset=User.objects.all(), allow_null=True, default=None)
    team = serializers.PrimaryKeyRelatedField(queryset=Team.objects.all(), allow_null=True, default=None)
    started_at = serializers.DateTimeField(allow_null=True, default=None)
    frequency = serializers.ChoiceField(choices=FREQUENCY_CHOICES, allow_blank=True, default='')


class StartOptionsSerializer(serializers.Serializer):
    has_squad_members = serializers.BooleanField(help_text='Whether a squad meeting can be started.')
    final_months = serializers.ListField(
        child=serializers.DateField(), help_text='First days; a meeting entered there can never be deleted.')


class UnfinishedQuerySerializer(serializers.Serializer):
    on = serializers.DateField(required=False, help_text='Date of the meeting; today when left out.')


class UnfinishedCountsSerializer(serializers.Serializer):
    people = serializers.DictField(child=serializers.IntegerField(), help_text='Per employee id; nobody with none.')
    squad = serializers.IntegerField()


class OneOnOneDetailSerializer(serializers.ModelSerializer):
    class Meta:
        model = OneOnOneDetail
        # `call_count` stays stored but is retired (owner ruling 2026-12-27).
        fields = ['allocation_status', 'pulse_workload', 'pulse_autonomy', 'pulse_motivation', 'standby_load']


class TeamMeetingDetailSerializer(serializers.ModelSerializer):
    class Meta:
        model = TeamMeetingDetail
        fields = ['topic_type', 'topic_title', 'team_pulse', 'next_topic_type', 'next_presenter', 'next_topic']


# What the page may save, by type of meeting.
DETAIL_SERIALIZERS = {'one_on_one': OneOnOneDetailSerializer, 'team_meeting': TeamMeetingDetailSerializer}


class LiveAttendeeSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()

    class Meta:
        model = MeetingAttendee
        fields = ['user', 'name', 'role', 'attended', 'absence_reason']

    def get_name(self, obj) -> str:
        return display_name(obj.user)


class ReviewActionItemSerializer(serializers.Serializer):
    revision = serializers.IntegerField(min_value=0, help_text='Of the task, as for its other writes.')
    outcome = serializers.ChoiceField(choices=['done', 'still_open', 'dropped'])
    reason = serializers.CharField(max_length=500, allow_blank=True, required=False, default='')

    def validate(self, attrs):
        if attrs['outcome'] in MeetingActionReview.NEEDS_REASON and not attrs['reason']:
            raise serializers.ValidationError({'reason': 'Say why this task is not done.'})
        return attrs


class ActionItemSerializer(serializers.ModelSerializer):
    owner_name = serializers.SerializerMethodField()
    opened_on = serializers.SerializerMethodField()

    class Meta:
        model = MeetingActionItem
        fields = [
            'id', 'revision', 'employee', 'team', 'opened_in', 'opened_on', 'closed_in', 'closed_on', 'owner', 'owner_name',
            'text', 'due_date', 'status', 'escalate',
        ]
        read_only_fields = fields

    def get_opened_on(self, obj) -> date | None:
        return obj.opened_in.occurred_on if obj.opened_in else None

    def get_owner_name(self, obj) -> str | None:
        return display_name(obj.owner)


class LiveMeetingSerializer(serializers.ModelSerializer):
    """The live text. Never add the confidential block or a hint that it exists."""
    details = serializers.SerializerMethodField()
    attendees = serializers.SerializerMethodField()
    guests = serializers.SerializerMethodField()
    action_items = serializers.SerializerMethodField()
    edited_since_share = serializers.SerializerMethodField()
    template = serializers.SerializerMethodField()
    read_only = serializers.SerializerMethodField()
    can_share = serializers.SerializerMethodField()
    released = serializers.SerializerMethodField()

    class Meta:
        model = Meeting
        fields = [
            'id', 'meeting_type', 'template_version', 'revision', 'counterparty', 'team', 'occurred_on',
            'started_at', 'minutes_due_at', 'release_due_at', 'finalised_at', 'first_shared_at', 'shared_at',
            'edited_since_share',
            'frequency', 'header', 'template', 'sections', 'details', 'attendees', 'guests', 'action_items', 'pm_note',
            'onboarding_discussed', 'read_only',
            'can_share', 'released',
        ]
        read_only_fields = fields

    def get_template(self, obj) -> dict:
        return texts_of(obj)

    def get_details(self, obj) -> dict:
        relation = definition_of(obj.meeting_type).detail_relation
        return DETAIL_SERIALIZERS[obj.meeting_type](getattr(obj, relation)).data

    def get_attendees(self, obj) -> list:
        return LiveAttendeeSerializer(obj.attendees.select_related('user').order_by('id'), many=True).data

    def get_read_only(self, obj) -> str | None:
        """Why nothing here can be changed any more, or None."""
        from .meeting_live import closed_year_error
        from .meeting_release import LOCKED, locked

        return closed_year_error(obj.occurred_on) or (LOCKED if locked(obj) else None)

    def get_can_share(self, obj) -> bool:
        """A locked report can still be shared with the squad, once it was released."""
        from .meeting_live import closed_year_error
        from .meeting_release import locked

        return not closed_year_error(obj.occurred_on) and (not locked(obj) or obj.finalised_at is not None)

    def get_released(self, obj) -> dict | None:
        """The report as it was released: the page shows its tasks as they stand today."""
        return shared_view(obj, 'partner', reasons=True) if obj.release_due_at and obj.finalised_at else None

    def get_guests(self, obj) -> list:
        """The HBPR and Project Manager who may be added to a squad meeting."""
        from .meeting_live import guests  # that module needs these serializers

        return guests(obj)

    def get_action_items(self, obj) -> list:
        items = ActionItemSerializer(items_for(obj), many=True).data
        reviews = {row.item_key: row for row in obj.action_reviews.all()}
        history = {}
        for row in MeetingActionReview.objects.filter(
                item_key__in=reviews, meeting__organizer=obj.organizer_id,
                meeting__occurred_on__lt=obj.occurred_on).exclude(outcome='pending').select_related(
                    'meeting').order_by('meeting__occurred_on', 'meeting_id'):
            history.setdefault(row.item_key, []).append(
                {'date': row.meeting.occurred_on.isoformat(), 'outcome': row.outcome, 'reason': row.reason})
        for item in items:
            row = reviews.get(item['id'])
            if row:
                item['review'] = {'outcome': row.outcome, 'reason': row.reason}
                item['history'] = history.get(item['id'], [])
        return items

    def get_edited_since_share(self, obj) -> bool:
        """Whether the readers have an older text than the author. False before the first share."""
        if not obj.published_minutes:
            return False
        published = without_retired(obj.published_minutes)
        # After the release the squad can only be given the released copy, whatever the tasks do since.
        live = without_retired(obj.release_minutes if obj.finalised_at else build_minutes(obj))
        if 'frequency' not in published:  # not kept by an older copy
            del live['frequency']
        return {**live, 'revision': None} != {**published, 'revision': None}


class KnownFieldsSerializer(serializers.Serializer):
    """Refuses a field it does not know: typed text must never be dropped in silence."""

    def to_internal_value(self, data):
        if isinstance(data, dict):
            unknown = sorted(str(key) for key in set(data) - set(self.fields))
            if unknown:
                raise serializers.ValidationError({key: 'This field cannot be saved here.' for key in unknown})
        return super().to_internal_value(data)


class AttendanceInputSerializer(serializers.Serializer):
    # A `role` may be sent back with the row; the server decides it.
    user = serializers.IntegerField()
    attended = serializers.BooleanField(allow_null=True, required=False)
    absence_reason = serializers.ChoiceField(
        choices=MeetingAttendee.ABSENCE_REASON_CHOICES, allow_blank=True, required=False)


class UpdateMeetingSerializer(KnownFieldsSerializer):
    """``revision`` plus only what changed. Sections and details are checked per meeting type."""
    revision = serializers.IntegerField(min_value=0)
    sections = serializers.JSONField(required=False)
    details = serializers.DictField(required=False)
    frequency = serializers.ChoiceField(choices=FREQUENCY_CHOICES, allow_blank=True, required=False)
    attendance = AttendanceInputSerializer(many=True, required=False)
    pm_note = serializers.CharField(allow_blank=True, required=False)
    onboarding_discussed = serializers.BooleanField(required=False)

    def validate_attendance(self, rows):
        if len({row['user'] for row in rows}) != len(rows):
            raise serializers.ValidationError('Send each person once.')
        return rows


class ConfidentialSerializer(serializers.ModelSerializer):
    """For the author only. Kept apart from every other serializer on purpose (owner ruling Q2)."""

    class Meta:
        model = MeetingConfidential
        fields = [
            'attrition_risk', 'key_signals', 'escalation_needed', 'escalation_topic', 'escalation_date', 'revision']
        read_only_fields = ['revision']


class UpdateConfidentialSerializer(KnownFieldsSerializer, ConfidentialSerializer):
    revision = serializers.IntegerField(min_value=0)

    class Meta(ConfidentialSerializer.Meta):
        read_only_fields = []


class StaleMeetingSerializer(serializers.Serializer):
    """The 409 answer: nothing was saved, ``current`` is the row as it is now."""
    detail = serializers.CharField()
    current = LiveMeetingSerializer()


class StaleConfidentialSerializer(serializers.Serializer):
    detail = serializers.CharField()
    current = ConfidentialSerializer()


class _ActionItemFields(KnownFieldsSerializer):
    text = serializers.CharField(max_length=500)
    owner = serializers.IntegerField(allow_null=True, required=False)
    due_date = serializers.DateField(allow_null=True, required=False)
    # `closed` is not here: only `close/` knows in which meeting.
    status = serializers.ChoiceField(choices=['open', 'ongoing'], required=False)
    escalate = serializers.BooleanField(required=False)


class CreateActionItemSerializer(_ActionItemFields):
    meeting = serializers.IntegerField()


class UpdateActionItemSerializer(_ActionItemFields):
    text = serializers.CharField(max_length=500, required=False)
    revision = serializers.IntegerField(min_value=0)


class CloseActionItemSerializer(KnownFieldsSerializer):
    revision = serializers.IntegerField(min_value=0)
    # Must be sent; null closes it outside a meeting, for a person or squad that is gone.
    meeting = serializers.IntegerField(allow_null=True)


class RevisionSerializer(KnownFieldsSerializer):
    revision = serializers.IntegerField(min_value=0)


class StaleActionItemSerializer(serializers.Serializer):
    detail = serializers.CharField()
    current = ActionItemSerializer()


class ShareMeetingSerializer(serializers.Serializer):
    revision = serializers.IntegerField(min_value=0)
    expected_reader_id = serializers.IntegerField(
        required=False, allow_null=True,
        help_text='Squad minutes: the Project Manager named in the confirmation, null when none was. '
                  'Required while one is paired.')


class SharedMinutesSerializer(serializers.Serializer):
    summary = serializers.CharField(help_text='The shared minutes as text; empty before the first share.')
    minutes = serializers.DictField(allow_null=True, help_text='The same in parts, ready to show.')


class DiscardPreviewSerializer(serializers.Serializer):
    reason = serializers.CharField(allow_null=True)
    deleted = serializers.ListField(child=serializers.CharField())
    kept = serializers.ListField(child=serializers.CharField())
    reopened = serializers.ListField(child=serializers.CharField())


class ErrorSerializer(serializers.Serializer):
    detail = serializers.CharField()
