"""The year-close set also carries the scorecard, EPR, engagement and evidence of the year."""
import io
import zipfile
from datetime import date
from unittest.mock import patch

from django.contrib.auth.models import User
from django.utils import timezone
from openpyxl import load_workbook

from apps.users.models import HbprAlbanianTlAssignment
from plugins.engagement.models import TLApprovalMetric
from plugins.tl_scorecard.models import (
    EPRCycle, EPRStageRecord, HbprGovernanceEvidence, IdleFlag, Meeting, MeetingConfidential,
    MeetingPlanSkip, OneOnOneSkip, ScorecardMonthSnapshot,
)
from plugins.year_close.services import archive_sets  # noqa: F401  bind before any patch
from plugins.year_close.services.closer import close_year
from plugins.year_close.services.readiness import check_year_readiness
from plugins.year_close.services.retention import live_count
from plugins.year_close.test_year_close import YearCloseFixture


class ArchiveSetsTests(YearCloseFixture):
    def setUp(self):
        super().setUp()
        self.hbpr = User.objects.create_user(username='yc_hbpr', password='x')
        self.assignment = HbprAlbanianTlAssignment.objects.create(
            hbpr=self.hbpr, albanian_tl=self.tl, cadence='weekly', effective_from=date(2020, 1, 1))
        cycle = EPRCycle.objects.create(
            user=self.member, year=self.year, mid_year_completed_at=timezone.now())
        EPRStageRecord.objects.create(
            cycle=cycle, stage='mid_year', summary='=cmd|evil', recorded_by=self.tl,
            hbpr_present=True, shared_with_employee=True)
        for month in (3, 12):
            ScorecardMonthSnapshot.objects.create(
                leader=self.tl, month=date(self.year, month, 1), member_ids=[self.member.id],
                payload={'x': month}, computed_at=timezone.now())
        TLApprovalMetric.objects.create(
            leader=self.tl, team=self.team, month=date(self.year, 3, 1), team_size=1,
            computed_at=timezone.now())
        HbprGovernanceEvidence.objects.create(
            assignment=self.assignment, kind='epr_mid_year', reporting_year=self.year,
            occurred_on=date(self.year, 7, 1), recorded_by=self.tl)
        IdleFlag.objects.create(
            employee=self.member, flagged_by=self.tl, flagged_on=date(self.year, 5, 5))

    def _company(self, snapshot):
        path = self.root / f'{self.year}/company_{self.year}.zip'
        self.assertTrue(path.exists(), snapshot.readiness)
        return zipfile.ZipFile(path)

    def _sheets(self, archive, name):
        workbook = load_workbook(io.BytesIO(archive.read(name)))
        return {ws.title: [[c for c in row] for row in ws.iter_rows(values_only=True)]
                for ws in workbook.worksheets}

    def test_company_zip_carries_epr_and_leader_history(self):
        snapshot = close_year(self.year)
        self.assertEqual(snapshot.status, 'ready', snapshot.readiness)
        with self._company(snapshot) as archive:
            self.assertIn('scorecard/epr.xlsx', archive.namelist())
            self.assertIn('scorecard/leaders.xlsx', archive.namelist())
            epr = self._sheets(archive, 'scorecard/epr.xlsx')
            leaders = self._sheets(archive, 'scorecard/leaders.xlsx')
            manifest = __import__('json').loads(archive.read('MANIFEST.json'))
        flat = str(epr)
        self.assertIn('yc_member', flat)
        summaries = [row[-1] for row in epr['Stage records'][1:]]
        self.assertEqual(summaries, ["'=cmd|evil"])  # neutralised, never a live formula
        self.assertEqual(len(leaders['Scorecard months']) - 1, 2)
        self.assertEqual(len(leaders['Engagement months']) - 1, 1)
        self.assertIn('yc_member', str(leaders['Governance evidence']))  # attended employee
        self.assertIn('yc_member', str(leaders['Leader records']))
        self.assertEqual(manifest['counts']['epr_cycles'], 1)
        self.assertEqual(manifest['counts']['scorecard_months'], 2)

    def test_a_missing_december_snapshot_blocks_the_close(self):
        ScorecardMonthSnapshot.objects.filter(month=date(self.year, 12, 1)).delete()
        readiness = check_year_readiness(self.year)
        self.assertTrue(any('December' in b for b in readiness['blockers']), readiness)
        self.assertEqual(close_year(self.year).status, 'blocked')

    def test_a_year_without_scorecard_data_still_closes(self):
        ScorecardMonthSnapshot.objects.all().delete()
        snapshot = close_year(self.year)
        self.assertEqual(snapshot.status, 'ready', snapshot.readiness)

    def test_a_disabled_scorecard_plugin_adds_nothing_and_blocks_nothing(self):
        with patch('plugins.year_close.services.readiness.plugin_available', return_value=False), \
                patch('plugins.year_close.services.archive_sets.plugin_available', return_value=False):
            snapshot = close_year(self.year)
            self.assertEqual(snapshot.status, 'ready', snapshot.readiness)
            with self._company(snapshot) as archive:
                self.assertNotIn('scorecard/epr.xlsx', archive.namelist())


class MeetingArchiveTests(YearCloseFixture):
    """Meetings and skipped meetings in the leader history (LM meetings refactor 2.4)."""

    def setUp(self):
        super().setUp()
        self.other = User.objects.create_user(username='yc_other_lm', password='x')
        IdleFlag.objects.create(
            employee=self.member, flagged_by=self.tl, flagged_on=date(self.year, 5, 5))
        squad = Meeting.objects.create(
            meeting_type='team_meeting', organizer=self.tl, team=self.team,
            occurred_on=date(self.year, 4, 1), notes='private-notes-marker', shared_summary='squad minutes')
        one_on_one = Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.tl, counterparty=self.member,
            occurred_on=date(self.year, 4, 2), notes='private-notes-marker', template_version=1)
        MeetingConfidential.objects.create(meeting=one_on_one, key_signals='confidential-marker')
        MeetingConfidential.objects.create(meeting=squad, escalation_topic='confidential-marker')
        OneOnOneSkip.objects.create(
            leader=self.tl, employee=self.member, slot_date=date(self.year, 6, 1),
            reason='skip-reason-marker')
        MeetingPlanSkip.objects.create(
            leader=self.tl, meeting_type='team_meeting', team=self.team,
            slot_date=date(self.year, 6, 2), reason='')
        OneOnOneSkip.objects.create(
            leader=self.other, employee=self.member, slot_date=date(self.year, 6, 3),
            reason='skip-reason-marker')
        OneOnOneSkip.objects.create(
            leader=self.tl, employee=self.member, slot_date=date(self.year + 1, 1, 5),
            reason='skip-reason-marker')

    def _leaders(self, leader_id=None):
        data, counts = archive_sets.leaders_workbook(self.year, leader_id)
        workbook = load_workbook(io.BytesIO(data))
        return {ws.title: [list(row) for row in ws.iter_rows(values_only=True)]
                for ws in workbook.worksheets}, counts

    def test_a_skipped_squad_meeting_without_a_team_is_listed(self):
        MeetingPlanSkip.objects.create(
            leader=self.tl, meeting_type='team_meeting', slot_date=date(self.year, 6, 4), reason='x')
        sheets, _ = self._leaders(self.tl.id)
        self.assertIn('All direct reports', [row[2] for row in sheets['Skipped meetings']])

    def test_meeting_rows_carry_the_label_and_the_team(self):
        sheets, _ = self._leaders(self.tl.id)
        header, *rows = sheets['Leader records']
        self.assertEqual(header[-1], 'Team')
        teams = {row[0]: row[-1] or '' for row in rows}
        self.assertEqual(teams, {
            'Idle flag': '', 'Meeting (1-on-1)': '', 'Meeting (Squad meeting)': self.team.name})

    def test_skipped_meetings_sheet_says_only_that_a_reason_was_given(self):
        sheets, _ = self._leaders()
        header, *rows = sheets['Skipped meetings']
        self.assertEqual(header, ['Type', 'Line Manager', 'With', 'Date', 'Reason given'])
        tl, other = archive_sets._name(self.tl), archive_sets._name(self.other)
        member = archive_sets._name(self.member)
        self.assertEqual(sorted(rows, key=lambda row: row[3]), [
            ['1-on-1', tl, member, f'{self.year}-06-01', 'Yes'],
            ['Squad meeting', tl, self.team.name, f'{self.year}-06-02', 'No'],
            ['1-on-1', other, member, f'{self.year}-06-03', 'Yes'],
        ])

    def test_one_leaders_export_has_only_their_skips(self):
        sheets, _ = self._leaders(self.other.id)
        self.assertEqual([row[3] for row in sheets['Skipped meetings'][1:]], [f'{self.year}-06-03'])

    def test_skips_are_not_counted(self):
        _, counts = self._leaders()
        self.assertEqual(
            set(counts),
            {'scorecard_months', 'engagement_months', 'governance_evidence', 'leader_records'})
        self.assertEqual(counts['leader_records'], 3)
        self.assertEqual(counts['leader_records'], live_count(self.year, 'leader_records'))

    def test_minutes_longer_than_a_cell_go_on_in_the_next_row(self):
        # The purge deletes the original, so nothing may be cut in silence.
        text = 'start ' + 'x' * (2 * archive_sets.CELL_LIMIT) + ' end'
        Meeting.objects.filter(shared_summary='squad minutes').update(shared_summary=text)
        sheets, counts = self._leaders(self.tl.id)
        rows = [row for row in sheets['Leader records'][1:] if row[0].startswith('Meeting (Squad')]
        self.assertEqual(''.join(row[5] for row in rows), text)
        self.assertEqual([row[0].endswith('continued') for row in rows], [False, True, True])
        self.assertEqual(len({(row[1], row[3], row[6]) for row in rows}), 1)
        self.assertEqual(counts['leader_records'], 3)

    def test_private_text_is_nowhere_in_the_workbook(self):
        sheets, _ = self._leaders()
        for marker in ('private-notes-marker', 'confidential-marker', 'skip-reason-marker'):
            self.assertNotIn(marker, str(sheets))


class DecemberRuleTests(YearCloseFixture):
    """Only leaders the freeze job can still snapshot are required (audit 2026-11-17 H3)."""

    def test_a_former_leader_is_a_warning_not_a_blocker(self):
        from django.utils import timezone
        from plugins.tl_scorecard.models import ScorecardMonthSnapshot
        from plugins.tl_scorecard.snapshots import freeze_scorecard_months
        from plugins.year_close.services.readiness import check_year_readiness

        former = User.objects.create_user(username='yc_former_leader', password='x')
        ScorecardMonthSnapshot.objects.create(
            leader=former, month=date(self.year, 6, 1), member_ids=[], payload={},
            computed_at=timezone.now())
        freeze_scorecard_months(month=date(self.year, 12, 1))
        readiness = check_year_readiness(self.year)
        self.assertFalse(any('December' in b for b in readiness['blockers']), readiness['blockers'])
        self.assertTrue(any('former leader' in w for w in readiness['warnings']), readiness['warnings'])

    def test_a_current_leader_without_december_still_blocks(self):
        from django.utils import timezone
        from plugins.tl_scorecard.models import ScorecardMonthSnapshot
        from plugins.year_close.services.readiness import check_year_readiness

        ScorecardMonthSnapshot.objects.create(
            leader=self.tl, month=date(self.year, 6, 1), member_ids=[], payload={},
            computed_at=timezone.now())
        blockers = check_year_readiness(self.year)['blockers']
        self.assertTrue(any('December' in b for b in blockers), blockers)
