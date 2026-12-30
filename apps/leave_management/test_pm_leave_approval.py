"""PR3: a Project Manager decides the leave of their paired Line Managers, and nothing else.

Spec 2026-11-23 §3.6, owner rulings R4 (never overtime or standby), R5 (own Line
Managers' leave only) and R6 (never employee data).
"""
from datetime import date, timedelta
import threading
from unittest import mock, skipUnless

from django.contrib.auth import get_user_model
from django.db import connection, connections
from django.test import TestCase, TransactionTestCase
from django.test.utils import CaptureQueriesContext
from rest_framework import status
from rest_framework.test import APIClient

from apps.leave_management.models import LeaveBalance, LeaveRequest
from apps.overtime.models import OvertimeLog
from apps.permissions.services.permission_service import permission_service
from apps.permissions.models import Role
from apps.permissions.services.role_service import assign_role
from apps.standby.models import StandbyLog
from apps.users.models import PmLineManagerAssignment
from apps.users.services.pm_assignments import assign_pm, end_pm_assignment
from core.utils.clock_testing import pin_clock
from core.utils.timezone_local import business_today

User = get_user_model()
URL = '/api/leave-management/requests/'
WEEK = {'start_date': '2026-12-07', 'end_date': '2026-12-11', 'request_type': 'vacation', 'reason': 't'}


def _user(name, *roles, **kwargs):
    user = User.objects.create_user(name, password='x', **kwargs)
    for role in roles:
        assign_role(user, role)
    return user


class PmLeaveTestBase(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 11, 25)))
        self.api = APIClient()
        self.admin = _user('pml_admin', is_staff=True)
        self.manager = _user('pml_manager', 'italian_tl')
        self.lm = _user('pml_lm', 'albanian_tl')
        self.lm2 = _user('pml_lm2', 'albanian_tl')
        self.pm = _user('pml_pm', 'project_manager')
        self.emp = _user('pml_emp')
        for person in (self.lm, self.lm2):
            person.profile.italian_tl = self.manager
            person.profile.save()
        self.emp.profile.albanian_tl = self.lm
        self.emp.profile.save()
        for person in (self.lm, self.lm2, self.emp, self.pm):
            LeaveBalance.objects.create(
                user=person, leave_type='vacation', year=2026, total_days=25,
                accrual_start_date=date(2000, 1, 1),
            )
        self.pairing = assign_pm(
            line_manager=self.lm, project_manager=self.pm, effective_from=business_today(), actor=self.admin,
        )

    def _request(self, person, **over):
        self.api.force_authenticate(user=person)
        response = self.api.post(URL, {**WEEK, **over}, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        return response.data['id']

    def _act(self, actor, leave_id, verb, **data):
        self.api.force_authenticate(user=actor)
        return self.api.post(f'{URL}{leave_id}/{verb}/', data, format='json')

    def _balance(self, person):
        return LeaveBalance.objects.get(user=person, year=2026, leave_type='vacation')


class PmCanApproveTests(PmLeaveTestBase):
    """Task 1: one branch in ``can_approve``, leave of paired Line Managers only."""

    def test_pm_can_approve_paired_line_manager_leave(self):
        leave = self._request(self.lm)
        response = self._act(self.pm, leave, 'approve')
        self.assertEqual(response.status_code, 200, response.data)
        balance = self._balance(self.lm)
        self.assertEqual(float(balance.pending_days), 0.0)
        self.assertEqual(float(balance.used_days), 5.0)
        self.assertEqual(LeaveRequest.objects.get(pk=leave).approved_by, self.pm)

    def test_pm_authority_is_rechecked_before_approval(self):
        leave = self._request(self.lm)
        with mock.patch('apps.leave_management.viewsets.LeaveRequestViewSet._can_approve',
                        side_effect=[True, False]):
            response = self._act(self.pm, leave, 'approve')
        self.assertEqual(response.status_code, 403)
        self.assertEqual(LeaveRequest.objects.get(pk=leave).status, 'pending')

    def test_bulk_pm_authority_is_refreshed_after_locking(self):
        leave = self._request(self.lm)
        self.api.force_authenticate(user=self.pm)
        with mock.patch('apps.users.services.pm_scope.pm_line_manager_ids',
                        side_effect=[{self.lm.id}, set()]):
            response = self.api.post(f'{URL}bulk_approve/', {'ids': [leave]}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['approved_count'], 0)
        self.assertEqual(LeaveRequest.objects.get(pk=leave).status, 'pending')

    def test_pm_can_reject_paired_line_manager_leave(self):
        leave = self._request(self.lm)
        response = self._act(self.pm, leave, 'reject', rejection_reason='Team cover')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(LeaveRequest.objects.get(pk=leave).status, 'rejected')
        self.assertEqual(float(self._balance(self.lm).pending_days), 0.0)

    def test_pm_cannot_approve_employee_leave(self):
        leave = self._request(self.emp)
        self.assertEqual(self._act(self.pm, leave, 'approve').status_code, 403)
        self.assertEqual(LeaveRequest.objects.get(pk=leave).status, 'pending')

    def test_pm_cannot_approve_line_manager_overtime_or_standby(self):
        self.assertFalse(permission_service.can_approve(self.pm, OvertimeLog(user=self.lm)))
        self.assertFalse(permission_service.can_approve(self.pm, StandbyLog(user=self.lm)))

    def test_pm_cannot_approve_unpaired_line_manager_leave(self):
        leave = self._request(self.lm2)
        self.assertEqual(self._act(self.pm, leave, 'approve').status_code, 403)

    def test_pm_cannot_approve_after_the_pairing_ended(self):
        lm3 = _user('pml_lm3', 'albanian_tl')
        yesterday = business_today() - timedelta(days=1)
        PmLineManagerAssignment.objects.create(
            project_manager=self.pm, line_manager=lm3,
            effective_from=yesterday - timedelta(days=10), effective_to=yesterday,
        )
        self.assertFalse(permission_service.can_approve(self.pm, LeaveRequest(user=lm3)))

    def test_pm_cannot_approve_own_leave(self):
        own = LeaveRequest(user=self.pm)
        self.assertFalse(permission_service.decides_as_pm(self.pm, own))
        self.assertFalse(permission_service.can_approve(self.pm, own))

    def test_pm_who_is_a_line_manager_keeps_lm_self_leave_without_pm_self_authority(self):
        # Upstream #411 (2026-12-10) grants Line Managers self-leave independently;
        # the PM branch still grants zero self-decision authority.
        assign_role(self.pm, 'albanian_tl')
        own = LeaveRequest(user=self.pm)
        self.assertFalse(permission_service.decides_as_pm(self.pm, own))
        self.assertTrue(permission_service.can_approve(self.pm, own, include_pm=False))
        self.assertTrue(permission_service.can_approve(self.pm, own))

    def test_bulk_approve_mixed_rows_approves_only_the_paired_line_manager(self):
        lm_leave = self._request(self.lm)
        emp_leave = self._request(self.emp)
        with mock.patch(
            'apps.users.services.pm_scope.pm_line_manager_ids',
            wraps=__import__('apps.users.services.pm_scope', fromlist=['x']).pm_line_manager_ids,
        ) as spy:
            self.api.force_authenticate(user=self.pm)
            response = self.api.post(f'{URL}bulk_approve/', {'ids': [lm_leave, emp_leave]}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['approved_count'], 1)
        self.assertEqual(response.data['failed_ids'], [emp_leave])
        self.assertEqual(spy.call_count, 2)
        self.assertEqual(LeaveRequest.objects.get(pk=emp_leave).status, 'pending')

    def test_manager_still_approves_line_manager_leave(self):
        leave = self._request(self.lm)
        self.assertEqual(self._act(self.manager, leave, 'approve').status_code, 200)


class PmDecidesOnlyPendingTests(PmLeaveTestBase):
    """Task 2: a PM never overturns a decision someone else made."""

    def test_pm_cannot_approve_a_request_the_manager_rejected(self):
        leave = self._request(self.lm)
        self.assertEqual(self._act(self.manager, leave, 'reject', rejection_reason='no').status_code, 200)
        response = self._act(self.pm, leave, 'approve')
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['error'], 'This request was already decided.')
        self.assertEqual(LeaveRequest.objects.get(pk=leave).status, 'rejected')
        self.assertEqual(float(self._balance(self.lm).used_days), 0.0)

    def test_pm_cannot_reject_an_approved_request(self):
        leave = self._request(self.lm)
        self._act(self.manager, leave, 'approve')
        response = self._act(self.pm, leave, 'reject', rejection_reason='late')
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(float(self._balance(self.lm).used_days), 5.0)

    def test_manager_can_still_reapprove_a_rejected_request(self):
        leave = self._request(self.lm)
        self._act(self.pm, leave, 'reject', rejection_reason='no')
        self.assertEqual(self._act(self.manager, leave, 'approve').status_code, 200)

    def test_staff_is_unaffected(self):
        leave = self._request(self.lm)
        self._act(self.manager, leave, 'reject', rejection_reason='no')
        self.assertEqual(self._act(self.admin, leave, 'approve').status_code, 200)


class PmRequestsQueueTests(PmLeaveTestBase):
    """Task 3: ``GET pm_requests/`` lists the paired Line Managers' requests only."""

    QUEUE = f'{URL}pm_requests/'

    def test_pm_queue_query_count_does_not_grow_with_the_rows(self):
        def request(day):
            LeaveRequest.objects.create(
                user=self.lm, request_type='vacation', status='pending',
                start_date=date(2026, 12, day), end_date=date(2026, 12, day),
                balance=self._balance(self.lm),
            )

        def queries():
            self.api.force_authenticate(user=User.objects.get(pk=self.pm.pk))
            with CaptureQueriesContext(connection) as captured:
                response = self.api.get(self.QUEUE)
            self.assertEqual(response.status_code, 200)
            return len(captured)

        request(7)
        queries()  # warm per-process caches
        one = queries()
        for day in (8, 9, 10):
            request(day)
        self.assertEqual(queries(), one)

    def test_pm_queue_search_does_not_match_hidden_sick_notes(self):
        LeaveRequest.objects.create(
            user=self.lm, request_type='sick', status='pending',
            start_date=date(2026, 12, 9), end_date=date(2026, 12, 9), reason='private-needle',
        )
        self.api.force_authenticate(user=self.pm)
        response = self.api.get(self.QUEUE, {'search': 'private-needle'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 0)

    def test_unauthorized_decision_response_does_not_depend_on_hidden_note_search(self):
        leave = LeaveRequest.objects.create(
            user=self.lm2, request_type='sick', status='pending',
            start_date=date(2026, 12, 9), end_date=date(2026, 12, 9), reason='private-needle',
        )
        self.api.force_authenticate(user=self.pm)
        matched = self.api.post(f'{URL}{leave.id}/approve/?search=private-needle', {}, format='json')
        missed = self.api.post(f'{URL}{leave.id}/approve/?search=not-present', {}, format='json')
        self.assertEqual(matched.status_code, missed.status_code)

    def test_pm_queue_hides_historical_and_sick_notes_without_altering_owner_data(self):
        future = LeaveRequest.objects.create(user=self.lm, request_type='vacation', status='pending', start_date=date(2026, 12, 8), end_date=date(2026, 12, 8), reason='future note')
        sick = LeaveRequest.objects.create(user=self.lm, request_type='sick', status='pending', start_date=date(2026, 12, 9), end_date=date(2026, 12, 9), reason='sick private')
        past = LeaveRequest.objects.create(user=self.lm, request_type='vacation', status='pending', start_date=date(2026, 11, 20), end_date=date(2026, 11, 20), reason='past private')
        rejected = LeaveRequest.objects.create(user=self.lm, request_type='vacation', status='rejected', start_date=date(2026, 11, 19), end_date=date(2026, 11, 19), reason='old private', rejection_reason='rejected private')
        self.api.force_authenticate(user=self.pm)
        response = self.api.get(self.QUEUE)
        self.assertEqual(response.status_code, 200, response.data)
        rows = {row['id']: row for row in response.data['results']}
        self.assertEqual(rows[future.id]['reason'], 'future note')
        for item in (sick, past, rejected):
            self.assertEqual(rows[item.id]['reason'], '')
            self.assertEqual(rows[item.id]['rejection_reason'], '')
        self.api.force_authenticate(user=self.lm)
        own = self.api.get(f'{URL}{sick.id}/')
        self.assertEqual(own.status_code, 200, own.data)
        self.assertEqual(own.data['reason'], 'sick private')

    def test_pm_decision_response_hides_notes(self):
        leave = self._request(self.lm, request_type='sick', reason='sick private')
        response = self._act(self.pm, leave, 'reject', rejection_reason='private decision')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['reason'], '')
        self.assertEqual(response.data['rejection_reason'], '')
        stored = LeaveRequest.objects.get(pk=leave)
        self.assertEqual(stored.reason, 'sick private')
        self.assertEqual(stored.rejection_reason, 'private decision')

    def test_pm_queue_note_visibility_at_business_day_boundary(self):
        today = LeaveRequest.objects.create(
            user=self.lm, request_type='vacation', status='pending',
            start_date=date(2026, 11, 25), end_date=date(2026, 11, 25), reason='today note',
        )
        yesterday = LeaveRequest.objects.create(
            user=self.lm, request_type='vacation', status='pending',
            start_date=date(2026, 11, 24), end_date=date(2026, 11, 24), reason='past note',
        )
        self.api.force_authenticate(user=self.pm)
        response = self.api.get(self.QUEUE)
        self.assertEqual(response.status_code, 200, response.data)
        rows = {row['id']: row for row in response.data['results']}
        self.assertEqual(rows[today.id]['reason'], 'today note')
        self.assertEqual(rows[yesterday.id]['reason'], '')

    def test_other_role_authority_keeps_its_existing_decision_response(self):
        assign_role(self.manager, 'project_manager')
        leave = self._request(self.lm, request_type='sick', reason='independent access')
        response = self._act(self.manager, leave, 'reject', rejection_reason='decision note')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['reason'], 'independent access')
        self.assertEqual(response.data['rejection_reason'], 'decision note')

    def _ids(self, **params):
        self.api.force_authenticate(user=self.pm)
        response = self.api.get(self.QUEUE, params)
        self.assertEqual(response.status_code, 200, response.data)
        return [row['id'] for row in response.data['results']]

    def test_lists_only_paired_line_managers(self):
        lm_leave = self._request(self.lm)
        self._request(self.lm2)
        self._request(self.emp)
        self.assertEqual(self._ids(), [lm_leave])

    def test_status_filter(self):
        lm_leave = self._request(self.lm)
        self.assertEqual(self._ids(status='approved'), [])
        self.assertEqual(self._ids(status='pending'), [lm_leave])

    def test_a_new_pairing_takes_effect_on_the_next_read(self):
        lm2_leave = self._request(self.lm2)
        self.assertEqual(self._ids(), [])
        assign_pm(line_manager=self.lm2, project_manager=self.pm, effective_from=business_today(), actor=self.admin)
        self.assertEqual(self._ids(), [lm2_leave])

    def test_old_pm_loses_the_request_when_the_line_manager_moves(self):
        leave = self._request(self.lm)
        other_pm = _user('pml_pm_other', 'project_manager')
        self.pairing.delete()
        assign_pm(line_manager=self.lm, project_manager=other_pm, effective_from=business_today(), actor=self.admin)
        self.assertEqual(self._ids(), [])
        self.assertEqual(self._act(self.pm, leave, 'approve').status_code, 403)
        self.assertEqual(self._act(other_pm, leave, 'approve').status_code, 200)

    def test_non_pm_is_refused_staff_included(self):
        for person in (self.admin, self.manager, self.lm, self.emp):
            self.api.force_authenticate(user=person)
            self.assertEqual(self.api.get(self.QUEUE).status_code, 403, person.username)

    def test_retrieve_stays_self_only_for_the_pm(self):
        leave = self._request(self.lm)
        self.api.force_authenticate(user=self.pm)
        self.assertEqual(self.api.get(f'{URL}{leave}/').status_code, 404)

    def test_queue_query_count_does_not_grow_with_rows(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        self._request(self.lm)
        self.api.force_authenticate(user=self.pm)
        with CaptureQueriesContext(connection) as one_row:
            self.api.get(self.QUEUE)
        for day in (14, 15, 16):
            LeaveRequest.objects.create(
                user=self.lm, start_date=date(2026, 12, day), end_date=date(2026, 12, day),
                request_type='sick', reason='x',
            )
        with self.assertNumQueries(len(one_row.captured_queries)):
            self.api.get(self.QUEUE)


@skipUnless(connection.vendor == 'postgresql', 'row locks are only real on PostgreSQL')
class PmLeaveConcurrencyTests(TransactionTestCase):
    """PostgreSQL-only race check: approve vs. end_pm_assignment under row locks."""

    def setUp(self):
        # An earlier TransactionTestCase flush removes the roles seeded by migrations.
        for code in ('project_manager', 'albanian_tl'):
            Role.objects.get_or_create(code=code, defaults={'name': code})

    def test_concurrent_approve_and_end_pairing_leaves_consistent_state(self):
        self.addCleanup(pin_clock(date(2026, 12, 1)))
        admin = _user('pmlc_admin', is_staff=True)
        pm = _user('pmlc_pm', 'project_manager')
        lm = _user('pmlc_lm', 'albanian_tl')
        LeaveBalance.objects.create(
            user=lm, leave_type='vacation', year=2026, total_days=25, accrual_start_date=date(2000, 1, 1),
        )
        pairing = assign_pm(line_manager=lm, project_manager=pm, effective_from=date(2026, 12, 1), actor=admin)
        lm_api = APIClient()
        lm_api.force_authenticate(user=lm)
        leave_id = lm_api.post(URL, WEEK, format='json').data['id']

        barrier = threading.Barrier(2)
        results = {}

        def approve_worker():
            try:
                api = APIClient()
                api.force_authenticate(user=pm)
                barrier.wait()
                results['approve'] = api.post(f'{URL}{leave_id}/approve/', {}, format='json').status_code
            finally:
                connections.close_all()

        def end_worker():
            try:
                barrier.wait()
                end_pm_assignment(pairing, effective_to=date(2026, 12, 1), actor=admin)
                results['end'] = 'ok'
            except Exception as exc:  # pragma: no cover - surfaced by assertion below
                results['end'] = f'err:{exc}'
            finally:
                connections.close_all()

        t1 = threading.Thread(target=approve_worker)
        t2 = threading.Thread(target=end_worker)
        t1.start()
        t2.start()
        t1.join()
        t2.join()

        self.assertEqual(results.get('end'), 'ok', results)
        self.assertIn(results.get('approve'), (200, 403), results)
        leave = LeaveRequest.objects.get(pk=leave_id)
        if results['approve'] == 200:
            self.assertEqual(leave.status, 'approved')
        else:
            self.assertEqual(leave.status, 'pending')
