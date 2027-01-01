from datetime import date

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from apps.overtime.models import Client, OvertimeLog
from core.utils.clock_testing import pin_clock


class BulkResultsTests(TestCase):
    def setUp(self):
        self.day = date(2027, 1, 4)
        self.addCleanup(pin_clock(self.day))
        self.api = APIClient()
        self.api.force_authenticate(User.objects.create_superuser(username='bulk_admin'))
        self.worker = User.objects.create_user(username='bulk_worker')
        self.customer = Client.objects.create(name='Bulk', code='BULK')

    def log(self, status):
        return OvertimeLog.objects.create(
            user=self.worker, client=self.customer, date=self.day, hours=1, status=status,
        ).pk

    def test_every_unique_id_has_an_outcome(self):
        for action, count in [('approve', 'approved_count'), ('reject', 'rejected_count'), ('delete', 'deleted_count')]:
            with self.subTest(action=action):
                good = self.log('pending')
                skipped = [999999] if action == 'delete' else [999999, self.log('approved')]
                response = self.api.post(
                    f'/api/overtime/logs/bulk_{action}/',
                    {'ids': [good, str(good), *skipped], 'rejection_reason': 'test'}, format='json',
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data['failed_ids'], skipped)
                self.assertEqual(response.data['total_requested'], 1 + len(skipped))
                self.assertEqual(response.data[count], 1)

    def test_fractional_id_rejects_entire_batch(self):
        good = self.log('pending')
        response = self.api.post('/api/overtime/logs/bulk_approve/', {'ids': [good, good + 0.9]}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(OvertimeLog.objects.get(pk=good).status, 'pending')
