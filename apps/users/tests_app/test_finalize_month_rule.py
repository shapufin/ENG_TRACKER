"""An approval period can be finalized once its month has started, never before."""

from datetime import date

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from apps.permissions.services.role_service import assign_role
from apps.users.models import ApprovalPeriodBoundary, ApprovalPeriodClose
from core.utils.clock_testing import pin_clock

URL = '/api/users/approval-periods/finalize/'


class FinalizeMonthRuleTests(APITestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 12, 31)))
        self.leader = User.objects.create_user(username='fmr_leader', password='x')
        assign_role(self.leader, 'albanian_tl')
        member = User.objects.create_user(username='fmr_member', password='x')
        member.profile.albanian_tl = self.leader
        member.profile.save()
        self.admin = User.objects.create_superuser(username='fmr_admin', email='f@test.com', password='x')

    def _finalize(self, period, actor=None):
        self.client.force_authenticate(actor or self.leader)
        return self.client.post(URL, {'period': period}, format='json')

    def test_a_month_that_has_not_started_is_refused_for_everyone(self):
        for actor in (self.leader, self.admin):
            response = self._finalize('2027-01-01', actor)
            with self.subTest(actor=actor.username):
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn('has not started', str(response.data))
        self.assertFalse(ApprovalPeriodClose.objects.exists())
        self.assertFalse(ApprovalPeriodBoundary.objects.exists())

    def test_the_running_and_past_months_are_accepted(self):
        for period in ('2026-12-01', '2026-11-01'):
            with self.subTest(period=period):
                self.assertEqual(self._finalize(period).status_code, 201)
