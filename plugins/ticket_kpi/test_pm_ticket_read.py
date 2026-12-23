from datetime import date
from types import SimpleNamespace

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient, APIRequestFactory

from apps.permissions.services.role_service import assign_role
from apps.plugins.models import PluginPermission
from apps.users.services.pm_assignments import assign_pm
from core.utils.clock_testing import pin_clock
from plugins.ticket_kpi.models import KPIEvidence
from plugins.ticket_kpi.viewsets import _check_cross_user_access

User = get_user_model()


def _mk(username, *roles, **kwargs):
    user = User.objects.create_user(
        username=username, email=f'{username}@example.com', password='pw', **kwargs
    )
    for role in roles:
        assign_role(user, role)
    return user


class PmTicketKpiReadScopeTests(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.factory = APIRequestFactory()
        self.admin = _mk('pmtk_admin', is_staff=True)
        self.pm = _mk('pmtk_pm', 'project_manager')
        self.lm = _mk('pmtk_lm', 'albanian_tl')
        self.other_lm = _mk('pmtk_other_lm', 'albanian_tl')
        self.emp = _mk('pmtk_emp', 'employee')
        self.other_emp = _mk('pmtk_other_emp', 'employee')
        self.emp.profile.albanian_tl = self.lm
        self.emp.profile.save(update_fields=['albanian_tl'])
        self.other_emp.profile.albanian_tl = self.other_lm
        self.other_emp.profile.save(update_fields=['albanian_tl'])
        assign_pm(project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 1), actor=self.admin)
        PluginPermission.objects.update_or_create(plugin_name='ticket_kpi', action='view', defaults={'is_public': True})

    def test_pm_can_read_paired_lm_and_member_only(self):
        req = self.factory.get('/api/plugins/ticket_kpi/dashboard/monthly-summary/')
        req.user = self.pm
        target, err = _check_cross_user_access(req, self.emp.id, allow_pm_dashboard=True)
        self.assertIsNone(err)
        self.assertEqual(target.id, self.emp.id)

        target_lm, err_lm = _check_cross_user_access(req, self.lm.id, allow_pm_dashboard=True)
        self.assertIsNone(err_lm)
        self.assertEqual(target_lm.id, self.lm.id)

        target_other, err_other = _check_cross_user_access(req, self.other_emp.id, allow_pm_dashboard=True)
        self.assertIsNone(target_other)
        self.assertEqual(err_other.status_code, 403)

    def test_pm_cannot_write_cross_user_ticket_kpi(self):
        req = self.factory.post('/api/plugins/ticket_kpi/upload/import-batch/')
        req.user = self.pm
        target, err = _check_cross_user_access(req, self.emp.id)
        self.assertIsNone(target)
        self.assertEqual(err.status_code, 403)

    def test_existing_export_authorization_accepts_request_without_method(self):
        target, error = _check_cross_user_access(SimpleNamespace(user=self.lm), self.emp.id)
        self.assertIsNone(error)
        self.assertEqual(target.id, self.emp.id)

    def test_pm_cannot_export_employee_year_pack(self):
        client = APIClient()
        client.force_authenticate(self.pm)
        response = client.get(f'/api/plugins/ticket_kpi/reports/year-pack/?year=2026&file=xlsx&user_id={self.emp.id}')
        self.assertEqual(response.status_code, 403)

    def test_dashboard_scopes_paired_and_unpaired_users(self):
        client = APIClient()
        client.force_authenticate(self.pm)
        url = '/api/plugins/ticket_kpi/dashboard/monthly_summary/'
        self.assertEqual(client.get(url, {'month': '2026-12-01', 'user_id': self.emp.id}).status_code, 200)
        self.assertEqual(client.get(url, {'month': '2026-12-01', 'user_id': self.other_emp.id}).status_code, 403)

    def test_pm_with_line_manager_role_keeps_direct_report_export_access(self):
        assign_role(self.pm, 'albanian_tl')
        self.other_emp.profile.albanian_tl = self.pm
        self.other_emp.profile.save(update_fields=['albanian_tl'])
        client = APIClient()
        client.force_authenticate(self.pm)
        response = client.get('/api/plugins/ticket_kpi/reports/year-pack/', {
            'year': 2026, 'file': 'xlsx', 'user_id': self.other_emp.id,
        })
        self.assertEqual(response.status_code, 200)

    def test_pm_dashboard_excludes_a_paired_line_manager_with_manager_role(self):
        assign_role(self.lm, 'italian_tl')
        client = APIClient()
        client.force_authenticate(self.pm)
        response = client.get('/api/plugins/ticket_kpi/dashboard/monthly_summary/', {
            'month': '2026-12-01', 'user_id': self.lm.id,
        })
        self.assertEqual(response.status_code, 403)

    def test_a_members_documents_never_return_the_viewers_own(self):
        KPIEvidence.objects.create(user=self.pm, month=date(2026, 12, 1))
        client = APIClient()
        client.force_authenticate(self.pm)
        url = '/api/plugins/ticket_kpi/evidence/'
        rows = lambda response: response.data['results'] if 'results' in response.data else response.data  # noqa: E731
        self.assertEqual(len(rows(client.get(url, {'user_id': self.emp.id}))), 0)
        self.assertEqual(len(rows(client.get(url, {'user_id': self.pm.id}))), 1)
        self.assertEqual(len(rows(client.get(url))), 1)
