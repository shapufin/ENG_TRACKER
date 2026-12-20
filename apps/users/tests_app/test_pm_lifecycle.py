"""PM pairings across deactivation, delete and site restore (spec §3.9)."""
from datetime import date
from types import SimpleNamespace

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from apps.permissions.services.role_service import assign_role
from apps.users.models import PmLineManagerAssignment
from apps.users.services.pm_assignments import assign_pm
from apps.users.services.user_deactivation import deactivation_warnings
from apps.users.services.user_deletion import HOUSEKEEPING_MODELS
from apps.users.tests_app.pm_clock import FrozenPmClockMixin

D1 = date(2026, 11, 1)
LABEL = 'users.pmlinemanagerassignment'


def _user(name, *roles):
    user = User.objects.create_user(name, password='x')
    for role in roles:
        assign_role(user, role)
    return user


class PmLifecycleTests(FrozenPmClockMixin, APITestCase):
    def setUp(self):
        self.root = User.objects.create_superuser('pml_root', password='x')
        self.client.force_authenticate(self.root)
        self.pm = _user('pml_pm', 'project_manager')
        self.lm = _user('pml_lm', 'albanian_tl')
        self.row = assign_pm(
            line_manager=self.lm, project_manager=self.pm, effective_from=D1, actor=self.root
        )

    def test_deactivating_a_paired_pm_or_line_manager_warns(self):
        self.assertTrue(any('Project Manager pairing' in w for w in deactivation_warnings(self.pm)))
        self.assertTrue(any('Project Manager pairing' in w for w in deactivation_warnings(self.lm)))

    def test_a_paired_user_cannot_be_deleted(self):
        res = self.client.delete(f'/api/users/users/{self.pm.id}/')
        self.assertEqual(res.status_code, 409, getattr(res, 'data', None))
        self.assertTrue(User.objects.filter(pk=self.pm.pk).exists())
        self.assertTrue(PmLineManagerAssignment.objects.filter(pk=self.row.pk).exists())

    def test_pairings_are_never_housekeeping(self):
        self.assertNotIn('users.PmLineManagerAssignment', HOUSEKEEPING_MODELS)


class PmRestorePrivilegeTests(FrozenPmClockMixin, APITestCase):
    """A restore that adds, changes or removes a pairing needs the privilege confirmation."""

    def setUp(self):
        root = User.objects.create_superuser('pmr_root', password='x')
        self.pm = _user('pmrp_pm', 'project_manager')
        self.pm2 = _user('pmrp_pm2', 'project_manager')
        self.lm = _user('pmrp_lm', 'albanian_tl')
        self.row = assign_pm(
            line_manager=self.lm, project_manager=self.pm, effective_from=D1, actor=root
        )

    def _changes(self, objects, delete_missing=()):
        from plugins.site_backup.services.restore import privilege_changes

        by_model = {LABEL: [SimpleNamespace(object=o) for o in objects]}
        return [c for c in privilege_changes(by_model, {LABEL}, delete_missing) if c['model'] == LABEL]

    def test_a_new_pairing_in_the_file_is_reported(self):
        new = PmLineManagerAssignment(
            pk=999, project_manager=self.pm2, line_manager=self.lm, effective_from=D1
        )
        changes = self._changes([self.row, new])
        self.assertEqual([c['field'] for c in changes], ['pairing added'])

    def test_a_changed_pairing_is_reported(self):
        moved = PmLineManagerAssignment.objects.get(pk=self.row.pk)
        moved.project_manager = self.pm2
        changes = self._changes([moved])
        self.assertEqual([c['field'] for c in changes], ['project_manager_id'])

    def test_a_removed_pairing_is_reported(self):
        changes = self._changes([], delete_missing=(LABEL,))
        self.assertEqual([c['field'] for c in changes], ['pairing removed'])

    def test_an_unchanged_pairing_is_not_reported(self):
        self.assertEqual(self._changes([PmLineManagerAssignment.objects.get(pk=self.row.pk)]), [])
