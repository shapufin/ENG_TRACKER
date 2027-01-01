"""A December reservation and January rollover must agree on the last open balance."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Event
from unittest import skipUnless
from unittest.mock import patch

from django.contrib.auth.models import User
from django.db import OperationalError, connection, transaction
from django.test import TransactionTestCase
from rest_framework.test import APIClient

from apps.dashboard.models.calendar import PublicHoliday
from core.utils.clock_testing import pin_clock

from .models import GlobalSettings, LeaveBalance, LeaveRequest
from .services import holiday_recount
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
        with transaction.atomic():
            response = self.reserve()
            self.assertEqual(response.status_code, 201, response.data)
            self.attempt_rollover()
        self.assert_carry(17, pending=5)

    def attempt_rollover(self):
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

        with ThreadPoolExecutor(max_workers=1) as pool:
            pool.submit(rollover).result(timeout=10)

    def assert_carry(self, total, pending=0):
        # Retry after commit. A premature snapshot would have finalized the wrong amount.
        apply_year_end_carry_over(date(2027, 1, 1))
        self.balance.refresh_from_db()
        self.assertEqual(self.balance.pending_days, pending)
        carry = LeaveBalance.objects.get(user=self.user, year=2026, is_carry_over=True)
        self.assertEqual(carry.total_days, total)

    def release(self, action):
        url = self.december_request()
        self.addCleanup(pin_clock(date(2026, 12, 31)))
        self.api.force_authenticate(User.objects.create_user(username='release_staff', is_staff=True))
        with transaction.atomic():
            if action == 'reject':
                response = self.api.post(url + 'reject/', {'rejection_reason': 'test'}, format='json')
                self.assertEqual(response.status_code, 200, response.data)
            else:
                response = self.api.delete(url)
                self.assertEqual(response.status_code, 204)
            self.attempt_rollover()
        self.assert_carry(22)

    @skipUnless(connection.vendor == 'postgresql', 'requires PostgreSQL row locks')
    def test_rejection_commits_before_rollover(self):
        self.release('reject')

    @skipUnless(connection.vendor == 'postgresql', 'requires PostgreSQL row locks')
    def test_deletion_commits_before_rollover(self):
        self.release('delete')

    @skipUnless(connection.vendor == 'postgresql', 'requires PostgreSQL row locks')
    def test_recount_commits_before_rollover(self):
        self.december_request()
        self.addCleanup(pin_clock(date(2026, 12, 1)))
        # Insert without the post-save callback so we control the recount transaction.
        PublicHoliday.objects.bulk_create([PublicHoliday(name='Late holiday', date=date(2026, 12, 15))])
        with transaction.atomic():
            self.assertEqual(len(holiday_recount.recount_leave_days(apply=True)), 1)
            self.attempt_rollover()
        self.assert_carry(18, pending=4)

    def test_first_january_rejection_returns_days_once(self):
        url = self.december_request()
        self.addCleanup(pin_clock(date(2027, 1, 1)))
        self.api.force_authenticate(User.objects.create_user(username='january_staff', is_staff=True))
        response = self.api.post(url + 'reject/', {'rejection_reason': 'test'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(GlobalSettings.objects.get(pk=1).carry_over_applied_year, 2027)
        self.assert_carry(22)

    def test_first_january_delete_returns_days_once(self):
        url = self.december_request()
        self.addCleanup(pin_clock(date(2027, 1, 1)))
        self.assertEqual(self.api.delete(url).status_code, 204)
        self.assertEqual(GlobalSettings.objects.get(pk=1).carry_over_applied_year, 2027)
        self.assert_carry(22)

    def test_rollover_between_recount_scan_and_apply(self):
        self.december_request()
        self.addCleanup(pin_clock(date(2026, 12, 1)))
        leave = LeaveRequest.objects.get(user=self.user)
        apply_year_end_carry_over(date(2027, 1, 1))
        with patch.object(holiday_recount, '_count', return_value=4):
            self.assertIsNone(holiday_recount._apply(leave.pk, leave.user_id))
        self.assert_carry(17, pending=5)

    @skipUnless(connection.vendor == 'postgresql', 'requires PostgreSQL row locks')
    def test_bulk_approval_waits_for_person_before_locking_requests(self):
        from core.utils.row_lock import lock_person

        self.december_request()
        self.addCleanup(pin_clock(date(2026, 12, 31)))
        staff = User.objects.create_user(username='bulk_approver', is_staff=True)
        self.api.force_authenticate(staff)
        ids = [LeaveRequest.objects.get(user=self.user).pk]
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_person(self.user.pk)
                future = self.start_bulk(pool, staff, 'bulk_approve', ids)
                response = self.api.post('/api/leave-management/requests/bulk_delete/', {'ids': ids}, format='json')
                self.assertEqual(response.data['deleted_count'], 1)
            self.assertEqual(future.result(timeout=10).data['failed_ids'], ids)
        self.assert_carry(22)

    @skipUnless(connection.vendor == 'postgresql', 'requires PostgreSQL row locks')
    def test_bulk_delete_waits_for_second_person_before_releasing(self):
        from core.utils.row_lock import lock_person

        self.december_request()
        other = User.objects.create_user(username='other_worker')
        LeaveBalance.objects.create(user=other, year=2026, leave_type='vacation', total_days=22,
                                    accrual_start_date=date(2020, 1, 1))
        self.api.force_authenticate(other)
        self.december_request()
        self.addCleanup(pin_clock(date(2026, 12, 31)))
        staff = User.objects.create_user(username='bulk_deleter', is_staff=True)
        ids = list(LeaveRequest.objects.values_list('pk', flat=True))
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_person(other.pk)
                future = self.start_bulk(pool, staff, 'bulk_delete', ids, attempt=2)
                response = self.api.post('/api/leave-management/requests/', {
                    'request_type': 'vacation', 'start_date': '2026-12-21', 'end_date': '2026-12-21',
                }, format='json')
                self.assertEqual(response.status_code, 201, response.data)
            self.assertEqual(future.result(timeout=10).data['deleted_count'], 2)
        self.assert_carry(22)
        self.assertEqual(LeaveBalance.objects.get(user=other, is_carry_over=True).total_days, 21)

    def start_bulk(self, pool, staff, action, ids, attempt=1):
        from apps.users.models import UserProfile

        ready = Event()

        def observe(execute, sql, params, many, context):
            nonlocal attempt
            if UserProfile._meta.db_table in sql and 'FOR NO KEY UPDATE' in sql:
                attempt -= 1
                if attempt == 0:
                    ready.set()
            return execute(sql, params, many, context)

        def bulk():
            try:
                api = APIClient()
                api.force_authenticate(User.objects.get(pk=staff.pk))
                with connection.execute_wrapper(observe):
                    return api.post(f'/api/leave-management/requests/{action}/', {'ids': ids}, format='json')
            finally:
                connection.close()

        future = pool.submit(bulk)
        self.assertTrue(ready.wait(10), 'bulk operation did not attempt the person lock')
        return future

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
        response = self.rollover_first(self.reserve)
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('closed', str(response.data))
        self.assert_carry(22)

    @skipUnless(connection.vendor == 'postgresql', 'requires PostgreSQL row locks')
    def test_rollover_wins_before_bulk_rejection(self):
        self.december_request()
        self.addCleanup(pin_clock(date(2026, 12, 31)))
        self.api.force_authenticate(User.objects.create_user(username='reject_staff', is_staff=True))
        ids = [LeaveRequest.objects.get(user=self.user).pk]
        response = self.rollover_first(lambda: self.api.post(
            '/api/leave-management/requests/bulk_reject/', {'ids': ids, 'rejection_reason': 'test'}, format='json',
        ))
        self.assertEqual(response.data['rejected_count'], 1)
        self.assert_carry(22)

    @skipUnless(connection.vendor == 'postgresql', 'requires PostgreSQL row locks')
    def test_rollover_wins_before_delete(self):
        url = self.december_request()
        self.addCleanup(pin_clock(date(2026, 12, 31)))
        response = self.rollover_first(lambda: self.api.delete(url))
        self.assertEqual(response.status_code, 204)
        self.assert_carry(22)

    def rollover_first(self, operation):
        locking = Event()

        def mark_lock(execute, sql, params, many, context):
            if GlobalSettings._meta.db_table in sql and 'FOR UPDATE' in sql:
                locking.set()
            return execute(sql, params, many, context)

        def write():
            try:
                with connection.execute_wrapper(mark_lock):
                    return operation()
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                apply_year_end_carry_over(date(2027, 1, 1))
                future = pool.submit(write)
                self.assertTrue(locking.wait(10), 'writer did not attempt the settings lock')
            return future.result(timeout=10)
