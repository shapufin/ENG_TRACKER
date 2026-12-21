from datetime import date, datetime, timezone

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.dashboard.models.calendar import PublicHoliday
from apps.leave_management.models import LeaveBalance, LeaveRequest
from apps.overtime.models import Client
from apps.permissions.services.role_service import assign_role
from apps.users.models import Team, TeamMembership, Tech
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
