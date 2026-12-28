"""
Tests for the TL Engagement Metrics plugin.

Uses APIRequestFactory + direct viewset calls (pattern shared with
control_room/ticket_kpi tests) so permission seeding stays explicit.
"""
import io
from datetime import date, datetime, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.contrib.auth.models import User
from django.core.management import call_command
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.leave_management.models.core import LeaveRequest
from apps.overtime.models.core import OvertimeLog, Client
from apps.permissions.models import Role, UserRole
from apps.reports.export_registry import get_export_kind
from apps.reports.test_export_render import capture_pdf_payload
from apps.users.models.core import Team, TeamMembership, UserProfile

from plugins.engagement.models import TLApprovalMetric
from plugins.engagement.services import aggregate_rows, compute_tl_metric, percentile, is_stale, weighted_mean
from plugins.engagement.viewsets import TLEngagementMetricsViewSet


def _make_user(username, **kwargs):
    user = User.objects.create_user(username=username, password='testpass123', **kwargs)
    UserProfile.objects.get_or_create(user=user)
    return user


def _make_team(name, code, leader=None):
    return Team.objects.create(name=name, code=code, team_leader=leader)


def _assign_tl_role(user, code='italian_tl'):
    role, _ = Role.objects.get_or_create(code=code, defaults={'name': code})
    UserRole.objects.get_or_create(user=user, role=role, defaults={'is_active': True})


def _join(user, team):
    """Add `user` to `team` and assign them to the team's leader.

    Scope is link-only (workflow-invariants item 64): a team alone grants a leader nothing,
    so a test that wants "this leader manages this member" must set the italian_tl /
    albanian_tl link as well.
    """
    TeamMembership.objects.create(user_profile=user.profile, team=team)
    leader = team.team_leader
    if leader is None or leader.id == user.id:
        return
    profile = user.profile
    if profile.albanian_tl_id in (None, leader.id):
        profile.albanian_tl = leader
    else:
        profile.italian_tl = leader
    profile.save()


def _make_client():
    return Client.objects.create(name='Acme', code='ACME')


def _make_overtime(user, day, submitted_at, hours=4, status='pending', approved_at=None, client=None,
                    approved_by=None):
    log = OvertimeLog.objects.create(
        user=user,
        client=client,
        date=day,
        hours=hours,
        status=status,
        approved_at=approved_at,
        approved_by=approved_by,
    )
    OvertimeLog.objects.filter(pk=log.pk).update(submitted_at=submitted_at)
    log.refresh_from_db()
    return log


class EngagementServiceTests(TestCase):
    """Unit tests for the pure compute helpers."""

    def test_composite_weights_the_four_sla_components(self):
        from plugins.engagement.services import compute_engagement_score

        type_metrics = {
            'leave': {'decided': 2, 'approved': 2, 'judgeable': 2, 'on_time': 2, 'median_fraction': 0.1},
            'overtime': {'decided': 2, 'approved': 1, 'judgeable': 2, 'on_time': 1, 'median_fraction': 0.8},
            'standby': {'decided': 0, 'approved': 0, 'judgeable': 0, 'on_time': 0, 'median_fraction': None},
        }
        score, sub = compute_engagement_score(
            type_metrics, {'leave': [0.1, 0.1], 'overtime': [0.8, 0.8], 'standby': []}
        )
        self.assertEqual(sub['score_speed'], 75.0)  # 3 on time / 4 judgeable
        self.assertEqual(sub['score_approval_rate'], 75.0)  # 3 approved / 4 decided
        self.assertAlmostEqual(sub['score_responsiveness'], 63.34, places=1)
        self.assertEqual(sub['score_consistency'], 100.0)  # each type is uniform on its own
        self.assertAlmostEqual(score, 77.67, delta=0.1)

    def test_consistency_is_not_collapsed_by_different_sla_windows(self):
        # Every request decided in about 2 hours: leave uses ~14% of its same-day
        # window, standby ~1.3% of its 5-working-day window. Pooling both put a
        # 10x spread into one list and scored this uniform behaviour at ~17%.
        from plugins.engagement.services import compute_engagement_score

        type_metrics = {
            'leave': {'decided': 3, 'approved': 3, 'judgeable': 3, 'on_time': 3, 'median_fraction': 0.14},
            'overtime': {'decided': 0, 'approved': 0, 'judgeable': 0, 'on_time': 0, 'median_fraction': None},
            'standby': {'decided': 3, 'approved': 3, 'judgeable': 3, 'on_time': 3, 'median_fraction': 0.013},
        }
        _, sub = compute_engagement_score(
            type_metrics, {'leave': [0.14, 0.14, 0.14], 'overtime': [], 'standby': [0.013, 0.013, 0.013]}
        )
        self.assertEqual(sub['score_consistency'], 100.0)

    def test_consistency_weights_types_by_decided_count(self):
        from plugins.engagement.services import compute_engagement_score

        empty = {'decided': 0, 'approved': 0, 'judgeable': 0, 'on_time': 0, 'median_fraction': None}
        _, sub = compute_engagement_score(
            {'leave': empty, 'overtime': empty, 'standby': empty},
            # leave: 1 - stdev/mean = 1 - 0.35/0.45 = 22.22 over 2 rows; overtime: 100 over 6 rows.
            {'leave': [0.1, 0.8], 'overtime': [0.5] * 6, 'standby': [0.9]},
        )
        # standby has one decided row: no spread to judge, so it is left out.
        self.assertAlmostEqual(sub['score_consistency'], (22.22 * 2 + 100 * 6) / 8, places=1)

    def test_consistency_is_empty_without_two_decisions_of_one_type(self):
        from plugins.engagement.services import compute_engagement_score

        empty = {'decided': 0, 'approved': 0, 'judgeable': 0, 'on_time': 0, 'median_fraction': None}
        _, sub = compute_engagement_score(
            {'leave': empty, 'overtime': empty, 'standby': empty},
            {'leave': [0.1], 'overtime': [0.9], 'standby': []},
        )
        self.assertIsNone(sub['score_consistency'])

    def test_weighted_mean_zero_weight_row_does_not_inflate_result(self):
        # A team_size=0 row alongside a team_size=10 row must not skew the
        # mean toward the zero-weight row's value — its weight normalizes to
        # 1 in BOTH the numerator and the denominator, not just the former.
        result = weighted_mean([(100, 0), (0, 10)])
        # Correct: (100*1 + 0*10) / (1 + 10) = 100/11 ~= 9.09
        # Buggy (pre-fix): (100*1 + 0*10) / (0 + 10) = 100/10 = 10.0
        self.assertAlmostEqual(result, 9.09, places=2)

    def test_median_p90_known_values(self):
        values = sorted([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
        self.assertEqual(percentile(values, 0.50), 6)
        self.assertEqual(percentile(values, 0.90), 10)

    def setUp(self):
        self.client_obj = _make_client()
        self.leader = _make_user('leader1')
        self.team = _make_team('Team A', 'TA', leader=self.leader)
        self.member = _make_user('member1')
        _join(self.member, self.team)
        self.month = date.today().replace(day=1)
        self.month_start = timezone.make_aware(
            timezone.datetime(self.month.year, self.month.month, 15)
        )

    def test_aging_buckets_and_stale_pending(self):
        # Decided within each bucket.
        _make_overtime(
            self.member, self.month, self.month_start, status='approved',
            approved_at=self.month_start + timedelta(hours=2), client=self.client_obj,
        )
        _make_overtime(
            self.member, self.month, self.month_start, status='approved',
            approved_at=self.month_start + timedelta(hours=10), client=self.client_obj,
        )
        _make_overtime(
            self.member, self.month, self.month_start, status='approved',
            approved_at=self.month_start + timedelta(hours=48), client=self.client_obj,
        )
        _make_overtime(
            self.member, self.month, self.month_start, status='approved',
            approved_at=self.month_start + timedelta(hours=100), client=self.client_obj,
        )
        # Pending, submitted in this month and now past its SLA deadline.
        _make_overtime(
            self.member, self.month, self.month_start, status='pending', client=self.client_obj,
        )

        with patch('plugins.engagement.services._now', return_value=self.month_start + timedelta(days=30)):
            snapshot = compute_tl_metric(self.leader, self.team, self.month)
        aging = snapshot.metrics['overtime']['aging']
        self.assertEqual(aging['<4h'], 1)
        self.assertEqual(aging['4-24h'], 1)
        self.assertEqual(aging['1-3d'], 1)
        self.assertEqual(aging['>3d'], 1)
        self.assertEqual(snapshot.metrics['overtime']['pending_past_deadline'], 1)

    def test_resubmission_after_rejection(self):
        rejected_at = self.month_start
        _make_overtime(
            self.member, self.month, rejected_at, status='rejected',
            approved_at=rejected_at + timedelta(hours=1), client=self.client_obj,
        )
        # Resubmission: same date, later submitted_at, within 30 days.
        _make_overtime(
            self.member, self.month, rejected_at + timedelta(days=2),
            status='approved', approved_at=rejected_at + timedelta(days=2, hours=1),
            client=self.client_obj,
        )

        snapshot = compute_tl_metric(self.leader, self.team, self.month)
        self.assertEqual(snapshot.metrics['overtime']['resubmission_count'], 1)

        # A different date must not count as a resubmission.
        TLApprovalMetric.objects.all().delete()
        OvertimeLog.objects.all().delete()
        _make_overtime(
            self.member, self.month, rejected_at, status='rejected',
            approved_at=rejected_at + timedelta(hours=1), client=self.client_obj,
        )
        other_day = self.month + timedelta(days=5)
        _make_overtime(
            self.member, other_day, rejected_at + timedelta(days=2),
            status='approved', approved_at=rejected_at + timedelta(days=2, hours=1),
            client=self.client_obj,
        )
        snapshot = compute_tl_metric(self.leader, self.team, self.month)
        self.assertEqual(snapshot.metrics['overtime']['resubmission_count'], 0)

    def test_resubmission_counted_once_per_rejection_chain(self):
        """Two rejections for the same date resolved by one final approval count as one resubmission."""
        first_rejection = self.month_start
        second_rejection = first_rejection + timedelta(days=1)
        final_approval_submit = first_rejection + timedelta(days=2)
        _make_overtime(
            self.member, self.month, first_rejection, status='rejected',
            approved_at=first_rejection + timedelta(hours=1), client=self.client_obj,
        )
        _make_overtime(
            self.member, self.month, second_rejection, status='rejected',
            approved_at=second_rejection + timedelta(hours=1), client=self.client_obj,
        )
        _make_overtime(
            self.member, self.month, final_approval_submit, status='approved',
            approved_at=final_approval_submit + timedelta(hours=1), client=self.client_obj,
        )

        snapshot = compute_tl_metric(self.leader, self.team, self.month)
        self.assertEqual(snapshot.metrics['overtime']['resubmission_count'], 1)

    def test_freshness_stale_flag(self):
        snapshot = compute_tl_metric(self.leader, self.team, self.month)
        self.assertFalse(is_stale(snapshot))

        _make_overtime(self.member, self.month, timezone.now(), status='pending', client=self.client_obj)
        self.assertTrue(is_stale(snapshot))

    def test_decisions_during_leave_counted_only_inside_leaders_own_leave(self):
        LeaveRequest.objects.create(
            user=self.leader,
            request_type='vacation',
            start_date=self.month,
            end_date=self.month_start.date(),
            status='approved',
        )
        # Decided by the leader while the leader is on leave -> counts.
        _make_overtime(
            self.member, self.month, self.month_start, status='approved',
            approved_at=self.month_start + timedelta(hours=1), client=self.client_obj,
            approved_by=self.leader,
        )
        # Decided by the leader well after the leave window -> does not count.
        _make_overtime(
            self.member, self.month, self.month_start, status='approved',
            approved_at=self.month_start + timedelta(days=20), client=self.client_obj,
            approved_by=self.leader,
        )

        snapshot = compute_tl_metric(self.leader, self.team, self.month)
        self.assertEqual(snapshot.decisions_during_leave, 1)

    def test_decisions_during_leave_not_double_counted_across_month_boundary(self):
        # Pin to a month whose last day is a weekday: `count_business_days`
        # rejects a weekend-only range, so deriving this from `date.today()`
        # made the test fail whenever the boundary landed on Sat/Sun.
        month = date(2026, 3, 1)
        last_day = date(2026, 3, 31)  # Tuesday
        next_month_first = date(2026, 4, 1)  # Wednesday

        # Leave spans the month boundary: last day of this month through
        # first day of next month.
        LeaveRequest.objects.create(
            user=self.leader,
            request_type='vacation',
            start_date=last_day,
            end_date=next_month_first,
            status='approved',
        )

        decided_this_month = timezone.make_aware(
            timezone.datetime(last_day.year, last_day.month, last_day.day, 10)
        )
        decided_next_month = timezone.make_aware(
            timezone.datetime(next_month_first.year, next_month_first.month, next_month_first.day, 10)
        )
        _make_overtime(
            self.member, month, decided_this_month, status='approved',
            approved_at=decided_this_month, client=self.client_obj, approved_by=self.leader,
        )
        _make_overtime(
            self.member, month, decided_next_month, status='approved',
            approved_at=decided_next_month, client=self.client_obj, approved_by=self.leader,
        )

        this_month_snapshot = compute_tl_metric(self.leader, self.team, month)
        next_month_snapshot = compute_tl_metric(self.leader, self.team, next_month_first)

        # Each month's snapshot only credits the decision made during its
        # own slice of the leave — not both, and not neither.
        self.assertEqual(this_month_snapshot.decisions_during_leave, 1)
        self.assertEqual(next_month_snapshot.decisions_during_leave, 1)

    def test_decisions_during_leave_zero_without_leave(self):
        _make_overtime(
            self.member, self.month, self.month_start, status='approved',
            approved_at=self.month_start + timedelta(hours=1), client=self.client_obj,
            approved_by=self.leader,
        )
        snapshot = compute_tl_metric(self.leader, self.team, self.month)
        self.assertEqual(snapshot.decisions_during_leave, 0)

    def test_recompute_command_idempotent(self):
        _make_overtime(
            self.member, self.month, self.month_start, status='approved',
            approved_at=self.month_start + timedelta(hours=2), client=self.client_obj,
        )
        call_command('recompute_tl_metrics', month=self.month.isoformat())
        call_command('recompute_tl_metrics', month=self.month.isoformat())
        self.assertEqual(
            TLApprovalMetric.objects.filter(leader=self.leader, team=self.team, month=self.month).count(),
            1,
        )


class EngagementAPITests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.client_obj = _make_client()

        self.leader = _make_user('leader2')
        _assign_tl_role(self.leader, 'italian_tl')
        self.team = _make_team('Team B', 'TB', leader=self.leader)
        self.member = _make_user('member2')
        _join(self.member, self.team)

        self.other_leader = _make_user('leader3')
        _assign_tl_role(self.other_leader, 'albanian_tl')
        self.other_team = _make_team('Team C', 'TC', leader=self.other_leader)
        self.other_member = _make_user('member3')
        _join(self.other_member, self.other_team)

        self.employee = _make_user('employee1')
        self.staff = _make_user('staff1', is_staff=True)

        self.month = date.today().replace(day=1)
        call_command('seed_plugin_permissions')

        compute_tl_metric(self.leader, self.team, self.month)
        compute_tl_metric(self.other_leader, self.other_team, self.month)

    def _call(self, action_name, user, **params):
        url = f'/api/plugins/engagement/metrics/{action_name}/'
        request = self.factory.get(url, params)
        force_authenticate(request, user=user)
        return TLEngagementMetricsViewSet.as_view({'get': action_name.replace('-', '_')})(request)

    def test_summary_requires_tl(self):
        resp = self._call('summary', self.employee)
        self.assertEqual(resp.status_code, 403)

        resp = self._call('summary', self.leader)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data['team_count'], 1)

    def test_trend_and_team_breakdown_scoping(self):
        resp = self._call('team-breakdown', self.leader, month=self.month.isoformat())
        self.assertEqual(resp.status_code, 200)
        team_names = {row['team_name'] for row in resp.data}
        self.assertEqual(team_names, {'Team B'})

        resp = self._call('team-breakdown', self.other_leader, month=self.month.isoformat())
        self.assertEqual(resp.status_code, 200)
        team_names = {row['team_name'] for row in resp.data}
        self.assertEqual(team_names, {'Team C'})

        resp = self._call('team-breakdown', self.staff, month=self.month.isoformat())
        self.assertEqual(resp.status_code, 200)
        team_names = {row['team_name'] for row in resp.data}
        self.assertEqual(team_names, {'Team B', 'Team C'})

        resp = self._call('trend', self.leader)
        self.assertEqual(resp.status_code, 200)

    def test_trend_window_ends_at_requested_month(self):
        for m in range(3, 11):
            compute_tl_metric(self.leader, self.team, date(2026, m, 1))
        resp = self._call('trend', self.leader, months=6, month='2026-06-01')
        self.assertEqual(resp.status_code, 200)
        months = [p['month'] for p in resp.data]
        self.assertIn('2026-06-01', months)
        self.assertTrue(months)
        self.assertTrue(all('2026-01-01' <= m <= '2026-06-01' for m in months), months)

    def test_trend_rejects_bad_month(self):
        resp = self._call('trend', self.leader, month='bad')
        self.assertEqual(resp.status_code, 400)

    def test_trend_includes_sub_scores(self):
        resp = self._call('trend', self.leader)
        self.assertEqual(resp.status_code, 200)
        point = next(p for p in resp.data if p['month'] == self.month.isoformat())
        row = TLApprovalMetric.objects.get(leader=self.leader, team=self.team, month=self.month)
        self.assertEqual(point['score_speed'], row.score_speed)
        self.assertEqual(point['score_approval_rate'], row.score_approval_rate)
        self.assertEqual(point['score_responsiveness'], row.score_responsiveness)
        self.assertEqual(point['score_consistency'], row.score_consistency)

    def test_summary_auto_recomputes_a_stale_snapshot(self):
        """No management command needed — a read should always reflect the
        latest data, since nothing in this repo schedules recompute_tl_metrics."""
        stale_cutoff = timezone.now() - timedelta(days=1)
        compute_tl_metric(self.leader, self.team, self.month)
        TLApprovalMetric.objects.filter(leader=self.leader, team=self.team, month=self.month).update(
            computed_at=stale_cutoff
        )
        _make_overtime(self.member, self.month, timezone.now(), status='pending', client=self.client_obj)

        resp = self._call('summary', self.leader, month=self.month.isoformat())
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.data['refreshed_on_read'])

        refreshed = TLApprovalMetric.objects.get(leader=self.leader, team=self.team, month=self.month)
        self.assertGreater(refreshed.computed_at, stale_cutoff)

    def test_export_requires_tl_and_month(self):
        resp = self._call('export', self.employee, month=self.month.isoformat())
        self.assertEqual(resp.status_code, 403)

        resp = self._call('export', self.leader)
        self.assertEqual(resp.status_code, 400)

    def test_export_month_scope_returns_workbook(self):
        resp = self._call('export', self.leader, month=self.month.isoformat(), scope='month')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(
            resp['Content-Type'],
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        self.assertIn('attachment', resp['Content-Disposition'])

    def test_workbook_name_survives_a_username_outside_latin_1(self):
        self.leader.username = 'жана'
        self.leader.save()
        resp = self._call('export', self.leader, month=self.month.isoformat(), scope='month')
        self.assertIn("filename*=utf-8''engagement_month_%D0%B6", resp['Content-Disposition'])

    def test_export_year_scope_returns_workbook(self):
        resp = self._call('export', self.leader, month=self.month.isoformat(), scope='year')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(
            resp['Content-Type'],
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )


class EngagementHbprDeniedTests(EngagementAPITests):
    """HBPR has no Engagement access (manifest denial), and the role never
    broadens the viewset even for a multi-role HBPR+TL user."""

    def setUp(self):
        super().setUp()
        self.hbpr = _make_user('hbpr_viewer')
        _assign_tl_role(self.hbpr, 'hbpr')

    def test_hbpr_is_denied_on_every_action(self):
        self.assertEqual(self._call('summary', self.hbpr).status_code, 403)
        self.assertEqual(
            self._call('team-breakdown', self.hbpr, month=self.month.isoformat()).status_code,
            403,
        )
        self.assertEqual(
            self._call('export', self.hbpr, month=self.month.isoformat()).status_code, 403
        )

    def test_multi_role_hbpr_tl_sees_only_their_own_rows(self):
        _assign_tl_role(self.hbpr, 'italian_tl')
        team = _make_team('Team H', 'TH', leader=self.hbpr)
        _join(_make_user('hbpr_member'), team)
        compute_tl_metric(self.hbpr, team, self.month)
        resp = self._call('team-breakdown', self.hbpr, month=self.month.isoformat())
        self.assertEqual(resp.status_code, 200)
        self.assertEqual({row['team_name'] for row in resp.data}, {'Team H'})

    def test_plain_employee_still_denied(self):
        self.assertEqual(self._call('summary', self.employee).status_code, 403)


class EngagementAutoSnapshotTests(EngagementAPITests):
    """First read of a month creates only the viewer's own snapshots; it never
    computes for TLs the viewer cannot see, and never recomputes twice."""

    def setUp(self):
        super().setUp()
        TLApprovalMetric.objects.all().delete()

    def test_tl_first_read_creates_their_own_rows(self):
        self._call('summary', self.leader)
        self.assertEqual(TLApprovalMetric.objects.filter(leader=self.leader).count(), 1)
        self.assertEqual(TLApprovalMetric.objects.filter(leader=self.other_leader).count(), 0)

    def test_second_read_does_not_recompute(self):
        self._call('summary', self.leader)
        TLApprovalMetric.objects.update(computed_at=timezone.now())
        stamp = TLApprovalMetric.objects.get(leader=self.leader).computed_at
        self._call('summary', self.leader)
        self.assertEqual(TLApprovalMetric.objects.get(leader=self.leader).computed_at, stamp)


class EngagementPdfExportTests(TestCase):
    """PDF variant of the export: same scoping and query budget as the workbook,
    and the cover prints the same engagement score as the summary."""

    def setUp(self):
        EngagementAPITests.setUp(self)
        self.year = date.today().year
        self.june = date(self.year, 6, 1)
        self.july = date(self.year, 7, 1)
        tirana = ZoneInfo('Europe/Tirane')
        submitted = datetime(self.year, 7, 6, 10, tzinfo=tirana)
        _make_overtime(
            self.member, date(self.year, 7, 6), submitted, status='approved',
            approved_at=submitted + timedelta(hours=2), client=self.client_obj,
        )
        compute_tl_metric(self.leader, self.team, self.june)
        compute_tl_metric(self.leader, self.team, self.july)
        clock = patch(
            'plugins.engagement.services._now',
            return_value=datetime(self.year, 7, 20, 12, tzinfo=ZoneInfo('Europe/Tirane')),
        )
        clock.start()
        self.addCleanup(clock.stop)

    _call = EngagementAPITests._call

    def test_export_month_scope_pdf(self):
        with capture_pdf_payload(self):
            resp = self._call('export', self.leader, month=self.july.isoformat(), scope='month', file_format='pdf')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp['Content-Type'], 'application/pdf')
        self.assertEqual(
            resp['Content-Disposition'],
            f'attachment; filename="engagement_month_{self.leader.username}_{self.year}-07.pdf"',
        )
        self.assertTrue(resp.content.startswith(b'%PDF'))

    def test_export_year_scope_pdf_has_every_observed_month(self):
        with capture_pdf_payload(self) as payload:
            resp = self._call('export', self.leader, month=self.july.isoformat(), scope='year', file_format='pdf')
        self.assertEqual(resp.status_code, 200)
        snapshot_months = (
            TLApprovalMetric.objects.filter(leader=self.leader, month__year=self.year)
            .values_list('month', flat=True).distinct()
        )
        self.assertTrue(snapshot_months)
        self.assertEqual({point['month'] for point in payload['trend']},
                         {month.isoformat() for month in snapshot_months})
        self.assertEqual(payload['scope'], 'year')

    def test_export_bad_file_format_400(self):
        resp = self._call('export', self.leader, month=self.july.isoformat(), scope='month', file_format='csv')
        self.assertEqual(resp.status_code, 400)

    def test_export_default_format_is_still_xlsx(self):
        resp = self._call('export', self.leader, month=self.july.isoformat(), scope='month')
        self.assertEqual(
            resp['Content-Type'],
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )

    def test_export_pdf_numbers_match_summary(self):
        rows = list(TLApprovalMetric.objects.filter(leader=self.leader, month=self.july))
        expected = aggregate_rows(rows)['engagement_score']
        self.assertIsNotNone(expected)
        with capture_pdf_payload(self) as payload:
            self._call('export', self.leader, month=self.july.isoformat(), scope='month', file_format='pdf')
        self.assertEqual(payload['summary']['engagement_score'], expected)
        from openpyxl import load_workbook

        workbook = load_workbook(io.BytesIO(self._call(
            'export', self.leader, month=self.july.isoformat(), scope='month',
        ).content))
        row = next(row for row in workbook['Summary'].values if row[0] == 'Engagement Score')
        self.assertEqual(row[1], expected)

    def test_export_pdf_on_time_matches_the_aggregate(self):
        rows = list(TLApprovalMetric.objects.filter(leader=self.leader, month=self.july))
        agg = aggregate_rows(rows)
        self.assertIsNotNone(agg['judgeable'])
        expected = agg['on_time_pct']
        self.assertEqual(expected, round(agg['on_time'] / agg['judgeable'] * 100, 1))
        with capture_pdf_payload(self) as payload:
            self._call('export', self.leader, month=self.july.isoformat(), scope='month', file_format='pdf')
        self.assertEqual(payload['summary']['on_time_pct'], expected)

    def test_year_pdf_uses_same_queries_as_year_xlsx(self):
        params = dict(month=self.july.isoformat(), scope='year')
        view = TLEngagementMetricsViewSet()
        from types import SimpleNamespace
        request = SimpleNamespace(user=self.leader)
        view._report_data(request, self.july, 'year')  # Settle any on-read refresh first.
        with CaptureQueriesContext(connection) as xlsx:
            TLEngagementMetricsViewSet()._report_data(request, self.july, 'year')
        # The payload builder adds only its own shaping; the data fetch it delegates to must
        # cost exactly what the xlsx path's fetch costs.
        data_queries = []
        original = TLEngagementMetricsViewSet._report_data

        def counting(view, request, month, scope):
            with CaptureQueriesContext(connection) as captured:
                result = original(view, request, month, scope)
            data_queries.append(len(captured.captured_queries))
            return result

        with patch.object(TLEngagementMetricsViewSet, '_report_data', counting):
            payload = get_export_kind('engagement.report').build_payload(
                self.leader, {**params, 'scope': 'year'},
            )
        self.assertEqual(data_queries, [len(xlsx.captured_queries)])
        self.assertEqual(payload['scope'], 'year')

    def test_export_xlsx_has_monthly_volume_and_linear_combo_trend(self):
        from openpyxl import load_workbook

        resp = self._call('export', self.leader, month=self.july.isoformat(), scope='year', file_format='xlsx')
        self.assertEqual(resp.status_code, 200)
        wb = load_workbook(io.BytesIO(resp.content))
        self.assertEqual(wb.sheetnames, ['Summary', 'Trend', 'Approval Aging', 'Monthly Volume'])
        self.assertEqual(wb['Summary'].freeze_panes, 'A5')
        self.assertEqual(wb['Trend'].page_setup.orientation, 'landscape')
        self.assertEqual(len(wb['Trend']._charts), 2)
        self.assertEqual(len(wb['Monthly Volume']._charts), 1)

    def test_aggregate_rows_deduplicates_shared_members_within_month(self):
        r1 = TLApprovalMetric(
            leader=self.leader, team=self.team, team_name='A', team_code='A',
            month=self.july, team_size=2, member_ids=[10, 20], metrics={},
        )
        r2 = TLApprovalMetric(
            leader=self.leader, team=self.team, team_name='B', team_code='B',
            month=self.july, team_size=2, member_ids=[20, 30], metrics={},
        )
        agg = aggregate_rows([r1, r2])
        self.assertEqual(agg['team_size'], 3)
