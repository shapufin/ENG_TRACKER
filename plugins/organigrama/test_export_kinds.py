"""``organigrama.chart``: PDF and PNG payloads follow the live-tree, published and draft rules."""

import uuid
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth.models import User
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role
from apps.plugins.models import Plugin, PluginPermission
from apps.reports.export_registry import get_export_kind
from apps.reports.models import ExportRenderTicket
from core.utils.export_token import mint_user_ticket
from core.utils.pdf_render import RendererUnavailable

from .services.draft_service import create_chart, save_draft
from .services.publish_service import publish_chart

MINT = "/api/exports/pdf/"
MINT_PNG = "/api/exports/png/"
KIND = "organigrama.chart"
PDF = b"%PDF-1.4\n%%EOF\n"
PNG = b"\x89PNG\r\n\x1a\n"


def _node(name, **extra):
    return {
        "node_uuid": str(uuid.uuid4()), "shape_type": "person", "display_name": name,
        "position_x": 0.0, "position_y": 0.0, "width": 180, "height": 80, "custom_fields": {}, **extra,
    }


def _edge(source, target):
    return {
        "edge_uuid": str(uuid.uuid4()), "source_uuid": source["node_uuid"],
        "target_uuid": target["node_uuid"], "edge_type": "reports_to",
    }


@override_settings(PDF_RENDER_ORIGIN="http://print.internal:8080")
class OrganigramaExportKindTests(TestCase):
    def setUp(self):
        PluginPermission.objects.update_or_create(
            plugin_name="organigrama", action="view", defaults={"is_public": True},
        )
        self.staff = User.objects.create_user("org_staff", password="x", is_staff=True)
        self.manager = User.objects.create_user("org_manager", password="x", first_name="Mia", last_name="Boss")
        assign_role(self.manager, "italian_tl")
        self.leader = User.objects.create_user("org_leader", password="x", first_name="Lea", last_name="Lead")
        assign_role(self.leader, "albanian_tl")
        self.leader.profile.italian_tl = self.manager
        self.leader.profile.save()
        self.employee = User.objects.create_user("org_employee", password="x", first_name="Eli", last_name="Emp")
        self.employee.profile.albanian_tl = self.leader
        self.employee.profile.italian_tl = self.manager
        self.employee.profile.save()
        self.outsider = User.objects.create_user("org_outsider", password="x")
        self.payload = None
        self.result = PDF
        self.urls = []

    def _capture(self, url, **kwargs):
        self.urls.append(url)
        token = parse_qs(urlsplit(url).query)["token"][0]
        response = APIClient().get("/api/exports/data/", {"token": token})
        self.assertEqual(response.status_code, 200, response.content)
        self.payload = response.json()
        return self.result

    def _mint(self, viewer, params, path=MINT):
        client = APIClient()
        client.force_authenticate(viewer)
        target = "render_url_to_pdf" if path == MINT else "render_url_to_png"
        self.result = PDF if path == MINT else PNG
        with patch(f"apps.reports.export_views.{target}", side_effect=self._capture) as render:
            response = client.post(path, {"kind": KIND, "params": params}, format="json")
        return response, render

    def _chart(self, published=True, audience="all_authenticated", name="Platform Team"):
        chart = create_chart(name=name, created_by=self.staff, audience_mode=audience)
        head, lead, hidden = _node("Head", sort_order=1), _node("Lead", sort_order=2), _node("Ghost", is_visible=False)
        save_draft(chart, [head, lead, hidden], [_edge(head, lead)], expected_revision_number=0, updated_by=self.staff)
        if published:
            publish_chart(chart, published_by=self.staff)
            # Edits after publishing reach the draft only.
            save_draft(chart, [head, lead, _node("Draft Only")], [_edge(head, lead)],
                       expected_revision_number=chart.revision_number, updated_by=self.staff)
        return chart

    def test_kind_is_registered_landscape_for_pdf_and_png(self):
        spec = get_export_kind(KIND)
        self.assertEqual((spec.route, spec.plugin, spec.system_allowed, spec.landscape), ("organigrama", "organigrama", False, True))
        self.assertEqual(spec.png_width, 1400)

    def test_live_chart_payload_is_the_viewers_scoped_tree(self):
        response, render = self._mint(self.leader, {"source": "live"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertEqual(response["Content-Disposition"], 'attachment; filename="company-organigrama.pdf"')
        self.assertIn("/export/organigrama?token=", self.urls[0])
        self.assertTrue(render.call_args.kwargs["landscape"])
        self.assertEqual(render.call_args.kwargs["expected_marker"], "Organization chart")
        names = []

        def walk(nodes):
            for node in nodes:
                names.append((node["name"], node["role"]))
                walk(node["children"])

        walk(self.payload["roots"])
        self.assertEqual(names, [("Mia Boss", "Manager"), ("Lea Lead", "Line Manager"), ("Eli Emp", "")])
        self.assertEqual(self.payload["total_nodes"], 3)
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_employee_live_export_holds_only_their_own_chain(self):
        outsider_leader = User.objects.create_user("org_other_leader", password="x", first_name="Zed", last_name="Other")
        assign_role(outsider_leader, "albanian_tl")

        self._mint(self.employee, {"source": "live"})

        flat = str(self.payload["roots"])
        self.assertIn("Eli Emp", flat)
        self.assertNotIn("Zed Other", flat)

    def test_published_chart_exports_the_published_revision_not_the_draft(self):
        chart = self._chart()

        response, _ = self._mint(self.outsider, {"source": "published", "chart_id": chart.id})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Disposition"], 'attachment; filename="platform-team-organigrama.pdf"')
        self.assertEqual(self.payload["subject"], "Platform Team")
        self.assertEqual([r["name"] for r in self.payload["roots"]], ["Head"])
        self.assertEqual(self.payload["roots"][0]["children"][0]["name"], "Lead")
        self.assertEqual(self.payload["total_nodes"], 2)
        self.assertNotIn("Ghost", str(self.payload))
        self.assertNotIn("Draft Only", str(self.payload))

    def test_published_chart_audience_is_enforced(self):
        chart = self._chart(audience="private_admin")
        unpublished = self._chart(published=False, name="Unpublished Team")

        for viewer, chart_id, expected in (
            (self.outsider, chart.id, 403), (self.staff, chart.id, 200),
            (self.staff, unpublished.id, 404), (self.outsider, 999999, 404),
        ):
            with self.subTest(viewer=viewer.username, chart=chart_id):
                response, _ = self._mint(viewer, {"source": "published", "chart_id": chart_id})
                self.assertEqual(response.status_code, expected)

    def test_draft_export_is_staff_only_and_holds_the_saved_draft(self):
        chart = self._chart()

        denied, render = self._mint(self.outsider, {"source": "draft", "chart_id": chart.id})
        allowed, _ = self._mint(self.staff, {"source": "draft", "chart_id": chart.id})

        self.assertEqual(denied.status_code, 403)
        render.assert_not_called()
        self.assertEqual(allowed.status_code, 200)
        self.assertEqual(self.payload["total_nodes"], 3)
        self.assertIn("Draft Only", str(self.payload))

    def test_params_must_match_the_source(self):
        chart = self._chart()
        for params in ({"source": "live", "chart_id": chart.id}, {"source": "published"}, {"source": "other"}):
            with self.subTest(params=params):
                response, render = self._mint(self.staff, params)
                self.assertEqual(response.status_code, 400)
                render.assert_not_called()

    def test_png_uses_the_same_payload_at_the_kind_width(self):
        chart = self._chart()

        response, render = self._mint(self.outsider, {"source": "published", "chart_id": chart.id}, path=MINT_PNG)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "image/png")
        self.assertEqual(response["Content-Disposition"], 'attachment; filename="platform-team-organigrama.png"')
        self.assertEqual(render.call_args.kwargs["width"], 1400)
        self.assertEqual(self.payload["total_nodes"], 2)

    def test_renderer_down_gives_503_and_leaves_no_ticket(self):
        client = APIClient()
        client.force_authenticate(self.leader)
        with patch("apps.reports.export_views.render_url_to_pdf", side_effect=RendererUnavailable("down")):
            response = client.post(MINT, {"kind": KIND, "params": {"source": "live"}}, format="json")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response["Retry-After"], "30")
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_disabled_plugin_is_404_at_mint_and_fetch(self):
        _, token = mint_user_ticket(self.leader, KIND, {"source": "live"})
        Plugin.objects.update_or_create(name="organigrama", defaults={"is_enabled": False})

        minted, render = self._mint(self.leader, {"source": "live"})
        fetched = APIClient().get("/api/exports/data/", {"token": token})

        self.assertEqual(minted.status_code, 404)
        render.assert_not_called()
        self.assertEqual(fetched.status_code, 404)

    def test_view_grant_removed_between_mint_and_fetch_is_refused_at_fetch(self):
        PluginPermission.objects.filter(plugin_name="organigrama", action="view").update(is_public=False)
        _, token = mint_user_ticket(self.employee, KIND, {"source": "live"})

        response = APIClient().get("/api/exports/data/", {"token": token})

        self.assertEqual(response.status_code, 403)
