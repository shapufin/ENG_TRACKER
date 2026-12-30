"""The newest record with a note for the PM, without paging the whole history."""
from datetime import date
from unittest.mock import patch

from django.utils import timezone

from plugins.tl_scorecard.models import Meeting, PIPRecord
from plugins.tl_scorecard.test_pm_scorecard_api import PmScorecardApiTests as _Base
from plugins.tl_scorecard.viewsets_pm import _serialize_records_for_scope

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

    def test_only_the_two_kinds_with_a_note_and_no_search(self):
        for params in ({}, {'type': 'absence'}, {'type': 'meeting', 'search': 'focus'}):
            with self.subTest(params=params):
                response = self.api.get(URL, {'line_manager_id': self.lm.id, **params})
                self.assertEqual(response.status_code, 400)

    def test_records_without_text_are_never_loaded(self):
        PIPRecord.objects.filter(pk=self.pip.pk).update(shared_notes='')
        for day in range(1, 8):
            Meeting.objects.create(
                meeting_type='team_meeting', organizer=self.lm, occurred_on=date(2026, 12, day))
        with patch('plugins.tl_scorecard.viewsets_pm._serialize_records_for_scope',
                   wraps=_serialize_records_for_scope) as serialize:
            self.assertIsNone(self._latest(type='pip'))
            self.assertEqual(serialize.call_count, 0)
            with patch('plugins.tl_scorecard.viewsets_pm.MAX_PAGE_SIZE', 1):
                Meeting.objects.filter(pk=self.shared_meeting.pk).update(shared_summary='', partner_summary='')
                self.assertIsNone(self._latest(type='meeting'))
        self.assertEqual(serialize.call_count, 0)

    def test_scope_and_role_are_those_of_the_list(self):
        response = self.api.get(URL, {'line_manager_id': self.other_lm.id, 'type': 'pip'})
        self.assertEqual(response.status_code, 404)
        self.api.force_authenticate(self.lm)
        self.assertEqual(self.api.get(URL, {'line_manager_id': self.lm.id, 'type': 'pip'}).status_code, 403)
