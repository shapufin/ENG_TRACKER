"""The Project Manager sees when overtime was worked, never what it cost."""
import json
from datetime import date, time
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from apps.overtime.models import Client, OvertimeLog
from apps.permissions.services.role_service import assign_role
from apps.plugins.models import Plugin
from apps.users.services.pm_assignments import assign_pm
from core.utils.clock_testing import pin_clock
from plugins.payroll.models import PayrollConfiguration, PayrollRuleSet, PayrollWorkCalendar, PayrollWorkday

User = get_user_model()


def _mk(username, *roles, lm=None, **kwargs):
    user = User.objects.create_user(username=username, password='pw', **kwargs)
    for role in roles:
        assign_role(user, role)
    if lm is not None:
        user.profile.albanian_tl = lm
        user.profile.save(update_fields=['albanian_tl'])
    return user


class PmOvertimeBandsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(pin_clock(date(2026, 12, 22)))
        call_command('seed_payroll_rules', verbosity=0)
        call_command('seed_payroll_banded_rules', effective_from='2026-12-01', verbosity=0)
        country = PayrollConfiguration.get_singleton().country
        self.calendar, _ = PayrollWorkCalendar.objects.get_or_create(
            country=country, year=2026, defaults={'is_active': True},
        )
        self.admin = _mk('band_admin', is_staff=True)
        self.pm = _mk('band_pm', 'project_manager')
        self.lm = _mk('band_lm', 'albanian_tl')
        self.other_lm = _mk('band_other_lm', 'albanian_tl')
        self.emp = _mk('band_emp', 'employee', lm=self.lm)
        self.client_row = Client.objects.create(name='Band', code='BND')
        assign_pm(project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 1), actor=self.admin)
        self.api = APIClient()
        self.api.force_authenticate(self.pm)

    def _url(self, lm=None):
        return f'/api/plugins/payroll/pm/line-managers/{(lm or self.lm).id}/overtime-bands/'

    def _overtime(self, day, start=None, end=None, hours='2', status='approved', by=None):
        row = OvertimeLog.objects.create(
            user=self.emp, client=self.client_row, date=day, hours=Decimal(hours),
            start_time=start, end_time=end, status=status, approved_by=by or self.lm,
        )
        # Fix the paid hours: this suite is about bands, not paid blocks.
        OvertimeLog.objects.filter(pk=row.pk).update(hours=Decimal(hours))

    def _get(self, month='2026-12'):
        response = self.api.get(self._url(), {'month': month})
        self.assertEqual(response.status_code, 200)
        return response.data

    def test_only_the_paired_project_manager(self):
        for user in (self.emp, self.lm, self.admin):
            self.api.force_authenticate(user)
            self.assertEqual(self.api.get(self._url()).status_code, 403)
        self.api.force_authenticate(self.pm)
        self.assertEqual(self.api.get(self._url(self.other_lm)).status_code, 404)
        self.assertEqual(self.api.post(self._url()).status_code, 405)

    def test_a_disabled_plugin_refuses(self):
        Plugin.objects.update_or_create(name='payroll', defaults={'is_enabled': False})
        cache.clear()
        self.assertEqual(self.api.get(self._url()).status_code, 403)

    def test_hours_land_in_the_band_they_were_worked(self):
        PayrollWorkday.objects.update_or_create(
            calendar=self.calendar, date=date(2026, 12, 8),
            defaults={'is_holiday': True, 'is_working_day': False},
        )
        self._overtime(date(2026, 12, 2), time(17), time(19))              # day
        self._overtime(date(2026, 12, 2), time(20), time(22))              # evening
        self._overtime(date(2026, 12, 3), time(22), time(0))               # night
        self._overtime(date(2026, 12, 5), time(10), time(12))              # Saturday is a weekday
        self._overtime(date(2026, 12, 6), time(10), time(12))              # Sunday
        self._overtime(date(2026, 12, 8), time(10), time(12))              # public holiday
        self._overtime(date(2026, 12, 9))                                  # no times recorded
        data = self._get()
        self.assertTrue(data['available'])
        self.assertEqual(data['total'], {
            'day': 4.0, 'evening': 2.0, 'night': 2.0, 'weekend_holiday': 4.0, 'untimed': 2.0,
        })
        self.assertEqual(data['members'], [{'user_id': self.emp.id, **data['total']}])

    def test_a_shift_past_midnight_into_a_holiday_is_split(self):
        PayrollWorkday.objects.update_or_create(
            calendar=self.calendar, date=date(2026, 12, 25),
            defaults={'is_holiday': True, 'is_working_day': False},
        )
        self._overtime(date(2026, 12, 24), time(22), time(2), hours='4')
        total = self._get()['total']
        self.assertEqual((total['night'], total['weekend_holiday']), (2.0, 2.0))

    def test_new_years_eve_reads_the_next_years_calendar(self):
        self._overtime(date(2026, 12, 31), time(22), time(2), hours='4')
        self.assertFalse(self._get()['available'])  # no 2027 calendar: unknown, not "night"
        following = PayrollWorkCalendar.objects.create(country=self.calendar.country, year=2027, is_active=True)
        PayrollWorkday.objects.create(
            calendar=following, date=date(2027, 1, 1), is_holiday=True, is_working_day=False,
            standard_hours=Decimal('0'),
        )
        total = self._get()['total']
        self.assertEqual((total['night'], total['weekend_holiday']), (2.0, 2.0))

    def test_a_month_without_overtime_or_calendar_is_unknown(self):
        self.assertTrue(self._get()['available'])
        PayrollWorkCalendar.objects.update(is_active=False)
        self.assertFalse(self._get()['available'])

    def test_total_equals_the_workspace_approved_hours(self):
        self._overtime(date(2026, 12, 2), time(17), time(20), hours='3')
        self._overtime(date(2026, 12, 3), time(17), time(19), status='pending')
        self._overtime(date(2026, 12, 4), time(17), time(19), by=self.other_lm)
        workspace = self.api.get(
            f'/api/users/pm-workspace/line-managers/{self.lm.id}/overtime-standby/', {'month': '2026-12'},
        ).data
        self.assertEqual(sum(self._get()['total'].values()), workspace['summary']['approved_overtime_hours'])

    def test_unknown_is_never_zero(self):
        self._overtime(date(2026, 11, 3), time(22), time(0))
        before_banded_rules = self._get('2026-11')
        self.assertFalse(before_banded_rules['available'])
        self.assertIsNone(before_banded_rules['total'])

        self._overtime(date(2026, 12, 3), time(22), time(0))
        PayrollWorkCalendar.objects.update(is_active=False)
        self.assertFalse(self._get()['available'])
        PayrollRuleSet.objects.update(is_active=False)
        self.assertFalse(self._get()['available'])

    def test_the_payload_carries_no_money(self):
        self._overtime(date(2026, 12, 2), time(20), time(23), hours='3')
        text = json.dumps(self._get()).lower()
        for word in ('wage', 'amount', 'rate', 'multiplier', 'premium', 'gross', 'net', 'currency'):
            self.assertNotIn(word, text)
