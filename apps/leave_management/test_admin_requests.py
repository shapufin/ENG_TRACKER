"""The admin Leave Requests page pages, searches and counts on the server."""
from datetime import date, timedelta

from django.contrib.auth.models import User
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.leave_management.models import LeaveBalance, LeaveRequest
from apps.permissions.services.role_service import assign_role
from core.utils.timezone_local import business_today, clear_business_tz_cache

URL = '/api/leave-management/requests/admin_requests/'
SUMMARY_URL = '/api/leave-management/requests/admin_user_summaries/'


def _req(user, start, end, status='approved', request_type='vacation', reason=''):
    return LeaveRequest.objects.create(
        user=user, start_date=start, end_date=end, status=status,
        request_type=request_type, reason=reason,
    )


class AdminRequestsTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser(username='ar_admin', password='x')
        cls.employee = User.objects.create_user(username='ar_emp', password='x')
        cls.anna = User.objects.create_user(username='ar_a', password='x', first_name='Anna', last_name='Zogaj')
        cls.ben = User.objects.create_user(username='ar_b', password='x', first_name='Ben', last_name='Hoxha')
        _req(cls.anna, date(2026, 9, 1), date(2026, 9, 2), 'pending', 'vacation', 'beach')
        _req(cls.anna, date(2026, 9, 8), date(2026, 9, 8), 'approved', 'sick')
        _req(cls.ben, date(2026, 10, 5), date(2026, 10, 6), 'rejected')
        for i in range(60):
            _req(cls.ben, date(2025, 1, 6 + (i % 5)), date(2025, 1, 6 + (i % 5)))

    def setUp(self):
        self.client.force_authenticate(self.admin)

    def test_only_admins_hr_and_staff(self):
        self.client.force_authenticate(self.employee)
        self.assertEqual(self.client.get(URL).status_code, 403)

    def test_pages_newest_first(self):
        r = self.client.get(URL, {'page_size': 10})
        self.assertEqual(len(r.data['results']), 10)
        self.assertEqual(r.data['count'], 63)

    def test_search_matches_full_name_and_reason(self):
        self.assertEqual(self.client.get(URL, {'search': 'Anna Zogaj'}).data['count'], 2)
        self.assertEqual(self.client.get(URL, {'search': 'beach'}).data['count'], 1)

    def test_user_type_and_date_range(self):
        self.assertEqual(self.client.get(URL, {'user': self.anna.id}).data['count'], 2)
        self.assertEqual(self.client.get(URL, {'request_type': 'sick'}).data['count'], 1)
        r = self.client.get(URL, {'date_from': '2026-09-01', 'date_to': '2026-09-30'})
        self.assertEqual(r.data['count'], 2)

    def test_counts_ignore_the_status_filter_but_respect_the_rest(self):
        r = self.client.get(URL, {'status': 'pending', 'user': self.anna.id})
        self.assertEqual(r.data['count'], 1)
        self.assertEqual(
            r.data['status_counts'],
            {'total': 2, 'pending': 1, 'approved': 1, 'rejected': 0, 'vacation': 1, 'sick': 1, 'recovery_holiday': 0},
        )

    def test_prefetched_request_balances_follow_the_request_type_and_include_carry(self):
        year = timezone.now().year
        LeaveBalance.objects.create(
            user=self.anna, leave_type='vacation', year=year, total_days=10, used_days=2, pending_days=1,
        )
        LeaveBalance.objects.create(
            user=self.anna, leave_type='vacation', year=year - 1, total_days=5,
            is_carry_over=True, expires_at=business_today() + timedelta(days=30),
        )
        LeaveBalance.objects.create(
            user=self.anna, leave_type='sick', year=year, total_days=4, used_days=1,
        )
        _req(self.anna, date(2026, 9, 9), date(2026, 9, 9), request_type='recovery_holiday')

        response = self.client.get(URL, {'user': self.anna.id})

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            {row['request_type']: row['user_leave_balance'] for row in response.data['results']},
            {'vacation': 12.0, 'sick': 3.0, 'recovery_holiday': 0.0},
        )

    def test_malformed_dates_are_a_400_not_a_500(self):
        for param in ('date_from', 'date_to'):
            r = self.client.get(URL, {param: 'not-a-date'})
            self.assertEqual(r.status_code, 400, param)

    def test_search_is_capped_to_five_terms(self):
        # Only the first five terms apply, so the sixth (non-matching) one is ignored.
        r = self.client.get(URL, {'search': 'Anna Zogaj ar_a beach Anna nomatch'})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data['count'], 1)

    def test_bulk_approve_sends_no_per_item_notifications(self):
        from plugins.notifications.models import Notification

        pending = LeaveRequest.objects.filter(user=self.anna, status='pending').first()
        Notification.objects.all().delete()
        r = self.client.post(
            '/api/leave-management/requests/bulk_approve/', {'ids': [pending.id]}, format='json'
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(Notification.objects.filter(user=self.anna).count(), 0)

    def test_team_pending_malformed_dates_are_a_400(self):
        for param in ('date_from', 'date_to'):
            r = self.client.get('/api/leave-management/requests/team_pending/', {param: 'nope'})
            self.assertEqual(r.status_code, 400, param)

    def test_malformed_id_filters_are_a_400_not_a_500(self):
        for param in ('user', 'italian_tl', 'albanian_tl'):
            r = self.client.get(URL, {param: 'abc'})
            self.assertEqual(r.status_code, 400, param)

    def test_date_overlap_mode_includes_and_clips_boundary_requests(self):
        emp = User.objects.create_user(username='ar_overlap', password='pass')
        start_cross = _req(emp, date(2026, 9, 28), date(2026, 10, 2), 'approved', 'vacation')
        end_cross = _req(emp, date(2026, 9, 30), date(2026, 10, 5), 'approved', 'vacation')
        params = {'user': emp.id, 'date_from': '2026-09-28', 'date_to': '2026-10-02'}

        contained = self.client.get(URL, params)
        self.assertEqual(contained.status_code, 200, contained.data)
        self.assertEqual(contained.data['count'], 1)
        self.assertEqual(contained.data['results'][0]['id'], start_cross.id)

        overlap = self.client.get(URL, {**params, 'date_overlap': 'true'})
        self.assertEqual(overlap.status_code, 200, overlap.data)
        self.assertEqual(overlap.data['count'], 2)
        by_id = {row['id']: row for row in overlap.data['results']}
        self.assertEqual(by_id[start_cross.id]['days_in_window'], 5)
        self.assertEqual(by_id[end_cross.id]['days_in_window'], 3)

        start_edge = self.client.get(URL, {
            'user': emp.id,
            'date_from': '2026-10-01',
            'date_to': '2026-10-02',
            'date_overlap': 'true',
        })
        self.assertEqual(start_edge.status_code, 200, start_edge.data)
        self.assertEqual(start_edge.data['count'], 2)
        by_id = {row['id']: row for row in start_edge.data['results']}
        self.assertEqual(by_id[start_cross.id]['days_in_window'], 2)
        self.assertEqual(by_id[end_cross.id]['days_in_window'], 2)

    def test_expected_status_conflict_precedes_idempotent_decision(self):
        req = _req(self.anna, date(2026, 11, 2), date(2026, 11, 2), 'pending', 'sick')
        approve_url = f'/api/leave-management/requests/{req.id}/approve/'
        reject_url = f'/api/leave-management/requests/{req.id}/reject/'

        first = self.client.post(approve_url, {}, format='json')
        self.assertEqual(first.status_code, 200, first.data)

        stale_approve = self.client.post(approve_url, {'expected_status': 'pending'}, format='json')
        self.assertEqual(stale_approve.status_code, 409, stale_approve.data)
        req.refresh_from_db()
        self.assertEqual(req.status, 'approved')

        stale_reject = self.client.post(
            reject_url,
            {'expected_status': 'pending', 'rejection_reason': 'stale'},
            format='json',
        )
        self.assertEqual(stale_reject.status_code, 409, stale_reject.data)
        req.refresh_from_db()
        self.assertEqual(req.status, 'approved')

    def test_unknown_expected_status_is_400_before_decision(self):
        req = _req(self.ben, date(2026, 11, 3), date(2026, 11, 3), 'pending', 'sick')
        url = f'/api/leave-management/requests/{req.id}/reject/'

        response = self.client.post(url, {'expected_status': 'bogus', 'rejection_reason': 'x'}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        req.refresh_from_db()
        self.assertEqual(req.status, 'pending')


class AdminRequestsQueryCountTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser(username='ar_qc_admin', password='pass', email='qc@example.com')
        cls.users = [
            User.objects.create_user(username=f'ar_qc_u{i}', password='pass')
            for i in range(3)
        ]
        for user in cls.users:
            _req(user, date(2026, 9, 1), date(2026, 9, 1), 'approved', 'vacation')

    def setUp(self):
        self.client.force_authenticate(user=self.admin)

    def _count(self):
        with CaptureQueriesContext(connection) as ctx:
            response = self.client.get(URL, {'page_size': 1000})
        self.assertEqual(response.status_code, 200, response.data)
        return len(ctx.captured_queries), response

    def test_query_count_does_not_grow_with_rows(self):
        few, _ = self._count()
        for i in range(50):
            user = User.objects.create_user(username=f'ar_qc_extra{i}', password='pass')
            _req(user, date(2026, 9, 1), date(2026, 9, 1), 'approved', 'vacation')
        many, response = self._count()

        self.assertEqual(few, many, f'{few} queries (3 rows) vs {many} (53 rows)')
        self.assertEqual(response.data['count'], 53)
        self.assertEqual(len(response.data['results']), 53)

    def test_summary_query_count_does_not_grow_with_employees(self):
        def count_summaries():
            # Measure both cohort sizes with the same cold business-timezone cache.
            clear_business_tz_cache()
            with CaptureQueriesContext(connection) as ctx:
                response = self.client.get(SUMMARY_URL, {'page_size': 1000})
            self.assertEqual(response.status_code, 200, response.data)
            return len(ctx.captured_queries), response

        few, _ = count_summaries()
        for i in range(50):
            user = User.objects.create_user(username=f'ar_qc_summary_extra{i}', password='pass')
            _req(user, date(2026, 9, 1), date(2026, 9, 1), 'approved', 'vacation')
        many, response = count_summaries()

        self.assertEqual(few, many, f'{few} queries (3 employees) vs {many} (53 employees)')
        self.assertEqual(response.data['count'], 53)
        self.assertEqual(len(response.data['results']), 53)


class AdminUserSummariesTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser(username='aus_admin', password='pass', email='aus@example.com')
        cls.heavy = User.objects.create_user(username='aus_heavy', password='pass')
        for _ in range(51):
            _req(cls.heavy, date(2026, 9, 1), date(2026, 9, 1), 'pending', 'vacation')

        cls.light = User.objects.create_user(username='aus_light', password='pass')
        _req(cls.light, date(2026, 9, 1), date(2026, 9, 2), 'approved', 'vacation')
        _req(cls.light, date(2026, 9, 3), date(2026, 9, 3), 'approved', 'sick')
        _req(cls.light, date(2026, 9, 4), date(2026, 9, 4), 'rejected', 'vacation')

        year = business_today().year
        cls.bal_ok = User.objects.create_user(username='aus_bal_ok', password='pass')
        LeaveBalance.objects.create(
            user=cls.bal_ok, leave_type='vacation', year=year,
            total_days=10, used_days=2, pending_days=1,
        )
        LeaveBalance.objects.create(
            user=cls.bal_ok, leave_type='vacation', year=year - 1,
            total_days=5, used_days=1, pending_days=1, is_carry_over=True,
            expires_at=business_today() + timedelta(days=30),
        )
        _req(cls.bal_ok, date(2026, 9, 7), date(2026, 9, 7), 'approved', 'vacation')

        cls.bal_exp = User.objects.create_user(username='aus_bal_exp', password='pass')
        LeaveBalance.objects.create(
            user=cls.bal_exp, leave_type='vacation', year=year,
            total_days=4, used_days=0, pending_days=0,
        )
        LeaveBalance.objects.create(
            user=cls.bal_exp, leave_type='vacation', year=year - 1,
            total_days=5, used_days=0, pending_days=0, is_carry_over=True,
            expires_at=business_today() - timedelta(days=1),
        )
        _req(cls.bal_exp, date(2026, 9, 8), date(2026, 9, 8), 'approved', 'vacation')

    def setUp(self):
        self.client.force_authenticate(user=self.admin)

    def test_paginates_by_distinct_employee_across_request_boundary(self):
        first = self.client.get(SUMMARY_URL, {'page_size': 1})
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(first.data['count'], 4)
        self.assertEqual(len(first.data['results']), 1)
        row = first.data['results'][0]
        self.assertEqual(row['user_id'], self.heavy.id)
        self.assertEqual(row['request_count'], 51)
        self.assertEqual(row['pending_count'], 51)
        self.assertEqual(row['vacation_count'], 51)
        self.assertEqual(row['pending_vacation_days'], 51)

        second = self.client.get(SUMMARY_URL, {'page_size': 1, 'page': 2})
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(second.data['count'], 4)
        self.assertEqual(len(second.data['results']), 1)
        self.assertNotEqual(second.data['results'][0]['user_id'], self.heavy.id)

    def test_counts_split_status_type_and_exclude_rejected(self):
        response = self.client.get(SUMMARY_URL, {'user': self.light.id})
        self.assertEqual(response.status_code, 200, response.data)
        row = response.data['results'][0]
        self.assertEqual(row['request_count'], 3)
        self.assertEqual(row['approved_count'], 2)
        self.assertEqual(row['rejected_count'], 1)
        self.assertEqual(row['pending_count'], 0)
        self.assertEqual(row['vacation_count'], 2)
        self.assertEqual(row['sick_count'], 1)
        self.assertEqual(row['approved_vacation_days'], 2)
        self.assertEqual(row['pending_vacation_days'], 0)
        self.assertEqual(row['approved_sick_days'], 1)
        self.assertEqual(row['pending_sick_days'], 0)

    def test_days_in_window_uses_overlap_and_clips(self):
        emp = User.objects.create_user(username='aus_clip', password='pass')
        _req(emp, date(2026, 9, 30), date(2026, 10, 5), 'approved', 'vacation')
        params = {'user': emp.id, 'date_from': '2026-09-28', 'date_to': '2026-10-02'}

        contained = self.client.get(SUMMARY_URL, params)
        self.assertEqual(contained.status_code, 200, contained.data)
        self.assertEqual(contained.data['count'], 0)

        overlap = self.client.get(SUMMARY_URL, {**params, 'date_overlap': 'true'})
        self.assertEqual(overlap.status_code, 200, overlap.data)
        self.assertEqual(overlap.data['count'], 1)
        row = overlap.data['results'][0]
        self.assertEqual(row['request_count'], 1)
        self.assertEqual(row['days_in_window'], 3)

    def test_days_in_window_excludes_rejected_requests(self):
        emp = User.objects.create_user(username='aus_rejected_window', password='pass')
        _req(emp, date(2026, 9, 30), date(2026, 10, 5), 'rejected', 'vacation')

        response = self.client.get(SUMMARY_URL, {
            'user': emp.id, 'date_from': '2026-09-28', 'date_to': '2026-10-02', 'date_overlap': 'true',
        })

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['results'][0]['request_count'], 1)
        self.assertEqual(response.data['results'][0]['days_in_window'], 0)

    def test_null_counted_days_use_fallback_for_rows_and_summary(self):
        emp = User.objects.create_user(username='aus_null_count', password='pass')
        req = _req(emp, date(2026, 9, 1), date(2026, 9, 2), 'approved', 'vacation')
        req.days_counted = None
        req.save(update_fields=['days_counted'])

        requests_response = self.client.get(URL, {'user': emp.id})
        summary_response = self.client.get(SUMMARY_URL, {'user': emp.id})

        self.assertEqual(requests_response.status_code, 200, requests_response.data)
        self.assertEqual(summary_response.status_code, 200, summary_response.data)
        self.assertEqual(requests_response.data['results'][0]['days_requested'], 2)
        self.assertEqual(summary_response.data['results'][0]['approved_vacation_days'], 2)

    def test_summaries_match_request_list_for_manager_line_manager_and_search(self):
        emp = User.objects.create_user(username='aus_filter_employee', password='pass')
        emp.profile.italian_tl = self.admin
        emp.profile.albanian_tl = self.heavy
        emp.profile.save(update_fields=['italian_tl', 'albanian_tl'])
        _req(emp, date(2026, 9, 1), date(2026, 9, 1), 'approved', 'vacation', 'annual leave parity')
        _req(emp, date(2026, 9, 2), date(2026, 9, 2), 'pending', 'sick', 'other request')

        for params in (
            {'italian_tl': self.admin.id},
            {'albanian_tl': self.heavy.id},
            {'search': 'annual leave parity'},
        ):
            requests_response = self.client.get(URL, params)
            summary_response = self.client.get(SUMMARY_URL, params)
            self.assertEqual(requests_response.status_code, 200, requests_response.data)
            self.assertEqual(summary_response.status_code, 200, summary_response.data)
            self.assertEqual(summary_response.data['count'], 1, params)
            self.assertEqual(
                sum(row['request_count'] for row in summary_response.data['results']),
                requests_response.data['count'],
                params,
            )

    def test_vacation_balance_uses_current_year_plus_unexpired_prior_carry(self):
        expected = {self.bal_ok.id: 10, self.bal_exp.id: 4}
        for user_id, balance in expected.items():
            response = self.client.get(SUMMARY_URL, {'user': user_id})
            self.assertEqual(response.status_code, 200, response.data)
            row = response.data['results'][0]
            self.assertEqual(row['user_id'], user_id)
            self.assertAlmostEqual(float(row['vacation_available_balance']), balance)


class AdminUserSummariesPermissionTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser(username='ausp_admin', password='pass', email='ausp@example.com')
        cls.employee = User.objects.create_user(username='ausp_emp', password='pass')
        cls.hr = User.objects.create_user(username='ausp_hr', password='pass')
        assign_role(cls.hr, 'hr')
        cls.hr.profile.save()
        cls.hbpr = User.objects.create_user(username='ausp_hbpr', password='pass')
        assign_role(cls.hbpr, 'hbpr')
        cls.hbpr.profile.save()
        cls.manager = User.objects.create_user(username='ausp_mgr', password='pass')
        assign_role(cls.manager, 'italian_tl')
        cls.manager.profile.save()
        cls.line_manager = User.objects.create_user(username='ausp_lm', password='pass')
        assign_role(cls.line_manager, 'albanian_tl')
        cls.line_manager.profile.save()
        cls.staff = User.objects.create_user(username='ausp_staff', password='pass', is_staff=True)

    def test_denies_employee_hbpr_and_team_leader_roles(self):
        for user in (self.employee, self.hbpr, self.manager, self.line_manager):
            self.client.force_authenticate(user=user)
            response = self.client.get(SUMMARY_URL)
            self.assertEqual(response.status_code, 403, user.username)

    def test_allows_hr_and_staff(self):
        for user in (self.hr, self.staff):
            self.client.force_authenticate(user=user)
            response = self.client.get(SUMMARY_URL)
            self.assertEqual(response.status_code, 200, user.username)
