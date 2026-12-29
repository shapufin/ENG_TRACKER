"""Defects found in the review of the release and carried-task work (2026-12-29)."""
from datetime import date, timedelta
from io import BytesIO
from unittest.mock import patch
from zipfile import ZipFile

from django.utils import timezone

from apps.users.services.approval_periods import clear_closed_year_cache, close_year, reopen_year
from core.utils.clock_testing import pin_clock
from plugins.tl_scorecard import meeting_live, meeting_release
from plugins.tl_scorecard.export_kinds import _minutes_payload
from plugins.tl_scorecard.models import Meeting, MeetingActionItem, MeetingShare
from plugins.tl_scorecard.test_meeting_action_reviews import ReviewBase
from plugins.tl_scorecard.test_meeting_visibility import API
from plugins.tl_scorecard.test_squad_release import ReleaseBase


class ReleasedCopyTests(ReleaseBase):
    def test_the_hbpr_history_reads_the_released_report_not_the_early_share(self):
        self._write('EARLY-WORD')
        self.assertEqual(self._share().status_code, 200)
        self._write('FINAL-WORD')
        self._after_deadline()
        history = str(self._call(self.hbpr, 'get', f'{API}squad-meetings/').data)
        self.assertIn('FINAL-WORD', history)
        self.assertNotIn('EARLY-WORD', history)

    def test_the_hbpr_history_has_the_report_and_attendance_of_a_never_shared_meeting(self):
        self._write('FINAL-WORD')
        self._after_deadline()
        [row] = self._call(self.hbpr, 'get', f'{API}squad-meetings/').data['results']
        self.assertIn('FINAL-WORD', row['shared_summary'])
        self.assertTrue(row['attendance'])

    def test_a_task_cannot_be_deleted_after_the_deadline_even_before_anyone_read(self):
        item = self._add(self.meeting).data
        self._after_deadline()
        refused = self._call(self.lm, 'delete', f"{self.ITEMS}{item['id']}/")
        self.assertEqual(refused.status_code, 409)
        self.assertTrue(MeetingActionItem.objects.filter(pk=item['id']).exists())

    def test_text_typed_under_another_rotating_topic_releases_nothing(self):
        url = f'{self.LIVE}{self.meeting.pk}/'
        for body in ({'details': {'topic_type': 'knowledge'}}, {'sections': {'topic_knowledge': ['HIDDEN']}},
                     {'details': {'topic_type': 'improvement'}}):
            self.meeting.refresh_from_db()
            self.assertEqual(
                self._call(self.lm, 'patch', url, {'revision': self.meeting.revision, **body}).status_code, 200)
        self._after_deadline()
        self.assertIsNone(self._released().finalised_at)
        self.assertFalse(MeetingShare.objects.exists())

    def test_a_report_due_in_a_closed_year_waits_for_the_year_to_be_reopened(self):
        self._write('FINAL-WORD')
        self._after_deadline()
        clear_closed_year_cache()
        self.addCleanup(clear_closed_year_cache)
        close_year(2026)
        meeting_release.release_due()
        reopen_year(2026, reason='test')
        self.assertIn('FINAL-WORD', self._released().final_summary)


class DeadlineDuringAWriteTests(ReleaseBase):
    def test_a_save_accepted_before_the_deadline_is_in_the_released_report(self):
        self._write('OLD-WORD')
        real = meeting_live.update

        def slow(meeting, changes):
            real(meeting, changes)
            meeting.release_due_at = timezone.now()  # the deadline passes before the save is done
            Meeting.objects.filter(pk=meeting.pk).update(release_due_at=meeting.release_due_at)

        with patch.object(meeting_live, 'update', slow):
            self.assertEqual(self._write('NEW-WORD').status_code, 200)
        released = self._released().final_summary
        self.assertIn('NEW-WORD', released)
        self.assertNotIn('OLD-WORD', released)


    def test_a_share_accepted_before_the_deadline_is_not_refused_when_it_passes(self):
        self._write('TEXT')
        real = meeting_release.write_lock

        def then_the_deadline_passes(user_id):
            at = real(user_id)
            Meeting.objects.filter(pk=self.meeting.pk).update(release_due_at=timezone.now())
            return at

        self.meeting.refresh_from_db()
        body = {'revision': self.meeting.revision}
        with patch.object(meeting_release, 'write_lock', then_the_deadline_passes):
            answer = self._call(self.lm, 'post', f'{self.LIVE}{self.meeting.pk}/share/', body)
        self.assertEqual(answer.status_code, 200, answer.data)


class AuthorReleasedCopyTests(ReleaseBase):
    def _page(self):
        return self._call(self.lm, 'get', f'{self.LIVE}{self.meeting.pk}/').data

    def test_the_author_of_a_locked_report_reads_the_copy_that_was_released(self):
        item = self._add(self.meeting, text='AS-RELEASED').data
        self.assertIsNone(self._page()['released'])
        self._after_deadline()
        meeting_release.release_due()
        MeetingActionItem.objects.filter(pk=item['id']).update(status='closed')
        [task] = self._page()['released']['action_items']
        self.assertEqual((task['text'], task['status']), ('AS-RELEASED', 'Open'))

    def test_a_locked_report_that_released_nothing_has_no_copy(self):
        self._after_deadline()
        meeting_release.release_due()
        self.assertIsNone(self._page()['released'])


class CarriedTaskFixTests(ReviewBase):
    def _page(self, meeting):
        return self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/').data

    def test_a_task_closed_by_an_earlier_meeting_no_longer_blocks_a_later_one(self):
        third = self._on(15)
        self.assertEqual(self._review('done', meeting=self.second).status_code, 200)
        self.assertEqual(self._page(third)['action_items'], [])
        self._add(third, text='Something new')
        answer = self._share(third)
        self.assertEqual(answer.status_code, 200, answer.data)

    def test_a_task_added_to_an_earlier_meeting_must_be_checked_in_a_later_one(self):
        self._review('done')
        later = self._add(self.first, text='Added late').data
        self.assertTrue(self.second.action_reviews.filter(item_key=later['id'], outcome='pending').exists())
        self.assertEqual(self._share(self.second).status_code, 400)

    def test_a_second_tab_cannot_overwrite_a_still_open_decision(self):
        self.item.refresh_from_db()
        body = {'revision': self.item.revision, 'outcome': 'still_open', 'reason': 'Waiting'}
        url = f'{self.LIVE}{self.second.pk}/reviews/{self.item.pk}/'
        self.assertEqual(self._call(self.lm, 'patch', url, body).status_code, 200)
        self.assertEqual(self._call(self.lm, 'patch', url, {**body, 'outcome': 'done'}).status_code, 409)

    def test_a_dropped_task_is_not_given_out_as_done_by_the_meeting_that_opened_it(self):
        self._review('dropped', 'No longer needed')
        [task] = self._page(self.first)['action_items']
        self.assertEqual(task['status'], 'closed')
        from plugins.tl_scorecard.meeting_minutes import build_minutes
        [row] = build_minutes(Meeting.objects.get(pk=self.first.pk))['action_items']
        self.assertEqual(row['status'], 'dropped')

    def test_discarding_a_draft_takes_its_task_out_of_what_would_be_released(self):
        squad = self._start_squad().data
        meeting = Meeting.objects.get(pk=squad['id'])
        draft = self._add(meeting, text='GONE-TASK').data
        # Well ahead: the next pinned day is the deadline's own, and the draft must still be one.
        Meeting.objects.filter(pk=meeting.pk).update(release_due_at=timezone.now() + timedelta(days=5))
        self.addCleanup(pin_clock(date(2026, 12, 16)))
        later = Meeting.objects.get(pk=self._start_squad().data['id'])
        self.item = MeetingActionItem.objects.get(pk=draft['id'])
        self.assertEqual(self._review('still_open', 'GONE-REASON', meeting=later).status_code, 200)
        meeting.refresh_from_db()
        discarded = self._call(self.lm, 'delete', f'{self.LIVE}{meeting.pk}/', {'revision': meeting.revision})
        self.assertEqual(discarded.status_code, 204, getattr(discarded, 'data', None))
        later.refresh_from_db()
        self.assertNotIn('GONE', str(later.release_minutes))


class EmptiedReportTests(ReviewBase):
    def test_a_checked_task_that_left_the_meeting_does_not_make_an_empty_report_complete(self):
        self.assertEqual(self._review('still_open', 'Waiting').status_code, 200)
        self.item.refresh_from_db()
        closed = self._item_call(self.item.pk, {'revision': self.item.revision, 'meeting': self.first.pk}, 'close/')
        self.assertEqual(closed.status_code, 200, closed.data)
        self.second.refresh_from_db()
        self.assertEqual(self._page(self.second), [])
        self.assertFalse(meeting_release.ready(self.second))

    def _page(self, meeting):
        return self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/').data['action_items']


class OverviewCountTests(ReviewBase):
    def test_meetings_held_counts_only_those_that_were_shared(self):
        url = f'{self.LIVE}overview/'
        self.assertEqual(self._call(self.lm, 'get', url).data['totals']['meetings'], 0)
        self.assertEqual(self._share(self.first).status_code, 200)
        self.assertEqual(self._call(self.lm, 'get', url).data['totals']['meetings'], 1)


class ArchiveTests(ReleaseBase):
    def test_the_year_archive_holds_a_report_that_was_released_but_never_shared(self):
        from plugins.year_close.services.archive_sets import _record_rows

        self._write('FINAL-WORD')
        self._after_deadline()
        meeting_release.release_due()
        self.assertIn('FINAL-WORD', str(_record_rows(2026)))


class ReleasedDownloadTests(ReleaseBase):
    def test_the_pm_downloads_word_for_a_released_report_that_was_never_shared(self):
        self._write('FINAL-WORD')
        self._after_deadline()
        meeting_release.release_due()
        response = self._call(self.pm, 'get', f'{API}meeting-word/{self.meeting.pk}/')
        self.assertEqual(response.status_code, 200, getattr(response, 'data', None))
        with ZipFile(BytesIO(response.content)) as archive:
            self.assertIn('FINAL-WORD', archive.read('word/document.xml').decode())


class StaleCopyTests(ReviewBase):
    """A task changed in one meeting changes what another still has to check and would release."""

    def _squad(self, day):
        return self._on(day, 'team_meeting')  # entered today, so none of them has locked

    def _bullet(self, meeting, text):
        meeting.refresh_from_db()
        url = f'{self.LIVE}{meeting.pk}/'
        section = next(iter(meeting.sections))
        answer = self._call(self.lm, 'patch', url, {'revision': meeting.revision, 'sections': {section: [text]}})
        self.assertEqual(answer.status_code, 200, answer.data)

    def _task(self, meeting):
        self.item = MeetingActionItem.objects.get(pk=self._add(meeting, text='SQUAD-TASK').data['id'])

    def _rows(self, meeting):
        return list(meeting.action_reviews.filter(item_key=self.item.pk).values_list('outcome', flat=True))

    def _released(self, meeting):
        meeting.refresh_from_db()
        return meeting.release_minutes

    def test_deciding_a_task_in_one_meeting_completes_another_that_no_longer_asks(self):
        first = self._squad(9)
        self._task(first)
        second, third = self._squad(10), self._squad(11)
        self._bullet(third, 'THIRD-WORD')
        self.assertIsNone(self._released(third))
        self.assertEqual(self._review('done', meeting=second).status_code, 200)
        self.assertIn('THIRD-WORD', str(self._released(third)))

    def test_a_task_opened_again_is_asked_of_a_meeting_started_while_it_was_closed(self):
        first = self._squad(9)
        self._task(first)
        second = self._squad(10)
        self._review('done', meeting=second)
        third = self._squad(11)
        self.assertEqual(self._rows(third), [])
        self._review('still_open', 'Not finished after all', meeting=second)
        self.assertEqual(self._rows(third), ['pending'])

    def test_a_task_added_late_makes_an_early_shared_report_fall_back_to_the_shared_text(self):
        first = self._squad(9)
        second = self._squad(10)
        self._bullet(second, 'SECOND-WORD')
        self.assertEqual(self._share(second).status_code, 200)
        self._task(first)
        self.assertEqual(self._rows(second), ['pending'])
        self.assertIsNone(self._released(second))

    def test_reviews_of_a_discarded_task_do_not_make_a_report_complete(self):
        first = self._squad(9)
        self._task(first)
        second = self._squad(10)
        self._review('still_open', 'Waiting', meeting=second)
        first.refresh_from_db()
        discarded = self._call(self.lm, 'delete', f'{self.LIVE}{first.pk}/', {'revision': first.revision})
        self.assertEqual(discarded.status_code, 204, getattr(discarded, 'data', None))
        self.assertIsNone(self._released(second))


class WordAfterDeadlineTests(ReleaseBase):
    def _word_text(self):
        response = self._call(self.pm, 'get', f'{API}meeting-word/{self.meeting.pk}/')
        self.assertEqual(response.status_code, 200, getattr(response, 'data', None))
        with ZipFile(BytesIO(response.content)) as archive:
            return archive.read('word/document.xml').decode()

    def test_the_first_download_after_the_deadline_releases_and_holds_the_chosen_topic(self):
        url = f'{self.LIVE}{self.meeting.pk}/'
        for body in ({'details': {'topic_type': 'improvement', 'topic_title': 'RUNBOOKS'}},
                     {'sections': {'topic_improvement': ['IMPROVE-WORD']}}):
            self.meeting.refresh_from_db()
            answer = self._call(self.lm, 'patch', url, {'revision': self.meeting.revision, **body})
            self.assertEqual(answer.status_code, 200, answer.data)
        self._after_deadline()
        text = self._word_text()  # nothing has read it since the deadline
        self.assertIn('IMPROVE-WORD', text)
        self.assertIn('Selected: Improvement', text)


class PmDownloadParityTests(ReviewBase):
    """The PM's Word and PDF say what the PM's page says about a task."""

    def test_the_pm_download_has_the_reason_and_the_flag_and_the_employee_has_neither(self):
        MeetingActionItem.objects.filter(pk=self.item.pk).update(escalate=True)
        self.assertEqual(self._review('still_open', 'SUPPLIER-LATE').status_code, 200)
        self.assertEqual(self._share(self.second).status_code, 200)
        MeetingShare.objects.create(meeting=self.second, reader=self.pm, shared_by=self.lm, role='project_manager')

        def word(user):
            response = self._call(user, 'get', f'{API}meeting-word/{self.second.pk}/')
            self.assertEqual(response.status_code, 200, getattr(response, 'data', None))
            with ZipFile(BytesIO(response.content)) as archive:
                return archive.read('word/document.xml').decode()

        def pdf_items(user):
            payload = _minutes_payload(user, {'meeting': self.second.pk})
            return payload['minutes']['action_items']

        for text in ('SUPPLIER-LATE', 'Flagged for PM'):
            self.assertIn(text, word(self.pm))
            self.assertNotIn(text, word(self.employee))
        self.assertEqual(pdf_items(self.pm)[0]['reason'], 'SUPPLIER-LATE')
        self.assertNotIn('reason', pdf_items(self.employee)[0])
