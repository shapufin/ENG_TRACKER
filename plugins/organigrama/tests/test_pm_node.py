"""Org chart shows each Line Manager's Project Manager (spec 2026-11-23 §3.5)."""
from datetime import date, timedelta

from django.contrib.auth.models import User
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role
from apps.users.services.pm_assignments import assign_pm, end_pm_assignment
from core.utils.timezone_local import business_today
from plugins.organigrama.services.tree_builder import build_full_tree, build_scoped_tree, role_badge
from apps.users.tests_app.pm_clock import FrozenPmClockMixin

D1 = date(2026, 11, 1)


def _user(name, *roles, first='', last=''):
    user = User.objects.create_user(name, password='x', first_name=first, last_name=last)
    for role in roles:
        assign_role(user, role)
    return user


def _lm_nodes(tree):
    found = {}

    def walk(nodes):
        for node in nodes:
            if node.get('role_badge') == 'albanian_tl':
                found[node['id']] = node
            walk(node.get('children', []))

    walk(tree['roots'])
    return found


class OrgChartPmTests(FrozenPmClockMixin, TestCase):
    def setUp(self):
        self.admin = User.objects.create_user('ocp_admin', password='x', is_staff=True)
        self.manager = _user('ocp_mgr', 'italian_tl')
        self.pm = _user('ocp_pm', 'project_manager', first='Paula', last='Project')
        self.lms = []
        for index in range(3):
            lm = _user(f'ocp_lm{index}', 'albanian_tl')
            lm.profile.italian_tl = self.manager
            lm.profile.save(update_fields=['italian_tl'])
            self.lms.append(lm)

    def _pair(self, lm):
        return assign_pm(line_manager=lm, project_manager=self.pm, effective_from=D1, actor=self.admin)

    def test_a_paired_line_manager_names_its_project_manager(self):
        self._pair(self.lms[0])
        nodes = _lm_nodes(build_full_tree())
        self.assertEqual(nodes[self.lms[0].id]['project_manager'], {'id': self.pm.id, 'full_name': 'Paula Project'})
        self.assertIsNone(nodes[self.lms[1].id]['project_manager'])

    def test_an_ended_pairing_is_not_shown(self):
        row = self._pair(self.lms[0])
        end_pm_assignment(row, effective_to=business_today() - timedelta(days=1), actor=self.admin)
        self.assertIsNone(_lm_nodes(build_full_tree())[self.lms[0].id]['project_manager'])

    def test_the_tree_keeps_its_shape(self):
        self._pair(self.lms[0])
        tree = build_full_tree()
        self.assertEqual([root['id'] for root in tree['roots']], [self.manager.id])
        self.assertEqual(len(_lm_nodes(tree)), 3)

    def test_query_count_does_not_grow_with_pairings(self):
        self._pair(self.lms[0])
        with CaptureQueriesContext(connection) as one:
            build_full_tree()
        self._pair(self.lms[1])
        self._pair(self.lms[2])
        with CaptureQueriesContext(connection) as three:
            build_full_tree()
        self.assertEqual(len(one), len(three))

    def test_a_project_manager_has_its_own_badge(self):
        self.pm.profile.refresh_from_db()
        self.assertEqual(role_badge(self.pm.profile), 'project_manager')


class OrgChartPmScopeTests(FrozenPmClockMixin, TestCase):
    """A PM's chart is their paired teams (ruling 2026-12-29); everyone sees a Line Manager's PM."""

    def setUp(self):
        self.admin = User.objects.create_user('ocs_admin', password='x', is_staff=True)
        self.manager = _user('ocs_mgr', 'italian_tl')
        self.pm = _user('ocs_pm', 'project_manager', first='Paula', last='Project')
        self.lm, self.other_lm = _user('ocs_lm', 'albanian_tl'), _user('ocs_other_lm', 'albanian_tl')
        self.member, self.stranger = _user('ocs_member'), _user('ocs_stranger')
        for person, leader in ((self.lm, None), (self.other_lm, None),
                               (self.member, self.lm), (self.stranger, self.other_lm)):
            person.profile.italian_tl, person.profile.albanian_tl = self.manager, leader
            person.profile.save(update_fields=['italian_tl', 'albanian_tl'])
        assign_pm(line_manager=self.lm, project_manager=self.pm, effective_from=D1, actor=self.admin)

    @staticmethod
    def _people(nodes):
        found = {}
        for node in nodes:
            if node['type'] == 'person':
                found[node['id']] = node
            found.update(OrgChartPmScopeTests._people(node['children']))
        return found

    def _tree(self, user):
        return build_scoped_tree(User.objects.get(pk=user.pk))

    def test_a_project_manager_sees_their_paired_teams_and_the_manager_above(self):
        tree = self._tree(self.pm)
        people = self._people(tree['roots'])
        self.assertEqual(set(people), {self.manager.id, self.lm.id, self.member.id})
        self.assertEqual(tree['scope'], 'subtree')

    def test_an_unpaired_project_manager_sees_only_their_own_chain(self):
        other = _user('ocs_pm2', 'project_manager')
        self.assertEqual(set(self._people(self._tree(other)['roots'])), {other.id})

    def test_the_lazy_children_stop_at_the_paired_teams(self):
        api = APIClient()
        api.force_authenticate(User.objects.get(pk=self.pm.pk))
        response = api.get('/api/plugins/organigrama/subtree/', {'node_id': self.manager.id})
        self.assertEqual(response.status_code, 200, response.data)
        ids = {row['id'] for row in response.data['results'] if row['type'] == 'person'}
        self.assertEqual(ids, {self.lm.id})

    def test_every_chart_names_the_project_manager_on_the_line_manager(self):
        for reader in (self.manager, self.lm, self.member, self.pm):
            with self.subTest(reader=reader.username):
                node = self._people(self._tree(reader)['roots'])[self.lm.id]
                self.assertEqual(node['project_manager'], {'id': self.pm.id, 'full_name': 'Paula Project'})

    def test_the_lazy_children_of_a_manager_name_the_project_manager(self):
        api = APIClient()
        api.force_authenticate(User.objects.get(pk=self.manager.pk))
        response = api.get('/api/plugins/organigrama/subtree/', {'node_id': self.manager.id})
        nodes = {row['id']: row for row in response.data['results']}
        self.assertEqual(nodes[self.lm.id]['project_manager']['id'], self.pm.id)
