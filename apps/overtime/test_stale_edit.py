"""An edit starts from the row as it is under the lock, not as it was first read."""
from datetime import date, timedelta
from unittest import mock

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.overtime.models import Client, OvertimeLog
from apps.standby.models import StandbyLog
from core.utils.clock_testing import pin_clock

User = get_user_model()


class StaleEditTests(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.employee = User.objects.create_user(username='stale_emp', password='x')
        self.leader = User.objects.create_user(username='stale_tl', password='x', is_staff=True)
        self.client_obj = Client.objects.create(name='Stale client', code='STALE')
        self.api = APIClient()
        self.api.force_authenticate(self.employee)

    def _edit_while_approved(self, model, url, lock_target):
        row = model.objects.create(
            user=self.employee, date=date(2026, 12, 7), hours=2, status='pending',
            description='before', **self._extra(model),
        )
        old_submitted = timezone.now() - timedelta(days=3)
        model.objects.filter(pk=row.pk).update(submitted_at=old_submitted)

        def approve_first(user_id):
            model.objects.filter(pk=row.pk).update(
                status='approved', approved_by=self.leader, approved_at=timezone.now(),
            )

        with mock.patch(lock_target, side_effect=approve_first):
            response = self.api.patch(f'{url}{row.pk}/', {'description': 'after'}, format='json')

        self.assertEqual(response.status_code, 200, response.data)
        row.refresh_from_db()
        self.assertEqual(row.status, 'pending')
        # The edit saw the approval and resubmitted it, rather than silently overwriting it.
        self.assertGreater(row.submitted_at, old_submitted + timedelta(days=1))

    def _extra(self, model):
        return {'client': self.client_obj} if model is OvertimeLog else {}

    def test_overtime(self):
        self._edit_while_approved(OvertimeLog, '/api/overtime/logs/', 'apps.overtime.viewsets.lock_person')

    def test_standby(self):
        self._edit_while_approved(StandbyLog, '/api/standby/logs/', 'apps.standby.viewsets.lock_person')
