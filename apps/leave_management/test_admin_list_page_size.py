"""Admin roster lists must honour ?page_size= so the admin pages see every row."""
from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from apps.leave_management.models import LeaveBalance
from datetime import date
from core.utils.clock_testing import pin_clock

# Outcome depends on "today" (closed year, cutoff, rollover, rolling window): pin the
# app clock to a day the fixtures were written for (review 2026-12-15 F-9-02).
CLOCK_TODAY = date(2026, 12, 15)


class BalanceListPageSizeTests(APITestCase):
    def setUp(self):
        super().setUp()
        self.addCleanup(pin_clock(CLOCK_TODAY))

    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser(username='lbps_admin', password='x')
        for i in range(60):
            user = User.objects.create_user(username=f'lbps_{i}', password='x')
            LeaveBalance.objects.create(user=user, leave_type='vacation', year=2026, total_days=20)

    def test_page_size_param_returns_every_balance(self):
        self.client.force_authenticate(self.admin)
        response = self.client.get('/api/leave-management/balances/', {'page_size': 1000})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 60)
        self.assertEqual(len(response.data['results']), 60)
