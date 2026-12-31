"""A decision or delete moves the days the request holds now, not the ones it held before."""
from datetime import date, datetime, timezone as dt_timezone
from decimal import Decimal
from unittest import mock

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.leave_management.models import GlobalSettings, LeaveBalance, LeaveRequest
from apps.leave_management.viewsets import LeaveRequestViewSet
from core.utils.clock_testing import pin_clock

User = get_user_model()
CLOCK_TODAY = date(2026, 3, 1)


class LeaveBalanceRaceTests(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(CLOCK_TODAY))
        self.api = APIClient()
        self.emp = User.objects.create_user(username='race_emp', password='x')
        self.tl = User.objects.create_user(username='race_tl', password='x', is_staff=True)
        GlobalSettings.objects.update_or_create(pk=1, defaults={'carry_over_applied_year': 2026})
        self.current = LeaveBalance.objects.create(
            user=self.emp, leave_type='vacation', year=2026, total_days=25,
            accrual_start_date=date(2000, 1, 1),
        )
        self.carry = LeaveBalance.objects.create(
            user=self.emp, leave_type='vacation', year=2025, total_days=3,
            is_carry_over=True, expires_at=date(2026, 6, 30),
        )

    def _create(self, start, end):
        self.api.force_authenticate(user=self.emp)
        response = self.api.post('/api/leave-management/requests/', {
            'start_date': start, 'end_date': end, 'request_type': 'vacation', 'reason': 't',
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data['id']

    def _act(self, leave_id, verb, **data):
        self.api.force_authenticate(user=self.tl)
        response = self.api.post(f'/api/leave-management/requests/{leave_id}/{verb}/', data, format='json')
        self.assertEqual(response.status_code, 200, response.data)

    def test_reapproval_does_not_take_carry_days_spent_in_the_meantime(self):
        first = self._create('2026-03-09', '2026-03-11')
        self._act(first, 'reject', rejection_reason='x')
        second = self._create('2026-03-16', '2026-03-18')
        self._act(second, 'approve')

        self._act(first, 'approve')

        self.carry.refresh_from_db()
        self.current.refresh_from_db()
        self.assertEqual(self.carry.used_days, Decimal('3'))
        self.assertEqual(self.current.used_days, Decimal('3'))
        self.assertIsNone(LeaveRequest.objects.get(pk=first).carry_balance_id)

    def test_delete_releases_what_an_approval_just_charged(self):
        leave_id = self._create('2026-03-09', '2026-03-11')
        stale = LeaveRequest.objects.get(pk=leave_id)  # loaded while still pending
        self._act(leave_id, 'approve')

        view = LeaveRequestViewSet()
        view.request = mock.Mock(user=self.tl)
        view.perform_destroy(stale)

        self.carry.refresh_from_db()
        self.assertEqual((self.carry.used_days, self.carry.pending_days), (Decimal('0'), Decimal('0')))


class BalanceYearTests(TestCase):
    def test_a_new_hire_just_after_local_midnight_gets_the_new_year(self):
        # 23:30 UTC on 31 December is already 1 January in Europe/Tirane.
        moment = datetime(2026, 12, 31, 23, 30, tzinfo=dt_timezone.utc)
        with mock.patch('django.utils.timezone.now', return_value=moment), mock.patch(
            'apps.leave_management.models.core.business_today', return_value=date(2027, 1, 1),
        ):
            user = User.objects.create_user(username='new_year_hire', password='x')
            profile = user.profile
            profile.hire_date = date(2026, 12, 1)
            profile.save()

        years = list(LeaveBalance.objects.filter(user=user, is_carry_over=False).values_list('year', flat=True))
        self.assertEqual(years, [2027])
