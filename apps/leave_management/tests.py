"""
Tests for leave_management app.
"""

from apps.permissions.services.role_service import assign_role
from datetime import date, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase
from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework import status

from .models import LeaveRequest, LeaveBalance, GlobalSettings, count_business_days
from apps.dashboard.models.calendar import CalendarWorkspace
from core.utils.clock_testing import freeze_business_today, pin_clock
from apps.users.models import Team, TeamMembership

# Outcome depends on "today" (closed year, cutoff, rollover, rolling window): pin the
# app clock to a day the fixtures were written for (review 2026-12-15 F-9-02).
CLOCK_TODAY = date(2026, 12, 15)


class LeaveRequestViewSetTests(TestCase):
    """Test LeaveRequestViewSet CRUD operations and approval workflow."""

    def setUp(self):
        """Set up test data."""
        self.addCleanup(pin_clock(CLOCK_TODAY))
        self.client = APIClient()
        today = timezone.localdate()
        self.business_day = today + timedelta(days=(7 - today.weekday()) % 7 or 7)
        self.user = User.objects.create_user(username='testuser', password='testpass')
        self.staff_user = User.objects.create_user(username='staff', password='testpass', is_staff=True)

        # Create leave balance for user (set accrual_start_date far in the past for full accrual)
        self.settings = GlobalSettings.objects.get_or_create(pk=1)[0]
        current_year = timezone.now().year
        self.balance = LeaveBalance.objects.create(
            user=self.user,
            leave_type='vacation',
            year=current_year,
            total_days=self.settings.default_yearly_leave_days,
            accrual_start_date=date(2000, 1, 1)
        )
        self.workspace = CalendarWorkspace.objects.create(name='Leave WS', code='lv-ws', is_public=True)

    def test_count_business_days_excludes_weekends(self):
        """Mon–Fri range spanning a weekend must not count Sat/Sun."""
        # 2026-07-24 is Friday; 2026-07-27 is Monday → Fri+Mon = 2 business days
        self.assertEqual(count_business_days(date(2026, 7, 24), date(2026, 7, 27)), 2)
        # Pure weekend
        self.assertEqual(count_business_days(date(2026, 7, 25), date(2026, 7, 26)), 0)
        # Full week Mon–Sun
        self.assertEqual(count_business_days(date(2026, 7, 20), date(2026, 7, 26)), 5)

    def test_validate_and_deduct_use_same_business_day_count(self):
        """Validation must charge the same weekday count as LeaveRequest.days_requested."""
        # Fixed Fri–Mon range: 2 business days (not 4 calendar days).
        start = date(2026, 7, 24)  # Friday
        end = date(2026, 7, 27)    # Monday
        expected = count_business_days(start, end)
        self.assertEqual(expected, 2)

        initial_pending = self.balance.pending_days
        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            '/api/leave-management/requests/',
            {
                'start_date': start.isoformat(),
                'end_date': end.isoformat(),
                'request_type': 'vacation',
                'reason': 'Weekend-spanning leave',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(response.data['days_requested'], expected)

        self.balance.refresh_from_db()
        self.assertEqual(
            float(self.balance.pending_days),
            float(initial_pending) + expected,
            "pending_days must increase by business days only",
        )

    def test_recovery_holiday_uses_weekdays_without_touching_vacation_balance(self):
        start = self.business_day
        end = start + timedelta(days=3)
        initial_balance = (self.balance.pending_days, self.balance.used_days)
        self.client.force_authenticate(user=self.user)

        response = self.client.post(
            '/api/leave-management/requests/',
            {
                'start_date': start.isoformat(),
                'end_date': end.isoformat(),
                'request_type': 'recovery_holiday',
                'reason': 'Worked a public holiday',
            },
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(response.data['request_type'], 'recovery_holiday')
        self.assertEqual(response.data['request_type_display'], 'Recovery Holiday')
        self.assertEqual(response.data['days_requested'], count_business_days(start, end))
        request_obj = LeaveRequest.objects.get(pk=response.data['id'])
        self.assertIsNone(request_obj.balance_id)
        self.assertIsNone(request_obj.carry_balance_id)
        self.balance.refresh_from_db()
        self.assertEqual((self.balance.pending_days, self.balance.used_days), initial_balance)

    def test_recovery_holiday_cannot_be_a_half_day(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            '/api/leave-management/requests/',
            {
                'start_date': self.business_day.isoformat(),
                'end_date': self.business_day.isoformat(),
                'request_type': 'recovery_holiday',
                'is_half_day': True,
                'half_day_period': 'morning',
            },
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.data)
        self.assertIn('Only vacation can be taken as a half day.', response.data['non_field_errors'][0])
        self.assertNotIn('request_type', response.data)

    def test_recovery_holiday_approval_rejection_and_delete_do_not_change_balance(self):
        self.client.force_authenticate(user=self.user)
        created = self.client.post(
            '/api/leave-management/requests/',
            {
                'start_date': self.business_day.isoformat(),
                'end_date': self.business_day.isoformat(),
                'request_type': 'recovery_holiday',
                'reason': 'Worked a public holiday',
            },
            format='json',
        )
        self.assertEqual(created.status_code, status.HTTP_201_CREATED, created.data)
        request_id = created.data['id']
        initial_balance = (self.balance.pending_days, self.balance.used_days)
        self.client.force_authenticate(user=self.staff_user)

        approved = self.client.post(f'/api/leave-management/requests/{request_id}/approve/')
        self.assertEqual(approved.status_code, status.HTTP_200_OK, approved.data)
        rejected = self.client.post(
            f'/api/leave-management/requests/{request_id}/reject/',
            {'rejection_reason': 'Please choose another date'},
            format='json',
        )
        self.assertEqual(rejected.status_code, status.HTTP_200_OK, rejected.data)
        deleted = self.client.delete(f'/api/leave-management/requests/{request_id}/')
        self.assertEqual(deleted.status_code, status.HTTP_204_NO_CONTENT, deleted.data)

        self.balance.refresh_from_db()
        self.assertEqual((self.balance.pending_days, self.balance.used_days), initial_balance)

    def test_admin_request_counts_include_recovery_holiday(self):
        self.client.force_authenticate(user=self.user)
        created = self.client.post(
            '/api/leave-management/requests/',
            {
                'start_date': self.business_day.isoformat(),
                'end_date': self.business_day.isoformat(),
                'request_type': 'recovery_holiday',
                'reason': 'Worked a public holiday',
            },
            format='json',
        )
        self.assertEqual(created.status_code, status.HTTP_201_CREATED, created.data)
        self.client.force_authenticate(user=self.staff_user)

        response = self.client.get('/api/leave-management/requests/admin_requests/')

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data['status_counts']['recovery_holiday'], 1)

    def test_weekend_only_vacation_rejected(self):
        """A Sat–Sun range has 0 business days and must fail validation."""
        self.client.force_authenticate(user=self.user)
        response = self.client.post(
            '/api/leave-management/requests/',
            {
                'start_date': '2026-07-25',  # Saturday
                'end_date': '2026-07-26',    # Sunday
                'request_type': 'vacation',
                'reason': 'Weekend only',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.data)

    def test_user_balance_summary_includes_previous_year_carry_over(self):
        """Carry-over rows are year=N-1; summary must not filter year=current."""
        current_year = timezone.now().year
        carry = LeaveBalance.objects.create(
            user=self.user,
            leave_type='vacation',
            year=current_year - 1,
            total_days=5,
            is_carry_over=True,
            expires_at=date(current_year, 12, 31),
        )
        self.client.force_authenticate(user=self.user)
        response = self.client.get('/api/leave-management/balances/user_balance_summary/')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertIsNotNone(response.data['vacation']['carry_over'])
        self.assertEqual(response.data['vacation']['carry_over']['id'], carry.id)
        self.assertNotIn('sick', response.data)

    def test_create_leave_request(self):
        """Test creating a leave request."""
        data = {
            'start_date': timezone.now().date().isoformat(),
            'end_date': (timezone.now().date() + timezone.timedelta(days=4)).isoformat(),
            'request_type': 'vacation',
            'reason': 'Test leave'
        }
        self.client.force_authenticate(user=self.user)
        response = self.client.post('/api/leave-management/requests/', data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(LeaveRequest.objects.count(), 1)

    def test_approve_leave_request(self):
        """Test approving a leave request."""
        request = LeaveRequest.objects.create(
            user=self.user,
            start_date=self.business_day,
            end_date=self.business_day,
            request_type='vacation',
            reason='Test leave',
            status='pending',
            balance=self.balance
        )
        self.client.force_authenticate(user=self.staff_user)
        response = self.client.post(f'/api/leave-management/requests/{request.id}/approve/')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        request.refresh_from_db()
        self.assertEqual(request.status, 'approved')

    def test_reject_leave_request(self):
        """Test rejecting a leave request."""
        request = LeaveRequest.objects.create(
            user=self.user,
            start_date=self.business_day,
            end_date=self.business_day,
            request_type='vacation',
            reason='Test leave',
            status='pending',
            balance=self.balance
        )
        data = {'rejection_reason': 'Insufficient balance'}
        self.client.force_authenticate(user=self.staff_user)
        response = self.client.post(f'/api/leave-management/requests/{request.id}/reject/', data)
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        request.refresh_from_db()
        self.assertEqual(request.status, 'rejected')

    def test_overlapping_leave_request_blocked(self):
        """Ensure overlapping requests are rejected with 400 error."""
        start = self.business_day
        LeaveRequest.objects.create(
            user=self.user,
            start_date=start,
            end_date=start + timezone.timedelta(days=2),
            request_type='vacation',
            status='approved',
            balance=self.balance
        )

        payload = {
            'start_date': start.isoformat(),
            'end_date': (start + timezone.timedelta(days=1)).isoformat(),
            'request_type': 'vacation',
            'reason': 'Overlap attempt'
        }
        self.client.force_authenticate(user=self.user)
        response = self.client.post('/api/leave-management/requests/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.data)
        self.assertIn('Overlapping', str(response.data))

    def test_carry_over_expiry_respects_timezone(self):
        """Carry-over expiry check must use business_today() to avoid drift."""
        balance = LeaveBalance.objects.create(
            user=self.user,
            leave_type='vacation',
            year=timezone.now().year - 1,
            total_days=10,
            used_days=0,
            pending_days=0,
            is_carry_over=True,
            expires_at=date(2026, 3, 31)
        )
        with patch('apps.leave_management.models.core.business_today', return_value=date(2026, 4, 1)):
            self.assertTrue(balance.is_expired)

    def test_hr_user_cannot_create_leave_request(self):
        """HR users must be denied create even though they pass IsAuthenticated."""
        hr_user = User.objects.create_user(username='hruser', password='testpass')
        profile = hr_user.profile
        assign_role(hr_user, 'hr')
        assign_role(hr_user, 'hr')
        profile.save()

        self.client.force_authenticate(user=hr_user)
        data = {
            'start_date': timezone.now().date().isoformat(),
            'end_date': (timezone.now().date() + timezone.timedelta(days=1)).isoformat(),
            'request_type': 'sick',
            'reason': 'HR create attempt',
        }
        response = self.client.post('/api/leave-management/requests/', data, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN, response.data)

    def test_team_pending_months_groups_by_month(self):
        """team_pending_months returns months with pending counts, sorted ascending."""
        LeaveRequest.objects.create(
            user=self.user, start_date=date(2026, 3, 10), end_date=date(2026, 3, 12),
            request_type='vacation', reason='Mar', status='pending', balance=self.balance,
        )
        LeaveRequest.objects.create(
            user=self.user, start_date=date(2026, 1, 5), end_date=date(2026, 1, 8),
            request_type='sick', reason='Jan', status='pending', balance=self.balance,
        )
        LeaveRequest.objects.create(
            user=self.user, start_date=date(2026, 2, 1), end_date=date(2026, 2, 3),
            request_type='vacation', reason='Approved', status='approved', balance=self.balance,
        )
        self.client.force_authenticate(user=self.staff_user)
        response = self.client.get('/api/leave-management/requests/team_pending_months/')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        months = response.data
        self.assertEqual(len(months), 2)
        self.assertEqual(months[0]['month'], '2026-01-01')
        self.assertEqual(months[0]['count'], 1)
        self.assertEqual(months[1]['month'], '2026-03-01')
        self.assertEqual(months[1]['count'], 1)

    def test_deduct_balance_uses_carry_over_when_sufficient(self):
        """When carry-over fully covers the request, only carry-over is deducted."""
        current_year = timezone.now().year
        future_expiry = date(current_year, 12, 31)
        carry = LeaveBalance.objects.create(
            user=self.user,
            leave_type='vacation',
            year=current_year - 1,
            total_days=10,
            is_carry_over=True,
            expires_at=future_expiry,
        )
        initial_carry_pending = carry.pending_days
        initial_balance_pending = self.balance.pending_days

        self.client.force_authenticate(user=self.user)
        data = {
            'start_date': timezone.now().date().isoformat(),
            'end_date': (timezone.now().date() + timezone.timedelta(days=2)).isoformat(),
            'request_type': 'vacation',
            'reason': 'Using carry-over',
        }
        response = self.client.post('/api/leave-management/requests/', data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

        carry.refresh_from_db()
        self.balance.refresh_from_db()
        self.assertGreater(carry.pending_days, initial_carry_pending, "carry-over pending should increase")
        self.assertEqual(self.balance.pending_days, initial_balance_pending, "current year should be untouched")

    def test_deduct_balance_spills_remainder_to_current_year(self):
        """Carry-over is used first; the days it cannot cover come from the current year."""
        current_year = timezone.now().year
        future_expiry = date(current_year, 12, 31)
        carry = LeaveBalance.objects.create(
            user=self.user,
            leave_type='vacation',
            year=current_year - 1,
            total_days=2,
            is_carry_over=True,
            expires_at=future_expiry,
        )
        initial_carry_pending = carry.pending_days
        initial_balance_pending = self.balance.pending_days

        start = timezone.now().date()
        end = start + timezone.timedelta(days=4)
        counted = count_business_days(start, end)

        self.client.force_authenticate(user=self.user)
        data = {
            'start_date': start.isoformat(),
            'end_date': end.isoformat(),
            'request_type': 'vacation',
            'reason': 'Requesting more than carry-over covers',
        }
        response = self.client.post('/api/leave-management/requests/', data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

        carry_part = min(2, counted)
        carry.refresh_from_db()
        self.balance.refresh_from_db()
        self.assertEqual(carry.pending_days - initial_carry_pending, carry_part, "carry-over used first")
        self.assertEqual(
            self.balance.pending_days - initial_balance_pending, counted - carry_part,
            "remainder comes from the current year",
        )

    def test_team_endpoints_workspace_scope(self):
        """Leave TL endpoints work with or without workspace_ids."""
        self.client.force_authenticate(user=self.staff_user)

        # team_balances without workspace returns all team entries
        response = self.client.get('/api/leave-management/balances/team_balances/')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)

        # L2: a non-numeric year is a 400, not a 500
        response = self.client.get('/api/leave-management/balances/team_balances/', {'year': 'abc'})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.data)

        # team_balances with workspace also works
        response = self.client.get('/api/leave-management/balances/team_balances/', {'workspace_ids': str(self.workspace.id)})
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)

        # team_logs without workspace returns all team entries
        response = self.client.get('/api/leave-management/requests/team_logs/')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)

        response = self.client.get('/api/leave-management/requests/team_logs/', {'workspace_ids': str(self.workspace.id)})
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)

    def test_team_leader_default_list_shows_only_own_requests(self):
        """A TL's plain list (personal dashboard) must not include team rows.

        Team-wide visibility belongs to team_logs/team_pending — the default
        list is what the personal dashboard calls and must stay self-only,
        matching overtime/standby's PersonalOnlyFilterMixin behavior.
        """
        tl_user = User.objects.create_user(username='lv-tl', password='testpass')
        member = User.objects.create_user(username='lv-member', password='testpass')
        team = Team.objects.create(name='Leave TL Team', code=f'LV{uuid4().hex[:8]}', team_leader=tl_user)
        TeamMembership.objects.create(user_profile=member.profile, team=team)

        member_balance = LeaveBalance.objects.create(
            user=member, leave_type='vacation', year=timezone.now().year,
            total_days=self.settings.default_yearly_leave_days,
        )
        LeaveRequest.objects.create(
            user=member, start_date=self.business_day, end_date=self.business_day,
            request_type='vacation', reason='Member leave', status='pending',
            balance=member_balance,
        )
        tl_balance = LeaveBalance.objects.create(
            user=tl_user, leave_type='vacation', year=timezone.now().year,
            total_days=self.settings.default_yearly_leave_days,
        )
        LeaveRequest.objects.create(
            user=tl_user, start_date=self.business_day, end_date=self.business_day,
            request_type='vacation', reason='TL own leave', status='pending',
            balance=tl_balance,
        )

        self.client.force_authenticate(user=tl_user)

        response = self.client.get('/api/leave-management/requests/')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        results = response.data.get('results', response.data)
        returned_users = {r['user'] for r in results}
        self.assertEqual(returned_users, {tl_user.id})

        # Team-wide view is unaffected — team_pending still shows the member.
        response = self.client.get('/api/leave-management/requests/team_pending/')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)

    def test_regular_team_member_is_forbidden_from_leave_team_logs(self):
        """Regular team members must not access leave team endpoints."""
        teammate = User.objects.create_user(username='lv-teammate', password='testpass')
        team = Team.objects.create(name='Leave Team', code=f'LV{uuid4().hex[:8]}')
        TeamMembership.objects.create(user_profile=self.user.profile, team=team, is_primary_team=True)
        TeamMembership.objects.create(user_profile=teammate.profile, team=team)
        workspace = CalendarWorkspace.objects.create(
            name='Leave Workspace',
            code=f'lv-ws-{uuid4().hex[:8]}',
            team=team,
            is_public=False,
        )
        teammate_balance = LeaveBalance.objects.create(
            user=teammate,
            leave_type='vacation',
            year=timezone.now().year,
            total_days=self.settings.default_yearly_leave_days,
        )
        LeaveRequest.objects.create(
            user=teammate,
            start_date=self.business_day,
            end_date=self.business_day,
            request_type='vacation',
            reason='Team leave',
            status='approved',
            balance=teammate_balance,
        )

        self.client.force_authenticate(user=self.user)
        response = self.client.get('/api/leave-management/requests/team_logs/', {'workspace_ids': str(workspace.id)})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN, response.data)

    def test_user_without_team_blocked_from_leave_team_logs(self):
        """Users without team membership should be denied access to team_logs."""
        team = Team.objects.create(name='Other Leave Team', code=f'LV{uuid4().hex[8:16]}')
        workspace = CalendarWorkspace.objects.create(
            name='Other Leave Workspace',
            code=f'lv-ws-{uuid4().hex[8:]}',
            team=team,
            is_public=False,
        )
        self.client.force_authenticate(user=self.user)
        response = self.client.get('/api/leave-management/requests/team_logs/', {'workspace_ids': str(workspace.id)})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN, response.data)

    def test_carry_over_expires_at_the_business_midnight_not_utc(self):
        """22:30 UTC on 31 March is already 1 April in Tirane (UTC+2): expired."""
        from datetime import datetime, timezone as dt_timezone
        from unittest import mock
        from core.utils import timezone_local
        balance = LeaveBalance.objects.create(
            user=self.user, leave_type='vacation', year=2025, total_days=10,
            is_carry_over=True, expires_at=date(2026, 3, 31),
        )
        fake = mock.MagicMock(wraps=datetime)
        fake.now.side_effect = lambda tz=None: datetime(2026, 3, 31, 22, 30, tzinfo=dt_timezone.utc).astimezone(tz)
        with mock.patch.object(timezone_local, 'datetime', fake):
            self.assertTrue(balance.is_expired)

    def test_carry_over_priority_before_march_31(self):
        """Carry-over is prioritized before March 31 deadline."""
        current_year = timezone.now().year
        carry_over_expiry = date(current_year, 3, 31)
        
        # Mock today to be before March 31
        clock = freeze_business_today(date(current_year, 1, 15))
        self.addCleanup(clock.stop)
        carry = LeaveBalance.objects.create(
            user=self.user,
            leave_type='vacation',
            year=current_year - 1,
            total_days=5,
            is_carry_over=True,
            expires_at=carry_over_expiry,
        )
        initial_carry_pending = carry.pending_days
        initial_balance_pending = self.balance.pending_days

        self.client.force_authenticate(user=self.user)
        data = {
            'start_date': date(current_year, 1, 20).isoformat(),
            'end_date': date(current_year, 1, 22).isoformat(),
            'request_type': 'vacation',
            'reason': 'Before March 31',
        }
        response = self.client.post('/api/leave-management/requests/', data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

        carry.refresh_from_db()
        self.balance.refresh_from_db()
        self.assertGreater(carry.pending_days, initial_carry_pending, "carry-over should be used before March 31")
        self.assertEqual(self.balance.pending_days, initial_balance_pending, "current year should be untouched")

    def test_calendar_fetch_honors_page_size(self):
        """Calendar workspace fetches with page_size must return the full set
        instead of the global 50-row default page (LargeResultsPagination)."""
        self.client.force_authenticate(user=self.staff_user)
        teammate = User.objects.create_user(username='lv-page', password='testpass')
        self.workspace.allowed_users.add(teammate)
        LeaveBalance.objects.create(
            user=teammate,
            leave_type='vacation',
            year=timezone.now().year,
            total_days=self.settings.default_yearly_leave_days,
        )
        d = self.business_day
        for i in range(55):
            while d.weekday() >= 5:
                d += timedelta(days=1)
            LeaveRequest.objects.create(
                user=teammate,
                start_date=d,
                end_date=d,
                request_type='vacation',
                reason=f'Page test {i}',
                status='approved',
            )
            d += timedelta(days=1)

        base_params = {'workspace_ids': str(self.workspace.id), 'calendar': 'true'}

        # Without page_size the global default caps the page at 50 rows.
        response = self.client.get('/api/leave-management/requests/', base_params)
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(len(response.data['results']), 50)

        # The calendar sends page_size=10000 and must receive everything.
        response = self.client.get(
            '/api/leave-management/requests/',
            {**base_params, 'page_size': 10000},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data['count'], 55)
        self.assertEqual(len(response.data['results']), 55)

    def test_leave_submitted_at_backfill(self):
        """Pre-existing rows get submitted_at == created_at via the data migration."""
        leave = LeaveRequest.objects.create(
            user=self.user,
            start_date=self.business_day,
            end_date=self.business_day,
            request_type='vacation',
            reason='Backfill check',
        )
        leave.refresh_from_db()
        self.assertIsNotNone(leave.submitted_at)
        self.assertEqual(leave.submitted_at, leave.created_at)

    def test_submitted_at_cannot_be_spoofed_on_create(self):
        """A client-supplied submitted_at must be ignored, not persisted."""
        self.client.force_authenticate(user=self.user)
        spoofed = '2000-01-01T00:00:00Z'
        response = self.client.post(
            '/api/leave-management/requests/',
            {
                'start_date': self.business_day.isoformat(),
                'end_date': self.business_day.isoformat(),
                'request_type': 'vacation',
                'reason': 'Spoof attempt',
                'submitted_at': spoofed,
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        leave = LeaveRequest.objects.get(pk=response.data['id'])
        self.assertNotEqual(leave.submitted_at.isoformat(), '2000-01-01T00:00:00+00:00')
        self.assertEqual(leave.submitted_at, leave.created_at)


class LeaveBalanceTransitionTests(TestCase):
    """Balance must follow status transitions: pending -> approved -> rejected -> approved."""

    def setUp(self):
        self.addCleanup(pin_clock(CLOCK_TODAY))
        self.api = APIClient()
        self.user = User.objects.create_user(username='lv_transition_emp', password='x')
        self.tl = User.objects.create_user(username='lv_transition_tl', password='x', is_staff=True)
        settings = GlobalSettings.objects.get_or_create(pk=1)[0]
        self.balance = LeaveBalance.objects.create(
            user=self.user, leave_type='vacation', year=2026,
            total_days=settings.default_yearly_leave_days, accrual_start_date=date(2000, 1, 1),
        )
        self.api.force_authenticate(user=self.user)
        response = self.api.post('/api/leave-management/requests/', {
            'start_date': '2026-12-07', 'end_date': '2026-12-08', 'request_type': 'vacation', 'reason': 't',
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.leave_id = response.data['id']
        self.api.force_authenticate(user=self.tl)

    def _state(self):
        self.balance.refresh_from_db()
        return float(self.balance.pending_days), float(self.balance.used_days)

    def test_approve_moves_pending_days_to_used(self):
        self.assertEqual(self._state(), (2.0, 0.0))
        self.api.post(f'/api/leave-management/requests/{self.leave_id}/approve/', {}, format='json')
        self.assertEqual(self._state(), (0.0, 2.0))

    def test_rejecting_an_approved_leave_restores_used_days(self):
        self.api.post(f'/api/leave-management/requests/{self.leave_id}/approve/', {}, format='json')
        response = self.api.post(
            f'/api/leave-management/requests/{self.leave_id}/reject/', {'rejection_reason': 'x'}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(self._state(), (0.0, 0.0))

    def test_approving_a_rejected_leave_deducts_used_days(self):
        self.api.post(f'/api/leave-management/requests/{self.leave_id}/reject/', {'rejection_reason': 'x'}, format='json')
        self.assertEqual(self._state(), (0.0, 0.0))
        self.api.post(f'/api/leave-management/requests/{self.leave_id}/approve/', {}, format='json')
        self.assertEqual(self._state(), (0.0, 2.0))

    def test_reapproving_an_approved_leave_does_not_double_count(self):
        self.api.post(f'/api/leave-management/requests/{self.leave_id}/approve/', {}, format='json')
        self.api.post(f'/api/leave-management/requests/{self.leave_id}/approve/', {}, format='json')
        self.assertEqual(self._state(), (0.0, 2.0))


class GlobalSettingsViewSetTests(TestCase):
    """GlobalSettings singleton must be reachable via list() on a DB where
    no leave request has ever been submitted — nothing else creates the
    pk=1 row, and the frontend only ever calls list(), never retrieve()."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username='testuser', password='testpass')
        self.client.force_authenticate(self.user)

    def test_list_on_empty_db_returns_singleton(self):
        self.assertEqual(GlobalSettings.objects.count(), 0)
        response = self.client.get('/api/leave-management/settings/')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data['count'], 1)
        self.assertEqual(len(response.data['results']), 1)

