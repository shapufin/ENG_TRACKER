"""Where a Project Manager is listed (spec §3.7, ruling R2)."""
from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient, APIRequestFactory, force_authenticate

from apps.permissions.services.role_service import assign_role


def _user(name, *roles, **kwargs):
    user = User.objects.create_user(name, password='x', **kwargs)
    for role in roles:
        assign_role(user, role)
    return user


class PmRosterTests(TestCase):
    def setUp(self):
        self.staff = _user('pmr2_staff', is_staff=True)
        self.api = APIClient()
        self.api.force_authenticate(self.staff)
        self.pm = _user('pmr2_pm', 'project_manager')
        self.emp = _user('pmr2_emp')

    def _listed(self, role):
        res = self.api.get('/api/users/profiles/', {'role': role, 'page_size': 1000})
        self.assertEqual(res.status_code, 200, res.data)
        return {row['user']['id'] for row in res.data['results']}

    def test_pm_is_not_a_plain_or_assignable_employee(self):
        self.assertNotIn(self.pm.id, self._listed('employee'))
        self.assertNotIn(self.pm.id, self._listed('assignable_employee'))
        self.assertIn(self.emp.id, self._listed('employee'))

    def test_pm_has_its_own_admin_tab(self):
        self.assertEqual(self._listed('project_manager'), {self.pm.id})

    def test_pm_is_never_scored_by_their_manager(self):
        from plugins.tl_scorecard.scope import scoreable_member_ids

        manager = _user('pmr2_mgr', 'italian_tl')
        for user in (self.pm, self.emp):
            user.profile.italian_tl = manager
            user.profile.save(update_fields=['italian_tl'])
        manager = User.objects.get(pk=manager.pk)
        self.assertEqual(scoreable_member_ids(manager), {self.emp.id})


class PmPayrollAndScorecardTests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.root = User.objects.create_superuser('pmr3_root', password='x')
        self.pm = _user('pmr3_pm', 'project_manager')

    def test_pm_is_a_payroll_subject(self):
        from plugins.payroll.viewsets import WageAssignmentViewSet

        request = self.factory.get('/api/plugins/payroll/wages/eligible_users/')
        force_authenticate(request, user=self.root)
        response = WageAssignmentViewSet.as_view({'get': 'eligible_users'})(request)
        self.assertEqual(response.status_code, 200)
        self.assertIn('pmr3_pm', [u['username'] for u in response.data])

    def test_pm_only_user_has_no_scorecard(self):
        from plugins.tl_scorecard.viewsets import TLScorecardViewSet

        call_command('seed_plugin_permissions')
        request = self.factory.get('/api/plugins/tl_scorecard/scorecard/')
        force_authenticate(request, user=User.objects.get(pk=self.pm.pk))
        response = TLScorecardViewSet.as_view({'get': 'scorecard'})(request)
        self.assertEqual(response.status_code, 403)
