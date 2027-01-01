"""A December reservation and January rollover must agree on the last open balance."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Event
from unittest import skipUnless

from django.contrib.auth.models import User
from django.db import OperationalError, connection, transaction
from django.test import TransactionTestCase
from rest_framework.test import APIClient

from core.utils.clock_testing import pin_clock

from .models import GlobalSettings, LeaveBalance, LeaveRequest
from .services.carry_over import apply_year_end_carry_over


class RolloverReservationTests(TransactionTestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='reservation_worker')
        self.api = APIClient()
        self.api.force_authenticate(self.user)
        GlobalSettings.objects.update_or_create(pk=1, defaults={
            'carry_over_enabled': True, 'carry_over_applied_year': 2026,
        })
        self.balance = LeaveBalance.objects.create(
            user=self.user, year=2026, leave_type='vacation', total_days=22,
            accrual_start_date=date(2020, 1, 1),
        )

    def reserve(self):
        return self.api.post('/api/leave-management/requests/', {
            'request_type': 'vacation', 'start_date': '2026-12-14', 'end_date': '2026-12-18',
        }, format='json')

    def test_first_write_in_january_cannot_reserve_last_year(self):
        self.addCleanup(pin_clock(date(2027, 1, 1)))
        response = self.reserve()
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('closed', str(response.data))
        self.assertFalse(LeaveRequest.objects.filter(user=self.user).exists())

    @skipUnless(connection.vendor == 'postgresql', 'requires PostgreSQL row locks')
    def test_rollover_cannot_snapshot_an_uncommitted_reservation(self):
        self.addCleanup(pin_clock(date(2026, 12, 31)))
        january = date(2027, 1, 1)

        def rollover():
            try:
                with transaction.atomic():
                    with connection.cursor() as cursor:
                        cursor.execute("SET LOCAL lock_timeout = '500ms'")
                    apply_year_end_carry_over(january)
            except OperationalError as exc:
                # Only lock_not_available is expected. Propagate all other database errors.
                cause = exc.__cause__
                if (getattr(cause, 'sqlstate', None) or getattr(cause, 'pgcode', None)) != '55P03':
                    raise
            finally:
                connection.close()

        with transaction.atomic():
            response = self.reserve()
            self.assertEqual(response.status_code, 201, response.data)
            with ThreadPoolExecutor(max_workers=1) as pool:
                pool.submit(rollover).result(timeout=10)

        # Retry after commit. A premature snapshot would have marked 22 days final.
        apply_year_end_carry_over(january)
        self.balance.refresh_from_db()
        self.assertEqual(self.balance.pending_days, 5)
        carry = LeaveBalance.objects.get(user=self.user, year=2026, is_carry_over=True)
        self.assertEqual(carry.total_days, 17)

    def december_request(self):
        unpin = pin_clock(date(2026, 12, 31))
        try:
            response = self.reserve()
            self.assertEqual(response.status_code, 201, response.data)
            return f"/api/leave-management/requests/{response.data['id']}/"
        finally:
            unpin()

    def test_january_edit_cannot_release_december_reservation(self):
        url = self.december_request()
        self.addCleanup(pin_clock(date(2027, 1, 1)))
        response = self.api.patch(url, {'end_date': '2026-12-17'}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('closed', str(response.data))
        self.balance.refresh_from_db()
        self.assertEqual(self.balance.pending_days, 5)

    def test_january_reapproval_cannot_reclaim_december_days(self):
        url = self.december_request()
        self.api.force_authenticate(User.objects.create_user(username='reservation_staff', is_staff=True))
        unpin = pin_clock(date(2026, 12, 31))
        try:
            response = self.api.post(url + 'reject/', {'rejection_reason': 'test'}, format='json')
            self.assertEqual(response.status_code, 200, response.data)
        finally:
            unpin()
        self.addCleanup(pin_clock(date(2027, 1, 1)))
        response = self.api.post(url + 'approve/', {}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('closed', str(response.data))
        self.balance.refresh_from_db()
        self.assertEqual(self.balance.used_days, 0)

    @skipUnless(connection.vendor == 'postgresql', 'requires PostgreSQL row locks')
    def test_rollover_wins_while_writer_still_sees_december(self):
        self.addCleanup(pin_clock(date(2026, 12, 31)))
        locking = Event()

        def mark_lock(execute, sql, params, many, context):
            if GlobalSettings._meta.db_table in sql and 'FOR UPDATE' in sql:
                locking.set()
            return execute(sql, params, many, context)

        def reserve():
            try:
                with connection.execute_wrapper(mark_lock):
                    return self.reserve()
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                apply_year_end_carry_over(date(2027, 1, 1))
                future = pool.submit(reserve)
                self.assertTrue(locking.wait(10), 'writer did not attempt the settings lock')
            response = future.result(timeout=10)

        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('closed', str(response.data))
        self.balance.refresh_from_db()
        self.assertEqual(self.balance.pending_days, 0)
        carry = LeaveBalance.objects.get(user=self.user, year=2026, is_carry_over=True)
        self.assertEqual(carry.total_days, 22)
