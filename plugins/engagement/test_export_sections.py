"""Engagement rows reach the TL scorecard export through the export_sections hook."""
from datetime import date, datetime
from zoneinfo import ZoneInfo

from django.test import TestCase

from core.utils import export_sections
from plugins.engagement.export_sections import leader_summary_rows
from plugins.engagement.plugin import EngagementPlugin
from plugins.engagement.services import compute_tl_metric
from plugins.engagement.test_closure_penalty import _clock
from plugins.engagement.test_engagement import _join, _make_client, _make_overtime, _make_team, _make_user
from plugins.engagement.test_engagement_sla import _at

TIRANE = ZoneInfo('Europe/Tirane')
OCT = date(2026, 10, 1)
SNAPSHOT_MOMENT = datetime(2026, 11, 4, 12, 0, tzinfo=TIRANE)


class EngagementExportRowsTests(TestCase):
    def setUp(self):
        self.leader = _make_user('export_leader')
        self.team = _make_team('Export Team', 'EXP', leader=self.leader)
        self.member = _make_user('export_member')
        _join(self.member, self.team)
        day = OCT.replace(day=9)
        _make_overtime(self.member, day, _at(day, 10), status='approved', client=_make_client(),
                       approved_by=self.leader, approved_at=_at(day, 11))
        with _clock(SNAPSHOT_MOMENT):
            compute_tl_metric(self.leader, self.team, OCT)

    def test_month_rows_carry_engagement_figures_and_no_target(self):
        rows = leader_summary_rows(self.leader, OCT, 'month')
        by_metric = {row['metric']: row for row in rows}
        self.assertEqual(by_metric['Approval rate']['value'], 100.0)
        self.assertEqual(by_metric['Decisions judged']['value'], 1)
        self.assertEqual({row['area'] for row in rows}, {'Engagement'})
        self.assertTrue(all(row['target'] is None and row['status'] == '—' for row in rows))

    def test_year_rows_sum_the_months_of_the_year(self):
        by_metric = {row['metric']: row for row in leader_summary_rows(self.leader, OCT, 'year')}
        self.assertEqual(by_metric['Decisions judged']['value'], 1)

    def test_no_snapshots_means_no_rows(self):
        other = _make_user('export_no_data')
        self.assertEqual(leader_summary_rows(other, OCT, 'year'), [])

    def test_plugin_ready_registers_the_provider(self):
        # ready() is idempotent (signals use dispatch_uid); disable() is not called here
        # because it would disconnect the signals for every other test in the process.
        EngagementPlugin().ready()
        rows = export_sections.rows_for(self.leader, OCT, 'month')
        self.assertTrue(any(row['metric'] == 'Approval rate' for row in rows))

    def test_unregistered_provider_contributes_no_rows(self):
        export_sections.unregister('engagement')
        try:
            self.assertEqual(export_sections.rows_for(self.leader, OCT, 'month'), [])
        finally:
            EngagementPlugin().ready()
