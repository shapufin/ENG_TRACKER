"""Squad minutes reach the Project Manager and HBPR at the deadline, locked (owner ruling, 2026-12-29)."""
from datetime import date

from core.utils.clock_testing import pin_clock
from plugins.tl_scorecard import meeting_release
from plugins.tl_scorecard.models import Meeting, MeetingActionItem, MeetingShare
from plugins.tl_scorecard.test_meeting_live import ActionItemBase
from plugins.tl_scorecard.test_meeting_visibility import API


class ReleaseBase(ActionItemBase):
    """Started on Tuesday 15 December at midday, so due on Wednesday at midday."""

    def setUp(self):
        super().setUp()
        self.meeting = Meeting.objects.get(pk=self._start_squad().data['id'])

    def _write(self, text, meeting=None):
        meeting = meeting or self.meeting
        meeting.refresh_from_db()
        section = next(iter(meeting.sections))
        return self._call(self.lm, 'patch', f'{self.LIVE}{meeting.pk}/',
                          {'revision': meeting.revision, 'sections': {section: [text] if text else []}})

    def _share(self):
        self.meeting.refresh_from_db()
        return self._call(self.lm, 'post', f'{self.LIVE}{self.meeting.pk}/share/',
                          {'revision': self.meeting.revision})

    def _after_deadline(self):
        self.addCleanup(pin_clock(date(2026, 12, 17)))

    def _records(self, user, query=''):
        data = self._call(user, 'get', f'{API}meetings/{query}').data
        return data['results'] if isinstance(data, dict) else data

    def _released(self):
        meeting_release.release_due()
        self.meeting.refresh_from_db()
        return self.meeting


class SquadReleaseTests(ReleaseBase):
    def test_nothing_reaches_a_partner_before_the_deadline_even_after_a_share(self):
        self._write('EARLY-WORD')
        self.assertEqual(self._share().status_code, 200)
        self.assertFalse(MeetingShare.objects.exists())
        self.assertNotIn('EARLY-WORD', str(self._records(self.hbpr)))
        self.assertEqual(self._records(self.hbpr, '?search=EARLY-WORD'), [])

    def test_a_filled_report_is_released_and_locked_at_the_deadline_without_a_share(self):
        self._write('FINAL-WORD')
        self._after_deadline()
        [row] = self._records(self.hbpr, '?search=FINAL-WORD')
        self.assertIn('FINAL-WORD', row['shared_summary'])
        meeting = self._released()
        self.assertEqual(meeting.finalised_at, meeting.release_due_at)
        self.assertIsNone(meeting.shared_at)
        self.assertIsNone(meeting.published_minutes)
        [grant] = MeetingShare.objects.all()
        self.assertEqual((grant.reader, grant.shared_at), (self.pm, meeting.release_due_at))
        meeting_release.release_due()
        self.assertEqual(MeetingShare.objects.count(), 1)

    def test_after_the_deadline_nothing_changes_and_a_share_gives_the_locked_text(self):
        self._write('FINAL-WORD')
        self._after_deadline()
        refused = self._write('LATE-WORD')
        self.assertEqual(refused.status_code, 409)
        self.meeting.refresh_from_db()
        self.assertEqual(self._add(self.meeting).status_code, 409)
        page = self._call(self.lm, 'get', f'{self.LIVE}{self.meeting.pk}/').data
        self.assertEqual((bool(page['read_only']), page['can_share']), (True, True))
        self.assertEqual(self._share().status_code, 200)
        meeting = self._released()
        self.assertIn('FINAL-WORD', meeting.shared_summary)
        self.assertEqual(MeetingShare.objects.count(), 1)

    def test_an_empty_report_is_locked_and_reaches_nobody(self):
        self._write('something')
        self._write('')
        self._after_deadline()
        meeting = self._released()
        self.assertIsNone(meeting.finalised_at)
        self.assertIsNotNone(meeting.release_processed_at)
        self.assertFalse(MeetingShare.objects.exists())
        self.assertEqual(self._records(self.hbpr), [])
        self.assertEqual(self._share().status_code, 400)
        self.assertEqual(self._call(self.lm, 'delete', f'{self.LIVE}{meeting.pk}/').status_code, 204)

    def test_a_report_left_incomplete_after_a_share_releases_the_shared_version(self):
        self._write('SHARED-WORD')
        self._share()
        self._write('')
        self._after_deadline()
        meeting = self._released()
        self.assertIn('SHARED-WORD', meeting.final_partner_summary)

    def test_a_task_added_or_reworded_is_in_the_released_report(self):
        item = MeetingActionItem.objects.get(pk=self._add(self.meeting).data['id'])
        self._item_call(item.pk, {'revision': item.revision, 'text': 'Order two laptops'})
        self._after_deadline()
        self.assertIn('Order two laptops', self._released().final_partner_summary)

    def test_a_released_report_cannot_be_deleted(self):
        self._write('FINAL-WORD')
        self._after_deadline()
        answer = self._call(self.lm, 'delete', f'{self.LIVE}{self.meeting.pk}/')
        self.assertEqual(answer.status_code, 409)

    def test_the_project_manager_reads_the_released_report(self):
        self._write('FINAL-WORD')
        self._after_deadline()
        records = self._call(self.pm, 'get', f'{API}pm/records/').data
        self.assertIn('FINAL-WORD', str(records))
