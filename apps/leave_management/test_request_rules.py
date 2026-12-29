"""Leave request rules: server-owned fields, one balance figure, closed years, taken leave."""

from datetime import date
from decimal import Decimal

from django.contrib.auth.models import User
from django.core.cache import cache
from rest_framework.test import APITestCase

from apps.leave_management.models import GlobalSettings, LeaveBalance, LeaveRequest
from apps.leave_management.serializers import LeaveRequestCreateSerializer
from apps.permissions.services.role_service import assign_role
from core.utils.clock_testing import pin_clock

REQ = '/api/leave-management/requests/'
TODAY = date(2026, 3, 11)  # Wednesday


class LeaveRuleTestCase(APITestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(pin_clock(TODAY))
        GlobalSettings.objects.update_or_create(pk=1, defaults={'carry_over_applied_year': 2026})
        self.leader = User.objects.create_user(username='lrr_leader', password='x')
        assign_role(self.leader, 'albanian_tl')
        self.employee = User.objects.create_user(username='lrr_emp', password='x')
        self.employee.profile.albanian_tl = self.leader
        self.employee.profile.save()
        self.balance = self.make_balance(self.employee)
        self.client.force_authenticate(self.employee)

    def make_balance(self, user, **extra):
        values = {'year': 2026, 'total_days': 22, 'accrual_start_date': date(2000, 1, 1), **extra}
        is_carry_over = values.pop('is_carry_over', False)
        return LeaveBalance.objects.update_or_create(
            user=user, leave_type='vacation', year=values.pop('year'), is_carry_over=is_carry_over,
            defaults=values,
        )[0]

    def post(self, **body):
        return self.client.post(REQ, {
            'request_type': 'vacation', 'start_date': '2026-04-06', 'end_date': '2026-04-10', **body,
        }, format='json')


class ServerOwnedFieldTests(LeaveRuleTestCase):
    def test_create_accepts_only_the_request_details(self):
        writable = {name for name, field in LeaveRequestCreateSerializer().fields.items() if not field.read_only}
        self.assertEqual(writable, {
            'request_type', 'start_date', 'end_date', 'is_half_day', 'half_day_period', 'reason',
        })

    def test_day_count_comes_from_the_dates(self):
        response = self.post(days_counted='1.0', is_deleted=True)
        self.assertEqual(response.status_code, 201, response.data)
        row = LeaveRequest.objects.get(pk=response.data['id'])
        self.assertEqual(row.days_counted, Decimal('5'))
        self.assertFalse(row.is_deleted)
        self.balance.refresh_from_db()
        self.assertEqual(self.balance.pending_days, Decimal('5'))

    def test_sick_leave_never_moves_a_vacation_balance(self):
        colleague = User.objects.create_user(username='lrr_other', password='x')
        theirs = self.make_balance(colleague)
        response = self.post(request_type='sick', carry_balance=theirs.pk, carry_days='3.0')
        self.assertEqual(response.status_code, 201, response.data)
        self.client.force_authenticate(self.leader)
        decided = self.client.post(f"{REQ}{response.data['id']}/approve/", {}, format='json')
        self.assertEqual(decided.status_code, 200, decided.data)
        theirs.refresh_from_db()
        self.assertEqual(theirs.used_days, 0)

    def test_deciding_a_stored_sick_request_with_a_balance_link_moves_nothing(self):
        row = LeaveRequest.objects.create(
            user=self.employee, request_type='sick', start_date=date(2026, 4, 6), end_date=date(2026, 4, 7),
            carry_balance=self.balance, carry_days=2,
        )
        self.client.force_authenticate(self.leader)
        self.assertEqual(self.client.post(f'{REQ}{row.pk}/approve/', {}, format='json').status_code, 200)
        self.balance.refresh_from_db()
        self.assertEqual(self.balance.used_days, 0)


class ClosedYearTests(LeaveRuleTestCase):
    def test_no_leave_type_can_be_added_to_a_closed_year(self):
        for request_type in ('vacation', 'sick', 'recovery_holiday'):
            with self.subTest(request_type=request_type):
                response = self.post(request_type=request_type, start_date='2025-12-01', end_date='2025-12-02')
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn('2025 is closed', str(response.data))
        self.assertFalse(LeaveRequest.objects.exists())

    def test_no_rejected_request_of_a_closed_year_can_be_approved_again(self):
        self.client.force_authenticate(self.leader)
        for request_type, day in (('vacation', 1), ('sick', 3), ('recovery_holiday', 5)):
            row = LeaveRequest.objects.create(
                user=self.employee, request_type=request_type, status='rejected',
                start_date=date(2025, 12, day), end_date=date(2025, 12, day),
            )
            with self.subTest(request_type=request_type):
                response = self.client.post(f'{REQ}{row.pk}/approve/', {}, format='json')
                self.assertEqual(response.status_code, 400, response.data)
                row.refresh_from_db()
                self.assertEqual(row.status, 'rejected')

    def _as_staff(self):
        staff = User.objects.create_user(username='lrr_admin', password='x', is_staff=True)
        self.client.force_authenticate(staff)

    def test_staff_can_record_sick_leave_in_a_closed_year(self):
        closed = self.make_balance(self.employee, year=2025, used_days=4)
        self._as_staff()
        response = self.post(
            request_type='sick', user=self.employee.pk, start_date='2025-12-01', end_date='2025-12-02')
        self.assertEqual(response.status_code, 201, response.data)
        row = LeaveRequest.objects.get(pk=response.data['id'])
        self.assertEqual(row.user, self.employee)
        closed.refresh_from_db()
        self.assertEqual((closed.used_days, closed.pending_days), (4, 0))
        LeaveRequest.objects.filter(pk=row.pk).update(status='rejected')
        approved = self.client.post(f'{REQ}{row.pk}/approve/', {}, format='json')
        self.assertEqual(approved.status_code, 200, approved.data)

    def test_the_closed_year_exemption_covers_sick_leave_only(self):
        self._as_staff()
        for request_type in ('vacation', 'recovery_holiday'):
            with self.subTest(request_type=request_type):
                response = self.post(
                    request_type=request_type, user=self.employee.pk,
                    start_date='2025-12-01', end_date='2025-12-02')
                self.assertEqual(response.status_code, 400, response.data)

    def test_sick_leave_in_the_open_year_is_accepted(self):
        response = self.post(request_type='sick', start_date='2026-03-09', end_date='2026-03-10')
        self.assertEqual(response.status_code, 201, response.data)


class LeaderBalanceTests(LeaveRuleTestCase):
    def _balance_left(self):
        self.client.force_authenticate(self.leader)
        response = self.client.get(f'{REQ}team_logs/')
        self.assertEqual(response.status_code, 200, response.data)
        rows = response.data.get('results', response.data)
        return rows[0]['user_leave_balance']

    def test_balance_left_includes_carried_days_until_they_expire(self):
        LeaveRequest.objects.create(
            user=self.employee, request_type='vacation', start_date=date(2026, 4, 6), end_date=date(2026, 4, 6),
        )
        without = self._balance_left()
        carry = self.make_balance(
            self.employee, year=2025, is_carry_over=True, total_days=3, expires_at=date(2026, 3, 31),
        )
        self.assertEqual(self._balance_left(), without + 3)
        LeaveBalance.objects.filter(pk=carry.pk).update(expires_at=date(2026, 3, 1))
        self.assertEqual(self._balance_left(), without)

    def test_detail_response_shows_the_same_balance(self):
        self.make_balance(self.employee, year=2025, is_carry_over=True, total_days=3, expires_at=date(2026, 3, 31))
        created = self.post(request_type='vacation', start_date='2026-04-06', end_date='2026-04-06')
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data['user_leave_balance'], self._balance_left())


class TakenLeaveDeleteTests(LeaveRuleTestCase):
    def _leave(self, day, status='approved', user=None):
        return LeaveRequest.objects.create(
            user=user or self.employee, request_type='vacation', start_date=day, end_date=day, status=status,
        )

    def test_owner_cannot_delete_approved_leave_that_has_started(self):
        for day in (date(2026, 3, 10), TODAY):
            row = self._leave(day)
            with self.subTest(day=day):
                self.assertEqual(self.client.delete(f'{REQ}{row.pk}/').status_code, 403)
                bulk = self.client.post(f'{REQ}bulk_delete/', {'ids': [row.pk]}, format='json')
                self.assertEqual(bulk.data['failed_ids'], [row.pk])
                self.assertTrue(LeaveRequest.objects.filter(pk=row.pk).exists())

    def test_owner_can_still_withdraw_future_or_undecided_leave(self):
        for day, status in ((date(2026, 3, 12), 'approved'), (date(2026, 3, 9), 'pending'),
                            (date(2026, 3, 6), 'rejected')):
            row = self._leave(day, status)
            with self.subTest(day=day, status=status):
                self.assertEqual(self.client.delete(f'{REQ}{row.pk}/').status_code, 204)

    def test_leader_and_staff_can_still_remove_taken_leave(self):
        staff = User.objects.create_user(username='lrr_staff', password='x', is_staff=True)
        for actor in (self.leader, staff):
            row = self._leave(date(2026, 3, 10))
            with self.subTest(actor=actor.username):
                self.client.force_authenticate(actor)
                bulk = self.client.post(f'{REQ}bulk_delete/', {'ids': [row.pk]}, format='json')
                self.assertEqual(bulk.data['deleted_count'], 1, bulk.data)

    def test_owner_cannot_edit_approved_leave_that_has_started(self):
        row = self._leave(date(2026, 3, 10))
        body = {'request_type': 'vacation', 'start_date': '2026-04-06', 'end_date': '2026-04-06'}
        for method in (self.client.patch, self.client.put):
            with self.subTest(method=method.__name__):
                self.assertEqual(method(f'{REQ}{row.pk}/', body, format='json').status_code, 403)
        row.refresh_from_db()
        self.assertEqual((row.status, row.start_date), ('approved', date(2026, 3, 10)))

    def test_owner_who_decides_their_own_leave_cannot_reject_taken_leave(self):
        row = self._leave(date(2026, 3, 10), user=self.leader)
        self.client.force_authenticate(self.leader)
        self.assertEqual(self.client.post(f'{REQ}{row.pk}/reject/', {}, format='json').status_code, 403)
        row.refresh_from_db()
        self.assertEqual(row.status, 'approved')

    def test_owner_can_edit_future_leave_and_staff_can_edit_taken_leave(self):
        future = self._leave(date(2026, 3, 12))
        response = self.client.patch(f'{REQ}{future.pk}/', {'reason': 'x'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        taken = self._leave(date(2026, 3, 10))
        self.client.force_authenticate(User.objects.create_user(username='lrr_staff2', password='x', is_staff=True))
        response = self.client.patch(f'{REQ}{taken.pk}/', {'reason': 'x'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
