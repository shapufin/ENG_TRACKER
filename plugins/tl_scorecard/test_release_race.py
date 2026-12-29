"""Two writes of one Line Manager at the same moment, around the release of squad reports.

PostgreSQL only, as ``test_share_pairing_race``: the first request is held open inside its
transaction on purpose, so the second one is proved to wait for it.
"""
import threading
from datetime import datetime
from unittest import skipUnless
from unittest.mock import patch

from django.db import connection
from django.utils import timezone
from rest_framework.test import APIClient

from plugins.tl_scorecard import meeting_actions, meeting_release
from plugins.tl_scorecard.models import Meeting, MeetingShare
from plugins.tl_scorecard.test_meeting_visibility import API
from plugins.tl_scorecard.test_share_pairing_race import BLOCKED, DAY, RaceBase, User

LIVE = f'{API}live-meetings/'


@skipUnless(connection.vendor == 'postgresql', 'row locks are only real on PostgreSQL')
class ReleaseRaceTests(RaceBase):
    def setUp(self):
        super().setUp()
        # An older squad report, still editable because it was only now entered, and today's.
        self.earlier = self._start(datetime(2026, 12, 11, 10).astimezone().isoformat())
        self.later = self._start(None)

    def _call(self, method, path, body=None):
        api = APIClient()
        api.force_authenticate(User.objects.get(pk=self.lm.pk))
        return getattr(api, method)(path, body, format='json')

    def _start(self, started_at):
        response = self._call('post', f'{LIVE}start/', {'meeting_type': 'team_meeting', 'started_at': started_at})
        self.assertEqual(response.status_code, 201, response.data)
        return Meeting.objects.get(pk=response.data['id'])

    def _save(self, meeting, text):
        meeting.refresh_from_db()
        section = next(iter(meeting.sections))
        return lambda: self._call(
            'patch', f'{LIVE}{meeting.pk}/', {'revision': meeting.revision, 'sections': {section: [text]}})

    def _add(self, meeting, text):
        return lambda: self._call('post', f'{API}action-items/', {'meeting': meeting.pk, 'text': text})

    def _while_held(self, module, name, first, second):
        """Run ``first`` up to the end of ``module.name`` and keep its transaction open while
        ``second`` starts. Returns both answers and whether the second one had to wait."""
        inside, go, real = threading.Event(), threading.Event(), getattr(module, name)
        self.addCleanup(go.set)

        def held(*args, **kwargs):
            result = real(*args, **kwargs)
            if not inside.is_set():
                inside.set()
                go.wait(10)
            return result

        with patch.object(module, name, held):
            one, _done, outcome = self._thread(first)
            self.assertTrue(inside.wait(10), outcome)
            two, finished, other = self._thread(second)
            waited = not finished.wait(BLOCKED)
            go.set()
            one.join(10)
            two.join(10)
        self.assertNotIn('error', outcome)
        self.assertNotIn('error', other)
        return outcome.get('value'), other.get('value'), waited

    def test_a_report_is_not_shared_while_a_task_it_must_check_is_being_added(self):
        self._save(self.later, 'TEXT')()
        self.later.refresh_from_db()

        def share():
            return self._call('post', f'{LIVE}{self.later.pk}/share/', {'revision': self.later.revision})

        added, shared, waited = self._while_held(
            meeting_actions, 'create', self._add(self.earlier, 'ADDED-TASK'), share)
        self.assertEqual(added.status_code, 201, added.data)
        self.assertTrue(waited)
        self.assertEqual(shared.status_code, 400, shared.data)

    def test_a_deadline_waits_for_a_task_that_is_being_added(self):
        self._save(self.later, 'TEXT')()

        def release():
            Meeting.objects.filter(pk=self.later.pk).update(release_due_at=timezone.now())
            meeting_release.release(self.later.pk)

        added, _none, waited = self._while_held(
            meeting_actions, 'create', self._add(self.earlier, 'ADDED-TASK'), release)
        self.assertEqual(added.status_code, 201, added.data)
        self.assertTrue(waited)
        # The report has an unchecked task, so it is incomplete and goes to nobody.
        self.later.refresh_from_db()
        self.assertIsNone(self.later.finalised_at)

    def test_a_meeting_started_while_a_task_is_added_asks_about_it(self):
        Meeting.objects.filter(pk=self.later.pk).delete()
        added, started, waited = self._while_held(
            meeting_actions, 'create', self._add(self.earlier, 'ADDED-TASK'),
            lambda: self._call('post', f'{LIVE}start/', {'meeting_type': 'team_meeting'}))
        self.assertTrue(waited)
        self.assertEqual((added.status_code, started.status_code), (201, 201))
        self.assertIn('ADDED-TASK', [item['text'] for item in started.data['action_items']])

    def test_a_save_in_progress_at_the_deadline_is_in_the_released_report(self):
        def release():
            Meeting.objects.filter(pk=self.later.pk).update(release_due_at=timezone.now())
            meeting_release.release(self.later.pk)

        # The update of the deadline itself waits for the row the save holds.
        saved, _none, waited = self._while_held(
            meeting_release, 'refresh', self._save(self.later, 'LAST-WORDS'), release)
        self.assertEqual(saved.status_code, 200)
        self.assertTrue(waited)
        self.later.refresh_from_db()
        self.assertIn('LAST-WORDS', self.later.final_summary)

    def test_the_older_share_and_delete_release_nothing_while_they_hold_locks(self):
        """A release takes a leader's lock; kept until the request ends, two requests could deadlock."""
        old = Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.lm, counterparty=self.employee, occurred_on=DAY)
        inside, real = [], meeting_release.release_due

        def seen(*args):
            inside.append(connection.in_atomic_block)
            return real(*args)

        with patch.object(meeting_release, 'release_due', seen):
            self.assertEqual(self._call('post', f'{API}meetings/{old.pk}/share/', {'summary': 'Text'}).status_code, 200)
            self._call('delete', f'{API}meetings/{old.pk}/')
        self.assertEqual(inside, [False, False])

    def test_two_releases_at_once_give_the_report_once(self):
        self._save(self.later, 'TEXT')()
        Meeting.objects.filter(pk=self.later.pk).update(release_due_at=timezone.now())
        _one, _two, waited = self._while_held(
            meeting_release, '_partner_at_deadline',
            lambda: meeting_release.release(self.later.pk), lambda: meeting_release.release(self.later.pk))
        self.assertTrue(waited)
        self.assertEqual(MeetingShare.objects.filter(meeting=self.later).count(), 1)

    def test_one_of_two_decisions_on_a_task_is_refused_as_stale(self):
        item = self._add(self.earlier, 'CARRIED')().data

        def decide(outcome):
            return lambda: self._call(
                'patch', f"{LIVE}{self.later.pk}/reviews/{item['id']}/",
                {'revision': item['revision'], 'outcome': outcome, 'reason': 'Waiting'})

        one, two, waited = self._while_held(meeting_actions, 'review', decide('still_open'), decide('dropped'))
        self.assertTrue(waited)
        self.assertEqual((one.status_code, two.status_code), (200, 409))
