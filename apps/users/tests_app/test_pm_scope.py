"""PM scope helpers (spec §3.4) and the no-widening guard (Review Focus 1)."""
from datetime import date

from django.contrib.auth.models import User
from django.test import TestCase

from apps.permissions.models import UserRole
from apps.permissions.services.role_service import assign_role
from apps.users.services.leader_ownership import leader_user_ids
from apps.users.services.pm_assignments import assign_pm, end_pm_assignment
from apps.users.services.pm_scope import current_pm_id, pm_line_manager_ids, pm_user_ids
from apps.users.tests_app.pm_clock import FrozenPmClockMixin

D1 = date(2026, 11, 1)
D2 = date(2026, 11, 15)


def _user(name, *roles):
    user = User.objects.create_user(name, password='x')
    for role in roles:
        assign_role(user, role)
    return user


class PmScopeTests(FrozenPmClockMixin, TestCase):
    def setUp(self):
        self.admin = User.objects.create_user('psc_admin', password='x', is_staff=True)
        self.pm = _user('psc_pm', 'project_manager')
        self.lm = _user('psc_lm', 'albanian_tl')
        self.lm2 = _user('psc_lm2', 'albanian_tl')
        self.row = assign_pm(
            line_manager=self.lm, project_manager=self.pm, effective_from=D1, actor=self.admin
        )
        assign_pm(line_manager=self.lm2, project_manager=self.pm, effective_from=D1, actor=self.admin)

    def test_lists_the_pms_line_managers_on_a_day(self):
        self.assertEqual(pm_line_manager_ids(self.pm, on=D2), {self.lm.id, self.lm2.id})
        self.assertEqual(pm_line_manager_ids(self.pm, on=date(2026, 10, 31)), set())

    def test_a_past_day_uses_that_days_pairs(self):
        end_pm_assignment(self.row, effective_to=date(2026, 11, 10), actor=self.admin)
        self.assertEqual(pm_line_manager_ids(self.pm, on=date(2026, 11, 10)), {self.lm.id, self.lm2.id})
        self.assertEqual(pm_line_manager_ids(self.pm, on=D2), {self.lm2.id})

    def test_inactive_people_drop_out(self):
        self.lm.is_active = False
        self.lm.save(update_fields=['is_active'])
        self.assertEqual(pm_line_manager_ids(self.pm, on=D2), {self.lm2.id})
        self.pm.is_active = False
        self.pm.save(update_fields=['is_active'])
        self.assertEqual(pm_line_manager_ids(self.pm, on=D2), set())
        self.assertIsNone(current_pm_id(self.lm2, on=D2))

    def test_a_line_manager_who_lost_the_role_drops_out(self):
        # revoke_role refuses while the pairing is open; simulate drift directly.
        UserRole.objects.filter(user=self.lm, role__code='albanian_tl').update(is_active=False)
        self.assertEqual(pm_line_manager_ids(self.pm, on=D2), {self.lm2.id})

    def test_current_pm_of_a_line_manager(self):
        self.assertEqual(current_pm_id(self.lm, on=D2), self.pm.id)
        self.assertIsNone(current_pm_id(self.lm, on=date(2026, 10, 1)))

    def test_pm_user_ids_lists_active_holders_and_filters(self):
        other = User.objects.create_user('psc_other', password='x')
        self.assertIn(self.pm.id, pm_user_ids())
        self.assertNotIn(self.lm.id, pm_user_ids())
        self.assertEqual(pm_user_ids(among=[self.pm.id, other.id]), {self.pm.id})


class PmScopeGuardTests(FrozenPmClockMixin, TestCase):
    """A pairing grants the PM nothing through the leader machinery."""

    def test_pairing_changes_no_leader_scope(self):
        admin = User.objects.create_user('psg_admin', password='x', is_staff=True)
        pm = _user('psg_pm', 'project_manager')
        lm = _user('psg_lm', 'albanian_tl')
        member = User.objects.create_user('psg_member', password='x')
        member.profile.albanian_tl = lm
        member.profile.save(update_fields=['albanian_tl'])

        before = (
            pm.profile.get_team_member_ids(),
            lm.profile.get_team_member_ids(),
            leader_user_ids(),
        )
        assign_pm(line_manager=lm, project_manager=pm, effective_from=D1, actor=admin)
        pm = User.objects.get(pk=pm.pk)
        lm = User.objects.get(pk=lm.pk)
        after = (
            pm.profile.get_team_member_ids(),
            lm.profile.get_team_member_ids(),
            leader_user_ids(),
        )
        self.assertEqual(before, after)
        self.assertEqual(pm.profile.get_team_member_ids(), set())
        self.assertNotIn(pm.id, leader_user_ids())
        self.assertFalse(pm.profile.is_team_leader)
