"""Overtime entry rules: server-owned fields, the untimed day cap, and what a total counts."""

from datetime import date
from decimal import Decimal

from django.contrib.auth.models import User
from django.core.cache import cache
from rest_framework.test import APITestCase

from apps.overtime.models import Client, OvertimeLog
from apps.overtime.serializers import OvertimeLogCreateSerializer
from apps.standby.models import StandbyLog
from core.utils.clock_testing import pin_clock

URL = '/api/overtime/logs/'
DAY = date(2026, 10, 7)


class OvertimeEntryRuleTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(pin_clock(date(2026, 10, 12)))
        self.employee = User.objects.create_user(username='oer_emp', password='x')
        self.client_obj = Client.objects.create(name='OER Client', code='OER')
        self.client.force_authenticate(self.employee)

    def post(self, **body):
        return self.client.post(URL, {'client': self.client_obj.pk, 'date': str(DAY), **body}, format='json')

    def test_create_accepts_only_the_entry_details(self):
        writable = {name for name, field in OvertimeLogCreateSerializer().fields.items() if not field.read_only}
        self.assertEqual(writable, {
            'client', 'date', 'hours', 'start_time', 'end_time', 'description',
            'evidence_type', 'evidence', 'reference_code', 'ticket_references',
        })

    def test_a_new_entry_is_never_stored_as_deleted(self):
        response = self.post(start_time='18:00', end_time='20:00', is_deleted=True)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertFalse(OvertimeLog.objects.get(pk=response.data['id']).is_deleted)

    def test_untimed_entries_of_one_day_stay_within_24_hours(self):
        self.assertEqual(self.post(hours=14).status_code, 201)
        over = self.post(hours=11)
        self.assertEqual(over.status_code, 400, over.data)
        self.assertIn('hours', over.data)
        self.assertEqual(self.post(hours=10).status_code, 201)

    def test_a_rejected_entry_and_other_days_do_not_use_the_cap(self):
        OvertimeLog.objects.create(
            user=self.employee, client=self.client_obj, date=DAY, hours=20, status='rejected')
        OvertimeLog.objects.create(user=self.employee, client=self.client_obj, date=date(2026, 10, 6), hours=20)
        self.assertEqual(self.post(hours=20).status_code, 201)

    def test_moving_an_untimed_entry_respects_the_cap_but_editing_it_in_place_works(self):
        OvertimeLog.objects.create(user=self.employee, client=self.client_obj, date=DAY, hours=14)
        other = OvertimeLog.objects.create(
            user=self.employee, client=self.client_obj, date=date(2026, 10, 6), hours=14)
        moved = self.client.patch(f'{URL}{other.pk}/', {'date': str(DAY)}, format='json')
        self.assertEqual(moved.status_code, 400, moved.data)
        edited = self.client.patch(f'{URL}{other.pk}/', {'description': 'x'}, format='json')
        self.assertEqual(edited.status_code, 200, edited.data)

    def test_editing_a_rejected_entry_back_to_pending_respects_the_cap(self):
        rejected = OvertimeLog.objects.create(
            user=self.employee, client=self.client_obj, date=DAY, hours=14, status='rejected')
        OvertimeLog.objects.create(user=self.employee, client=self.client_obj, date=DAY, hours=14)
        response = self.client.patch(f'{URL}{rejected.pk}/', {'description': 'x'}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        rejected.refresh_from_db()
        self.assertEqual(rejected.status, 'rejected')

    def test_total_hours_leave_rejected_entries_out(self):
        for hours, status in ((12, 'approved'), (6, 'pending'), (5, 'rejected')):
            OvertimeLog.objects.create(
                user=self.employee, client=self.client_obj, date=DAY, hours=hours, status=status)
            StandbyLog.objects.create(user=self.employee, date=DAY, hours=hours, status=status)
        for url in (URL, '/api/standby/logs/'):
            with self.subTest(url=url):
                data = self.client.get(f'{url}summary/').data
                self.assertEqual(Decimal(str(data['total_hours'])), 18)
                self.assertEqual(Decimal(str(data['rejected_hours'])), 5)
