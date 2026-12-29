"""Storage for squad release and carried tasks, and the limit on entering a past meeting."""
from datetime import datetime
from zoneinfo import ZoneInfo

from django.db import IntegrityError, transaction

from plugins.tl_scorecard.meeting_deadline import minutes_due_at
from plugins.tl_scorecard.models import Meeting, MeetingActionItem, MeetingActionReview
from plugins.tl_scorecard.test_meeting_live import LiveBase
from plugins.tl_scorecard.test_meeting_visibility import API

TIRANE = ZoneInfo('Europe/Tirane')


class PastEntryTests(LiveBase):
    """Today is Tuesday 15 December 2026."""

    def test_a_past_meeting_can_be_entered_for_seven_days(self):
        week_old = self._start_squad(started_at='2026-12-08T00:00:00+01:00')
        self.assertEqual(week_old.status_code, 201, week_old.data)
        older = self._start_squad(started_at='2026-12-07T23:59:00+01:00')
        self.assertEqual(older.status_code, 400)
        self.assertIn('started_at', older.data)

    def test_the_old_form_has_the_same_limit_but_keeps_an_older_date(self):
        url = f'{API}meetings/'
        body = {'meeting_type': 'one_on_one', 'counterparty': self.employee.id}
        old = self._call(self.lm, 'post', url, {**body, 'occurred_on': '2026-12-07'})
        self.assertEqual(old.status_code, 400)
        self.assertIn('occurred_on', old.data)
        kept = Meeting.objects.create(
            organizer=self.lm, recorded_by=self.lm, counterparty=self.employee,
            meeting_type='one_on_one', occurred_on=datetime(2026, 11, 2).date())
        same = self._call(self.lm, 'patch', f'{url}{kept.pk}/', {'occurred_on': '2026-11-02'})
        self.assertEqual(same.status_code, 200, same.data)
        moved = self._call(self.lm, 'patch', f'{url}{kept.pk}/', {'occurred_on': '2026-11-03'})
        self.assertEqual(moved.status_code, 400)

    def test_a_squad_report_entered_late_gets_a_working_day_but_keeps_its_kpi_deadline(self):
        meeting = Meeting.objects.get(
            pk=self._start_squad(started_at='2026-12-10T10:00:00+01:00').data['id'])
        self.assertEqual(meeting.minutes_due_at, datetime(2026, 12, 11, 10, tzinfo=TIRANE))
        self.assertEqual(meeting.release_due_at.replace(second=0, microsecond=0), datetime(2026, 12, 16, 12, tzinfo=TIRANE))
        self.assertEqual(meeting.followup_version, 1)

    def test_only_squad_meetings_are_released_by_time(self):
        squad = Meeting.objects.get(pk=self._start_squad().data['id'])
        self.assertEqual(squad.release_due_at, minutes_due_at(squad.started_at))
        one = Meeting.objects.get(pk=self._start().data['id'])
        self.assertEqual((one.followup_version, one.release_due_at), (1, None))


class ActionReviewStorageTests(LiveBase):
    def test_one_review_per_task_and_meeting_and_an_unfinished_task_needs_a_reason(self):
        meeting = Meeting.objects.get(pk=self._start_squad().data['id'])
        item = MeetingActionItem.objects.create(leader=self.lm, text='Order laptop', for_squad=True)
        row = {'meeting': meeting, 'item': item, 'item_key': item.pk, 'text': item.text}
        MeetingActionReview.objects.create(**row)
        with self.assertRaises(IntegrityError), transaction.atomic():
            MeetingActionReview.objects.create(**row)
        for outcome in ('still_open', 'dropped'):
            with self.assertRaises(IntegrityError), transaction.atomic():
                MeetingActionReview.objects.filter(meeting=meeting).update(outcome=outcome)
        MeetingActionReview.objects.filter(meeting=meeting).update(outcome='done')
        item.delete()
        kept = MeetingActionReview.objects.get(meeting=meeting)
        self.assertEqual((kept.item_id, kept.text), (None, 'Order laptop'))
