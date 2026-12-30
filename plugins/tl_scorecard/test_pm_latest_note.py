"""The newest record with a note for the PM, without paging the whole history."""
from datetime import date
from unittest.mock import patch

from django.utils import timezone

from plugins.tl_scorecard.models import Meeting
from plugins.tl_scorecard.test_pm_scorecard_api import PmScorecardApiTests as _Base

URL = '/api/plugins/tl_scorecard/pm/records/latest-note/'


class PmLatestNoteTests(_Base):
    def setUp(self):
        super().setUp()
        self.api.force_authenticate(self.pm)

    def _latest(self, **params):
        response = self.api.get(URL, {'line_manager_id': self.lm.id, **params})
        self.assertEqual(response.status_code, 200, response.data)
        return response.data['record']

    def test_skips_newer_records_that_carry_no_note(self):
        with patch('plugins.tl_scorecard.viewsets_pm.MAX_PAGE_SIZE', 1):
            record = self._latest(type='meeting')
        self.assertEqual(record['record_id'], self.shared_meeting.id)
        self.assertEqual(record['shared_summary'], 'Agreed Q1 focus areas')

    def test_a_one_on_one_not_shared_with_the_pm_is_not_returned(self):
        Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.lm, counterparty=self.emp,
            occurred_on=date(2026, 12, 14), shared_summary='NOT FOR THE PM', shared_at=timezone.now(),
        )
        self.assertEqual(self._latest(type='meeting')['record_id'], self.shared_meeting.id)

    def test_each_kind_is_answered_on_its_own(self):
        self.assertEqual(self._latest(type='pip')['shared_summary'], 'Clear 30-day goals')
        self.assertIsNone(self._latest(type='absence'))

    def test_scope_and_role_are_those_of_the_list(self):
        response = self.api.get(URL, {'line_manager_id': self.other_lm.id})
        self.assertEqual(response.status_code, 404)
        self.api.force_authenticate(self.lm)
        self.assertEqual(self.api.get(URL, {'line_manager_id': self.lm.id}).status_code, 403)
