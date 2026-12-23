"""Org chart shows each Line Manager's Project Manager (spec 2026-11-23 §3.5)."""
from datetime import date, timedelta

from django.contrib.auth.models import User
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from apps.permissions.services.role_service import assign_role
from apps.users.services.pm_assignments import assign_pm, end_pm_assignment
from core.utils.timezone_local import business_today
from plugins.organigrama.services.tree_builder import build_full_tree, role_badge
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
