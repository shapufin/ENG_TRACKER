"""PmLineManagerAssignment: database guarantees (spec §3.2, ruling R1)."""
from datetime import date

from django.contrib.auth.models import User
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase

from apps.users.models import PmLineManagerAssignment


class PmAssignmentModelTests(TestCase):
    def setUp(self):
        self.pm = User.objects.create_user('pmm_pm', password='x')
        self.pm2 = User.objects.create_user('pmm_pm2', password='x')
        self.lm = User.objects.create_user('pmm_lm', password='x')
        self.admin = User.objects.create_user('pmm_admin', password='x', is_staff=True)

    def _row(self, pm=None, **kwargs):
        return PmLineManagerAssignment.objects.create(
            project_manager=pm or self.pm,
            line_manager=self.lm,
            effective_from=kwargs.pop('effective_from', date(2026, 11, 1)),
            **kwargs,
        )

    def test_one_open_row_per_line_manager(self):
        self._row()
        with self.assertRaises(IntegrityError), transaction.atomic():
            self._row(pm=self.pm2)

    def test_an_ended_row_does_not_block_a_new_one(self):
        self._row(effective_to=date(2026, 11, 10))
        self._row(pm=self.pm2, effective_from=date(2026, 11, 11))
        self.assertEqual(PmLineManagerAssignment.objects.count(), 2)

    def test_end_before_start_is_refused(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            self._row(effective_from=date(2026, 11, 10), effective_to=date(2026, 11, 9))

    def test_paired_people_cannot_be_deleted(self):
        self._row()
        with self.assertRaises(ProtectedError):
            self.pm.delete()
        with self.assertRaises(ProtectedError):
            self.lm.delete()

    def test_deleting_the_admin_who_assigned_keeps_the_row(self):
        row = self._row(assigned_by=self.admin)
        self.admin.delete()
        row.refresh_from_db()
        self.assertIsNone(row.assigned_by_id)
