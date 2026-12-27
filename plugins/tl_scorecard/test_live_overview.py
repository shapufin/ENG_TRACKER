"""Figures of the author's own Meetings tab. Nobody else's meetings, never the private block."""
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from plugins.tl_scorecard import meeting_live
from plugins.tl_scorecard.models import Meeting, MeetingActionItem, MeetingConfidential, OneOnOneDetail
from plugins.tl_scorecard.test_meeting_live import DAY
from plugins.tl_scorecard.test_meeting_visibility import API, MeetingReadersBase

URL = f'{API}live-meetings/overview/'


class LiveOverviewTests(MeetingReadersBase):
    def setUp(self):
        super().setUp()
        self.api = APIClient()

    def _start(self):
        meeting, _ = meeting_live.start(self.lm, meeting_type='one_on_one', employee=self.employee)
        return meeting

    def test_signals_and_open_actions_of_own_meetings(self):
        meeting = self._start()
        OneOnOneDetail.objects.update_or_create(meeting=meeting, defaults={'pulse_workload': 4})
        MeetingConfidential.objects.update_or_create(meeting=meeting, defaults={'key_signals': 'SECRET'})
        for text, status, escalate in (('a', 'open', True), ('b', 'closed', False)):
            MeetingActionItem.objects.create(
                leader=self.lm, employee=self.employee, opened_in=meeting, text=text, status=status,
                escalate=escalate)
        self.api.force_authenticate(self.lm)
        response = self.api.get(URL)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data['totals'], {'meetings': 1, 'shared': 0, 'open_actions': 1, 'escalations': 1})
        row = response.data['meetings'][str(meeting.pk)]
        self.assertEqual([signal['label'] for signal in row['signals']], ['Workload pulse'])
        self.assertEqual(row['open_actions'], 1)
        self.assertEqual(row['escalations'], 1)
        self.assertIsNone(row['first_shared_at'])
        self.assertIsNotNone(row['minutes_due_at'])
        self.assertNotIn('SECRET', str(response.data))

    def test_another_leader_and_staff_see_none_of_them(self):
        meeting = self._start()
        for user in (self.staff, self.pm):
            self.api.force_authenticate(user)
            response = self.api.get(URL)
            if response.status_code == 200:
                self.assertNotIn(str(meeting.pk), response.data['meetings'])
            else:
                self.assertEqual(response.status_code, 403)

    def test_query_count_does_not_grow_with_meetings(self):
        self._start()
        self.api.force_authenticate(self.lm)
        self.api.get(URL)
        with CaptureQueriesContext(connection) as one:
            self.api.get(URL)
        for offset in (1, 2, 3):
            Meeting.objects.create(
                meeting_type='one_on_one', organizer=self.lm, counterparty=self.employee,
                occurred_on=DAY.replace(day=offset), template_version=1)
        with self.assertNumQueries(len(one)):
            self.api.get(URL)
