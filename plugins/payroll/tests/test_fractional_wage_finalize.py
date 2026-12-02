"""Regression (2026-12-02): a fresh draft must finalize when the WageAssignment
carries fractional lek (annual / 12 = 101241.80) and whole-lek rounding is on.

The draft used to store the rounded wage (101242.00) while the staleness check
compared the raw wage (101241.80), so finalize refused a draft generated
seconds earlier. The stored input must match the raw wage exactly, and a
change that rounds to the same whole lek (101241.80 -> 101241.90) must still
block finalize.
"""
from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.test import TestCase

from plugins.payroll.models import PayrollConfiguration, PayrollRun, PayrollRuleSet, WageAssignment
from plugins.payroll.services.payroll_service import finalize_run, generate_draft_run

User = get_user_model()


class FractionalWageFinalizeTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        PayrollConfiguration.objects.update_or_create(
            pk=1, defaults={
                'require_tl_closed_before_finalize': False,
                'rounding_mode': 'half_up',
                'rounding_precision': 0,
            },
        )
        call_command('seed_payroll_rules', verbosity=0)
        cls.rule_set = PayrollRuleSet.objects.get(code='AL_2026_BOSHTI_REFERENCE')
        cls.admin = User.objects.create_superuser(
            username='frac_admin', email='frac_admin@test.com', password='pass',
        )
        cls.employee = User.objects.create_user(username='frac_emp', password='pass')
        cls.wage = WageAssignment.objects.create(
            user=cls.employee, gross_monthly_wage=Decimal('101241.80'),
            effective_from=date(2026, 1, 1), is_active=True,
        )

    def _fresh_draft(self):
        run = PayrollRun.objects.create(
            year=2026, month=6, status='draft', rule_set=self.rule_set,
            created_by=self.admin,
        )
        generate_draft_run(run, [self.employee])
        return run

    def test_fresh_draft_with_fractional_wage_finalizes(self):
        run = self._fresh_draft()
        finalize_run(run, self.admin)
        run.refresh_from_db()
        self.assertEqual(run.status, 'finalized')

    def test_stored_line_wage_is_the_exact_input(self):
        run = self._fresh_draft()
        line = run.lines.get(user=self.employee)
        self.assertEqual(line.gross_monthly_wage, Decimal('101241.80'))

    def test_wage_edit_that_rounds_to_same_lek_still_blocks_finalize(self):
        run = self._fresh_draft()
        WageAssignment.objects.filter(pk=self.wage.pk).update(gross_monthly_wage=Decimal('101241.90'))
        with self.assertRaises(ValidationError) as ctx:
            finalize_run(run, self.admin)
        self.assertIn('Regenerate', ctx.exception.messages[0])
        run.refresh_from_db()
        self.assertEqual(run.status, 'draft')
