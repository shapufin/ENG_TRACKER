"""``admin_dashboard``: staff-only print payload built from the three admin aggregates."""

from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth.models import User
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role
from apps.reports.export_registry import get_export_kind
from apps.reports.models import ExportRenderTicket
from core.utils.export_token import mint_user_ticket

MINT = "/api/exports/pdf/"
KIND = "admin_dashboard"


@override_settings(PDF_RENDER_ORIGIN="http://print.internal:8080")
class AdminDashboardExportKindTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user("dash_admin", password="x", is_staff=True, first_name="Ada", last_name="Min")
        self.payload = None
        self.urls = []

    def _capture(self, url, **kwargs):
        self.urls.append(url)
        token = parse_qs(urlsplit(url).query)["token"][0]
        response = APIClient().get("/api/exports/data/", {"token": token})
        self.assertEqual(response.status_code, 200, response.content)
        self.payload = response.json()
        return b"%PDF-1.4\n%%EOF\n"

    def _mint(self, viewer, params=None):
        client = APIClient()
        client.force_authenticate(viewer)
        with patch("apps.reports.export_views.render_url_to_pdf", side_effect=self._capture) as render:
            response = client.post(MINT, {"kind": KIND, "params": params or {}}, format="json")
        return response, render

    def test_kind_is_registered_on_the_admin_dashboard_route(self):
        spec = get_export_kind(KIND)
        self.assertEqual((spec.route, spec.plugin, spec.system_allowed, spec.landscape), ("admin-dashboard", None, False, False))

    def test_admin_payload_reuses_the_three_aggregates(self):
        response, render = self._mint(self.admin, {"months": 6})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertRegex(response["Content-Disposition"], r'filename="admin-dashboard-\d{4}-\d{2}-\d{2}\.pdf"')
        self.assertIn("/export/admin-dashboard?token=", self.urls[0])
        self.assertEqual(render.call_args.kwargs["expected_marker"], "Admin Dashboard")
        self.assertEqual(self.payload["viewer"], "Ada Min")
        self.assertEqual(len(self.payload["trends"]["months"]), 6)
        self.assertEqual(self.payload["overview"]["headcount"]["total_users"], User.objects.count())
        self.assertIn("approver_sla", self.payload["people"])
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_months_default_to_twelve_and_out_of_range_is_400(self):
        self._mint(self.admin)
        self.assertEqual(len(self.payload["trends"]["months"]), 12)
        response, render = self._mint(self.admin, {"months": 99})
        self.assertEqual(response.status_code, 400)
        render.assert_not_called()

    def test_non_staff_roles_cannot_mint(self):
        leader = User.objects.create_user("dash_leader", password="x")
        assign_role(leader, "albanian_tl")
        hr = User.objects.create_user("dash_hr", password="x")
        assign_role(hr, "hr")
        employee = User.objects.create_user("dash_employee", password="x")
        for viewer in (leader, hr, employee):
            with self.subTest(viewer=viewer.username):
                response, render = self._mint(viewer)
                self.assertEqual(response.status_code, 403)
                render.assert_not_called()
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_staff_status_lost_between_mint_and_fetch_is_refused_at_fetch(self):
        _, token = mint_user_ticket(self.admin, KIND, {"months": 12})
        self.admin.is_staff = False
        self.admin.save()

        response = APIClient().get("/api/exports/data/", {"token": token})

        self.assertEqual(response.status_code, 403)

    def test_backup_block_is_superuser_only(self):
        superuser = User.objects.create_superuser("dash_root", password="x")
        self._mint(self.admin)
        self.assertIsNone(self.payload["overview"]["backup"])
        self._mint(superuser)
        self.assertEqual(self.payload["viewer"], "dash_root")
