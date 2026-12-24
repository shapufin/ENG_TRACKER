"""A Project Manager never reads an employee's leave type or private reason from the leave list."""
from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.dashboard.models.calendar import CalendarWorkspace
from apps.leave_management.models import LeaveBalance, LeaveRequest
from apps.permissions.services.role_service import assign_role
from apps.users.services.pm_assignments import assign_pm
from core.utils.clock_testing import pin_clock

User = get_user_model()
URL = '/api/leave-management/requests/'


def _mk(username, *roles, **kwargs):
    user = User.objects.create_user(username=username, password='pw', **kwargs)
    for role in roles:
        assign_role(user, role)
    return user


class PmLeaveListPrivacyTests(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        admin = _mk('pmp_admin', is_staff=True)
        self.pm = _mk('pmp_pm', 'project_manager')
        self.lm = _mk('pmp_lm', 'albanian_tl')
        self.emp = _mk('pmp_emp', 'employee')
        self.emp.profile.albanian_tl = self.lm
        self.emp.profile.save(update_fields=['albanian_tl'])
        assign_pm(project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 1), actor=admin)
        LeaveBalance.objects.create(user=self.emp, year=2026, leave_type='vacation', total_days=20)

        def leave(user, request_type, start, reason, **extra):
            return LeaveRequest.objects.create(
                user=user, request_type=request_type, start_date=start, end_date=start, reason=reason, **extra,
            )

        self.emp_sick = leave(self.emp, 'sick', date(2026, 12, 16), 'SECRET diagnosis', status='approved')
        self.emp_half = leave(self.emp, 'vacation', date(2026, 12, 21), 'SECRET errand',
                              is_half_day=True, half_day_period='morning')
        self.lm_leave = leave(self.lm, 'vacation', date(2026, 12, 22), 'LM reason')
        self.own = leave(self.pm, 'sick', date(2026, 12, 23), 'PM own reason')
        workspace = CalendarWorkspace.objects.create(name='PMP shared', is_public=False)
        workspace.allowed_users.add(self.pm, self.lm, self.emp)
        self.workspace = workspace.pk
        self.api = APIClient()
        self.api.force_authenticate(self.pm)

    def _list(self, **params):
        response = self.api.get(URL, {'workspace_ids': self.workspace, **params})
        self.assertEqual(response.status_code, 200, response.content)
        return {row['id']: row for row in response.data['results']}

    def _assert_masked(self, row):
        self.assertEqual(row['request_type'], 'leave')
        self.assertEqual(row['request_type_display'], 'Leave')
        self.assertEqual(row['reason'], '')
        self.assertFalse(row['is_half_day'])
        self.assertIsNone(row['half_day_period'])
        self.assertIsNone(row['balance_id'])
        self.assertEqual(row['user_leave_balance'], 0)

    def test_workspace_list_and_detail_mask_employee_rows(self):
        rows = self._list()
        self._assert_masked(rows[self.emp_sick.pk])
        self._assert_masked(rows[self.emp_half.pk])
        detail = self.api.get(f'{URL}{self.emp_sick.pk}/', {'workspace_ids': self.workspace})
        self._assert_masked(detail.data)

    def test_paired_line_manager_and_own_rows_keep_their_type(self):
        rows = self._list()
        self.assertEqual(rows[self.lm_leave.pk]['request_type'], 'vacation')
        self.assertEqual(rows[self.lm_leave.pk]['reason'], 'LM reason')
        self.assertEqual(rows[self.own.pk]['request_type'], 'sick')
        self.assertEqual(rows[self.own.pk]['reason'], 'PM own reason')

    def test_type_filter_and_reason_search_do_not_probe_employee_rows(self):
        self.assertNotIn(self.emp_sick.pk, self._list(request_type='sick'))
        self.assertIn(self.own.pk, self._list(request_type='sick'))
        self.assertEqual(self._list(search='diagnosis'), {})
        self.assertIn(self.emp_sick.pk, self._list(search='pmp_emp'))

    def test_other_viewers_are_unchanged(self):
        self.api.force_authenticate(self.emp)
        row = self._list()[self.emp_sick.pk]
        self.assertEqual((row['request_type'], row['reason']), ('sick', 'SECRET diagnosis'))
