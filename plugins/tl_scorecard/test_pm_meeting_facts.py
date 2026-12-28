"""What the PM Meetings page is told about a meeting: only what that PM may read in the shared copy."""
from datetime import date
from unittest.mock import patch

from django.db.models import JSONField
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.users.models import Team
from apps.users.services.pm_assignments import assign_pm
from core.utils.clock_testing import pin_clock
from plugins.tl_scorecard.models import Meeting, MeetingShare
from plugins.tl_scorecard.test_pm_scorecard_api import _mk

RECORDS = '/api/plugins/tl_scorecard/pm/records/'
TOTALS = '/api/plugins/tl_scorecard/pm/meeting-totals/'


def _minutes(kind, items, detail=None):
    return {
        'version': 1, 'meeting_type': kind, 'date': '2026-12-11', 'header': {},
        'detail': detail or {}, 'attendance': [], 'sections': [], 'revision': 1,
        'action_items': [
            {'text': text, 'owner': 'x', 'due_date': None, 'status': status, 'escalate': escalate}
            for text, status, escalate in items
        ],
    }


class PmMeetingFactsTests(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.api = APIClient()
        admin = _mk('pmf_admin', is_staff=True)
        self.pm = _mk('pmf_pm', 'project_manager')
        self.lm = _mk('pmf_lm', 'albanian_tl')
        self.emp = _mk('pmf_emp', 'employee')
        self.emp.profile.albanian_tl = self.lm
        self.emp.profile.save(update_fields=['albanian_tl'])
        assign_pm(project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 1), actor=admin)
        self.api.force_authenticate(self.pm)

    def _meeting(self, day, items, *, share=True, detail=None, kind='one_on_one', **extra):
        meeting = Meeting.objects.create(
            meeting_type=kind, organizer=self.lm,
            counterparty=self.emp if kind == 'one_on_one' else None,
            occurred_on=date(2026, 12, day), template_version=1, shared_at=timezone.now(),
            partner_summary='minutes text', published_minutes=_minutes(kind, items, detail), **extra)
        if share:
            MeetingShare.objects.create(meeting=meeting, reader=self.pm, shared_by=self.lm, role='project_manager')
        return meeting

    def _row(self, meeting):
        rows = self.api.get(RECORDS, {'type': 'meeting'}).data['results']
        return next((row for row in rows if row['record_id'] == meeting.pk), None)

    def test_a_shared_one_on_one_carries_signals_and_counts(self):
        meeting = self._meeting(
            11, [('a', 'open', True), ('b', 'ongoing', False), ('c', 'closed', True)],
            detail={'pulse_workload': 4})
        facts = self._row(meeting)['facts']
        self.assertEqual(facts['template_version'], 1)
        self.assertEqual(facts['open_actions'], 2)
        self.assertEqual(facts['escalations'], 1)
        self.assertEqual([signal['label'] for signal in facts['signals']], ['Workload pulse'])

    def test_search_returns_the_same_facts(self):
        meeting = self._meeting(11, [('a', 'open', False)])
        rows = self.api.get(RECORDS, {'type': 'meeting', 'search': 'minutes'}).data['results']
        self.assertEqual([row['facts']['open_actions'] for row in rows if row['record_id'] == meeting.pk], [1])

    def test_a_squad_listed_for_its_note_alone_has_no_facts(self):
        meeting = self._meeting(11, [('secret', 'open', True)], share=False, kind='team_meeting', pm_note='note')
        self.assertIsNone(self._row(meeting)['facts'])
        totals = self.api.get(TOTALS).data
        self.assertEqual(totals, {'shared': 0, 'notes': 1, 'open_actions': 0, 'escalations': 0})

    def test_an_unshared_one_on_one_adds_nothing(self):
        self._meeting(11, [('a', 'open', True)], share=False)
        self.assertEqual(
            self.api.get(TOTALS).data, {'shared': 0, 'notes': 0, 'open_actions': 0, 'escalations': 0})

    def test_carried_items_are_counted_once_from_the_latest_minutes(self):
        self._meeting(4, [('a', 'open', True)])
        self._meeting(11, [('a', 'open', True), ('b', 'open', False)])
        self.assertEqual(
            self.api.get(TOTALS).data, {'shared': 2, 'notes': 0, 'open_actions': 2, 'escalations': 1})

    def test_only_the_latest_snapshot_of_a_thread_is_loaded(self):
        for day in (4, 8, 11):
            self._meeting(day, [('a', 'open', True)])
        with patch.object(JSONField, 'from_db_value', autospec=True, side_effect=JSONField.from_db_value) as loaded:
            totals = self.api.get(TOTALS).data
        self.assertEqual(totals, {'shared': 3, 'notes': 0, 'open_actions': 1, 'escalations': 1})
        self.assertEqual(sum(call.args[0].name == 'published_minutes' for call in loaded.call_args_list), 1)

    def test_a_teamless_squad_meeting_stands_for_older_team_ones(self):
        team = Team.objects.create(name='pmf_team')
        self._meeting(4, [('old', 'open', True)], kind='team_meeting', team=team)
        self._meeting(11, [('new', 'open', False)], kind='team_meeting')
        self.assertEqual(
            self.api.get(TOTALS).data, {'shared': 2, 'notes': 0, 'open_actions': 1, 'escalations': 0})

    def test_subtype_filters_the_list(self):
        one = self._meeting(11, [])
        self._meeting(12, [], kind='team_meeting')
        rows = self.api.get(RECORDS, {'type': 'meeting', 'subtype': 'one_on_one'}).data['results']
        self.assertEqual([row['record_id'] for row in rows], [one.pk])
        self.assertEqual(self.api.get(RECORDS, {'type': 'meeting', 'subtype': 'nope'}).status_code, 400)

    def test_totals_are_for_a_pm_and_a_paired_leader_only(self):
        self.assertEqual(self.api.get(TOTALS, {'line_manager_id': self.emp.pk}).status_code, 404)
        self.api.force_authenticate(self.lm)
        self.assertEqual(self.api.get(TOTALS).status_code, 403)
