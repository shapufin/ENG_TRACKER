"""Wage windows stay non-overlapping, and only payroll subjects get a line."""
from datetime import date
from decimal import Decimal
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from plugins.payroll.models import PayrollRuleSet, PayrollRun, WageAssignment
from plugins.payroll.serializers import WageAssignmentCreateSerializer
from plugins.payroll.viewsets import PayrollRunViewSet

User = get_user_model()


class WageWindowPatchTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='window_user', password='x')
        self.first = WageAssignment.objects.create(
            user=self.user, gross_monthly_wage=Decimal('100000'),
            effective_from=date(2026, 1, 1), effective_to=date(2026, 6, 30), is_active=True,
        )
        WageAssignment.objects.create(
            user=self.user, gross_monthly_wage=Decimal('110000'),
            effective_from=date(2026, 7, 1), is_active=True,
        )

    def _patch(self, data):
        return WageAssignmentCreateSerializer(self.first, data=data, partial=True)

    def test_clearing_the_end_date_cannot_overlap_a_later_wage(self):
        serializer = self._patch({'effective_to': None})
        self.assertFalse(serializer.is_valid())
        self.assertIn('effective_from', serializer.errors)

    def test_an_end_date_before_the_stored_start_is_refused(self):
        serializer = self._patch({'effective_to': '2025-12-31'})
        self.assertFalse(serializer.is_valid())
        self.assertIn('effective_to', serializer.errors)


class GenerateLineSubjectTests(TestCase):
    def test_a_manager_gets_no_single_line(self):
        admin = User.objects.create_superuser('line_admin', 'a@example.com', 'x')
        manager = User.objects.create_user(username='line_manager_it', password='x')
        call_command('seed_payroll_rules', verbosity=0)
        run = PayrollRun.objects.create(
            year=2026, month=8, status='draft',
            rule_set=PayrollRuleSet.objects.get(code='AL_2026_BOSHTI_REFERENCE'),
        )
        request = APIRequestFactory().post('/x/', {'user_id': manager.id}, format='json')
        force_authenticate(request, user=admin)
        with mock.patch(
            'apps.users.services.team_leaders.italian_tl_user_ids', return_value={manager.id},
        ):
            response = PayrollRunViewSet.as_view({'post': 'generate_line'})(request, pk=run.id)
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('Manager', str(response.data))
