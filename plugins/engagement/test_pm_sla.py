"""PM view of decision deadlines: paired Line Managers and the PM's own leave decisions."""
from datetime import date, datetime, timezone
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.leave_management.models import LeaveRequest
from apps.overtime.models import Client, OvertimeLog
from apps.permissions.services.role_service import assign_role
from apps.plugins.models import Plugin
from apps.standby.models import StandbyLog
from apps.users.services.pm_assignments import assign_pm
from core.utils.clock_testing import pin_clock
from plugins.engagement.sla import deadline_for

User = get_user_model()
URL = '/api/plugins/engagement/pm/sla/'


def _mk(username, *roles, lm=None, **kwargs):
    user = User.objects.create_user(username=username, password='pw', **kwargs)
    for role in roles:
        assign_role(user, role)
    if lm is not None:
        user.profile.albanian_tl = lm
        user.profile.save(update_fields=['albanian_tl'])
    return user


def _at(day, hour=9):
    return datetime(2026, 12, day, hour, tzinfo=timezone.utc)


class PmSlaTests(TestCase):
    """Today is Tuesday 15 December 2026, midday in Tirane."""

    def setUp(self):
        cache.clear()
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.admin = _mk('sla_admin', is_staff=True)
        self.pm = _mk('sla_pm', 'project_manager')
        self.lm = _mk('sla_lm', 'albanian_tl')
        self.other_lm = _mk('sla_other_lm', 'albanian_tl')
        self.emp = _mk('sla_emp', 'employee', lm=self.lm)
        self.foreign = _mk('sla_foreign', 'employee', lm=self.other_lm)
        self.client_row = Client.objects.create(name='SLA', code='SLA')
        assign_pm(project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 1), actor=self.admin)
        self.api = APIClient()
        self.api.force_authenticate(self.pm)

    def _overtime(self, submitted, decided=None, by=None, user=None):
        row = OvertimeLog.objects.create(
            user=user or self.emp, client=self.client_row, date=submitted.date(), hours=Decimal('1'),
            status='approved' if decided else 'pending', approved_by=by, approved_at=decided,
        )
        OvertimeLog.objects.filter(pk=row.pk).update(submitted_at=submitted)
        return row

    def _leave(self, user, submitted, decided=None, by=None, status=None):
        row = LeaveRequest.objects.create(
            user=user, request_type='vacation', start_date=date(2027, 1, 11), end_date=date(2027, 1, 12),
            status=status or ('approved' if decided else 'pending'), approved_by=by, approved_at=decided,
        )
        LeaveRequest.objects.filter(pk=row.pk).update(submitted_at=submitted)
        return row

    def _get(self):
        response = self.api.get(URL)
        self.assertEqual(response.status_code, 200)
        return response.data

    def _row(self):
        rows = self._get()['line_managers']
        self.assertEqual([row['id'] for row in rows], [self.lm.id])
        return rows[0]

    def test_only_a_project_manager_may_read_it(self):
        for user in (self.emp, self.lm, self.admin):
            self.api.force_authenticate(user)
            self.assertEqual(self.api.get(URL).status_code, 403)

    def test_a_disabled_plugin_refuses(self):
        Plugin.objects.update_or_create(name='engagement', defaults={'is_enabled': False})
        cache.clear()
        self.assertEqual(self.api.get(URL).status_code, 403)

    def test_no_requests_is_unknown_not_perfect(self):
        row = self._row()
        self.assertIsNone(row['on_time_pct'])
        self.assertIsNone(row['types']['leave']['on_time_pct'])
        self.assertEqual((row['breaches'], row['waiting'], row['oldest_waiting_days']), (0, 0, None))
        own = self._get()['own_decisions']
        self.assertEqual((own['open'], own['decided'], own['breaches']), (0, 0, 0))
        self.assertIsNone(own['on_time_pct'])

    def test_on_time_late_and_overdue_pending(self):
        self._overtime(_at(7), _at(9), self.lm)      # two working days: on time
        self._overtime(_at(7), _at(10), self.lm)     # one day late
        self._overtime(_at(9))                       # pending, was due on the 11th
        self._overtime(_at(14))                      # pending, still inside its deadline
        row = self._row()
        self.assertEqual(row['types']['overtime'], {'judged': 3, 'on_time': 1, 'on_time_pct': 33.3, 'breaches': 2})
        self.assertEqual((row['breaches'], row['overdue_now'], row['waiting']), (2, 1, 2))
        self.assertEqual(row['oldest_waiting_days'], 6)

    def test_standby_has_five_working_days_and_leave_the_same_day(self):
        standby = StandbyLog.objects.create(
            user=self.emp, date=date(2026, 12, 7), hours=Decimal('4'), status='approved',
            approved_by=self.lm, approved_at=_at(14),
        )
        StandbyLog.objects.filter(pk=standby.pk).update(submitted_at=_at(7))
        self._leave(self.emp, _at(8), _at(9), self.lm)
        types = self._row()['types']
        self.assertEqual(types['standby']['on_time_pct'], 100.0)
        self.assertEqual(types['leave']['on_time_pct'], 0.0)

    def test_another_leaders_decision_is_not_credited(self):
        self._overtime(_at(7), _at(14), self.other_lm)
        self._overtime(_at(7), _at(14), self.other_lm, user=self.foreign)
        self.assertEqual(self._row()['types']['overtime']['judged'], 0)

    def test_a_decision_stays_with_its_line_manager_after_the_employee_moves(self):
        self._overtime(_at(7), _at(14), self.lm)
        self.emp.profile.albanian_tl = self.other_lm
        self.emp.profile.save(update_fields=['albanian_tl'])
        self._overtime(_at(14))  # the new pending request belongs to the new Line Manager
        row = self._row()
        self.assertEqual((row['types']['overtime']['judged'], row['breaches']), (1, 1))
        self.assertEqual(row['waiting'], 0)

    def test_a_line_managers_own_entry_is_not_their_queue(self):
        self._overtime(_at(7), _at(14), self.lm, user=self.lm)
        self.assertEqual(self._row()['types']['overtime']['judged'], 0)

    def test_a_decided_request_without_a_submission_time_still_counts(self):
        row = self._leave(self.emp, None, _at(11), self.lm)
        LeaveRequest.objects.filter(pk=row.pk).update(created_at=_at(10))
        self.assertEqual(self._row()['types']['leave'], {
            'judged': 1, 'on_time': 0, 'on_time_pct': 0.0, 'breaches': 1})

    def test_requests_older_than_thirty_days_count_only_while_still_waiting(self):
        old = datetime(2026, 11, 2, 9, tzinfo=timezone.utc)
        self._overtime(old, datetime(2026, 11, 20, 9, tzinfo=timezone.utc), self.lm)
        self._overtime(old)
        row = self._row()
        self.assertEqual(row['types']['overtime']['judged'], 1)
        self.assertEqual((row['breaches'], row['waiting']), (1, 1))

    def test_waiting_matches_the_workspace_queue(self):
        self._overtime(_at(14))
        self._leave(self.emp, _at(14))
        workspace = self.api.get('/api/users/pm-workspace/line-managers/').data['results'][0]
        row = self._row()
        self.assertEqual(row['waiting'], workspace['team_queue_count'])
        self.assertEqual(row['oldest_waiting_days'], workspace['oldest_team_pending_days'])

    def test_missing_submission_time_falls_back_to_creation(self):
        row = self._leave(self.emp, None)
        LeaveRequest.objects.filter(pk=row.pk).update(created_at=_at(10))
        self.assertEqual(self._row()['overdue_now'], 1)

    def test_own_decisions_use_three_working_days(self):
        self._leave(self.lm, _at(7), _at(10), self.pm)      # Mon to Thu: on time
        self._leave(self.lm, _at(7), _at(11), self.pm)      # one day late
        self._leave(self.lm, _at(7), _at(14), self.lm)      # self-approved: not the PM's decision
        overdue = self._leave(self.lm, _at(9))              # due Mon 14
        due_today = self._leave(self.lm, _at(10))           # Thu, weekend skipped: due Tue 15
        fresh = self._leave(self.lm, _at(15, 8))
        self._leave(self.other_lm, _at(1))
        data = self._get()
        own = data['own_decisions']
        self.assertEqual((own['open'], own['overdue_now'], own['decided']), (3, 1, 2))
        self.assertEqual((own['breaches'], own['on_time_pct'], own['oldest_waiting_days']), (2, 50.0, 6))
        self.assertEqual(own['deadline_working_days'], 3)
        due = {item['leave_request_id']: item for item in data['pending_leave_due']}
        self.assertEqual(set(due), {overdue.id, due_today.id, fresh.id})
        self.assertEqual(due[overdue.id], {'leave_request_id': overdue.id, 'due_on': '2026-12-14', 'due_status': 'overdue'})
        self.assertEqual(due[due_today.id]['due_status'], 'due_today')
        self.assertEqual(due[fresh.id]['due_status'], 'on_track')

    def test_query_count_does_not_grow_with_pairings(self):
        self._overtime(_at(14))
        with CaptureQueriesContext(connection) as one:
            self._get()
        for index in range(3):
            lm = _mk(f'sla_lm_{index}', 'albanian_tl')
            emp = _mk(f'sla_emp_{index}', 'employee', lm=lm)
            assign_pm(project_manager=self.pm, line_manager=lm, effective_from=date(2026, 12, 1), actor=self.admin)
            self._overtime(_at(14), user=emp)
        with CaptureQueriesContext(connection) as many:
            self._get()
        self.assertEqual(len(one), len(many))

    def test_due_today_counts_only_waiting_requests_on_their_deadline_day(self):
        holidays = set()
        stamp = next(
            _at(day) for day in range(15, 0, -1)
            if deadline_for('leave', _at(day), holidays).date() == date(2026, 12, 15)
        )
        self._leave(self.emp, stamp)
        self._overtime(_at(15))  # due in two working days, so not due today
        row = self._row()
        self.assertEqual((row['waiting'], row['due_today'], row['overdue_now']), (2, 1, 0))
