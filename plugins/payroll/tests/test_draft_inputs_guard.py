"""A draft is finalized only with everyone in it, priced on today's inputs."""
from datetime import date, time
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.test import TestCase

from apps.dashboard.models.calendar import PublicHoliday
from apps.overtime.models import Client, OvertimeLog
from plugins.payroll.models import (
    PayrollConfiguration, PayrollRuleSet, PayrollRun, WageAssignment,
)
from plugins.payroll.services.calendar_service import add_holiday, seed_albania_2026
from plugins.payroll.services.payroll_service import (
    auto_finalize_run, finalize_run, generate_draft_run, regenerate_single_line,
)

User = get_user_model()
SATURDAY = date(2026, 8, 8)
WEDNESDAY = date(2026, 8, 12)


class DraftInputsGuardTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.first = User.objects.create_user(username='guard_first', password='x')
        cls.second = User.objects.create_user(username='guard_second', password='x')
        for user in (cls.first, cls.second):
            WageAssignment.objects.create(
                user=user, gross_monthly_wage=Decimal('100000'),
                effective_from=date(2026, 1, 1), is_active=True,
            )
        call_command('seed_payroll_rules', verbosity=0)
        cls.rule_set = PayrollRuleSet.objects.get(code='AL_2026_BOSHTI_REFERENCE')
        cls.calendar = seed_albania_2026()
        cls.client_obj = Client.objects.create(name='Guard client', code='GUARD')
        config = PayrollConfiguration.get_singleton()
        config.require_tl_closed_before_finalize = False
        config.save()

    def setUp(self):
        OvertimeLog.objects.create(
            user=self.first, client=self.client_obj, date=SATURDAY, hours=2,
            start_time=time(10), end_time=time(12), status='approved', description='x',
        )
        self.run = PayrollRun.objects.create(year=2026, month=8, status='draft', rule_set=self.rule_set)
        generate_draft_run(self.run, [self.first, self.second])

    def _end_wage(self, user):
        WageAssignment.objects.filter(user=user).update(effective_to=date(2026, 7, 31))

    def _global_holiday(self, day):
        PublicHoliday.objects.create(name='Late holiday', date=day)

    def test_cutoff_refresh_never_drops_a_person_from_the_draft(self):
        self._end_wage(self.second)

        self.assertFalse(auto_finalize_run(self.run, 'cutoff'))

        self.run.refresh_from_db()
        self.assertEqual(self.run.status, 'draft')
        self.assertEqual(self.run.lines.count(), 2)

    def test_an_untouched_draft_still_finalizes(self):
        self.assertEqual(finalize_run(self.run, None).status, 'finalized')

    def test_finalize_refuses_an_unsynced_holiday_added_after_the_draft(self):
        self._global_holiday(WEDNESDAY)

        with self.assertRaises(ValidationError):
            finalize_run(self.run, None)

    def test_finalize_refuses_a_holiday_added_on_a_worked_weekend_day(self):
        add_holiday(self.calendar, SATURDAY, 'Late Saturday holiday')

        with self.assertRaises(ValidationError):
            finalize_run(self.run, None)

    def test_finalize_refuses_a_working_day_turned_into_a_holiday(self):
        add_holiday(self.calendar, WEDNESDAY, 'Late Wednesday holiday')

        with self.assertRaises(ValidationError):
            finalize_run(self.run, None)

    def test_single_line_regenerate_refuses_an_unsynced_holiday(self):
        self._global_holiday(WEDNESDAY)

        with self.assertRaises(ValidationError):
            regenerate_single_line(self.run, self.first)

    def test_a_line_priced_on_other_settings_blocks_finalize_after_they_are_reverted(self):
        config = PayrollConfiguration.get_singleton()
        original = config.weekday_standby_hourly_rate
        config.weekday_standby_hourly_rate = original + 1
        config.save()
        regenerate_single_line(self.run, self.first)
        config.weekday_standby_hourly_rate = original
        config.save()

        with self.assertRaises(ValidationError):
            finalize_run(self.run, None)

        generate_draft_run(self.run, [self.first, self.second])
        self.assertEqual(finalize_run(self.run, None).status, 'finalized')
