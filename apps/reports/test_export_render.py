from contextlib import contextmanager
from dataclasses import replace
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth import get_user_model
from django.core.checks import run_checks
from django.test import SimpleTestCase, override_settings
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.test import APIClient, APITestCase

from apps.permissions.models import Role
from apps.permissions.services.role_service import assign_role
from apps.plugins.models import Plugin
from apps.reports.export_registry import ExportKindSpec, all_export_kinds, get_export_kind, register_export_kind
from apps.reports.models import AuditLog, ExportRenderTicket
from core.utils.export_token import mint_system_ticket, mint_user_ticket
from core.utils.pdf_render import RendererBusy, RendererTimeout, RendererUnavailable, RenderFailed

PDF = '/api/exports/pdf/'
PNG = '/api/exports/png/'
DATA = '/api/exports/data/'


@contextmanager
def capture_pdf_payload(test_case):
    """Stand in for Chromium at the HTTP boundary and read the real ticket."""
    payload = {}

    def render(url, **kwargs):
        token = parse_qs(urlsplit(url).query)['token'][0]
        data = APIClient().get(DATA, {'token': token})
        test_case.assertEqual(data.status_code, 200)
        payload.update(data.json())
        return b'%PDF-rendered'

    with patch('apps.reports.export_views.render_url_to_pdf', side_effect=render):
        yield payload


def check_permission(user, params):
    # Later phases supply real kind permissions. Exercise their shared enforcement here.
    if user.username != 'exporter' or params.get('restricted'):
        raise PermissionDenied()
    return True


def validate_params(params):
    if not isinstance(params.get('object'), int):
        raise ValidationError({'object': 'An integer is required.'})
    return {'object': params['object']}


def build_payload(user, params):
    if user is None and params['object'] == 0:
        raise PermissionDenied('System payroll exports require a finalized run.')
    return {'user': user.pk if user else None, 'object': params['object']}


@override_settings(PDF_RENDER_ORIGIN='http://print.internal:8080')
class ExportRenderTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = get_user_model().objects.create(username='exporter')

    def setUp(self):
        registry = patch.dict('apps.reports.export_registry._export_kinds', clear=True)
        registry.start()
        self.addCleanup(registry.stop)
        self.spec = ExportKindSpec(
            kind='example.report', route='example', plugin=None,
            check_permission=check_permission, validate_params=validate_params,
            build_payload=build_payload, filename=lambda user, params: 'report.pdf',
            title=lambda params: 'Report', expected_marker=lambda params: 'Report marker',
            landscape=True,
        )
        register_export_kind(self.spec)
        self.client.force_authenticate(self.user)

    def post(self, path=PDF, *, kind='example.report', params=None, **extra):
        return self.client.post(path, {
            'kind': kind, 'params': {'object': 4} if params is None else params, **extra,
        }, format='json')

    def test_registry_resolves_kinds_and_refuses_duplicate_registration(self):
        self.assertEqual(get_export_kind(self.spec.kind), self.spec)
        self.assertEqual(list(all_export_kinds()), [self.spec])
        self.assertIsNone(get_export_kind('missing'))
        with self.assertRaises(ValueError):
            register_export_kind(self.spec)

    def test_registry_refuses_invalid_kind_names(self):
        for name in ('Upper.report', '_private', 'report name', 'report/name', 'report\n'):
            with self.subTest(name=name), self.assertRaises(ValueError):
                register_export_kind(replace(self.spec, kind=name))

    def test_permission_check_must_return_true(self):
        # Fail-closed: a check that neither returns True nor raises denies.
        for name, result in (('check.none', None), ('check.false', False)):
            with self.subTest(result=result):
                register_export_kind(replace(
                    self.spec, kind=name,
                    check_permission=lambda user, params, r=result: r,
                ))
                self.assertEqual(self.post(kind=name).status_code, 403)
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_permissions_only_receive_validated_params(self):
        policy = self.spec.check_permission
        with patch.dict('apps.reports.export_registry._export_kinds', {
            self.spec.kind: replace(self.spec, check_permission=lambda user, params: policy(
                user, {**params, 'restricted': type(params.get('object')) is not int},
            )),
        }):
            for path, renderer in ((PDF, 'pdf'), (PNG, 'png')):
                with self.subTest(path=path), patch(
                    f'apps.reports.export_views.render_url_to_{renderer}', return_value=b'rendered',
                ):
                    self.assertEqual(self.post(path, params={'object': 'invalid'}).status_code, 400)
                    self.assertEqual(self.post(path, params={'object': 4, 'restricted': True}).status_code, 200)

    def test_pdf_round_trip_uses_user_ticket_and_configured_origin(self):
        def render(url, **kwargs):
            parsed = urlsplit(url)
            self.assertEqual((parsed.scheme, parsed.netloc, parsed.path),
                             ('http', 'print.internal:8080', '/export/example'))
            token = parse_qs(parsed.query)['token'][0]
            ticket = ExportRenderTicket.objects.get()
            self.assertFalse(ticket.system)
            self.assertEqual(ticket.user, self.user)
            self.assertEqual(ticket.params, {'object': 4})
            fetch = APIClient().get(DATA, {'token': token}, HTTP_AUTHORIZATION='Bearer irrelevant')
            self.assertEqual(fetch.status_code, 200)
            self.assertEqual(fetch.json(), {'user': self.user.pk, 'object': 4})
            self.assertEqual(fetch['Cache-Control'], 'no-store')
            self.assertEqual(fetch['Referrer-Policy'], 'no-referrer')
            self.assertEqual(APIClient().get(DATA, {'token': token}).status_code, 403)
            self.assertEqual(kwargs, {
                'title': 'Report', 'expected_marker': 'Report marker', 'landscape': True,
            })
            return b'validated PDF'

        with patch('apps.reports.export_views.render_url_to_pdf', side_effect=render):
            response = self.post(system=True, params={'object': 4, 'unused': 9})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'application/pdf')
        self.assertEqual(response['Content-Disposition'], 'attachment; filename="report.pdf"')
        self.assertEqual(response.content, b'validated PDF')
        self.assertFalse(ExportRenderTicket.objects.exists())
        audits = AuditLog.objects.filter(model_name='export_render')
        self.assertEqual(set(audits.values_list('action', flat=True)), {
            'export_pdf_minted', 'export_data_consumed', 'export_pdf_rendered',
        })
        audit = audits.get(action='export_pdf_rendered')
        self.assertEqual(audit.extra_data['size_bytes'], len(response.content))
        self.assertGreaterEqual(audit.extra_data['duration_ms'], 0)
        self.assertEqual(audit.extra_data['kind'], 'example.report')

    def test_png_uses_same_ticket_flow_and_png_filename(self):
        def render(url, width=None):
            token = parse_qs(urlsplit(url).query)['token'][0]
            self.assertEqual(APIClient().get(DATA, {'token': token}).status_code, 200)
            return b'validated PNG'

        with patch('apps.reports.export_views.render_url_to_png', side_effect=render):
            response = self.post(PNG)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'image/png')
        self.assertEqual(response['Content-Disposition'], 'attachment; filename="report.png"')
        self.assertEqual(response.content, b'validated PNG')
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_auth_unknown_kind_and_invalid_params(self):
        self.assertEqual(APIClient().post(PDF, {}, format='json').status_code, 401)
        self.assertEqual(APIClient().post(PNG, {}, format='json').status_code, 401)
        self.assertEqual(self.post(kind='unregistered').status_code, 404)
        self.assertEqual(self.post(params=['bad']).status_code, 400)
        self.assertEqual(self.post(params={'object': 'bad'}).status_code, 400)
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_maintenance_refuses_mint_even_for_staff(self):
        self.user.is_staff = True
        with patch('apps.reports.export_views.is_maintenance_active', return_value=True):
            for path in (PDF, PNG):
                response = self.post(path)
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response['Retry-After'], '60')
                self.assertEqual(response.json()['code'], 'maintenance')
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_maintenance_refuses_data_before_consuming_the_ticket(self):
        ticket, token = mint_user_ticket(self.user, self.spec.kind, {'object': 4})
        with patch('apps.reports.export_views.is_maintenance_active', return_value=True):
            response = APIClient().get(DATA, {'token': token})
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response['Cache-Control'], 'no-store')
        self.assertEqual(response['Retry-After'], '60')
        ticket.refresh_from_db()
        self.assertIsNone(ticket.consumed_at)

    def test_maintenance_refuses_system_ticket_mint(self):
        spec = replace(self.spec, kind='payroll.run', system_allowed=True)
        register_export_kind(spec)
        with patch('core.maintenance.state.get_maintenance_state', return_value={'active': True}):
            with self.assertRaisesMessage(ValueError, 'maintenance'):
                mint_system_ticket(spec.kind, {'object': 4})
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_permission_rejections_never_create_a_ticket(self):
        # Stub the kind policies that Phase 3 onward will supply.
        for role, kind in (
            ('hr-only', 'example.report'), ('employee', 'team.report'),
            ('hbpr', 'hr.report'), ('hbpr', 'payroll.run'),
        ):
            with self.subTest(role=role, kind=kind):
                if get_export_kind(kind) is None:
                    register_export_kind(replace(self.spec, kind=kind))
                self.user.username = role
                self.assertEqual(self.post(kind=kind).status_code, 403)
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_data_refuses_bad_expired_or_unusable_tickets(self):
        for token in ('', 'forged', mint_user_ticket(
            self.user, self.spec.kind, {}, max_age=0,
        )[1], mint_user_ticket(self.user, 'removed.kind', {})[1]):
            with self.subTest():
                response = APIClient().get(DATA, {'token': token})
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response['Cache-Control'], 'no-store')

    def test_disabled_plugin_at_mint_or_fetch(self):
        spec = replace(self.spec, kind='optional.report', plugin='example_plugin')
        register_export_kind(spec)
        plugin = Plugin.objects.create(name=spec.plugin, is_enabled=False)
        self.assertEqual(self.post(kind=spec.kind).status_code, 404)
        self.assertFalse(ExportRenderTicket.objects.exists())
        Plugin.objects.filter(pk=plugin.pk).update(is_enabled=True)
        _, token = mint_user_ticket(self.user, spec.kind, {'object': 4})
        Plugin.objects.filter(pk=plugin.pk).update(is_enabled=False)
        self.assertEqual(APIClient().get(DATA, {'token': token}).status_code, 404)
        self.assertEqual(APIClient().get(DATA, {'token': token}).status_code, 403)

    def test_live_permission_or_active_status_lost_after_mint(self):
        for field, value in (('username', 'revoked'), ('is_active', False)):
            with self.subTest(field=field):
                _, token = mint_user_ticket(self.user, self.spec.kind, {'object': 4})
                get_user_model().objects.filter(pk=self.user.pk).update(**{field: value})
                self.assertEqual(APIClient().get(DATA, {'token': token}).status_code, 403)
                get_user_model().objects.filter(pk=self.user.pk).update(**{field: getattr(self.user, field)})

    def test_system_only_for_opted_in_kinds_and_builder_controls_scope(self):
        with self.assertRaises(ValueError):
            mint_system_ticket(self.spec.kind, {'object': 4})
        spec = replace(self.spec, kind='payroll.run', system_allowed=True)
        register_export_kind(spec)
        ticket, token = mint_system_ticket(spec.kind, {'object': 4})
        self.assertTrue(ticket.system)
        self.assertIsNone(ticket.user_id)
        response = APIClient().get(DATA, {'token': token})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'user': None, 'object': 4})

        _, token = mint_system_ticket(spec.kind, {'object': 0})
        self.assertEqual(APIClient().get(DATA, {'token': token}).status_code, 403)

        ticket, token = mint_system_ticket(spec.kind, {'object': 4})
        ExportRenderTicket.objects.filter(pk=ticket.pk).update(kind=self.spec.kind)
        self.assertEqual(APIClient().get(DATA, {'token': token}).status_code, 403)

    def test_renderer_errors_map_to_http_and_cleanup(self):
        for error, status, code, retry_after in (
            (RendererUnavailable, 503, 'pdf_renderer_unavailable', '30'),
            (RendererBusy, 503, 'pdf_renderer_busy', '10'),
            (RendererTimeout, 504, 'pdf_render_timeout', None),
            (RenderFailed, 502, 'pdf_render_failed', None),
        ):
            with self.subTest(error=error), patch(
                'apps.reports.export_views.render_url_to_pdf', side_effect=error,
            ):
                response = self.post()
                self.assertEqual(response.status_code, status)
                self.assertEqual(response.json()['code'], code)
                self.assertEqual(response.get('Retry-After'), retry_after)
                self.assertFalse(ExportRenderTicket.objects.exists())
                audit = AuditLog.objects.filter(action='export_pdf_rendered').latest('id')
                self.assertEqual(audit.extra_data['outcome'], code)

    def test_invalid_renderer_body_never_reaches_the_download(self):
        with patch('core.utils.pdf_render.urlopen') as urlopen:
            urlopen.return_value.__enter__.return_value.read.return_value = b'<html>error</html>'
            response = self.post()
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()['code'], 'pdf_render_failed')
        self.assertFalse(ExportRenderTicket.objects.exists())


class RegisteredExportKindDenialTests(APITestCase):
    """Every kind registered at startup refuses a user outside its scope."""

    @classmethod
    def setUpTestData(cls):
        cls.regular = get_user_model().objects.create_user(username='kind_regular', password='x')
        cls.inactive = get_user_model().objects.create_user(
            username='kind_inactive', password='x', is_active=False,
        )
        Role.objects.get_or_create(code='hr', defaults={'name': 'HR'})
        cls.hr_only = get_user_model().objects.create_user(username='kind_hr', password='x')
        assign_role(cls.hr_only, 'hr')

    # kind -> (params that pass validation, the user who must be refused). Kinds whose
    # scope includes every active user (own-row logs, the live chart, the HR report)
    # are exercised with an inactive user; the year pack refuses HR-only users.
    CASES = {
        'hours_log.report': (
            {'source': 'overtime', 'date_from': '2026-01-01', 'date_to': '2026-01-31'}, 'inactive',
        ),
        'hr.report': ({'start_date': '2026-01-01', 'end_date': '2026-01-31'}, 'inactive'),
        'admin_dashboard': ({}, 'regular'),
        'analytics.report': ({}, 'regular'),
        'engagement.report': ({'month': '2026-01-01'}, 'regular'),
        'engagement.visual': ({}, 'regular'),
        'organigrama.chart': ({'source': 'draft', 'chart_id': 1}, 'regular'),
        'payroll.run': ({'run_id': 1}, 'regular'),
        'payroll.payslip': ({'run_id': 1, 'line_id': 1}, 'regular'),
        'ticket_kpi.year_pack': ({}, 'hr_only'),
        'tl_scorecard.report': ({}, 'regular'),
        'tl_scorecard.visual': ({}, 'regular'),
        'tl_scorecard.evidence': ({'assignment': 1, 'year': 2026}, 'regular'),
        'tl_scorecard.meeting': ({'meeting': 1}, 'regular'),
    }

    def test_every_registered_kind_denies_an_unprivileged_user(self):
        self.assertEqual({spec.kind for spec in all_export_kinds()}, set(self.CASES))
        for kind, (params, who) in self.CASES.items():
            with self.subTest(kind=kind):
                client = APIClient()
                client.force_authenticate(getattr(self, who))
                response = client.post(PDF, {'kind': kind, 'params': params}, format='json')
                self.assertEqual(response.status_code, 403)


class ExportSettingsTests(SimpleTestCase):
    def test_concurrency_system_check(self):
        for workers, invalid in ((0, True), (1, False), (4, False), (5, True)):
            with self.subTest(workers=workers), override_settings(EXPORT_RENDER_CONCURRENCY=workers):
                errors = run_checks(tags=['compatibility'])
                self.assertEqual(any(error.id == 'reports.E001' for error in errors), invalid)
