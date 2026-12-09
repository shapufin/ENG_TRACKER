"""``ticket_kpi.year_pack``: the print payload follows the year-pack endpoint's access rules (item 96)."""

import json
from datetime import date
from decimal import Decimal
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth.models import User
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.overtime.models import Client, OvertimeLog
from apps.permissions.services.role_service import assign_role
from apps.plugins.models import Plugin
from apps.reports.export_registry import get_export_kind
from apps.reports.models import ExportRenderTicket
from core.utils.pdf_render import RendererUnavailable
from core.utils.timezone_local import business_today
from plugins.tl_scorecard.models import PIPRecord

MINT = "/api/exports/pdf/"
KIND = "ticket_kpi.year_pack"


@override_settings(PDF_RENDER_ORIGIN="http://print.internal:8080")
class YearPackExportKindTests(TestCase):
    def setUp(self):
        self.year = business_today().year - 1
        self.client_obj = Client.objects.create(name="Kind Client", code="KND")
        self.leader = self._user("kind_leader", "albanian_tl")
        self.member = self._user("kind_member", leader=self.leader, first_name="Jane", last_name="Doe")
        self.payload = None
        self.urls = []

    def _user(self, username, *roles, leader=None, **extra):
        user = User.objects.create_user(username, password="x", **extra)
        for role in roles:
            assign_role(user, role)
        if leader:
            user.profile.albanian_tl = leader
            user.profile.save()
        return user

    def _capture(self, url, **kwargs):
        self.urls.append(url)
        ticket = ExportRenderTicket.objects.get()
        self.assertFalse(ticket.system)
        token = parse_qs(urlsplit(url).query)["token"][0]
        response = APIClient().get("/api/exports/data/", {"token": token})
        self.assertEqual(response.status_code, 200, response.content)
        self.payload = response.json()
        return b"%PDF-1.4\n%%EOF\n"

    def _mint(self, viewer, **params):
        client = APIClient()
        client.force_authenticate(viewer)
        with patch("apps.reports.export_views.render_url_to_pdf", side_effect=self._capture) as render:
            response = client.post(MINT, {"kind": KIND, "params": {"year": self.year, **params}}, format="json")
        return response, render

    def _pip(self, employee, note):
        PIPRecord.objects.create(
            employee=employee, tl=self.leader, status="active", start_date=date(self.year, 2, 1),
            approved_at=timezone.now(), shared_notes=note,
        )

    def test_kind_is_registered_on_the_performance_year_route(self):
        spec = get_export_kind(KIND)
        self.assertEqual((spec.route, spec.plugin, spec.system_allowed), ("performance-year", "ticket_kpi", False))

    def test_own_pack_payload_holds_my_records_and_the_performance_summary(self):
        self._pip(self.member, "SHARED NOTE")
        OvertimeLog.objects.create(
            user=self.member, client=self.client_obj, date=date(self.year, 2, 2), hours=Decimal("2"),
            status="approved",
        )

        response, render = self._mint(self.member)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertEqual(response["Content-Disposition"], f'attachment; filename="year-pack-jane-doe-{self.year}.pdf"')
        self.assertIn("/export/performance-year?token=", self.urls[0])
        self.assertEqual(render.call_args.kwargs["expected_marker"], "Personal year summary")
        self.assertEqual(self.payload["scope"], "authenticated account only")
        self.assertEqual(self.payload["subject"], "Jane Doe")
        self.assertEqual(self.payload["my_records"]["availability"], "available")
        self.assertEqual([i["shared_text"] for i in self.payload["my_records"]["items"]], ["SHARED NOTE"])
        self.assertEqual(self.payload["sheets"][0]["title"], "Performance")
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_another_accounts_pack_drops_my_records(self):
        self._pip(self.member, "MEMBER PRIVATE-ISH NOTE")

        response, _ = self._mint(self.leader, user_id=self.member.id)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.payload["my_records"], {"availability": "excluded", "items": []})
        self.assertIn("another account", self.payload["scope"])
        self.assertEqual(self.payload["viewer"], "kind_leader")
        self.assertNotIn("MEMBER PRIVATE-ISH NOTE", json.dumps(self.payload))

    def test_line_manager_payload_holds_only_the_overtime_rows_they_own(self):
        other_leader = self._user("kind_other_leader", "albanian_tl")
        for fields, hours in (({"status": "approved", "approved_by": other_leader}, "5"), ({"status": "pending"}, "2")):
            OvertimeLog.objects.create(
                user=self.member, client=self.client_obj, date=date(self.year, 2, 2), hours=Decimal(hours), **fields,
            )

        response, _ = self._mint(self.leader, user_id=self.member.id)

        self.assertEqual(response.status_code, 200)
        totals = {row["label"]: row["value"] for row in self.payload["totals"]}
        self.assertEqual((totals["Approved overtime hours"], totals["Pending overtime hours"]), ("0", "2"))

    def test_outsiders_colleagues_and_unknown_ids_get_the_same_refusal(self):
        outsider = self._user("kind_outsider_leader", "albanian_tl")
        colleague = self._user("kind_colleague", leader=self.leader)
        for viewer, user_id in ((outsider, self.member.id), (colleague, self.member.id), (self.leader, 999999)):
            with self.subTest(viewer=viewer.username, user_id=user_id):
                response, render = self._mint(viewer, user_id=user_id)
                self.assertEqual(response.status_code, 403)
                render.assert_not_called()
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_pure_hr_cannot_mint(self):
        hr = self._user("kind_hr", "hr")

        response, render = self._mint(hr)

        self.assertEqual(response.status_code, 403)
        render.assert_not_called()

    def test_scope_lost_between_mint_and_fetch_is_refused_at_fetch(self):
        from core.utils.export_token import mint_user_ticket

        ticket, token = mint_user_ticket(self.leader, KIND, {"year": self.year, "user_id": self.member.id})
        self.member.profile.albanian_tl = None
        self.member.profile.save()

        response = APIClient().get("/api/exports/data/", {"token": token})

        self.assertEqual(response.status_code, 403)
        ticket.delete()

    def test_disabled_plugin_is_not_found(self):
        Plugin.objects.update_or_create(name="ticket_kpi", defaults={"is_enabled": False})

        response, render = self._mint(self.member)

        self.assertEqual(response.status_code, 404)
        render.assert_not_called()

    def test_invalid_years_are_rejected_before_a_ticket_exists(self):
        for year in (1999, business_today().year + 1, "abc"):
            with self.subTest(year=year):
                response, render = self._mint(self.member, year=year)
                self.assertEqual(response.status_code, 400)
                render.assert_not_called()
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_year_pack_endpoint_passes_a_renderer_outage_through_for_pdf_and_zip(self):
        client = APIClient()
        client.force_authenticate(self.member)
        for file in ("pdf", "zip"):
            with self.subTest(file=file), patch(
                "apps.reports.export_views.render_url_to_pdf", side_effect=RendererUnavailable("down")
            ):
                response = client.get(
                    "/api/plugins/ticket_kpi/reports/year-pack/", {"year": self.year, "file": file}
                )
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response["Retry-After"], "30")
                self.assertEqual(response.json()["code"], "pdf_renderer_unavailable")
        xlsx = client.get("/api/plugins/ticket_kpi/reports/year-pack/", {"year": self.year, "file": "xlsx"})
        self.assertEqual(xlsx.status_code, 200)
        self.assertFalse(ExportRenderTicket.objects.exists())
