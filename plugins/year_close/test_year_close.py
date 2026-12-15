"""Year close engine (plan Y3): readiness, build, retry, completeness, hashes."""
import json
import shutil
import tempfile
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import TestCase, override_settings

from apps.leave_management.models import LeaveRequest
from apps.overtime.models import Client, OvertimeLog
from apps.standby.models import StandbyLog
from apps.users.models import ClosedYear, Team, TeamMembership
from apps.users.services.approval_periods import clear_closed_year_cache
from core.utils.timezone_local import business_today
from plugins.year_close.models import YearSnapshot, YearSnapshotFile
from plugins.year_close.services import builder
from plugins.year_close.services.closer import close_year, latest_snapshot
from plugins.year_close.services.readiness import check_year_readiness
from core.utils.clock_testing import pin_clock

# The fixture closes "last year", which may only close from 1 February: unpinned, every
# test failed each January. Pin the app clock outside January (review 2026-12-15 F-9-02).
CLOCK_TODAY = date(2026, 12, 15)


class YearCloseFixture(TestCase):
    """A finished year with one TL, one team and one member."""

    def setUp(self):
        self.addCleanup(pin_clock(CLOCK_TODAY))
        clear_closed_year_cache()
        self.addCleanup(clear_closed_year_cache)

        self.root = Path(tempfile.mkdtemp(prefix='year-close-'))
        self.addCleanup(shutil.rmtree, self.root, True)
        override = override_settings(SNAPSHOT_ROOT=self.root)
        override.enable()
        self.addCleanup(override.disable)

        self.today = business_today()
        self.year = self.today.year - 1
        self.work_date = date(self.year, 6, 10)

        self.tl = User.objects.create_user(username='yc_tl', password='x')
        self.member = User.objects.create_user(username='yc_member', password='x')
        self.outsider = User.objects.create_user(username='yc_outsider', password='x')
        self.client_row = Client.objects.create(name='YC Client', code='YCC')

        self.team = Team.objects.create(name='YC Team', code='YCT', team_leader=self.tl)
        TeamMembership.objects.create(
            user_profile=self.member.profile, team=self.team, is_primary_team=True,
        )
        # `is_team_leader` is derived (role/led team), never assigned: the
        # team_leader FK above and the italian_tl FK below are the real sources.
        member_profile = self.member.profile
        member_profile.italian_tl = self.tl
        member_profile.save(update_fields=['italian_tl'])

    def add_overtime(self, user=None, status='rejected'):
        return OvertimeLog.objects.create(
            user=user or self.member, client=self.client_row, date=self.work_date,
            hours=2, status=status,
        )

    def add_standby(self, user=None, status='rejected'):
        return StandbyLog.objects.create(
            user=user or self.member, date=self.work_date, hours=2, status=status,
        )

    def add_leave(self, user=None, status='approved'):
        return LeaveRequest.objects.create(
            user=user or self.member, start_date=self.work_date,
            end_date=self.work_date + timedelta(days=1),
            request_type='vacation', status=status, days_counted=2,
        )



class CloserRaceTests(YearCloseFixture):
    """Concurrency and retry semantics of the close orchestration."""

    def test_two_workers_that_both_see_no_snapshot_do_not_crash(self):
        # Both workers read "no row yet" and both try to create version 1: the
        # unique (year, version) constraint must turn the second into a no-op,
        # not an IntegrityError.
        from plugins.year_close.services import closer

        with patch.object(closer, 'latest_snapshot', return_value=None):
            first = closer._lock_snapshot(self.year, retry=False)
        with patch.object(closer, 'latest_snapshot', return_value=None):
            second = closer._lock_snapshot(self.year, retry=False)
        self.assertEqual(first[0].version, second[0].version)
        self.assertTrue(first[1])
        self.assertFalse(second[1], 'the loser of the race must not also build')

    def test_the_scheduler_never_rebuilds_a_ready_year(self):
        # The hourly job must stay cheap when nothing is due: a ready year is
        # answered from the row, without entering the build at all.
        from plugins.year_close.services import closer

        self.add_overtime(status='rejected')
        close_year(self.year)
        with patch.object(closer, 'close_year') as mock_close:
            closer.process_close_year()
        mock_close.assert_not_called()

    def test_a_file_row_whose_bundle_no_longer_exists_is_dropped(self):
        self.add_overtime(status='rejected')
        snapshot = close_year(self.year)
        self.assertEqual(snapshot.status, 'ready', snapshot.readiness)

        # A bundle that disappeared (team deleted, structure changed) must not
        # keep the set looking complete.
        stale = YearSnapshotFile.objects.create(
            snapshot=snapshot, kind='team', leader_name='gone', team_name='GONE',
            relative_path=f'{self.year}/gone__GONE.zip', status='ready',
            size=10, sha256='a' * 64,
        )
        retried = close_year(self.year, retry=True)
        self.assertEqual(retried.status, 'ready', retried.readiness)
        self.assertFalse(YearSnapshotFile.objects.filter(pk=stale.pk).exists())

        manifest = json.loads((self.root / str(self.year) / 'MANIFEST.json').read_text('utf-8'))
        self.assertNotIn(
            f'{self.year}/gone__GONE.zip', [entry['path'] for entry in manifest['files']]
        )


class GuardTests(YearCloseFixture):
    """Optional-plugin guards must be ImportError-only, per the repo's own rule."""

    def test_plugin_import_guards_do_not_swallow_real_bugs(self):
        for path in (
            'plugins/year_close/services/readiness.py',
            'plugins/year_close/services/builder.py',
        ):
            source = Path(path).read_text(encoding='utf-8')
            self.assertNotIn(
                'except Exception', source,
                f'{path}: an optional-plugin guard must catch ImportError only, '
                'or a bug inside the plugin reads as "plugin disabled"',
            )

    def test_payslip_files_are_named_by_username_and_month(self):
        from unittest.mock import Mock

        line = Mock()
        line.user.username = 'yc_member'
        line.pk = 5
        line.run.year, line.run.month = 2025, 3
        self.assertEqual(builder._payslip_name(line), 'payslips/yc_member/2025-03.pdf')


class PayslipNamingTests(YearCloseFixture):
    """One payslip per person per month, never one per person (audit 2026-11-17 H1)."""

    def test_every_monthly_payslip_of_a_person_is_kept(self):
        import zipfile
        from unittest.mock import Mock

        lines = []
        for month in (1, 2, 3):
            line = Mock()
            line.pk = month
            line.user.username = 'yc_member'
            line.run.year, line.run.month = self.year, month
            lines.append(line)
        bundle = {
            'kind': 'team', 'leader_name': 'yc_tl', 'team_name': 'YCT',
            'member_ids': [self.member.id], 'ot_ids': {'overtime': [], 'standby': []},
            'leader_id': self.tl.id, 'team_id': self.team.id,
        }
        with patch.object(builder, '_finalized_lines', return_value=lines), patch(
            'plugins.payroll.services.export_service.generate_payslip_pdfs',
            side_effect=lambda lines: {line.pk: f'pdf-{line.run.month}'.encode() for line in lines},
        ), patch('core.utils.pdf_render.renderer_healthy', return_value=True):
            path, counts = builder.build_bundle(self.year, bundle, [])
        with zipfile.ZipFile(path) as archive:
            names = sorted(n for n in archive.namelist() if n.startswith('payslips/'))
            self.assertEqual(archive.read(names[0]), b'pdf-1')
        self.assertEqual(counts['payslips'], 3)
        self.assertEqual(names, [
            f'payslips/yc_member/{self.year}-01.pdf', f'payslips/yc_member/{self.year}-02.pdf',
            f'payslips/yc_member/{self.year}-03.pdf',
        ])

class ReadinessTests(YearCloseFixture):
    def test_a_year_before_february_is_blocked(self):
        readiness = check_year_readiness(business_today().year)
        self.assertTrue(any('February' in blocker for blocker in readiness['blockers']))

    def test_a_clean_year_has_no_blockers(self):
        self.add_overtime(status='rejected')
        self.assertEqual(check_year_readiness(self.year)['blockers'], [])

    def test_pending_overtime_blocks(self):
        self.add_overtime(status='pending')
        blockers = check_year_readiness(self.year)['blockers']
        self.assertTrue(any('overtime' in b and 'pending' in b for b in blockers))

    def test_pending_standby_blocks(self):
        self.add_standby(status='pending')
        blockers = check_year_readiness(self.year)['blockers']
        self.assertTrue(any('standby' in b and 'pending' in b for b in blockers))

    def test_pending_leave_overlapping_the_year_blocks(self):
        self.add_leave(status='pending')
        blockers = check_year_readiness(self.year)['blockers']
        self.assertTrue(any('leave' in b for b in blockers))

    def give_wage(self, user):
        from decimal import Decimal

        from plugins.payroll.models import WageAssignment

        WageAssignment.objects.create(
            user=user, gross_monthly_wage=Decimal('1000'), effective_from=date(self.year, 1, 1),
        )

    def test_approved_overtime_outside_finalized_payroll_blocks(self):
        self.give_wage(self.member)
        self.add_overtime(status='approved')
        blockers = check_year_readiness(self.year)['blockers']
        self.assertTrue(any('finalized payroll' in b for b in blockers))

    def test_approved_rows_of_people_payroll_never_pays_are_a_warning(self):
        """Owner decision D1 (audit 2026-11-17 H2): never a blocker, always named."""
        from apps.permissions.services.role_service import assign_role

        boss = User.objects.create_superuser('yc_boss', 'b@x.test', 'x')
        manager = User.objects.create_user(username='yc_manager', password='x')
        assign_role(manager, 'italian_tl')
        gone = User.objects.create_user(username='yc_gone', password='x')
        self.give_wage(gone)
        gone.is_active = False
        gone.save(update_fields=['is_active'])
        for user in (boss, manager, gone, self.member):  # member has no wage
            self.add_overtime(user=user, status='approved')
        self.add_standby(user=manager, status='approved')

        readiness = check_year_readiness(self.year)
        self.assertFalse(any('finalized payroll' in b for b in readiness['blockers']),
                         readiness['blockers'])
        warning = next(w for w in readiness['warnings'] if 'payroll never pays' in w)
        self.assertIn('5 approved', warning)
        for label in ('superuser', 'Manager', 'deactivated', 'no wage'):
            self.assertIn(label, warning)

    def test_a_draft_payroll_run_blocks(self):
        from plugins.payroll.models import PayrollRuleSet, PayrollRun

        rule_set = PayrollRuleSet.objects.create(
            name='YC rules', effective_from=date(self.year, 1, 1),
        )
        PayrollRun.objects.create(year=self.year, month=6, status='draft', rule_set=rule_set)
        blockers = check_year_readiness(self.year)['blockers']
        self.assertTrue(any('draft payroll run' in b for b in blockers))

    def test_payroll_checks_are_skipped_when_the_plugin_is_unavailable(self):
        self.add_overtime(status='approved')
        with patch(
            'plugins.year_close.services.readiness._payroll_models', return_value=None,
        ):
            readiness = check_year_readiness(self.year)
        self.assertFalse(any('payroll' in b for b in readiness['blockers']))

    def test_unfinished_epr_and_settlement_are_warnings_not_blockers(self):
        self.add_overtime(status='rejected')
        readiness = check_year_readiness(self.year)
        self.assertEqual(readiness['blockers'], [])
        self.assertIsInstance(readiness['warnings'], list)


class BuildTests(YearCloseFixture):
    def test_a_blocked_year_writes_no_snapshot_files_and_no_lock(self):
        self.add_overtime(status='pending')
        snapshot = close_year(self.year)
        self.assertEqual(snapshot.status, 'blocked')
        self.assertTrue(snapshot.readiness['blockers'])
        self.assertEqual(snapshot.files.count(), 0)
        self.assertFalse(ClosedYear.objects.filter(year=self.year).exists())

    def test_a_ready_year_writes_the_set_and_freezes_the_year(self):
        self.add_overtime(status='rejected')
        self.add_standby(status='rejected')
        self.add_leave(status='approved')

        snapshot = close_year(self.year)
        self.assertEqual(snapshot.status, 'ready', snapshot.readiness)
        self.assertTrue(ClosedYear.objects.filter(year=self.year).exists())

        paths = {row.relative_path for row in snapshot.files.all()}
        self.assertIn(f'{self.year}/company_{self.year}.zip', paths)
        self.assertIn(f'{self.year}/MANIFEST.json', paths)
        self.assertTrue(any(path.startswith(f'{self.year}/yc_tl__YCT') for path in paths))
        for row in snapshot.files.all():
            self.assertTrue((self.root / row.relative_path).exists(), row.relative_path)
            self.assertEqual(row.status, 'ready')

        closed = ClosedYear.objects.get(year=self.year)
        self.assertEqual(closed.snapshot_ref, f'{self.year}/v{snapshot.version}')

    def test_closing_twice_is_idempotent(self):
        self.add_overtime(status='rejected')
        first = close_year(self.year)
        second = close_year(self.year)
        self.assertEqual(first.pk, second.pk)
        self.assertEqual(YearSnapshot.objects.filter(year=self.year).count(), 1)

    def test_the_set_manifest_matches_every_file_hash(self):
        self.add_overtime(status='rejected')
        snapshot = close_year(self.year)
        self.assertEqual(snapshot.status, 'ready', snapshot.readiness)

        manifest = json.loads((self.root / str(self.year) / 'MANIFEST.json').read_text('utf-8'))
        self.assertEqual(manifest['year'], self.year)
        self.assertTrue(manifest['files'])
        for entry in manifest['files']:
            path = self.root / entry['path']
            self.assertTrue(path.exists(), entry['path'])
            self.assertEqual(builder.sha256_file(path), entry['sha256'], entry['path'])

        digest = (self.root / str(self.year) / 'MANIFEST.sha256').read_text('utf-8')
        self.assertTrue(digest.startswith(builder.sha256_file(self.root / str(self.year) / 'MANIFEST.json')))

    def test_a_bundle_zip_carries_its_own_manifest_and_counts(self):
        self.add_overtime(status='rejected')
        close_year(self.year)
        bundle = next(
            self.root.glob(f'{self.year}/yc_tl__YCT*.zip'),
        )
        import zipfile

        with zipfile.ZipFile(bundle) as archive:
            names = set(archive.namelist())
            self.assertIn('MANIFEST.json', names)
            manifest = json.loads(archive.read('MANIFEST.json'))
        self.assertEqual(manifest['counts']['overtime'], 1)
        self.assertEqual(manifest['bundle']['leader'], 'yc_tl')
        self.assertEqual(manifest['bundle']['team'], 'YCT')

    def test_a_user_outside_every_pair_lands_in_the_unassigned_bundle(self):
        self.add_overtime(user=self.outsider, status='rejected')
        snapshot = close_year(self.year)
        self.assertEqual(snapshot.status, 'ready', snapshot.readiness)
        self.assertTrue(
            snapshot.files.filter(kind='unassigned').exists(),
            'an outsider with rows must still be in the set',
        )

    def test_completeness_gap_blocks_the_build(self):
        self.add_overtime(status='rejected')
        with patch(
            'plugins.year_close.services.builder.bundles_for_year', return_value=[],
        ):
            snapshot = close_year(self.year)
        self.assertEqual(snapshot.status, 'failed')
        self.assertIn('belong to no bundle', snapshot.readiness.get('error', ''))
        self.assertFalse(ClosedYear.objects.filter(year=self.year).exists())

    def test_retry_rebuilds_only_the_failed_file(self):
        self.add_overtime(status='rejected')
        real_build = builder.build_bundle
        calls = {'n': 0}
        state = {'failed_once': False}

        def flaky(year, bundle, warnings):
            calls['n'] += 1
            if not state['failed_once']:
                state['failed_once'] = True
                raise RuntimeError('disk full')
            return real_build(year, bundle, warnings)

        # The patch stays active across both calls: it fails the first build and
        # succeeds afterwards, which is what a real transient failure looks like.
        with patch('plugins.year_close.services.builder.build_bundle', side_effect=flaky):
            snapshot = close_year(self.year)
            self.assertEqual(snapshot.status, 'failed')
            self.assertEqual(snapshot.files.filter(status='failed').count(), 1)

            calls['n'] = 0
            retried = close_year(self.year, retry=True)
        self.assertEqual(
            retried.status, 'ready',
            [(row.relative_path, row.status, row.error) for row in retried.files.all()],
        )
        self.assertEqual(calls['n'], 1, 'only the failed bundle is rebuilt')
        self.assertTrue(ClosedYear.objects.filter(year=self.year).exists())

    def test_the_command_closes_last_year_by_default(self):
        self.add_overtime(status='rejected')
        call_command('close_year', verbosity=0)
        self.assertEqual(latest_snapshot(self.year).status, 'ready')

    def test_the_command_refuses_a_year_that_has_not_finished(self):
        with self.assertRaises(Exception):
            call_command('close_year', year=business_today().year, verbosity=0)

class PairQueryBudgetTests(YearCloseFixture):
    """Bundle discovery must not run a query per (leader, team) pair."""

    def _measure(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        with CaptureQueriesContext(connection) as captured:
            builder.bundles_for_year(self.year)
        return len(captured)

    def _add_pair(self, index):
        leader = User.objects.create_user(username=f'yc_tl_{index}', password='x')
        member = User.objects.create_user(username=f'yc_member_{index}', password='x')
        team = Team.objects.create(
            name=f'YC Team {index}', code=f'YCT{index}', team_leader=leader,
        )
        TeamMembership.objects.create(
            user_profile=member.profile, team=team, is_primary_team=True,
        )
        profile = member.profile
        profile.italian_tl = leader
        profile.save(update_fields=['italian_tl'])
        self.add_overtime(user=member, status='rejected')

    def test_the_query_count_is_bounded_when_pairs_are_added(self):
        self.add_overtime(status='rejected')
        baseline = self._measure()
        for index in range(3):
            self._add_pair(index)
        grown = self._measure()
        # A few per-leader lookups are expected; a per-pair query is not.
        self.assertLessEqual(
            grown, baseline + 12,
            f'{grown} queries for 4 pairs vs {baseline} for 1: discovery scales with pairs',
        )

class ManagedMembersParityTests(YearCloseFixture):
    """The batched lookup must return exactly what core's per-profile helper does."""

    def test_managed_members_match_core(self):
        # A second leader with a led team and a direct FK member, so all three
        # sources of get_team_member_ids() are exercised.
        other_leader = User.objects.create_user(username='yc_tl_2', password='x')
        direct = User.objects.create_user(username='yc_direct', password='x')
        team_member = User.objects.create_user(username='yc_teammate', password='x')
        other_team = Team.objects.create(
            name='YC Team 2', code='YCT2', team_leader=other_leader,
        )
        TeamMembership.objects.create(
            user_profile=team_member.profile, team=other_team, is_primary_team=True,
        )
        profile = direct.profile
        profile.albanian_tl = other_leader
        profile.save(update_fields=['albanian_tl'])

        leaders = [self.tl, other_leader]
        batched = builder.managed_member_ids_bulk([leader.pk for leader in leaders])
        for leader in leaders:
            self.assertEqual(
                batched[leader.pk], set(leader.profile.get_team_member_ids()),
                f'mismatch for {leader.username}',
            )


class BlockedYearTests(YearCloseFixture):
    """A blocked year is announced once, logged once per change, never abandoned (H4)."""

    def test_repeated_blocked_ticks_write_one_audit_row_and_one_notice(self):
        from apps.reports.models import AuditLog

        self.add_overtime(status='pending')
        with patch('plugins.year_close.notification_types.YearCloseAttentionNotice.dispatch') as dispatch,                 self.captureOnCommitCallbacks(execute=True):
            close_year(self.year)
            close_year(self.year)
        self.assertEqual(AuditLog.objects.filter(
            extra_data__operation='year_close_blocked').count(), 1)
        self.assertEqual(dispatch.call_count, 1)
        self.assertEqual(dispatch.call_args.args[0]['year'], self.year)

    def test_a_new_blocker_is_announced_again(self):
        self.add_overtime(status='pending')
        with patch('plugins.year_close.notification_types.YearCloseAttentionNotice.dispatch') as dispatch,                 self.captureOnCommitCallbacks(execute=True):
            close_year(self.year)
            self.add_standby(status='pending')
            close_year(self.year)
        self.assertEqual(dispatch.call_count, 2)

    def test_the_notice_goes_to_active_superusers_only(self):
        from plugins.year_close.notification_types import YearCloseAttentionNotice

        User.objects.create_superuser('yc_su', 'su@x.test', 'x')
        User.objects.create_user('yc_staff', password='x', is_staff=True)
        names = {u.username for u in YearCloseAttentionNotice().recipients({})}
        self.assertEqual(names, {'yc_su'})

    def test_an_older_started_year_is_still_retried_by_the_scheduler(self):
        from plugins.year_close.services import closer

        older = self.year - 1
        YearSnapshot.objects.create(year=older, version=1, status='blocked')
        with patch.object(closer, 'close_year') as close:
            closer.process_close_year()
        self.assertEqual(sorted(call.args[0] for call in close.call_args_list), [older, self.year])

    def test_a_never_started_older_year_is_left_to_the_command(self):
        from plugins.year_close.services import closer

        with patch.object(closer, 'close_year') as close:
            closer.process_close_year()
        self.assertEqual([call.args[0] for call in close.call_args_list], [self.year])


class BundleNameCollisionTests(YearCloseFixture):
    """Two bundles never share a file name (audit 2026-11-17 M3)."""

    def bundle(self, leader_id, leader, team_id, team):
        return {'kind': 'team', 'leader_id': leader_id, 'leader_name': leader,
                'team_id': team_id, 'team_name': team, 'member_ids': [],
                'ot_ids': {'overtime': [], 'standby': []}}

    def test_names_that_clean_to_the_same_text_get_their_ids(self):
        bundles = [self.bundle(1, 'a@b', 7, 'X Y'), self.bundle(2, 'a_b', 8, 'X_Y'),
                   self.bundle(3, 'carol', 9, 'OPS')]
        builder.assign_filenames(bundles)
        names = [builder.bundle_filename(b) for b in bundles]
        self.assertEqual(names, ['a_b__X_Y__1-7.zip', 'a_b__X_Y__2-8.zip', 'carol__OPS.zip'])

    def test_bundles_for_year_names_are_unique(self):
        self.add_overtime(status='rejected')
        names = [builder.bundle_filename(b) for b in builder.bundles_for_year(self.year)]
        self.assertEqual(len(names), len(set(names)))


class ChangedDuringBuildTests(YearCloseFixture):
    """A row written while the set is built fails the set; the next run rebuilds (M4)."""

    def test_a_row_added_mid_build_fails_the_set_and_the_retry_catches_it(self):
        self.add_overtime(status='rejected')
        real_build = builder.build_bundle
        added = []

        def build_then_write(year, bundle, warnings):
            result = real_build(year, bundle, warnings)
            if not added:
                added.append(self.add_overtime(status='rejected'))
            return result

        with patch.object(builder, 'build_bundle', side_effect=build_then_write):
            first = close_year(self.year)
        self.assertEqual(first.status, 'failed')
        self.assertFalse(ClosedYear.objects.filter(year=self.year).exists())

        second = close_year(self.year)
        self.assertEqual(second.status, 'ready', second.readiness)
        self.assertTrue(ClosedYear.objects.filter(year=self.year).exists())


class YearCloseDressRehearsalTests(YearCloseFixture):
    """A realistic finished year closes, freezes, and survives a reopen (audit 2026-11-17).

    One test, many traps: a Manager and a superuser with approved overtime payroll never
    pays (H2), an employee older than their Line Manager (H5), a leader who stopped
    leading during the year (H3), and a reopen followed by a correction (C1).
    """

    def test_the_year_closes_and_a_reopen_rebuilds_it(self):
        from django.utils import timezone
        from apps.permissions.services.role_service import assign_role
        from apps.users.services.approval_periods import reopen_year
        from plugins.tl_scorecard.models import ScorecardMonthSnapshot
        from plugins.tl_scorecard.snapshots import freeze_scorecard_months

        early = User.objects.create_user(username='dr_early', password='x')
        line_manager = User.objects.create_user(username='dr_line_manager', password='x')
        assign_role(line_manager, 'albanian_tl')
        team = Team.objects.create(name='DR Team', code='DRT', team_leader=line_manager)
        TeamMembership.objects.create(user_profile=early.profile, team=team, is_primary_team=True)
        early.profile.albanian_tl = line_manager
        early.profile.save(update_fields=['albanian_tl'])
        self.add_leave(user=early)
        self.add_overtime(user=early, status='rejected')

        manager = User.objects.create_user(username='dr_manager', password='x')
        assign_role(manager, 'italian_tl')
        self.add_overtime(user=manager, status='approved')
        boss = User.objects.create_superuser('dr_boss', 'dr@x.test', 'x')
        self.add_standby(user=boss, status='approved')

        former = User.objects.create_user(username='dr_former', password='x')
        ScorecardMonthSnapshot.objects.create(
            leader=former, month=date(self.year, 6, 1), member_ids=[], payload={},
            computed_at=timezone.now())
        freeze_scorecard_months(month=date(self.year, 12, 1))

        first = close_year(self.year)
        self.assertEqual(first.status, 'ready', first.readiness)
        self.assertTrue(ClosedYear.objects.filter(year=self.year).exists())
        warnings = ' '.join(first.readiness['warnings'])
        self.assertIn('payroll never pays', warnings)
        self.assertIn('former leader', warnings)
        early_bundles = [
            row.relative_path for row in first.files.filter(kind='team')
            if row.leader_name == 'dr_line_manager'
        ]
        self.assertEqual(early_bundles, [f'{self.year}/dr_line_manager__DRT.zip'])
        self.assertFalse(first.files.filter(leader_name='dr_early').exists())

        reopen_year(self.year, reason='late correction')
        self.add_overtime(user=early, status='rejected')
        second = close_year(self.year)
        self.assertEqual((second.status, second.version), ('ready', 2))
        self.assertTrue(ClosedYear.objects.filter(year=self.year).exists())


RENDER = 'plugins.payroll.services.export_service._render_system_pdf'
HEALTHY = 'core.utils.pdf_render.renderer_healthy'


class BatchPayslipRenderTests(YearCloseFixture):
    """Payslips render through the bounded batch path; a failed render fails the file, never the ZIP (plan §5)."""

    def setUp(self):
        super().setUp()
        self.add_overtime(status='rejected')  # gives the team a bundle to build

    def lines(self, count=5):
        from unittest.mock import Mock

        lines = []
        for number in range(1, count + 1):
            line = Mock()
            line.pk = number
            line.user.username = 'yc_member'
            line.run.pk = 100 + number
            line.run.year, line.run.month = self.year, number
            line.run.period_label = f'{self.year}-{number:02d}'
            lines.append(line)
        return lines

    def finalized_lines(self, lines):
        """Only the team bundle of ``self.member`` has payslips."""
        return lambda year, member_ids: lines if self.member.id in member_ids else []

    def team_bundle(self):
        return {
            'kind': 'team', 'leader_name': 'yc_tl', 'team_name': 'YCT',
            'member_ids': [self.member.id], 'ot_ids': {'overtime': [], 'standby': []},
            'leader_id': self.tl.id, 'team_id': self.team.id,
        }

    @staticmethod
    def pdf(params):
        return f'%PDF-line-{params["line_id"]}'.encode()

    def test_a_succeeding_batch_hashes_the_exact_member_bytes(self):
        import hashlib
        import zipfile

        with patch.object(builder, '_finalized_lines', self.finalized_lines(self.lines())), patch(
            RENDER, side_effect=lambda kind, params, **kw: self.pdf(params),
        ), patch(HEALTHY, return_value=True):
            path, counts = builder.build_bundle(self.year, self.team_bundle(), [])
        self.assertEqual(counts['payslips'], 5)
        with zipfile.ZipFile(path) as archive:
            manifest = json.loads(archive.read('MANIFEST.json'))
            pdf_members = [name for name in archive.namelist() if name.startswith('payslips/')]
            self.assertEqual(len(pdf_members), 5)
            for name in pdf_members:
                self.assertEqual(
                    manifest['files'][name]['sha256'], hashlib.sha256(archive.read(name)).hexdigest(), name,
                )

    def test_a_busy_renderer_is_retried_twice_with_a_fresh_ticket_each_time(self):
        calls, sleeps = [], []

        def flaky(kind, params, **kw):
            calls.append(params['line_id'])
            if len(calls) <= 2:
                from core.utils.pdf_render import RendererBusy

                raise RendererBusy('queue full')
            return self.pdf(params)

        with patch.object(builder, '_finalized_lines', self.finalized_lines(self.lines(1))), patch(
            RENDER, side_effect=flaky,
        ), patch(HEALTHY, return_value=True), patch('time.sleep', side_effect=sleeps.append):
            snapshot = close_year(self.year)
        self.assertEqual(len(calls), 3)
        self.assertEqual(len(sleeps), 2)
        self.assertTrue(2 <= sleeps[0] < 3 and 8 <= sleeps[1] < 9, sleeps)
        self.assertEqual(snapshot.files.filter(kind='team', status='ready').count(), 1)

    def test_an_exhausted_retry_fails_the_file(self):
        from core.utils.pdf_render import RendererTimeout

        calls = []

        def always_late(kind, params, **kw):
            calls.append(1)
            raise RendererTimeout('slow')

        with patch.object(builder, '_finalized_lines', self.finalized_lines(self.lines(1))), patch(
            RENDER, side_effect=always_late,
        ), patch(HEALTHY, return_value=True), patch('time.sleep'):
            snapshot = close_year(self.year)
        self.assertEqual(len(calls), 3, 'one try plus PDF_RENDER_RETRIES retries')
        self.assertEqual(snapshot.status, 'failed')

    def fail_on_third_line(self):
        from core.utils.pdf_render import RenderFailed

        def render(kind, params, **kw):
            if params['line_id'] == 3 and not self.healed:
                raise RenderFailed('wrong marker')
            self.rendered.append(params['line_id'])
            return self.pdf(params)

        return render

    def test_a_hard_failure_fails_only_that_file_and_leaves_no_zip_part_or_lock(self):
        self.healed, self.rendered = False, []
        with patch.object(builder, '_finalized_lines', self.finalized_lines(self.lines())), patch(
            RENDER, side_effect=self.fail_on_third_line(),
        ), patch(HEALTHY, return_value=True), patch('time.sleep') as sleep:
            snapshot = close_year(self.year)
        sleep.assert_not_called()  # RenderFailed is never retried
        self.assertEqual(snapshot.status, 'failed')
        failed = snapshot.files.get(status='failed')
        self.assertEqual(failed.kind, 'team')
        self.assertIn('RenderFailed', failed.error)
        self.assertFalse(list(self.root.rglob('yc_tl__YCT*')), 'no ZIP and no .part for the failed bundle')
        self.assertFalse(ClosedYear.objects.filter(year=self.year).exists())
        self.assertTrue(snapshot.files.filter(kind='company', status='ready').exists())

    def test_retry_rebuilds_only_the_failed_render_file(self):
        self.healed, self.rendered = False, []
        real_company = builder.build_company
        with patch.object(builder, '_finalized_lines', self.finalized_lines(self.lines())), patch(
            RENDER, side_effect=self.fail_on_third_line(),
        ), patch(HEALTHY, return_value=True), patch('time.sleep'):
            close_year(self.year)
            self.healed = True
            with patch.object(builder, 'build_company', side_effect=real_company) as company:
                retried = close_year(self.year, retry=True)
        company.assert_not_called()
        self.assertEqual(retried.status, 'ready', [(r.relative_path, r.error) for r in retried.files.all()])
        self.assertTrue(list(self.root.rglob('yc_tl__YCT*.zip')))
        self.assertFalse(list(self.root.rglob('*.part')))
        self.assertTrue(ClosedYear.objects.filter(year=self.year).exists())

    def test_an_unhealthy_renderer_blocks_the_year(self):
        from plugins.payroll.models import PayrollRuleSet, PayrollRun

        rule_set = PayrollRuleSet.objects.create(name='YC rules', effective_from=date(self.year, 1, 1))
        PayrollRun.objects.create(year=self.year, month=6, status='finalized', rule_set=rule_set)
        with patch(HEALTHY, return_value=False):
            blockers = check_year_readiness(self.year)['blockers']
        self.assertTrue(any('pdf_renderer_unavailable' in blocker for blocker in blockers), blockers)
        with patch(HEALTHY, return_value=True):
            blockers = check_year_readiness(self.year)['blockers']
        self.assertFalse(any('pdf_renderer_unavailable' in blocker for blocker in blockers), blockers)

    def test_a_year_without_payroll_needs_no_renderer(self):
        with patch(HEALTHY, return_value=False):
            blockers = check_year_readiness(self.year)['blockers']
        self.assertFalse(any('pdf_renderer_unavailable' in blocker for blocker in blockers))

    def test_a_renderer_that_dies_before_a_bundle_fails_that_bundle_fast(self):
        with patch.object(builder, '_finalized_lines', self.finalized_lines(self.lines())), patch(
            RENDER,
        ) as render, patch(HEALTHY, return_value=False):
            snapshot = close_year(self.year)
        render.assert_not_called()
        self.assertEqual(snapshot.files.get(kind='team').status, 'failed')

    def test_a_failed_zip_write_leaves_no_part_file(self):
        target = self.root / 'x' / 'broken.zip'

        with patch('zipfile.ZipFile.writestr', side_effect=OSError('disk full')):
            with self.assertRaises(OSError):
                builder._write_zip(target, {'a.txt': b'a'})
        self.assertFalse(target.exists())
        self.assertFalse(list(target.parent.glob('*.part')))

    def test_completion_order_never_changes_the_member_order(self):
        import time
        import zipfile

        def build(delay_for):
            def render(kind, params, **kw):
                time.sleep(delay_for(params['line_id']))
                return self.pdf(params)

            with patch.object(builder, '_finalized_lines', self.finalized_lines(self.lines())), patch(
                RENDER, side_effect=render,
            ), patch(HEALTHY, return_value=True):
                path, _ = builder.build_bundle(self.year, self.team_bundle(), [])
            with zipfile.ZipFile(path) as archive:
                return archive.namelist(), list(json.loads(archive.read('MANIFEST.json'))['files'])

        with override_settings(EXPORT_RENDER_CONCURRENCY=3):
            forward = build(lambda n: 0.01 * n)
            reverse = build(lambda n: 0.01 * (6 - n))
        self.assertEqual(forward, reverse)
        self.assertEqual(
            [name for name in forward[0] if name.startswith('payslips/')],
            [f'payslips/yc_member/{self.year}-{month:02d}.pdf' for month in range(1, 6)],
        )
