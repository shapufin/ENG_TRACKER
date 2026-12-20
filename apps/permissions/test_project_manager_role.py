"""The Project Manager role (2026-11-23, spec §3.3): seeded, managed, not a leader."""
from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from apps.permissions.models import Role
from apps.permissions.services.role_service import assign_role, has_role


class ProjectManagerRoleTests(APITestCase):
    def setUp(self):
        self.root = User.objects.create_superuser('pmr_root', password='x')
        self.client.force_authenticate(self.root)
        self.user = User.objects.create_user('pmr_user', password='x')

    def test_role_is_seeded_with_its_display_name(self):
        role = Role.objects.get(code='project_manager')
        self.assertEqual(role.name, 'Project Manager')

    def test_role_is_managed_and_cannot_be_deleted(self):
        role = Role.objects.get(code='project_manager')
        res = self.client.delete(f'/api/permissions/roles/{role.id}/')
        self.assertEqual(res.status_code, 409, getattr(res, 'data', None))
        self.assertTrue(Role.objects.filter(code='project_manager').exists())

    def test_admin_grants_and_revokes_through_the_roles_list(self):
        url = f'/api/users/users/{self.user.id}/update_user/'
        res = self.client.patch(url, {'roles': ['project_manager']}, format='json')
        self.assertIn(res.status_code, (200, 202), res.data)
        self.assertTrue(has_role(User.objects.get(pk=self.user.pk), 'project_manager'))

        res = self.client.patch(url, {'roles': []}, format='json')
        self.assertIn(res.status_code, (200, 202), res.data)
        self.assertFalse(has_role(User.objects.get(pk=self.user.pk), 'project_manager'))

    def test_a_project_manager_is_not_a_team_leader(self):
        assign_role(self.user, 'project_manager')
        self.user.profile.refresh_from_db()
        self.assertFalse(self.user.profile.is_team_leader)
        self.assertEqual(self.user.profile.get_team_member_ids(), set())


class ProjectManagerRoleMigrationReverseTests(APITestCase):
    """Whole-change review I2: the 0009 reverse never cascades grant history away."""

    def _reverse(self):
        import importlib

        from django.apps import apps as django_apps

        migration = importlib.import_module('apps.permissions.migrations.0009_seed_project_manager_role')
        migration.remove_project_manager_role(django_apps, None)

    def test_reverse_refuses_while_any_grant_row_exists(self):
        user = User.objects.create_user('pmrev_user', password='x')
        assign_role(user, 'project_manager')
        with self.assertRaisesMessage(RuntimeError, 'project_manager'):
            self._reverse()
        self.assertTrue(Role.objects.filter(code='project_manager').exists())

    def test_reverse_removes_the_role_when_nobody_ever_held_it(self):
        self._reverse()
        self.assertFalse(Role.objects.filter(code='project_manager').exists())
