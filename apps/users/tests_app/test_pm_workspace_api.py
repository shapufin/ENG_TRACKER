from datetime import date, datetime, timezone
from decimal import Decimal
from io import BytesIO
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from openpyxl import load_workbook
from rest_framework.test import APIClient
from rest_framework.throttling import ScopedRateThrottle

from apps.dashboard.models.calendar import PublicHoliday
from apps.leave_management.models import LeaveBalance, LeaveRequest
from apps.overtime.models import Client, OvertimeLog
from apps.standby.models import StandbyLog
from apps.permissions.services.role_service import assign_role
from apps.users.models import (
    ApprovalPeriodBoundary,
    ApprovalPeriodClose,
    ApprovalPeriodCloseMember,
    Team,
    TeamMembership,
    Tech,
)
from apps.users.services.approval_periods import finalize_period
from apps.users.services.pm_assignments import assign_pm
from core.utils.clock_testing import pin_clock

User = get_user_model()


def _mk(username, *roles, **kwargs):
    user = User.objects.create_user(
        username=username, email=f'{username}@example.com', password='pw', **kwargs
    )
    for role in roles:
        assign_role(user, role)
    return user


class PmWorkspaceApiTests(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.api = APIClient()
        self.admin = _mk('pmw_admin', is_staff=True)
        self.pm = _mk('pmw_pm', 'project_manager')
        self.lm_a = _mk('pmw_lm_a', 'albanian_tl', first_name='Fation', last_name='Tafa')
        self.lm_b = _mk('pmw_lm_b', 'albanian_tl', first_name='Other', last_name='Manager')
        self.emp_a = _mk('pmw_emp_a', 'employee', first_name='Klodian', last_name='Spahiu')
        self.emp_b = _mk('pmw_emp_b', 'employee', first_name='Unpaired', last_name='Member')
        self.emp_a.profile.albanian_tl = self.lm_a
        self.emp_a.profile.save(update_fields=['albanian_tl'])
        self.emp_b.profile.albanian_tl = self.lm_b
        self.emp_b.profile.save(update_fields=['albanian_tl'])
        team_a = Team.objects.create(name='Service Desk AL', code='PMW_A', team_leader=self.lm_a)
        TeamMembership.objects.create(user_profile=self.lm_a.profile, team=team_a, is_primary_team=True)
        TeamMembership.objects.create(user_profile=self.emp_a.profile, team=team_a, is_primary_team=True)
        assign_pm(project_manager=self.pm, line_manager=self.lm_a, effective_from=date(2026, 12, 1), actor=self.admin)

        LeaveBalance.objects.create(
            user=self.lm_a, year=2026, leave_type='vacation', total_days=20, used_days=5, pending_days=2,
        )
        LeaveBalance.objects.create(
            user=self.emp_a, year=2026, leave_type='vacation', total_days=20, used_days=3, pending_days=0,
        )
        self.lm_pending = LeaveRequest.objects.create(
            user=self.lm_a, request_type='vacation', status='pending',
            start_date=date(2026, 12, 21), end_date=date(2026, 12, 22),
            reason='LM personal reason',
        )
        self.lm_rejected = LeaveRequest.objects.create(
            user=self.lm_a, request_type='vacation', status='rejected',
            start_date=date(2026, 11, 10), end_date=date(2026, 11, 11),
            reason='LM old reason', rejection_reason='Coverage conflict',
        )
        self.emp_approved = LeaveRequest.objects.create(
            user=self.emp_a, request_type='vacation', status='approved',
            start_date=date(2026, 12, 14), end_date=date(2026, 12, 16),
            reason='CONFIDENTIAL EMPLOYEE MEDICAL REASON',
        )
        self.emp_rejected = LeaveRequest.objects.create(
            user=self.emp_a, request_type='vacation', status='rejected',
            start_date=date(2026, 11, 12), end_date=date(2026, 11, 13),
            reason='SHOULD NEVER APPEAR',
        )
        self.other_lm_leave = LeaveRequest.objects.create(
            user=self.lm_b, request_type='vacation', status='pending',
            start_date=date(2026, 12, 15), end_date=date(2026, 12, 16),
            reason='Other LM secret',
        )

    def test_non_pm_is_forbidden(self):
        for user in (self.emp_a, self.lm_a, self.admin):
            self.api.force_authenticate(user)
            res = self.api.get('/api/users/pm-workspace/line-managers/')
            self.assertEqual(res.status_code, 403, f'{user.username} should be denied')

    def test_line_managers_endpoint_returns_only_paired_lm_with_factual_counts(self):
        self.api.force_authenticate(self.pm)
        res = self.api.get('/api/users/pm-workspace/line-managers/')
        self.assertEqual(res.status_code, 200)
        rows = res.data['results']
        self.assertEqual([r['id'] for r in rows], [self.lm_a.id])
        row = rows[0]
        self.assertEqual(row['team_name'], 'Service Desk AL')
        self.assertEqual(row['team_size'], 1)
        self.assertEqual(row['away_today'], 1)
        self.assertEqual(row['pending_leave_count'], 1)
        self.assertIsNotNone(row['oldest_pending_days'])
        self.assertEqual(row['balance']['allowance'], 20)

    def test_pending_age_uses_business_date_for_both_summaries(self):
        LeaveRequest.objects.filter(pk=self.lm_pending.pk).update(
            submitted_at=datetime(2026, 12, 14, 23, 30, tzinfo=timezone.utc)
        )
        self.api.force_authenticate(self.pm)
        workspace = self.api.get('/api/users/pm-workspace/line-managers/')
        scorecard = self.api.get('/api/plugins/tl_scorecard/pm/overview/')
        self.assertEqual(workspace.data['results'][0]['oldest_pending_days'], 0)
        self.assertEqual(scorecard.data['oldest_pending_days'], 0)

    def test_team_endpoint_scopes_to_paired_lm_and_404s_unpaired(self):
        self.api.force_authenticate(self.pm)
        ok = self.api.get(f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/team/')
        self.assertEqual(ok.status_code, 200)
        self.assertEqual([m['id'] for m in ok.data['results']], [self.emp_a.id])
        self.assertTrue(ok.data['results'][0]['on_leave_today'])
        self.assertEqual(ok.data['results'][0]['balance']['allowance'], 20)
        self.assertEqual(ok.data['results'][0]['balance']['used'], 3)

        denied = self.api.get(f'/api/users/pm-workspace/line-managers/{self.lm_b.id}/team/')
        self.assertEqual(denied.status_code, 404)

    def test_team_scope_excludes_linked_leadership_roles(self):
        for username, role in (('pmw_manager', 'italian_tl'), ('pmw_unpaired_lm', 'albanian_tl'),
                               ('pmw_other_pm', 'project_manager')):
            user = _mk(username, role)
            user.profile.albanian_tl = self.lm_a
            user.profile.save(update_fields=['albanian_tl'])
            LeaveRequest.objects.create(user=user, request_type='vacation', status='pending',
                                        start_date=date(2026, 12, 14), end_date=date(2026, 12, 15), reason=username)
        self.api.force_authenticate(self.pm)
        team = self.api.get(f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/team/')
        self.assertEqual([row['id'] for row in team.data['results']], [self.emp_a.id])
        managers = self.api.get('/api/users/pm-workspace/line-managers/')
        self.assertEqual(managers.data['results'][0]['team_size'], 1)
        leave = self.api.get('/api/users/pm-workspace/leave/', {'from': '2026-12-01', 'to': '2026-12-31'})
        for username in ('pmw_manager', 'pmw_unpaired_lm', 'pmw_other_pm'):
            self.assertNotIn(username, str(leave.data))

    def test_team_scope_excludes_link_derived_line_manager_without_role(self):
        legacy_lm = _mk('pmw_legacy_lm')
        legacy_lm.profile.albanian_tl = self.lm_a
        legacy_lm.profile.save(update_fields=['albanian_tl'])
        report = _mk('pmw_legacy_report')
        report.profile.albanian_tl = legacy_lm
        report.profile.save(update_fields=['albanian_tl'])
        self.api.force_authenticate(self.pm)
        team = self.api.get(f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/team/')
        self.assertEqual(team.status_code, 200)
        self.assertEqual([row['id'] for row in team.data['results']], [self.emp_a.id])

    def test_team_metadata_omits_inactive_and_deleted_records(self):
        archived = Team.objects.create(name='Archived team', code='PMW_ARCHIVED', is_active=False)
        membership = TeamMembership.objects.get(user_profile=self.emp_a.profile, team__code='PMW_A')
        membership.is_deleted = True
        membership.save(update_fields=['is_deleted'])
        TeamMembership.objects.create(user_profile=self.emp_a.profile, team=archived, is_primary_team=True)
        client = Client.objects.create(name='Archived client', code='PMW_ARCH', is_active=False)
        tech = Tech.objects.create(name='Inactive tech', code='PMW_TECH', is_active=False)
        self.emp_a.profile.clients.add(client)
        self.emp_a.profile.techs.add(tech)
        self.api.force_authenticate(self.pm)
        response = self.api.get(f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/team/')
        self.assertEqual(response.status_code, 200)
        person = response.data['results'][0]
        self.assertIsNone(person['team_name'])
        self.assertNotIn('Archived client', person['clients'])
        self.assertNotIn('Inactive tech', person['techs'])

    def test_first_balance_read_of_year_applies_rollover(self):
        self.addCleanup(pin_clock(date(2027, 1, 4)))
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/users/pm-workspace/line-managers/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['results'][0]['balance']['carry_over'], 13)

    def test_overlapping_vacation_rows_share_one_holiday_query(self):
        PublicHoliday.objects.create(name='Global holiday', date=date(2026, 12, 15))
        for _ in range(4):
            LeaveRequest.objects.create(user=self.emp_a, request_type='vacation', status='pending',
                                        start_date=date(2026, 12, 14), end_date=date(2026, 12, 18))
        self.api.force_authenticate(self.pm)
        with CaptureQueriesContext(connection) as queries:
            response = self.api.get('/api/users/pm-workspace/leave/', {'from': '2026-12-15', 'to': '2026-12-16'})
        self.assertEqual(response.status_code, 200)
        holiday_queries = [query for query in queries if 'public_holidays' in query['sql'].lower()]
        self.assertLessEqual(len(holiday_queries), 1)
        employee_pending = [row for row in response.data['results'] if row['user_id'] == self.emp_a.id and row['status'] == 'pending']
        self.assertEqual([row['days_in_window'] for row in employee_pending], [1, 1, 1, 1])

    def test_leave_window_returns_its_global_holiday_dates(self):
        PublicHoliday.objects.create(name='Global holiday', date=date(2026, 12, 8))
        PublicHoliday.objects.create(name='Outside window', date=date(2027, 1, 1))
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/users/pm-workspace/leave/', {'from': '2026-12-01', 'to': '2026-12-31'})
        self.assertEqual(response.data['holidays'], ['2026-12-08'])

    def test_employee_leave_is_counted_alike_for_every_type(self):
        PublicHoliday.objects.create(name='Global holiday', date=date(2026, 12, 8))
        rows = [
            LeaveRequest.objects.create(
                user=self.emp_a, request_type=kind, status='approved',
                start_date=date(2026, 12, 7), end_date=date(2026, 12, 9))
            for kind in ('vacation', 'sick')
        ] + [LeaveRequest.objects.create(
            user=self.emp_a, request_type='vacation', status='approved',
            start_date=date(2026, 12, 4), end_date=date(2026, 12, 4),
            is_half_day=True, half_day_period='morning')]
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/users/pm-workspace/leave/', {'from': '2026-12-01', 'to': '2026-12-31'})
        counts = {item['id']: (item['days_counted'], item['days_in_window']) for item in response.data['results']}
        self.assertEqual([counts[row.pk] for row in rows], [(2, 2), (2, 2), (1, 1)])

    def test_leave_window_hides_employee_half_day_details(self):
        half = LeaveRequest.objects.create(
            user=self.emp_a, request_type='vacation', status='approved',
            start_date=date(2026, 12, 18), end_date=date(2026, 12, 18),
            is_half_day=True, half_day_period='afternoon',
        )
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/users/pm-workspace/leave/', {'from': '2026-12-01', 'to': '2026-12-31'})
        self.assertEqual(response.status_code, 200, response.content)
        row = next(item for item in response.data['results'] if item['id'] == half.pk)
        self.assertFalse(row['is_half_day'])
        self.assertIsNone(row['half_day_period'])

    def test_leave_window_redacts_employee_reasons_and_limits_history_to_lms(self):
        sick = LeaveRequest.objects.create(user=self.lm_a, request_type='sick', status='pending', start_date=date(2026, 12, 18), end_date=date(2026, 12, 18), reason='sick private')
        old_pending = LeaveRequest.objects.create(user=self.lm_a, request_type='vacation', status='pending', start_date=date(2026, 11, 18), end_date=date(2026, 11, 18), reason='past private')
        self.api.force_authenticate(self.pm)
        res = self.api.get('/api/users/pm-workspace/leave/?from=2026-11-01&to=2026-12-31&history=all')
        self.assertEqual(res.status_code, 200)
        by_id = {row['id']: row for row in res.data['results']}
        self.assertIn(self.lm_pending.id, by_id)
        # The Line Manager's November request predates the December pairing.
        self.assertIn(self.lm_rejected.id, by_id)
        self.assertIn(self.emp_approved.id, by_id)
        self.assertNotIn(self.emp_rejected.id, by_id)
        self.assertNotIn(self.other_lm_leave.id, by_id)

        emp_row = by_id[self.emp_approved.id]
        self.assertNotIn('reason', emp_row)
        self.assertNotIn('rejection_reason', emp_row)

        lm_row = by_id[self.lm_rejected.id]
        self.assertEqual(lm_row['reason'], '')
        self.assertEqual(lm_row['rejection_reason'], '')
        self.assertEqual(by_id[sick.id]['reason'], '')
        self.assertEqual(by_id[old_pending.id]['reason'], '')
        self.assertEqual(by_id[self.lm_pending.id]['reason'], 'LM personal reason')

    def test_employee_leave_type_is_never_disclosed_to_the_pm(self):
        own = LeaveRequest.objects.create(
            user=self.lm_a, request_type='sick', status='pending',
            start_date=date(2026, 12, 21), end_date=date(2026, 12, 21),
        )
        staff = LeaveRequest.objects.create(
            user=self.emp_a, request_type='sick', status='approved',
            start_date=date(2026, 12, 22), end_date=date(2026, 12, 22),
        )
        self.api.force_authenticate(self.pm)

        for history in ({}, {'history': 'all'}):
            rows = self.api.get('/api/users/pm-workspace/leave/', {
                'from': '2026-12-01', 'to': '2026-12-31', **history,
            }).data['results']
            by_id = {row['id']: row for row in rows}
            self.assertEqual(by_id[staff.id]['request_type'], 'leave')
            self.assertEqual({row['request_type'] for row in rows if not row['is_line_manager']}, {'leave'})
            # The Line Manager's own request keeps its type: the PM decides it.
            self.assertEqual(by_id[own.id]['request_type'], 'sick')

    def test_leave_window_rejects_invalid_or_oversized_ranges(self):
        self.api.force_authenticate(self.pm)
        self.assertEqual(self.api.get('/api/users/pm-workspace/leave/').status_code, 400)
        self.assertEqual(
            self.api.get('/api/users/pm-workspace/leave/?from=2026-12-20&to=2026-12-10').status_code,
            400,
        )
        self.assertEqual(
            self.api.get('/api/users/pm-workspace/leave/?from=2025-01-01&to=2026-12-31').status_code,
            400,
        )

    def test_leave_window_limit_counts_both_ends(self):
        self.api.force_authenticate(self.pm)
        window = '/api/users/pm-workspace/leave/?from=2025-01-01&to='
        self.assertEqual(self.api.get(f'{window}2026-02-04').status_code, 200)  # 400 days
        self.assertEqual(self.api.get(f'{window}2026-02-05').status_code, 400)  # 401 days

    def test_line_managers_includes_real_sla_and_waiting_on_him_metrics(self):
        client = Client.objects.create(name='AlbaBank', code='ABK')
        OvertimeLog.objects.create(
            user=self.emp_a,
            client=client,
            date=date(2026, 12, 10),
            hours=Decimal('2.50'),
            status='pending',
            description='Secret OT description',
            submitted_at=datetime(2026, 12, 11, 9, 0, tzinfo=timezone.utc),
        )
        sb = StandbyLog.objects.create(
            user=self.emp_a,
            date=date(2026, 12, 12),
            hours=Decimal('4.00'),
            status='approved',
            approved_by=self.lm_a,
            approved_at=datetime(2026, 12, 13, 8, 0, tzinfo=timezone.utc),
        )
        StandbyLog.objects.filter(pk=sb.pk).update(
            submitted_at=datetime(2026, 12, 12, 8, 0, tzinfo=timezone.utc),
        )
        # A decision by HR, an admin or a former leader is not this Line Manager's speed.
        other = OvertimeLog.objects.create(
            user=self.emp_a, client=client, date=date(2026, 12, 9), hours=Decimal('1.00'),
            status='approved', approved_by=self.lm_b,
            approved_at=datetime(2026, 12, 14, 8, 0, tzinfo=timezone.utc),
        )
        OvertimeLog.objects.filter(pk=other.pk).update(submitted_at=datetime(2026, 12, 9, 8, 0, tzinfo=timezone.utc))
        # Unpaired LM's team row must NOT leak into lm_a's metrics.
        OvertimeLog.objects.create(
            user=self.emp_b,
            client=client,
            date=date(2026, 12, 10),
            hours=Decimal('9.00'),
            status='pending',
            submitted_at=datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc),
        )
        self.api.force_authenticate(self.pm)
        res = self.api.get('/api/users/pm-workspace/line-managers/')
        self.assertEqual(res.status_code, 200)
        lm = res.data['results'][0]
        self.assertEqual(lm['id'], self.lm_a.id)
        self.assertEqual(lm['pending_overtime_count'], 1)
        self.assertEqual(lm['pending_standby_count'], 0)
        self.assertGreaterEqual(lm['team_queue_count'], 1)
        self.assertEqual(lm['waiting_on_him'], lm['team_queue_count'])
        self.assertEqual(lm['sla_threshold'], 5)
        self.assertEqual(len(lm['sla_series_30d']), 30)
        self.assertEqual(lm['sla_series_30d'][-1]['date'], '2026-12-15')
        self.assertEqual(lm['avg_decision_hours_30d'], 24.0)
        self.assertIn(lm['sla_status'], ('healthy', 'near_sla', 'breached'))

    def test_overtime_standby_read_only_scope_and_privacy(self):
        client = Client.objects.create(name='Drita Telecom', code='DRT')
        OvertimeLog.objects.create(
            user=self.emp_a,
            client=client,
            date=date(2026, 11, 28),
            requested_processing_period=date(2026, 12, 1),
            hours=Decimal('3.00'),
            status='approved',
            description='Confidential incident note',
            evidence='TICKET-SECRET-1',
            reference_code='REF-SECRET',
            rejection_reason='Hidden reason',
        )
        sb = StandbyLog.objects.create(
            user=self.emp_a,
            date=date(2026, 12, 5),
            hours=Decimal('6.00'),
            status='pending',
            description='Private standby note',
            evidence='CALL-SECRET',
        )
        sb.clients.add(client)
        formula_client = Client.objects.create(name='=2+2', code='FORMULA_PM')
        sb.clients.add(formula_client)
        # Rejected rows must NOT be counted in hour totals or carried count.
        OvertimeLog.objects.create(
            user=self.emp_a,
            client=client,
            date=date(2026, 11, 29),
            requested_processing_period=date(2026, 12, 1),
            hours=Decimal('7.50'),
            status='rejected',
            rejection_reason='Refused entry',
        )
        # Decided row owned by another active leader (lm_b) must NOT appear under lm_a (item 82).
        OvertimeLog.objects.create(
            user=self.emp_a,
            client=client,
            date=date(2026, 12, 4),
            hours=Decimal('11.00'),
            status='approved',
            approved_by=self.lm_b,
            approved_at=datetime(2026, 12, 5, 10, 0, tzinfo=timezone.utc),
        )
        # Unpaired employee row must not appear.
        OvertimeLog.objects.create(
            user=self.emp_b,
            client=client,
            date=date(2026, 12, 6),
            hours=Decimal('5.00'),
            status='approved',
        )

        # Non-PM denied
        self.api.force_authenticate(self.emp_a)
        self.assertEqual(
            self.api.get(f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12').status_code,
            403,
        )

        self.api.force_authenticate(self.pm)
        # Unpaired LM -> 404
        self.assertEqual(
            self.api.get(f'/api/users/pm-workspace/line-managers/{self.lm_b.id}/overtime-standby/?month=2026-12').status_code,
            404,
        )
        # Mutate rejected (read-only R4)
        self.assertEqual(
            self.api.post(f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/').status_code,
            405,
        )
        # Bad month -> 400
        self.assertEqual(
            self.api.get(f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-13').status_code,
            400,
        )

        res = self.api.get(f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['month'], '2026-12')
        self.assertEqual(res.data['period_status'], 'open')
        self.assertEqual(res.data['summary']['overtime_hours'], 3.0)
        self.assertEqual(res.data['summary']['standby_hours'], 6.0)
        for bucket in (res.data['summary'], res.data['members'][0]):
            self.assertEqual(bucket['approved_overtime_hours'], 3.0)
            self.assertEqual(bucket['pending_overtime_hours'], 0.0)
            self.assertEqual(bucket['approved_standby_hours'], 0.0)
            self.assertEqual(bucket['pending_standby_hours'], 6.0)
        self.assertEqual(res.data['summary']['carried_count'], 1)
        self.assertEqual(res.data['summary']['rejected_count'], 1)
        self.assertEqual(len(res.data['entries']), 3)
        ot_entry = next(e for e in res.data['entries'] if e['category'] == 'overtime')
        self.assertEqual(ot_entry['carried_over_from_month'], '2026-11')
        self.assertEqual(ot_entry['payroll_month'], '2026-12')
        self.assertEqual(ot_entry['clients'], ['Drita Telecom'])
        for entry in res.data['entries']:
            for forbidden in ('description', 'evidence', 'ticket_references', 'reference_code', 'rejection_reason'):
                self.assertNotIn(forbidden, entry)

        # An open month can still be exported, but the file must say it is not final.
        open_xlsx = self.api.get(
            f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12&export=xlsx'
        )
        self.assertIn('2026-12-provisional.xlsx', open_xlsx['Content-Disposition'])
        open_rows = dict(row[:2] for row in load_workbook(BytesIO(open_xlsx.content))['Summary'].values)
        self.assertEqual(open_rows['Period status'], 'Provisional (open)')
        self.assertIn('Do not use as final payroll', open_rows['Notice'])

        # A global cutoff row does not close this team's month unless its
        # membership snapshot includes the paired team's employees.
        boundary, _ = ApprovalPeriodBoundary.objects.get_or_create(period=date(2026, 12, 1))
        system_close = ApprovalPeriodClose.objects.create(
            boundary=boundary,
            closed_at=datetime(2027, 1, 4, 23, 30, tzinfo=timezone.utc),
            closed_by=None,
            scope_type='auto_cutoff',
            scope_key='system:auto-cutoff:2026-12-01',
        )
        ApprovalPeriodCloseMember.objects.create(close=system_close, user=self.emp_b)
        closed_res = self.api.get(f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12')
        self.assertEqual(closed_res.status_code, 200)
        self.assertEqual(closed_res.data['period_status'], 'open')
        self.assertIsNone(closed_res.data['closed_by_name'])
        ApprovalPeriodCloseMember.objects.filter(close=system_close).update(user=self.emp_a)
        matching_system_close = self.api.get(
            f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12'
        )
        self.assertEqual(matching_system_close.data['period_status'], 'closed')
        self.assertEqual(matching_system_close.data['closed_by_name'], 'System')

        xlsx_res = self.api.get(
            f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12&export=xlsx'
        )
        self.assertEqual(xlsx_res.status_code, 200)
        self.assertEqual(
            xlsx_res['Content-Type'],
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        workbook = load_workbook(BytesIO(xlsx_res.content), read_only=True, data_only=False)
        self.assertEqual(workbook.sheetnames, ['Summary', 'Team', 'Entries'])
        self.assertNotIn('provisional', xlsx_res['Content-Disposition'])
        summary_values = list(workbook['Summary'].values)
        self.assertIn(('Closed at', '2027-01-05T00:30+01:00'), summary_values)
        self.assertIn(('Approved overtime hours', 3), summary_values)
        self.assertIn(('Pending standby hours', 6), summary_values)
        entry_values = list(workbook['Entries'].values)
        flattened = [value for row in entry_values for value in row if value is not None]
        self.assertIn('Klodian Spahiu', flattened)
        self.assertTrue(any(str(value).startswith("'=2+2") for value in flattened))
        self.assertNotIn('Unpaired Member', flattened)

        self.assertNotIn('Confidential incident note', flattened)
        self.assertNotIn('CALL-SECRET', flattened)
        self.assertNotIn('Refused entry', flattened)
        self.assertFalse(any(cell.data_type == 'f' for row in workbook['Entries'].iter_rows() for cell in row))
        workbook.close()

        employee_xlsx = self.api.get(
            f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12&export=xlsx&user_id={self.emp_a.id}'
        )
        self.assertEqual(employee_xlsx.status_code, 200)
        employee_workbook = load_workbook(BytesIO(employee_xlsx.content), read_only=True)
        self.assertEqual(employee_workbook.sheetnames, ['Summary', 'Employee', 'Entries'])
        employee_values = [value for row in employee_workbook['Entries'].values for value in row]
        self.assertIn('Klodian Spahiu', employee_values)
        self.assertNotIn('Unpaired Member', employee_values)
        employee_workbook.close()

        out_of_scope_xlsx = self.api.get(
            f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12&export=xlsx&user_id={self.emp_b.id}'
        )
        self.assertEqual(out_of_scope_xlsx.status_code, 404)

    def test_overtime_standby_close_attribution_uses_team_close_membership(self):
        manager = _mk('pmw_hours_manager', 'italian_tl', first_name='Team', last_name='Manager')
        self.emp_a.profile.italian_tl = manager
        self.emp_a.profile.save(update_fields=['italian_tl'])
        finalize_period(manager, date(2026, 12, 1))
        first_close = ApprovalPeriodClose.objects.get(
            boundary__period=date(2026, 12, 1),
            closed_by=manager,
        )
        first_close.closed_at = datetime(2027, 1, 2, 23, 30, tzinfo=timezone.utc)
        first_close.save(update_fields=['closed_at'])
        later_close = ApprovalPeriodClose.objects.create(
            boundary=first_close.boundary,
            closed_at=datetime(2027, 1, 20, 12, 0, tzinfo=timezone.utc),
            closed_by=self.admin,
            scope_type='managed_scope',
            scope_key=f'managed-user:{self.admin.id}',
        )
        ApprovalPeriodCloseMember.objects.create(close=later_close, user=self.emp_a)

        self.api.force_authenticate(self.pm)
        res = self.api.get(
            f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12'
        )

        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['period_status'], 'closed')
        self.assertEqual(res.data['closed_by_name'], 'Team Manager')
        self.assertEqual(res.data['closed_at'], '2027-01-02T23:30:00+00:00')

        new_member = _mk('pmw_new_team_member', 'employee')
        new_member.profile.albanian_tl = self.lm_a
        new_member.profile.save(update_fields=['albanian_tl'])
        TeamMembership.objects.create(
            user_profile=new_member.profile,
            team=Team.objects.get(code='PMW_A'),
            is_primary_team=True,
        )
        team_open = self.api.get(
            f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12'
        )
        self.assertEqual(team_open.data['period_status'], 'open')
        # Each person keeps their own status while a teammate is still open.
        statuses = {row['user_id']: row['period_status'] for row in team_open.data['members']}
        self.assertEqual((statuses[self.emp_a.id], statuses[new_member.id]), ('closed', 'open'))

        employee_xlsx = self.api.get(
            f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12&export=xlsx&user_id={self.emp_a.id}'
        )
        self.assertEqual(employee_xlsx.status_code, 200)
        employee_workbook = load_workbook(BytesIO(employee_xlsx.content), read_only=True)
        employee_summary = list(employee_workbook['Summary'].values)
        self.assertIn(('Period status', 'Closed'), employee_summary)
        self.assertIn(('Closed at', '2027-01-03T00:30+01:00'), employee_summary)
        self.assertIn(('Closed by', 'Team Manager'), employee_summary)
        employee_workbook.close()

    @mock.patch.object(ScopedRateThrottle, 'THROTTLE_RATES', {'export': '1/minute'})
    def test_overtime_standby_workbook_export_is_throttled_only_for_export(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.api.force_authenticate(self.pm)
        base = f'/api/users/pm-workspace/line-managers/{self.lm_a.id}/overtime-standby/?month=2026-12'
        # Normal JSON reads do not consume the export budget.
        for _ in range(3):
            self.assertEqual(self.api.get(base).status_code, 200)
        self.assertEqual(self.api.get(f'{base}&export=xlsx').status_code, 200)
        self.assertEqual(self.api.get(f'{base}&export=xlsx').status_code, 429)
