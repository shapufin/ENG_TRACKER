"""Admin API for PM pairings (spec §3.8, ruling R3: admin only)."""
from datetime import date, timedelta

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from apps.permissions.services.role_service import assign_role
from apps.users.models import PmLineManagerAssignment
from apps.users.services.pm_assignments import assign_pm
from apps.users.tests_app.pm_clock import FrozenPmClockMixin

URL = '/api/users/pm-assignments/'
D1 = date(2026, 11, 1)


def _user(name, *roles, **kwargs):
    user = User.objects.create_user(name, password='x', **kwargs)
    for role in roles:
        assign_role(user, role)
    return user


class PmAssignmentApiTests(FrozenPmClockMixin, APITestCase):
    def setUp(self):
        self.staff = _user('pma_staff', is_staff=True)
        self.pm = _user('pma_pm', 'project_manager')
        self.pm2 = _user('pma_pm2', 'project_manager')
        self.lm = _user('pma_lm', 'albanian_tl')
        self.client.force_authenticate(self.staff)

    def _create(self, lm=None, pm=None, on='2026-11-01'):
        return self.client.post(URL, {
            'line_manager_id': (lm or self.lm).id,
            'project_manager_id': (pm or self.pm).id,
            'effective_from': on,
        }, format='json')

    def test_staff_creates_a_pairing(self):
        res = self._create()
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['line_manager']['id'], self.lm.id)
        self.assertEqual(res.data['project_manager']['full_name'], 'pma_pm')
        self.assertIsNone(res.data['effective_to'])
        self.assertEqual(res.data['assigned_by_name'], 'pma_staff')

    def test_service_refusals_are_400_with_the_text(self):
        res = self._create(pm=_user('pma_not_pm', 'albanian_tl'))
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('Project Manager role', res.data['error'])
        res = self.client.post(URL, {'line_manager_id': self.lm.id}, format='json')
        self.assertEqual(res.status_code, 400, res.data)

    def test_end_closes_a_pairing(self):
        row_id = self._create().data['id']
        res = self.client.post(f'{URL}{row_id}/end/', {'effective_to': '2026-11-20'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['effective_to'], '2026-11-20')
        self.assertEqual(res.data['ended_by_name'], 'pma_staff')
        res = self.client.post(f'{URL}{row_id}/end/', {'effective_to': '2026-11-21'}, format='json')
        self.assertEqual(res.status_code, 400, res.data)

    def test_open_filter_and_history(self):
        row = assign_pm(line_manager=self.lm, project_manager=self.pm, effective_from=D1, actor=self.staff)
        assign_pm(line_manager=self.lm, project_manager=self.pm2, effective_from=date(2026, 11, 10), actor=self.staff)
        open_rows = self.client.get(URL, {'open': 'true'}).data
        ended_rows = self.client.get(URL, {'open': 'false'}).data
        self.assertEqual([r['project_manager']['id'] for r in open_rows], [self.pm2.id])
        self.assertEqual([r['id'] for r in ended_rows], [row.id])
        by_lm = self.client.get(URL, {'line_manager': self.lm.id}).data
        self.assertEqual(len(by_lm), 2)

    def test_no_edit_or_delete(self):
        row_id = self._create().data['id']
        self.assertEqual(self.client.patch(f'{URL}{row_id}/', {}, format='json').status_code, 405)
        self.assertEqual(self.client.delete(f'{URL}{row_id}/').status_code, 405)
        self.assertTrue(PmLineManagerAssignment.objects.filter(pk=row_id).exists())

    def test_only_staff_reach_it(self):
        for user in (
            _user('pma_hr', 'hr'), self.pm, self.lm, _user('pma_emp'),
        ):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get(URL).status_code, 403, user.username)
            self.assertEqual(self._create().status_code, 403, user.username)

    def test_list_query_count_does_not_grow(self):
        for index in range(3):
            lm = _user(f'pma_lm_{index}', 'albanian_tl')
            assign_pm(line_manager=lm, project_manager=self.pm, effective_from=D1, actor=self.staff)
        with self.assertNumQueries(1):
            self.client.get(URL)


class PmAssignmentApiReviewFixTests(FrozenPmClockMixin, APITestCase):
    def setUp(self):
        self.staff = _user('pmf_staff', is_staff=True)
        self.pm = _user('pmf_pm', 'project_manager')
        self.lm = _user('pmf_lm', 'albanian_tl')
        self.client.force_authenticate(self.staff)

    def test_cancel_removes_a_pairing_that_has_not_run(self):
        from core.utils.timezone_local import business_today

        row = assign_pm(line_manager=self.lm, project_manager=self.pm,
                        effective_from=business_today() + timedelta(days=1), actor=self.staff)
        res = self.client.post(f'{URL}{row.id}/cancel/')
        self.assertEqual(res.status_code, 204, getattr(res, 'data', None))
        self.assertFalse(PmLineManagerAssignment.objects.filter(pk=row.pk).exists())

    def test_cancel_of_a_pairing_starting_today_is_400(self):
        # Owner ruling M1: a pairing is history from its first day.
        from core.utils.timezone_local import business_today

        row = assign_pm(line_manager=self.lm, project_manager=self.pm,
                        effective_from=business_today(), actor=self.staff)
        res = self.client.post(f'{URL}{row.id}/cancel/')
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('already started', res.data['error'])

    def test_a_start_in_a_closed_month_is_400(self):
        # Owner ruling M2: the clock is 20 November 2026, October is closed.
        res = self.client.post(URL, {
            'line_manager_id': self.lm.id, 'project_manager_id': self.pm.id, 'effective_from': '2026-10-30',
        }, format='json')
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('October 2026 is closed', res.data['error'])

    def test_cancel_of_a_pairing_that_ran_is_400(self):
        row = assign_pm(line_manager=self.lm, project_manager=self.pm, effective_from=D1, actor=self.staff)
        res = self.client.post(f'{URL}{row.id}/cancel/')
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('already started', res.data['error'])

    def test_a_concurrent_duplicate_is_a_400_not_a_500(self):
        from unittest import mock

        from django.db import IntegrityError

        with mock.patch('apps.users.viewsets_pm.assign_pm', side_effect=IntegrityError('dup')):
            res = self.client.post(URL, {
                'line_manager_id': self.lm.id, 'project_manager_id': self.pm.id,
                'effective_from': '2026-11-01',
            }, format='json')
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('changed meanwhile', res.data['error'])
