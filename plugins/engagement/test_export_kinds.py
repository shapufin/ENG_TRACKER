from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role
from apps.reports.models import ExportRenderTicket

from .test_engagement import EngagementAPITests
from .test_engagement import _make_user


@override_settings(PDF_RENDER_ORIGIN='http://print.internal:8080')
class EngagementExportKindTests(TestCase):
    setUp = EngagementAPITests.setUp
    _call = EngagementAPITests._call

    def test_visual_uses_the_scoped_dashboard_payload(self):
        for user, names in (
            (self.leader, {'Team B'}), (self.other_leader, {'Team C'}),
            (self.staff, {'Team B', 'Team C'}),
        ):
            with self.subTest(user=user):
                month = self.month.isoformat()
                expected = self._call('dashboard', user, month=month).data
                ticket_payload = self._render(user, 'engagement.visual', {'month': month})
                self.assertEqual(ticket_payload['summary']['engagement_score'],
                                 expected['summary']['engagement_score'])
                self.assertEqual({row['team_name'] for row in ticket_payload['team_breakdown']}, names)
                self.assertEqual(len(ticket_payload['trend']), len(expected['trend']))

    def test_legacy_report_keeps_attachment_and_uses_ticket_payload(self):
        month = self.month.isoformat()
        with patch('apps.reports.export_views.render_url_to_pdf', side_effect=self._capture):
            response = self._call('export', self.leader, month=month, file_format='pdf')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Disposition'],
                         f'attachment; filename="engagement_month_{self.leader.username}_{month[:7]}.pdf"')
        self.assertEqual(self.payload['summary']['team_size'], 1)
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_employee_hbpr_and_hr_cannot_mint_engagement_reports(self):
        hbpr = _make_user('hbpr_export')
        assign_role(hbpr, 'hbpr')
        hr = _make_user('hr_export')
        assign_role(hr, 'hr')
        for user in (self.employee, hbpr, hr):
            client = APIClient()
            client.force_authenticate(user)
            for kind in ('engagement.report', 'engagement.visual'):
                self.assertEqual(client.post('/api/exports/pdf/', {
                    'kind': kind, 'params': {'month': self.month.isoformat()},
                }, format='json').status_code, 403)
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_hbpr_with_line_manager_role_keeps_only_their_own_engagement(self):
        assign_role(self.other_leader, 'hbpr')
        payload = self._render(self.other_leader, 'engagement.report', {'month': self.month.isoformat()})
        self.assertEqual({row['team_name'] for row in payload['team_breakdown']}, {'Team C'})

    def _capture(self, url, **kwargs):
        ticket = ExportRenderTicket.objects.get()
        self.assertFalse(ticket.system)
        token = parse_qs(urlsplit(url).query)['token'][0]
        response = APIClient().get('/api/exports/data/', {'token': token})
        self.assertEqual(response.status_code, 200)
        self.payload = response.json()
        return b'PDF'

    def _render(self, user, kind, params):
        client = APIClient()
        client.force_authenticate(user)
        with patch('apps.reports.export_views.render_url_to_pdf', side_effect=self._capture):
            response = client.post('/api/exports/pdf/', {'kind': kind, 'params': params}, format='json')
        self.assertEqual(response.status_code, 200)
        return self.payload
