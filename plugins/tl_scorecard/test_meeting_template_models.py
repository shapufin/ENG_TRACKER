"""Tables and columns of the meeting templates (LM meetings refactor, phase 2)."""
import io
import tempfile
from datetime import date, datetime
from pathlib import Path
from types import SimpleNamespace

from django.contrib.auth.models import User
from django.core.management import call_command
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.users.services.user_deletion import erase_preview, user_delete_blockers
from plugins.notifications.models import Notification
from plugins.tl_scorecard import signals
from plugins.tl_scorecard.models import (
    Meeting,
    MeetingActionItem,
    MeetingAttendee,
    MeetingConfidential,
    OneOnOneDetail,
    TeamMeetingDetail,
)
from plugins.tl_scorecard.serializers import MeetingSerializer
from plugins.tl_scorecard.test_meeting_visibility import MeetingReadersBase

DAY = date(2026, 12, 8)


class TemplateModelsBase(MeetingReadersBase):
    def _make(self, meeting_type='one_on_one', version=0, **extra):
        target = (
            {'team': self.team} if meeting_type == 'team_meeting' else {'counterparty': self.employee}
        )
        if version:
            extra['template_version'] = version
        return Meeting.objects.create(
            meeting_type=meeting_type, organizer=self.lm, occurred_on=DAY, **target, **extra,
        )


class MeetingTemplateColumnTests(TemplateModelsBase):
    def test_meeting_made_the_old_way_has_empty_new_fields(self):
        meeting = Meeting.objects.get(pk=self._make().pk)
        self.assertEqual((meeting.template_version, meeting.revision, meeting.frequency), (0, 0, ''))
        for name in ('started_at', 'minutes_due_at', 'first_shared_at', 'header', 'sections', 'published_minutes'):
            self.assertIsNone(getattr(meeting, name), name)

    def test_old_code_can_still_insert_without_the_new_columns(self):
        for name in ('template_version', 'revision', 'frequency'):
            self.assertTrue(Meeting._meta.get_field(name).has_db_default(), name)

    def test_two_legacy_meetings_on_one_day_are_allowed(self):
        self._make()
        self._make()
        self._make('team_meeting')
        self._make('team_meeting')
        self.assertEqual(Meeting.objects.count(), 4)

    def test_one_template_meeting_per_day(self):
        for meeting_type in ('one_on_one', 'team_meeting'):
            with self.subTest(meeting_type):
                self._make(meeting_type, version=1)
                with self.assertRaises(IntegrityError), transaction.atomic():
                    self._make(meeting_type, version=2)

    def test_template_meeting_is_allowed_beside_a_legacy_one(self):
        for meeting_type in ('one_on_one', 'team_meeting'):
            with self.subTest(meeting_type):
                self._make(meeting_type)
                self._make(meeting_type, version=1)
        self.assertEqual(Meeting.objects.count(), 4)


class MeetingDetailTableTests(TemplateModelsBase):
    def _details(self, meeting):
        return [
            OneOnOneDetail.objects.create(meeting=meeting),
            TeamMeetingDetail.objects.create(meeting=meeting),
            MeetingConfidential.objects.create(meeting=meeting),
        ]

    def test_pulses_are_empty_or_one_to_five_in_the_database(self):
        meeting = self._make(version=1)
        one, squad, _ = self._details(meeting)
        for row, field in (
            (one, 'pulse_workload'), (one, 'pulse_autonomy'), (one, 'pulse_motivation'), (squad, 'team_pulse'),
        ):
            rows = type(row).objects.filter(pk=row.pk)
            for value in (1, 5, None):
                rows.update(**{field: value})
            for value in (0, 6):
                with self.subTest(field=field, value=value):
                    with self.assertRaises(IntegrityError), transaction.atomic():
                        rows.update(**{field: value})

    def test_one_detail_row_per_meeting(self):
        meeting = self._make(version=1)
        self._details(meeting)
        for model in (OneOnOneDetail, TeamMeetingDetail, MeetingConfidential):
            with self.subTest(model.__name__):
                with self.assertRaises(IntegrityError), transaction.atomic():
                    model.objects.create(meeting=meeting)

    def test_detail_rows_go_with_their_meeting(self):
        meeting = self._make(version=1)
        self._details(meeting)
        meeting.delete()
        for model in (OneOnOneDetail, TeamMeetingDetail, MeetingConfidential):
            self.assertFalse(model.objects.exists(), model.__name__)

    def test_attendee_made_the_old_way_has_no_attendance(self):
        row = MeetingAttendee.objects.create(meeting=self._make('team_meeting'), user=self.employee)
        row.refresh_from_db()
        self.assertIsNone(row.attended)
        self.assertEqual(row.absence_reason, '')
        self.assertTrue(MeetingAttendee._meta.get_field('absence_reason').has_db_default())
        self.assertIn('project_manager', dict(MeetingAttendee.ROLE_CHOICES))

    def test_meeting_serializer_shows_nothing_new(self):
        meeting = self._make(version=1)
        self._details(meeting)
        MeetingAttendee.objects.create(
            meeting=meeting, user=self.employee, attended=False, absence_reason='leave', notes='private',
        )
        data = MeetingSerializer(meeting, context={'request': SimpleNamespace(user=meeting.organizer)}).data
        new = {
            'revision', 'started_at', 'minutes_due_at', 'first_shared_at', 'frequency',
            'header', 'sections', 'published_minutes', 'one_on_one_detail', 'team_detail', 'confidential',
        }
        self.assertEqual(new & set(data), set())
        self.assertEqual(data['template_version'], 1)  # lets the screens tell the rows apart (step 3.6)
        attendee = data['attendees'][0]
        self.assertEqual(
            set(attendee),
            {'id', 'meeting', 'user', 'user_name', 'role', 'attended', 'absence_reason'},
        )
        self.assertIs(attendee['attended'], False)
        self.assertEqual(attendee['absence_reason'], 'leave')
        self.assertNotIn('notes', attendee)


class MeetingActionItemTests(TemplateModelsBase):
    def _item(self, **extra):
        return MeetingActionItem.objects.create(leader=self.lm, text='Book the training', **extra)

    def test_item_outlives_the_meetings_that_opened_and_closed_it(self):
        opening, closing = self._make(), self._make()
        item = self._item(opened_in=opening, closed_in=closing)
        self.assertEqual((item.status, item.escalate, item.revision, item.closed_on), ('open', False, 0, None))
        opening.delete()
        closing.delete()
        item.refresh_from_db()
        self.assertEqual((item.opened_in_id, item.closed_in_id), (None, None))

    def test_item_outlives_its_employee_owner_and_team(self):
        owner = self._user('mtm_owner', 'employee')
        item = self._item(employee=self.employee, owner=owner, team=self.team)
        self.employee.delete()
        owner.delete()
        self.team.delete()
        item.refresh_from_db()
        self.assertEqual((item.employee_id, item.owner_id, item.team_id), (None, None, None))


class MeetingDeletionAndBackupTests(TemplateModelsBase):
    """Phase 2.6: the new rows block a delete, are counted by an erase and survive a backup."""

    SECRET = 'confidential-marker'

    def setUp(self):
        super().setUp()
        signals.connect()  # idempotent; without a db.sqlite3 (CI) nothing else connects them
        now = timezone.now()
        squad = self._make(
            'team_meeting', version=1, revision=3, started_at=now, minutes_due_at=now, first_shared_at=now,
            frequency='weekly', header={'team': 'Squad V'}, sections={'topics': ['a']},
            published_minutes={'topics': ['a']},
        )
        one = self._make(version=1, notes=self.SECRET)
        OneOnOneDetail.objects.create(
            meeting=one, allocation_status='idle_risk', pulse_workload=1, pulse_autonomy=2,
            pulse_motivation=3, standby_load='high', call_count=4,
        )
        TeamMeetingDetail.objects.create(
            meeting=squad, topic_type='knowledge', next_topic_type='improvement', team_pulse=5,
            next_presenter=self.SECRET, next_topic=self.SECRET,
        )
        MeetingConfidential.objects.create(
            meeting=one, attrition_risk='high', key_signals=self.SECRET, escalation_needed=True,
            escalation_topic=self.SECRET, escalation_date=DAY, revision=2,
        )
        MeetingAttendee.objects.create(
            meeting=squad, user=self.employee, role='project_manager', attended=False, absence_reason='shift',
        )
        MeetingActionItem.objects.create(
            leader=self.lm, employee=self.employee, owner=self.employee, team=self.team, opened_in=squad,
            closed_in=one, text=self.SECRET, due_date=DAY, status='closed', closed_on=DAY, escalate=True,
            revision=1,
        )

    def _rows(self):
        models = (
            Meeting, MeetingAttendee, OneOnOneDetail, TeamMeetingDetail, MeetingConfidential, MeetingActionItem,
        )
        # Django's JSON serializer keeps milliseconds only, for every table.
        def trimmed(value):
            if isinstance(value, datetime):
                return value.replace(microsecond=value.microsecond // 1000 * 1000)
            return value

        return {
            model.__name__: [
                {key: trimmed(value) for key, value in row.items()}
                for row in model._base_manager.order_by('pk').values()
            ]
            for model in models
        }

    def test_attendance_and_action_items_block_a_delete(self):
        self.assertEqual(user_delete_blockers(self.employee)['tl_scorecard.MeetingAttendee'], 1)
        blockers = user_delete_blockers(self.lm)
        self.assertEqual(blockers['tl_scorecard.Meeting'], 2)
        self.assertEqual(blockers['tl_scorecard.MeetingActionItem'], 1)

    def test_erase_preview_counts_the_new_tables_without_their_text(self):
        # The fixture's pairings are protected rows: with them the preview stops before counting.
        self.assignment.delete()
        self.pairing.delete()
        User.objects.filter(pk=self.lm.pk).update(is_active=False)
        self.lm.refresh_from_db()
        preview = erase_preview(self.lm, self.staff)
        for model in ('OneOnOneDetail', 'TeamMeetingDetail', 'MeetingConfidential', 'MeetingActionItem'):
            self.assertEqual(preview['will_delete'][f'tl_scorecard.{model}'], 1, model)
        self.assertNotIn(self.SECRET, str(preview))

    def test_a_dump_and_load_brings_every_field_back_without_alerts(self):
        before = self._rows()
        dump = io.StringIO()
        call_command('dumpdata', 'tl_scorecard', stdout=dump)
        MeetingActionItem.objects.all().delete()
        Meeting._base_manager.all().delete()
        self.assertFalse(any(self._rows().values()))
        with tempfile.TemporaryDirectory() as folder:
            fixture = Path(folder) / 'meetings.json'
            fixture.write_text(dump.getvalue(), encoding='utf-8')
            Notification.objects.all().delete()
            with self.captureOnCommitCallbacks(execute=True):
                call_command('loaddata', str(fixture), verbosity=0)
        self.assertEqual(self._rows(), before)
        self.assertFalse(Notification.objects.exists())
