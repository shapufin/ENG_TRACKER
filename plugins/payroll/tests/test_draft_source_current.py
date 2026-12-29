"""A payroll run prices live overtime only, at the times the entry has when it is finalized."""

from datetime import date, time
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.test import TestCase

from apps.overtime.models import Client, OvertimeLog
from plugins.payroll.models import PayrollConfiguration, PayrollRuleSet, PayrollRun, WageAssignment
from plugins.payroll.services.payroll_service import finalize_run, generate_draft_run

User = get_user_model()


class DraftSourceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        PayrollConfiguration.objects.update_or_create(
            pk=1, defaults={'require_tl_closed_before_finalize': False})
        call_command('seed_payroll_rules', verbosity=0)
        cls.admin = User.objects.create_superuser(username='dsc_admin', email='d@test.com', password='x')
        cls.employee = User.objects.create_user(username='dsc_emp', password='x')
        WageAssignment.objects.create(
            user=cls.employee, gross_monthly_wage=Decimal('100000'), effective_from=date(2026, 1, 1))
        cls.client_obj = Client.objects.create(name='DSC Client', code='DSC')

    def setUp(self):
        self.entry = OvertimeLog.objects.create(
            user=self.employee, client=self.client_obj, date=date(2026, 6, 10), status='approved',
            start_time=time(17), end_time=time(19), hours=2, requested_processing_period=date(2026, 6, 1),
        )

    def _draft(self):
        run = PayrollRun.objects.create(
            year=2026, month=6, status='draft', created_by=self.admin,
            rule_set=PayrollRuleSet.objects.get(code='AL_2026_BOSHTI_REFERENCE'),
        )
        generate_draft_run(run, [self.employee])
        return run

    def _move_to_night(self):
        self.entry.start_time, self.entry.end_time = time(22), time(0)
        self.entry.save()
        self.entry.refresh_from_db()
        self.assertEqual(self.entry.hours, 2)

    def test_changed_times_with_equal_hours_need_a_regenerate(self):
        run = self._draft()
        priced = run.source_entries.get().overtime_amount
        self._move_to_night()
        with self.assertRaisesMessage(ValidationError, 'changed after this draft was generated'):
            finalize_run(run, self.admin)
        generate_draft_run(run, [self.employee])
        self.assertGreater(run.source_entries.get().overtime_amount, priced)
        self.assertEqual(finalize_run(run, self.admin).status, 'finalized')

    def test_a_draft_from_before_times_were_recorded_still_finalizes(self):
        run = self._draft()
        line = run.lines.get()
        for detail in line.calculation_trace['entry_details']:
            detail.pop('start_time', None)
            detail.pop('end_time', None)
        line.save()
        self.assertEqual(finalize_run(run, self.admin).status, 'finalized')

    def test_a_deleted_entry_is_not_paid(self):
        OvertimeLog.objects.filter(pk=self.entry.pk).update(is_deleted=True)
        run = self._draft()
        self.assertFalse(run.source_entries.exists())
        self.assertEqual(run.lines.get().overtime_amount, 0)

    def test_an_entry_deleted_after_the_draft_blocks_finalize(self):
        run = self._draft()
        OvertimeLog.objects.filter(pk=self.entry.pk).update(is_deleted=True)
        with self.assertRaisesMessage(ValidationError, 'was deleted'):
            finalize_run(run, self.admin)
