"""30-day ticket totals for a Project Manager: missing uploads are unknown, not zero."""
from datetime import date, datetime, timezone

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role
from apps.plugins.models import Plugin
from apps.users.services.pm_assignments import assign_pm
from core.utils.clock_testing import pin_clock
from plugins.ticket_kpi.models import NormalizedTicket, TicketImportBatch

User = get_user_model()
URL = '/api/plugins/ticket_kpi/pm/tickets/'


def _mk(username, *roles, lm=None, **kwargs):
    user = User.objects.create_user(username=username, password='pw', **kwargs)
    for role in roles:
        assign_role(user, role)
    if lm is not None:
        user.profile.albanian_tl = lm
        user.profile.save(update_fields=['albanian_tl'])
    return user


class PmTicketsTests(TestCase):
    """Window: 16 November to 15 December 2026."""

    def setUp(self):
        cache.clear()
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.admin = _mk('tix_admin', is_staff=True)
        self.pm = _mk('tix_pm', 'project_manager')
        self.lm = _mk('tix_lm', 'albanian_tl')
        self.other_lm = _mk('tix_other_lm', 'albanian_tl')
        self.emp = _mk('tix_emp', 'employee', lm=self.lm)
        self.quiet = _mk('tix_quiet', 'employee', lm=self.lm)
        self.foreign = _mk('tix_foreign', 'employee', lm=self.other_lm)
        assign_pm(project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 1), actor=self.admin)
        self.api = APIClient()
        self.api.force_authenticate(self.pm)

    def _batch(self, user, month, **kwargs):
        return TicketImportBatch.objects.create(user=user, month=month, **kwargs)

    def _ticket(self, batch, day=None, status='Closed', breached=None):
        NormalizedTicket.objects.create(
            batch=batch, status=status, sla_breached=breached, title='SECRET TICKET TITLE', raw_data={},
            resolved_at=day and datetime(day.year, day.month, day.day, 9, tzinfo=timezone.utc),
        )

    def _get(self):
        response = self.api.get(URL)
        self.assertEqual(response.status_code, 200)
        return response.data

    def test_only_a_project_manager_and_only_while_enabled(self):
        for user in (self.emp, self.lm, self.admin):
            self.api.force_authenticate(user)
            self.assertEqual(self.api.get(URL).status_code, 403)
        self.api.force_authenticate(self.pm)
        Plugin.objects.update_or_create(name='ticket_kpi', defaults={'is_enabled': False})
        cache.clear()
        self.assertEqual(self.api.get(URL).status_code, 403)

    def test_counts_closed_tickets_inside_the_window(self):
        december = self._batch(self.emp, date(2026, 12, 1))
        self._ticket(december, date(2026, 12, 15), breached=True)
        self._ticket(december, date(2026, 12, 15), breached=False)
        self._ticket(december, date(2026, 11, 16))
        self._ticket(december, date(2026, 11, 15))                  # one day too old
        self._ticket(december, date(2026, 12, 14), status='Open')   # not closed
        self._ticket(december)                                      # closed, no closing time
        replaced = self._batch(self.emp, date(2026, 11, 1), is_overridden=True)
        self._ticket(replaced, date(2026, 12, 10))
        self._ticket(self._batch(self.foreign, date(2026, 12, 1)), date(2026, 12, 10))
        data = self._get()
        self.assertEqual([row['id'] for row in data['line_managers']], [self.lm.id])
        self.assertEqual({row['id'] for row in data['employees']}, {self.emp.id, self.quiet.id})
        mine = next(row for row in data['employees'] if row['id'] == self.emp.id)
        self.assertEqual((mine['resolved'], mine['sla_breaches'], mine['closed_without_date']), (3, 1, 1))
        self.assertEqual(mine['missing_months'], ['2026-11'])
        self.assertEqual((len(mine['daily']), mine['daily'][0], mine['daily'][-1]), (30, 1, 2))
        self.assertNotIn('SECRET', str(data))

    def test_breach_days_and_the_previous_window(self):
        december = self._batch(self.emp, date(2026, 12, 1))
        self._ticket(december, date(2026, 12, 15), breached=True)
        november = self._batch(self.emp, date(2026, 11, 1))
        self._ticket(november, date(2026, 11, 15))                  # last day of the previous window
        self._ticket(november, date(2026, 10, 17), breached=True)   # first day of it
        self._ticket(november, date(2026, 10, 16))                  # too old for both
        mine = next(row for row in self._get()['employees'] if row['id'] == self.emp.id)
        self.assertEqual((mine['daily_breached'][-1], sum(mine['daily_breached'])), (1, 1))
        self.assertEqual((mine['resolved'], mine['sla_breaches']), (1, 1))
        self.assertIsNone(mine['previous_resolved'])                # October was never uploaded
        self._batch(self.emp, date(2026, 10, 1))
        mine = next(row for row in self._get()['employees'] if row['id'] == self.emp.id)
        self.assertEqual(mine['previous_resolved'], 2)
        self.assertEqual(mine['missing_months'], [])

    def test_no_upload_is_unknown_and_an_empty_upload_is_zero(self):
        self.assertEqual(self._get()['line_managers'][0]['resolved'], None)
        self._batch(self.emp, date(2026, 12, 1))
        data = self._get()
        by_id = {row['id']: row for row in data['employees']}
        self.assertEqual(by_id[self.emp.id]['resolved'], 0)
        self.assertIsNone(by_id[self.quiet.id]['resolved'])
        self.assertIsNone(by_id[self.quiet.id]['daily'])
        team = data['line_managers'][0]
        self.assertEqual((team['resolved'], team['employees_with_data'], team['team_size']), (0, 1, 2))

    def test_breaches_are_unknown_when_the_upload_has_no_sla_information(self):
        batch = self._batch(self.emp, date(2026, 12, 1))
        self._ticket(batch, date(2026, 12, 10))
        team = self._get()['line_managers'][0]
        self.assertEqual((team['resolved'], team['sla_breaches'], team['closed_without_sla']), (1, None, 1))
        self._ticket(batch, date(2026, 12, 11), breached=False)
        data = self._get()
        # One judged ticket makes the count known, but the unjudged one must stay visible.
        mine = next(row for row in data['employees'] if row['id'] == self.emp.id)
        for row in (mine, data['line_managers'][0]):
            self.assertEqual((row['resolved'], row['sla_breaches'], row['closed_without_sla']), (2, 0, 1))
        quiet = next(row for row in data['employees'] if row['id'] == self.quiet.id)
        self.assertIsNone(quiet['closed_without_sla'])

    def test_only_undated_closed_tickets_leave_breaches_unknown(self):
        self._ticket(self._batch(self.emp, date(2026, 12, 1)), breached=True)
        mine = next(row for row in self._get()['employees'] if row['id'] == self.emp.id)
        self.assertEqual((mine['resolved'], mine['closed_without_date'], mine['sla_breaches']), (0, 1, None))

    def test_query_count_does_not_grow_with_the_team(self):
        self._ticket(self._batch(self.emp, date(2026, 12, 1)), date(2026, 12, 10))
        with CaptureQueriesContext(connection) as small:
            self._get()
        for index in range(3):
            user = _mk(f'tix_more_{index}', 'employee', lm=self.lm)
            self._ticket(self._batch(user, date(2026, 12, 1)), date(2026, 12, 10))
        with CaptureQueriesContext(connection) as large:
            self._get()
        self.assertEqual(len(small), len(large))
