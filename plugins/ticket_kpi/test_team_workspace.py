"""Team workspace: PM read of one paired team, row sorting and the leader's row export."""

import csv
import io
from datetime import date, datetime, timezone

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role
from apps.plugins.models import PluginPermission
from apps.users.models import Team, TeamMembership
from apps.users.services.pm_assignments import assign_pm
from core.utils.clock_testing import pin_clock
from plugins.ticket_kpi.analytics import compute_monthly_kpi
from plugins.ticket_kpi.models import NormalizedTicket, TicketImportBatch

User = get_user_model()

BASE = '/api/plugins/ticket_kpi/dashboard/'
MONTH = date(2026, 12, 1)


def _mk(username, *roles):
    user = User.objects.create_user(username=username, email=f'{username}@example.com', password='pw')
    for role in roles:
        assign_role(user, role)
    return user


def _ticket(batch, ticket_id, hours, **extra):
    return NormalizedTicket.objects.create(
        batch=batch, ticket_id=ticket_id, status='Closed',
        created_at=datetime(2026, 12, 2, 9, tzinfo=timezone.utc),
        time_to_resolution_hours=hours, **extra,
    )


class TeamWorkspaceTests(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        cache.clear()
        admin = _mk('tw_admin')
        self.pm = _mk('tw_pm', 'project_manager')
        self.lm = _mk('tw_lm', 'albanian_tl')
        self.other_lm = _mk('tw_other_lm', 'albanian_tl')
        self.emp = _mk('tw_emp', 'employee')
        self.other_emp = _mk('tw_other_emp', 'employee')
        for member, leader in ((self.emp, self.lm), (self.other_emp, self.other_lm)):
            member.profile.albanian_tl = leader
            member.profile.save(update_fields=['albanian_tl'])
        assign_pm(project_manager=self.pm, line_manager=self.lm, effective_from=MONTH, actor=admin)
        for action in ('view', 'manage'):
            PluginPermission.objects.update_or_create(
                plugin_name='ticket_kpi', action=action, defaults={'is_public': True})
        self.batch = TicketImportBatch.objects.create(user=self.emp, month=MONTH)
        _ticket(self.batch, 'B-2', 5.0, title='=HYPERLINK("x")')
        _ticket(self.batch, 'A-1', 9.0)
        other = TicketImportBatch.objects.create(user=self.other_emp, month=MONTH)
        _ticket(other, 'Z-9', 1.0)
        compute_monthly_kpi(self.emp, MONTH)

    def _client(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    # --- PM read of one paired team ---
    def _team_calls(self, client, lm_id):
        params = {} if lm_id is None else {'line_manager_id': lm_id}
        return [
            client.get(BASE + 'team_summary/', {'month': '2026-12-01', **params}),
            client.get(BASE + 'team_trend/', {'month': '2026-12-01', **params}),
            client.get(BASE + 'team_yearly_summary/', {'year': 2026, **params}),
        ]

    def test_pm_reads_a_paired_team(self):
        summary, trend, yearly = self._team_calls(self._client(self.pm), self.lm.id)
        self.assertEqual([summary.status_code, trend.status_code, yearly.status_code], [200, 200, 200])
        self.assertEqual({row['user_id'] for row in summary.data['members']}, {self.lm.id, self.emp.id})
        # The yearly rows list only people with tickets.
        self.assertEqual({row['user_id'] for row in yearly.data['per_user_summary']}, {self.emp.id})

    def test_pm_is_refused_an_unpaired_team_and_no_team(self):
        client = self._client(self.pm)
        for lm_id in (self.other_lm.id, None, 'abc'):
            codes = [r.status_code for r in self._team_calls(client, lm_id)]
            self.assertNotIn(200, codes, f'line_manager_id={lm_id}: {codes}')

    def test_line_manager_id_does_not_widen_another_leader(self):
        summary = self._client(self.lm).get(
            BASE + 'team_summary/', {'month': '2026-12-01', 'line_manager_id': self.other_lm.id})
        self.assertEqual(summary.status_code, 403)

    # --- sorting ---
    def _ids(self, ordering):
        response = self._client(self.lm).get(
            BASE + 'tickets/', {'month': '2026-12-01', 'user_id': self.emp.id, 'ordering': ordering})
        self.assertEqual(response.status_code, 200)
        return [row['ticket_id'] for row in response.data['results']]

    def test_tickets_sort_by_a_listed_column(self):
        self.assertEqual(self._ids('ticket_id'), ['A-1', 'B-2'])
        self.assertEqual(self._ids('-ticket_id'), ['B-2', 'A-1'])
        self.assertEqual(self._ids('time_to_resolution_hours'), ['B-2', 'A-1'])

    def test_tickets_refuse_an_unlisted_sort_column(self):
        response = self._client(self.lm).get(
            BASE + 'tickets/', {'month': '2026-12-01', 'user_id': self.emp.id, 'ordering': 'batch__user__password'})
        self.assertEqual(response.status_code, 400)

    # --- row export ---
    def _export(self, user, **params):
        return self._client(user).get(BASE + 'tickets_export/', {'month': '2026-12-01', **params})

    def _rows(self, response):
        self.assertEqual(response.status_code, 200)
        return list(csv.DictReader(io.StringIO(response.content.decode('utf-8-sig'))))

    def test_leader_exports_a_member_with_filters_applied_and_formulas_neutralised(self):
        rows = self._rows(self._export(self.lm, user_id=self.emp.id, search='B-2'))
        self.assertEqual([row['ticket_id'] for row in rows], ['B-2'])
        self.assertTrue(rows[0]['title'].startswith("'="))

    def test_leader_exports_the_whole_team_and_nobody_else(self):
        rows = self._rows(self._export(self.lm, team='true'))
        self.assertEqual({row['ticket_id'] for row in rows}, {'A-1', 'B-2'})

    def test_export_refuses_pm_outsider_and_non_leader_team(self):
        self.assertEqual(self._export(self.pm, user_id=self.emp.id).status_code, 403)
        self.assertEqual(self._export(self.pm, team='true').status_code, 403)
        self.assertEqual(self._export(self.other_lm, user_id=self.emp.id).status_code, 403)
        self.assertEqual(self._export(self.emp, team='true').status_code, 403)

    # --- figures behind the tiles ---
    def test_team_summary_gives_percentiles_over_every_resolved_ticket(self):
        data = self._client(self.lm).get(BASE + 'team_summary/', {'month': '2026-12-01'}).data
        self.assertEqual(data['p50_resolution_hours'], 9.0)
        self.assertEqual(data['p90_resolution_hours'], 9.0)

    def test_team_summary_percentiles_are_empty_without_tickets(self):
        data = self._client(self.lm).get(BASE + 'team_summary/', {'month': '2026-11-01'}).data
        self.assertIsNone(data['p50_resolution_hours'])

    def test_team_yearly_rows_carry_closed_and_breached_counts_and_team_size(self):
        data = self._client(self.lm).get(BASE + 'team_yearly_summary/', {'year': 2026}).data
        self.assertEqual(data['team_size'], 2)
        row = data['per_user_summary'][0]
        self.assertEqual((row['closed_tickets'], row['sla_breached_count']), (2, 0))

    def test_member_summary_names_their_team_and_seniority(self):
        self.emp.profile.seniority_level = 'junior'
        self.emp.profile.save(update_fields=['seniority_level'])
        team = Team.objects.create(name='Networks', code='TW_NET')
        TeamMembership.objects.create(user_profile=self.emp.profile, team=team, is_primary_team=True)
        for params in ({'month': '2026-12-01'}, {'year': 2026}):
            data = self._client(self.lm).get(BASE + 'monthly_summary/', {**params, 'user_id': self.emp.id}).data
            self.assertEqual(data['subject'], {'team_name': 'Networks', 'seniority': 'Junior'}, params)
