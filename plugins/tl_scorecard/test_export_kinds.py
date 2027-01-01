from io import BytesIO
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.test import override_settings
from openpyxl import load_workbook
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role
from apps.reports.models import ExportRenderTicket
from core.utils.timezone_local import business_today

from .test_tl_scorecard_hbpr import HbprScorecardBase
from .testing import make_user


@override_settings(PDF_RENDER_ORIGIN='http://print.internal:8080')
class ScorecardExportKindTests(HbprScorecardBase):
    def _post(self, user, kind, **params):
        client = APIClient()
        client.force_authenticate(user)
        with patch('apps.reports.export_views.render_url_to_pdf', side_effect=self._capture):
            return client.post('/api/exports/pdf/', {'kind': kind, 'params': params}, format='json')

    def _capture(self, url, **kwargs):
        token = parse_qs(urlsplit(url).query)['token'][0]
        response = APIClient().get('/api/exports/data/', {'token': token})
        self.assertEqual(response.status_code, 200)
        self.payload = response.json()
        return b'PDF'

    def test_report_scope_and_hbpr_masking(self):
        self.assertEqual(self._post(self.member, 'tl_scorecard.report').status_code, 403)
        self.assertEqual(self._post(self.tl, 'tl_scorecard.report', leader_id=self.other_tl.pk).status_code, 403)
        self.assertEqual(self._post(self.hbpr, 'tl_scorecard.report', leader_id=self.other_tl.pk).status_code, 403)
        response = self._post(self.hbpr, 'tl_scorecard.report', leader_id=self.tl.pk)
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('leave', self.payload['scorecard'])
        self.assertNotIn('overtime', self.payload['trend'][-1])
        self.assertIsNone(self.payload['scorecard']['meetings']['one_on_one_compliance_pct'])
        self.assertNotIn('onboarding', self.payload['governance'])
        self.assertEqual(self._post(self.staff, 'tl_scorecard.report', leader_id=self.other_tl.pk).status_code, 200)
        self.assertIn('leave', self.payload['scorecard'])
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_evidence_matches_the_read_endpoint_for_assignment_owners(self):
        params = {'assignment': self.assignment.pk, 'year': business_today().year}
        for user in (self.tl, self.hbpr, self.staff, self.other_tl, self.member):
            with self.subTest(user=user):
                client = APIClient()
                client.force_authenticate(user)
                expected = client.get('/api/plugins/tl_scorecard/hbpr-evidence/year-end-pack/', params)
                actual = self._post(user, 'tl_scorecard.evidence', **params)
                self.assertEqual(actual.status_code, expected.status_code)
                if user in (self.tl, self.hbpr, self.staff):
                    self.assertEqual(actual.status_code, 200)
                    self.assertEqual(self.payload['pack'], expected.json())
                else:
                    self.assertEqual(actual.status_code, 403)

    def test_visual_trend_matches_scoped_json(self):
        client = APIClient()
        client.force_authenticate(self.tl)
        expected = client.get('/api/plugins/tl_scorecard/trend/')
        self.assertEqual(expected.status_code, 200)
        self.assertEqual(self._post(self.tl, 'tl_scorecard.visual').status_code, 200)
        self.assertEqual(self.payload['trend'], expected.json())

    def test_hr_only_has_no_scorecard_access_and_hbpr_hr_is_still_assignment_scoped(self):
        hr = make_user('hr_export')
        assign_role(hr, 'hr')
        self.assertEqual(self._post(hr, 'tl_scorecard.report', leader_id=self.tl.pk).status_code, 403)
        self.assertEqual(self._post(hr, 'tl_scorecard.evidence',
                                    assignment=self.assignment.pk, year=business_today().year).status_code, 403)
        assign_role(self.hbpr, 'hr')
        self.assertEqual(self._post(self.hbpr, 'tl_scorecard.report',
                                    leader_id=self.other_tl.pk).status_code, 403)
        self.assertEqual(self._post(self.hbpr, 'tl_scorecard.report', leader_id=self.tl.pk).status_code, 200)
        self.assertIsNone(self.payload['scorecard']['meetings']['one_on_one_compliance_pct'])
        self.assertNotIn('onboarding', self.payload['governance'])

    def test_manager_pdf_uses_the_same_kpi_totals_and_targets_as_excel(self):
        manager = make_user('manager_export')
        assign_role(manager, 'italian_tl')
        self.assertEqual(self._post(manager, 'tl_scorecard.report', leader_id=self.tl.pk).status_code, 403)
        self.assertEqual(self._post(manager, 'tl_scorecard.report', scope='year', month='2026-12-01').status_code, 200)
        client = APIClient()
        client.force_authenticate(manager)
        response = client.get('/api/plugins/tl_scorecard/export/', {'scope': 'year', 'month': '2026-12-01'})
        self.assertEqual(response.status_code, 200)
        workbook = load_workbook(BytesIO(response.content), read_only=True)
        try:
            pdf_row = next(row for row in self.payload['kpis'] if row['area'] == 'Reviews')
            excel_row = next(row for row in workbook['Summary'].values if row[1] == pdf_row['metric'])
            self.assertEqual((pdf_row['value'], pdf_row['target'], pdf_row['status']), excel_row[2:5])
        finally:
            workbook.close()
