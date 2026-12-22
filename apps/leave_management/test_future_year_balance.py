"""Regression tests for future-year vacation requests and balance rows."""
from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.leave_management.models import GlobalSettings, LeaveBalance
from apps.leave_management.viewsets import LeaveRequestViewSet
from core.utils.timezone_local import business_today

User = get_user_model()


class FutureYearBalanceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='fy_emp', password='x')
        self.next_year = business_today().year + 1
        settings_obj, _ = GlobalSettings.objects.get_or_create(pk=1)
        settings_obj.default_yearly_leave_days = Decimal('22.0')
        settings_obj.save(update_fields=['default_yearly_leave_days'])

    def test_failed_future_year_validation_does_not_persist_balance_row(self):
        # 40+ weekdays exceeds the 22-day annual allowance.
        start = date(self.next_year, 1, 5)
        end = start + timedelta(days=60)
        viewset = LeaveRequestViewSet()

        with self.assertRaises(ValidationError):
            viewset._validate_vacation_request(self.user, start, end, is_half_day=False)

        self.assertFalse(
            LeaveBalance.objects.filter(
                user=self.user, leave_type='vacation', year=self.next_year,
            ).exists()
        )

    def test_existing_future_year_balance_is_used_for_validation(self):
        LeaveBalance.objects.create(
            user=self.user,
            leave_type='vacation',
            is_carry_over=False,
            year=self.next_year,
            total_days=Decimal('2.0'),
            used_days=Decimal('0.0'),
            pending_days=Decimal('0.0'),
        )
        start = date(self.next_year, 1, 5)
        end = start + timedelta(days=6)
        viewset = LeaveRequestViewSet()

        with self.assertRaises(ValidationError):
            viewset._validate_vacation_request(self.user, start, end, is_half_day=False)

    def test_valid_future_year_request_creates_and_reserves_only_future_year_row(self):
        current_year = business_today().year
        current_balance = LeaveBalance.objects.create(
            user=self.user,
            leave_type='vacation',
            is_carry_over=False,
            year=current_year,
            total_days=Decimal('22.0'),
            used_days=Decimal('5.0'),
            pending_days=Decimal('0.0'),
        )
        start = date(self.next_year, 1, 4)
        while start.weekday() >= 5:
            start += timedelta(days=1)

        api = APIClient()
        api.force_authenticate(user=self.user)
        response = api.post(
            '/api/leave-management/requests/',
            {
                'request_type': 'vacation',
                'start_date': start.isoformat(),
                'end_date': start.isoformat(),
                'reason': 'Next year planning',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201, response.data)

        future_balance = LeaveBalance.objects.get(
            user=self.user, leave_type='vacation', is_carry_over=False, year=self.next_year,
        )
        self.assertEqual(future_balance.pending_days, Decimal('1.0'))
        current_balance.refresh_from_db()
        self.assertEqual(current_balance.pending_days, Decimal('0.0'))
        self.assertEqual(current_balance.used_days, Decimal('5.0'))
