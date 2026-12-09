"""``analytics.report``: user tickets need the export grant; system tickets read only a scheduled report's preset."""

import inspect
from datetime import date, datetime, timedelta, timezone as dt_tz
from decimal import Decimal
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth.models import User
from django.core import mail
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.overtime.models import Client, OvertimeLog
from apps.plugins.models import PluginPermission
from apps.reports.export_registry import get_export_kind
from apps.reports.models import ExportRenderTicket
from core.utils.export_token import mint_system_ticket, mint_user_ticket
from core.utils.pdf_render import RendererUnavailable
from plugins.analytics import reports
from plugins.analytics.models import ScheduledReport
from plugins.analytics.reports import AnalyticsReportGenerator
from plugins.analytics.scheduled_reports import run_due_reports
from plugins.analytics.test_analytics import _ensure_analytics_urls

MINT = "/api/exports/pdf/"
KIND = "analytics.report"
PDF = b"%PDF-1.4\n%%EOF\n"
NOW = datetime(2026, 12, 1, 8, 0, tzinfo=dt_tz.utc)
DAY = date(2026, 11, 10)
WINDOW = {"period": "month", "date_from": "2026-11-01", "date_to": "2026-11-30"}


def _grant(action, public=True):
    PluginPermission.objects.update_or_create(plugin_name="analytics", action=action, defaults={"is_public": public})


@override_settings(PDF_RENDER_ORIGIN="http://print.internal:8080")
class AnalyticsExportKindTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        _ensure_analytics_urls()

    def setUp(self):
        _grant("view")
        _grant("export", public=False)
        self.admin = User.objects.create_user("an_admin", password="x", is_staff=True, first_name="Ada", last_name="Min")
        self.holder = User.objects.create_user("an_holder", password="x")
        self.plain = User.objects.create_user("an_plain", password="x")
        self.worker = User.objects.create_user("an_worker", password="x", first_name="Wes", last_name="Work")
        client = Client.objects.create(name="Analytics Client", code="ANC")
        for hours, status in (("3", "approved"), ("2", "pending"), ("9", "rejected")):
            OvertimeLog.objects.create(user=self.worker, client=client, date=DAY, hours=Decimal(hours), status=status)
        self.payload = None

    def _capture(self, url, **kwargs):
        token = parse_qs(urlsplit(url).query)["token"][0]
        response = APIClient().get("/api/exports/data/", {"token": token})
        self.assertEqual(response.status_code, 200, response.content)
        self.payload = response.json()
        return PDF

    def _mint(self, viewer, params):
        client = APIClient()
        client.force_authenticate(viewer)
        with patch("apps.reports.export_views.render_url_to_pdf", side_effect=self._capture) as render:
            response = client.post(MINT, {"kind": KIND, "params": params}, format="json")
        return response, render

    def _fetch(self, token):
        return APIClient().get("/api/exports/data/", {"token": token})

    def test_kind_is_registered_for_system_tickets(self):
        spec = get_export_kind(KIND)
        self.assertEqual((spec.route, spec.plugin, spec.system_allowed), ("analytics-report", "analytics", True))

    def test_staff_payload_has_kpis_trend_and_breakdown_matching_the_excel_rows(self):
        response, render = self._mint(self.admin, WINDOW)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertRegex(response["Content-Disposition"], r'filename="analytics_report_month_\d{8}\.pdf"')
        self.assertEqual(render.call_args.kwargs["expected_marker"], "Analytics Report")
        p = self.payload
        self.assertEqual((p["viewer"], p["generated_by"], p["period"]), ("Ada Min", None, "2026-11-01 to 2026-11-30"))
        # Rejected rows stay out of every total, like the Excel export.
        self.assertEqual(p["kpis"], {"leave_days": 0, "ot_hours": 5.0, "standby_hours": 0, "records": 2})
        self.assertEqual(p["breakdown"], [{
            "user": "Wes Work", "team": "Unassigned", "ot_hours": 5.0, "standby_hours": 0.0, "leave_days": 0, "leave_count": 0,
        }])
        self.assertEqual(len(p["trend"]), 30)
        self.assertEqual(next(r for r in p["trend"] if r["label"] == "10 Nov")["ot_hours"], 5.0)
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_long_ranges_trend_per_month(self):
        self._mint(self.admin, {"period": "year", "date_from": "2026-01-01", "date_to": "2026-12-31"})
        self.assertEqual(len(self.payload["trend"]), 12)

    def test_filters_narrow_the_payload(self):
        self._mint(self.admin, {**WINDOW, "statuses": ["rejected"], "categories": ["overtime"], "users": [self.worker.id]})
        self.assertEqual(self.payload["kpis"]["ot_hours"], 9.0)
        self._mint(self.admin, {**WINDOW, "categories": ["leave"]})
        self.assertEqual(self.payload["kpis"]["records"], 0)

    def test_export_grant_decides_for_non_staff(self):
        denied, render = self._mint(self.plain, WINDOW)
        self.assertEqual(denied.status_code, 403)
        render.assert_not_called()

        _grant("export")
        allowed, _ = self._mint(self.plain, WINDOW)
        self.assertEqual(allowed.status_code, 200)
        self.assertEqual(self.payload["viewer"], "an_plain")

    def test_grant_removed_between_mint_and_fetch_is_refused_at_fetch(self):
        _grant("export")
        _, token = mint_user_ticket(self.holder, KIND, {**WINDOW, "teams": [], "users": [], "statuses": [], "categories": []})
        _grant("export", public=False)

        self.assertEqual(self._fetch(token).status_code, 403)

    def test_invalid_params_are_400(self):
        for params in (
            {"period": "decade"}, {"date_from": "2026-11-30", "date_to": "2026-11-01"},
            {"date_from": "2025-01-01", "date_to": "2026-12-31"}, {"statuses": ["bogus"]}, {"users": ["x"]},
        ):
            with self.subTest(params=params):
                response, render = self._mint(self.admin, params)
                self.assertEqual(response.status_code, 400)
                render.assert_not_called()

    def test_a_user_cannot_pass_a_scheduled_report_id(self):
        report = ScheduledReport.objects.create(name="Preset", filter_preset={"categories": ["standby"]})

        self._mint(self.admin, {**WINDOW, "scheduled_report_id": report.id})

        self.assertEqual(self.payload["kpis"]["records"], 2)
        self.assertNotIn("Scheduled report", str(self.payload["generated_by"]))

    def test_system_ticket_builds_only_from_the_active_reports_preset(self):
        report = ScheduledReport.objects.create(
            name="Weekly OT", filter_preset={**WINDOW, "categories": ["overtime"], "statuses": ["pending"]},
        )
        ticket, token = mint_system_ticket(KIND, {"scheduled_report_id": report.id, "categories": ["leave"], "statuses": []})

        response = self._fetch(token)

        self.assertEqual(response.status_code, 200, response.content)
        payload = response.json()
        self.assertEqual((payload["viewer"], payload["generated_by"]), (None, "Scheduled report: Weekly OT"))
        self.assertEqual(payload["kpis"]["ot_hours"], 2.0)
        self.assertEqual(payload["filters"]["categories"], ["overtime"])

    def test_system_ticket_for_an_inactive_or_missing_report_is_refused(self):
        inactive = ScheduledReport.objects.create(name="Off", is_active=False)
        for params in ({"scheduled_report_id": inactive.id}, {"scheduled_report_id": 999999}, {}):
            with self.subTest(params=params):
                _, token = mint_system_ticket(KIND, params)
                self.assertEqual(self._fetch(token).status_code, 404)

    def test_system_flag_over_http_is_not_a_system_ticket(self):
        report = ScheduledReport.objects.create(name="Preset")
        client = APIClient()
        client.force_authenticate(self.plain)
        with patch("apps.reports.export_views.render_url_to_pdf") as render:
            response = client.post(MINT, {"kind": KIND, "system": True, "params": {"scheduled_report_id": report.id}}, format="json")
        self.assertEqual(response.status_code, 403)
        render.assert_not_called()

    def test_download_endpoint_renders_through_the_kind(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        with patch("apps.reports.export_views.render_url_to_pdf", side_effect=self._capture):
            response = client.get("/api/plugins/analytics/metrics/export/", {"export_format": "pdf", "date_from": "2026-11-01", "date_to": "2026-11-30"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertEqual(self.payload["kpis"]["records"], 2)

    def test_download_endpoint_with_renderer_down_is_503_not_a_stub_file(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        with patch("apps.reports.export_views.render_url_to_pdf", side_effect=RendererUnavailable("down")):
            response = client.get("/api/plugins/analytics/metrics/export/", {"export_format": "pdf"})
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response["Retry-After"], "30")
        self.assertFalse(ExportRenderTicket.objects.exists())


@override_settings(PDF_RENDER_ORIGIN="http://print.internal:8080")
class GeneratePdfReportTests(TestCase):
    def test_no_legacy_renderer_and_no_stub_text_remain(self):
        source = inspect.getsource(reports)
        self.assertNotIn("report" "lab", source)
        self.assertNotIn("PDF generation requires", source)

    def test_renderer_errors_propagate_and_the_ticket_is_deleted(self):
        report = ScheduledReport.objects.create(name="Down")
        with patch("core.utils.pdf_render.render_url_to_pdf", side_effect=RendererUnavailable("down")):
            with self.assertRaises(RendererUnavailable):
                AnalyticsReportGenerator.generate_pdf_report(scheduled_report_id=report.id)
        self.assertFalse(ExportRenderTicket.objects.exists())


@override_settings(PDF_RENDER_ORIGIN="http://print.internal:8080", PDF_BATCH_RENDER_TIMEOUT_SECONDS=77)
class ScheduledPdfReportTests(TestCase):
    def _report(self):
        return ScheduledReport.objects.create(
            name="Monthly PDF", recipients=["a@example.com"], report_format="pdf", schedule_type="weekly",
            is_active=True, next_run_at=NOW - timedelta(minutes=5),
        )

    def test_scheduled_pdf_is_rendered_through_a_system_ticket_and_sent(self):
        report = self._report()
        seen = {}

        def render(url, **kwargs):
            seen["ticket"] = ExportRenderTicket.objects.get()
            seen["timeout"] = kwargs["timeout"]
            return PDF

        with patch("core.utils.pdf_render.render_url_to_pdf", side_effect=render):
            self.assertEqual(run_due_reports(now=NOW), 1)

        self.assertTrue(seen["ticket"].system)
        self.assertEqual(seen["ticket"].params, {"scheduled_report_id": report.id})
        self.assertEqual(seen["timeout"], 77)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].attachments[0][1], PDF)
        self.assertTrue(mail.outbox[0].attachments[0][0].endswith(".pdf"))
        report.refresh_from_db()
        self.assertEqual(report.next_run_at, NOW + timedelta(weeks=1))
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_renderer_down_sends_nothing_and_leaves_next_run_at_unchanged(self):
        report = self._report()
        with patch("core.utils.pdf_render.render_url_to_pdf", side_effect=RendererUnavailable("down")):
            with self.assertLogs("plugins.analytics.scheduled_reports", level="ERROR"):
                self.assertEqual(run_due_reports(now=NOW), 0)

        self.assertEqual(len(mail.outbox), 0)
        report.refresh_from_db()
        self.assertEqual(report.next_run_at, NOW - timedelta(minutes=5))
        self.assertIsNone(report.last_run_at)
        self.assertFalse(ExportRenderTicket.objects.exists())

        with patch("core.utils.pdf_render.render_url_to_pdf", return_value=PDF):
            self.assertEqual(run_due_reports(now=NOW + timedelta(hours=1)), 1)
