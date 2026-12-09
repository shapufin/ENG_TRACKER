"""Payroll print kinds: who may mint, what the payload carries, and the system path."""
import io
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth import get_user_model
from django.test import TestCase
from pypdf import PdfReader, PdfWriter
from rest_framework.test import APIClient

from apps.permissions.models import Role
from apps.permissions.services.role_service import assign_role
from apps.plugins.models import PluginPermission
from apps.reports.models import ExportRenderTicket
from core.utils.export_token import mint_system_ticket
from plugins.payroll.services.export_service import generate_payroll_pdf, generate_payslip_pdf
from plugins.payroll.tests.pdf_capture import capture_pdf_renders
from plugins.payroll.tests import test_manage_grant_team_scope as scope_tests

User = get_user_model()
RUNS = '/api/plugins/payroll/runs/'


def _blank_pdf(pages=1):
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=595, height=842)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


class _PayrollFixture(TestCase):
    """Two teams, a finalized and a draft run, the grants of the manage-grant scope tests."""

    setUpTestData = classmethod(scope_tests.ManageGrantTeamScopeTests.setUpTestData.__func__)

    def _mint(self, user, kind, params):
        client = APIClient()
        client.force_authenticate(user)
        return client.post('/api/exports/pdf/', {'kind': kind, 'params': params}, format='json')

    def _render(self, user, kind, params):
        with capture_pdf_renders() as renders:
            response = self._mint(user, kind, params)
        return response, renders

    def run_params(self, **extra):
        return {'run_id': self.finalized.pk, **extra}

    def payslip_params(self, line_id):
        return {'run_id': self.finalized.pk, 'line_id': line_id}


class PayrollExportKindTests(_PayrollFixture):
    def test_a_scoped_manage_user_is_refused_the_whole_run(self):
        response, renders = self._render(self.tl, 'payroll.run', self.run_params())
        self.assertEqual(response.status_code, 403)
        self.assertEqual(renders.payloads, [])
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_a_scoped_manage_user_gets_their_own_team_payslip_only(self):
        response, renders = self._render(self.tl, 'payroll.payslip', self.payslip_params(self.finalized_own_line_id))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Disposition'], 'attachment; filename="payslip_ms_subordinate_2026-04.pdf"')
        self.assertEqual(renders.payloads[0]['payslip']['employee']['username'], 'ms_subordinate')

    def test_another_teams_payslip_is_not_found_for_a_scoped_user(self):
        response, renders = self._render(self.tl, 'payroll.payslip', self.payslip_params(self.finalized_other_line_id))
        self.assertEqual(response.status_code, 404)
        self.assertEqual(renders.payloads, [])

    def test_a_run_without_a_line_in_scope_is_not_found(self):
        for user in (self.manager, self.other_tl):
            response, _ = self._render(user, 'payroll.payslip', self.payslip_params(self.finalized_own_line_id))
            self.assertEqual(response.status_code, 404, user.username)

    def test_a_draft_run_conflicts_at_mint_for_the_run_and_the_payslip(self):
        line_id = self.draft.lines.first().pk
        for kind, params in (
            ('payroll.run', {'run_id': self.draft.pk}),
            ('payroll.payslip', {'run_id': self.draft.pk, 'line_id': line_id}),
        ):
            with self.subTest(kind=kind):
                response, renders = self._render(self.admin, kind, params)
                self.assertEqual(response.status_code, 409)
                self.assertEqual(renders.payloads, [])
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_hr_and_staff_get_the_whole_company_run(self):
        for user in (self.hr, self.admin):
            with self.subTest(user=user.username):
                response, renders = self._render(user, 'payroll.run', self.run_params())
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response['Content-Disposition'], 'attachment; filename="payroll_2026-04.pdf"')
                data = renders.payloads[0]
                self.assertEqual(data['cover']['kpis']['headcount'], 2)
                self.assertEqual(len(data['payslips']), 2)
                self.assertEqual(data['viewer'], user.get_full_name() or user.username)
                self.assertIsNone(data['generated_by'])

    def test_hr_can_print_another_teams_payslip(self):
        response, renders = self._render(self.hr, 'payroll.payslip', self.payslip_params(self.finalized_other_line_id))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(renders.payloads[0]['payslip']['line_id'], self.finalized_other_line_id)

    def test_hbpr_is_refused_even_with_the_export_grant(self):
        hbpr_role, _ = Role.objects.get_or_create(code='hbpr', defaults={'name': 'HBPR'})
        PluginPermission.objects.get(plugin_name='payroll', action='export').allowed_roles.add(hbpr_role)
        hbpr = User.objects.create_user(username='ms_hbpr', password='pass')
        assign_role(hbpr, 'hbpr')
        for kind, params in (
            ('payroll.run', self.run_params()),
            ('payroll.payslip', self.payslip_params(self.finalized_own_line_id)),
        ):
            with self.subTest(kind=kind):
                response, renders = self._render(hbpr, kind, params)
                self.assertEqual(response.status_code, 403)
                self.assertEqual(renders.payloads, [])

    def test_a_user_without_the_export_grant_is_refused(self):
        for user in (self.employee, self.nogrant):
            response, _ = self._render(user, 'payroll.run', self.run_params())
            self.assertEqual(response.status_code, 403, user.username)

    def test_a_large_run_is_never_printed_as_a_silent_first_part(self):
        with (
            patch('plugins.payroll.export_kinds.RUN_PDF_CHUNK_SIZE', 1),
            patch('plugins.payroll.services.export_service.RUN_PDF_CHUNK_SIZE', 1),
        ):
            response, renders = self._render(self.admin, 'payroll.run', self.run_params())
            self.assertEqual(response.status_code, 400)
            self.assertEqual(renders.payloads, [])
            response, _ = self._render(self.admin, 'payroll.run', self.run_params(chunk=1))
            self.assertEqual(response.status_code, 200)

    def test_a_chunk_past_the_end_is_a_validation_error(self):
        response, _ = self._render(self.admin, 'payroll.run', self.run_params(chunk=1))
        self.assertEqual(response.status_code, 400)

    def test_scope_lost_between_mint_and_fetch_is_refused_at_fetch(self):
        client = APIClient()
        client.force_authenticate(self.tl)

        def lose_scope(url, **kwargs):
            self.subordinate.profile.italian_tl = None
            self.subordinate.profile.save(update_fields=['italian_tl'])
            token = parse_qs(urlsplit(url).query)['token'][0]
            self.assertEqual(APIClient().get('/api/exports/data/', {'token': token}).status_code, 404)
            return _blank_pdf()

        with patch('apps.reports.export_views.render_url_to_pdf', side_effect=lose_scope):
            response = client.post('/api/exports/pdf/', {
                'kind': 'payroll.payslip', 'params': self.payslip_params(self.finalized_own_line_id),
            }, format='json')
        self.assertEqual(response.status_code, 200)


class PayrollSystemTicketTests(_PayrollFixture):
    """The year-close path: a system ticket, no user, finalized runs only."""

    def _fetch(self, kind, params):
        _, token = mint_system_ticket(kind, params)
        return APIClient().get('/api/exports/data/', {'token': token})

    def test_a_system_ticket_prints_a_finalized_run_and_payslip(self):
        run = self._fetch('payroll.run', {'run_id': self.finalized.pk, 'chunk': 0})
        self.assertEqual(run.status_code, 200)
        self.assertEqual(run.json()['generated_by'], 'year close')
        self.assertIsNone(run.json()['viewer'])
        slip = self._fetch('payroll.payslip', {'run_id': self.finalized.pk, 'line_id': self.finalized_other_line_id})
        self.assertEqual(slip.status_code, 200)

    def test_a_system_ticket_for_a_draft_run_is_refused(self):
        line_id = self.draft.lines.first().pk
        self.assertEqual(self._fetch('payroll.run', {'run_id': self.draft.pk, 'chunk': 0}).status_code, 409)
        self.assertEqual(
            self._fetch('payroll.payslip', {'run_id': self.draft.pk, 'line_id': line_id}).status_code, 409,
        )

    def test_the_batch_functions_render_through_system_tickets_and_clean_up(self):
        line = self.finalized.lines.get(pk=self.finalized_own_line_id)
        with capture_pdf_renders(_blank_pdf()) as renders:
            slip = generate_payslip_pdf(line)
            whole = generate_payroll_pdf(self.finalized)
        self.assertEqual(len(PdfReader(slip).pages), 1)
        self.assertEqual(len(PdfReader(whole).pages), 1)
        self.assertEqual([call['expected_marker'] for call in renders.calls], ['2026-04', '2026-04'])
        self.assertEqual(renders.calls[0]['timeout'], 90)
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_the_run_pdf_retries_transient_errors_only_for_batch_callers(self):
        from core.utils.pdf_render import RendererBusy
        from plugins.payroll.services.export_service import YearCloseRenderError

        sleeps = []
        with patch(
            'plugins.payroll.services.export_service._render_system_pdf',
            side_effect=[RendererBusy('queue full'), _blank_pdf()],
        ) as render:
            whole = generate_payroll_pdf(self.finalized, retry=True, sleep=sleeps.append)
        self.assertEqual(render.call_count, 2)
        self.assertEqual(len(sleeps), 1)
        self.assertEqual(len(PdfReader(whole).pages), 1)
        with patch(
            'plugins.payroll.services.export_service._render_system_pdf', side_effect=RendererBusy('queue full'),
        ) as render:
            with self.assertRaises(RendererBusy):
                generate_payroll_pdf(self.finalized)
        self.assertEqual(render.call_count, 1)
        with patch(
            'plugins.payroll.services.export_service._render_system_pdf', side_effect=RendererBusy('queue full'),
        ) as render:
            with self.assertRaises(YearCloseRenderError) as caught:
                generate_payroll_pdf(self.finalized, retry=True, sleep=lambda seconds: None)
        self.assertEqual(render.call_count, 3)
        self.assertIsNone(caught.exception.line_id)

    def test_the_interactive_run_pdf_stops_at_its_total_deadline(self):
        from core.utils.pdf_render import RendererTimeout

        clock = iter([1000.0, 1000.0, 1100.0])  # deadline set, chunk 0 has time, chunk 1 does not
        with (
            patch('plugins.payroll.export_kinds.RUN_PDF_CHUNK_SIZE', 1),
            patch('plugins.payroll.services.export_service.RUN_PDF_CHUNK_SIZE', 1),
            patch('plugins.payroll.services.export_service.time.monotonic', side_effect=lambda: next(clock)),
            patch(
                'plugins.payroll.services.export_service._render_system_pdf', return_value=_blank_pdf(),
            ) as render,
            self.assertRaises(RendererTimeout),
        ):
            generate_payroll_pdf(self.finalized)
        self.assertEqual(render.call_count, 1)
        self.assertEqual(render.call_args.kwargs['timeout'], 90)

    def test_a_batch_worker_closes_its_database_connections_when_done(self):
        from plugins.payroll.services.export_service import _render_payslip_with_retries

        line = self.finalized.lines.get(pk=self.finalized_own_line_id)
        with (
            patch('plugins.payroll.services.export_service._render_system_pdf', return_value=_blank_pdf()),
            patch('django.db.connections.close_all') as close_all,
        ):
            _render_payslip_with_retries(line, lambda seconds: None)
        close_all.assert_called_once_with()

    def test_a_large_run_renders_in_chunks_and_merges_them(self):
        with (
            patch('plugins.payroll.export_kinds.RUN_PDF_CHUNK_SIZE', 1),
            patch('plugins.payroll.services.export_service.RUN_PDF_CHUNK_SIZE', 1),
            capture_pdf_renders(_blank_pdf()) as renders,
        ):
            whole = generate_payroll_pdf(self.finalized)
        self.assertEqual([p['chunk_index'] for p in renders.payloads], [0, 1])
        self.assertEqual([p['chunk_count'] for p in renders.payloads], [2, 2])
        self.assertIsNotNone(renders.payloads[0]['cover'])
        self.assertIsNone(renders.payloads[1]['cover'])
        self.assertEqual(
            sorted(p['payslips'][0]['line_id'] for p in renders.payloads),
            sorted([self.finalized_own_line_id, self.finalized_other_line_id]),
        )
        self.assertEqual(len(PdfReader(whole).pages), 2)

    def test_the_run_download_merges_chunks_for_an_admin(self):
        with (
            patch('plugins.payroll.export_kinds.RUN_PDF_CHUNK_SIZE', 1),
            patch('plugins.payroll.services.export_service.RUN_PDF_CHUNK_SIZE', 1),
            capture_pdf_renders(_blank_pdf()),
        ):
            client = APIClient()
            client.force_authenticate(self.admin)
            response = client.get(f'{RUNS}{self.finalized.pk}/export_pdf/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Disposition'], 'attachment; filename="payroll_2026-04.pdf"')
        self.assertEqual(len(PdfReader(io.BytesIO(response.content)).pages), 2)

