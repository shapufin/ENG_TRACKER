"""An admin creates a new year's work calendar from the Work Calendar page."""
from datetime import date
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import IntegrityError
from django.test import TestCase
from rest_framework.test import APIClient

from apps.dashboard.models.calendar import PublicHoliday
from plugins.payroll.models import PayrollConfiguration, PayrollWorkCalendar

User = get_user_model()
URL = '/api/plugins/payroll/work-calendar/create_year/'


class CreateWorkCalendarYearTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        PayrollConfiguration.objects.update_or_create(pk=1, defaults={'country': 'AL'})
        cls.admin = User.objects.create_superuser(username='cy_admin', email='a@t.com', password='x')
        cls.employee = User.objects.create_user(username='cy_emp', email='e@t.com', password='x')

    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def _holiday(self):
        PublicHoliday.objects.bulk_create(
            [PublicHoliday(name='New Year', date=date(2027, 1, 1), is_global=True)])

    def _post(self, body):
        return self.client.post(URL, body, format='json')

    def test_creates_the_calendar_with_every_day_of_the_year(self):
        self._holiday()
        response = self._post({'year': 2027})
        self.assertEqual(response.status_code, 201, response.data)
        calendar = PayrollWorkCalendar.objects.get(country='AL', year=2027)
        self.assertEqual(response.data['id'], calendar.id)
        self.assertTrue(calendar.is_active)
        self.assertEqual(calendar.workdays.count(), 365)
        self.assertFalse(calendar.workdays.filter(date__week_day__in=[1, 7], is_working_day=True).exists())
        holiday = calendar.workdays.get(date=date(2027, 1, 1))
        self.assertTrue(holiday.is_holiday)
        self.assertFalse(holiday.is_working_day)
        self.assertEqual(holiday.holiday_name, 'New Year')

    def test_a_year_with_no_holidays_is_refused_and_leaves_no_calendar(self):
        response = self._post({'year': 2027})
        self.assertEqual(response.status_code, 400)
        self.assertIn('No public holidays are defined for 2027', response.data['detail'])
        self.assertFalse(PayrollWorkCalendar.objects.filter(year=2027).exists())

    def test_an_existing_calendar_is_refused(self):
        self._holiday()
        PayrollWorkCalendar.objects.create(country='AL', year=2027, is_active=False)
        response = self._post({'year': 2027})
        self.assertEqual(response.status_code, 400)
        self.assertIn('already exists', response.data['detail'])
        self.assertEqual(PayrollWorkCalendar.objects.filter(year=2027).count(), 1)

    def test_a_race_on_the_unique_constraint_is_the_same_refusal(self):
        self._holiday()
        with patch.object(PayrollWorkCalendar.objects, 'create', side_effect=IntegrityError):
            response = self._post({'year': 2027})
        self.assertEqual(response.status_code, 400)
        self.assertIn('already exists', response.data['detail'])

    def test_a_missing_or_invalid_year_is_refused(self):
        for body in ({}, {'year': None}, {'year': True}, {'year': '2027'}, {'year': 2027.5},
                     {'year': 1999}, {'year': 2101}, [2027]):
            with self.subTest(body=body):
                response = self._post(body)
                self.assertEqual(response.status_code, 400)
                self.assertIn('year', response.data['detail'].lower())
        self.assertFalse(PayrollWorkCalendar.objects.exists())

    def test_a_user_without_configure_permission_is_refused(self):
        self._holiday()
        self.client.force_authenticate(self.employee)
        self.assertEqual(self._post({'year': 2027}).status_code, 403)
        self.assertFalse(PayrollWorkCalendar.objects.exists())
