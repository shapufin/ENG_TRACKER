"""Exporting another person's year pack, and what the pack holds from Ticket KPI."""

import io
import json
import shutil
import tempfile
import zipfile
from datetime import date
from decimal import Decimal
from unittest.mock import patch

import openpyxl
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.overtime.models import Client, OvertimeLog
from apps.plugins.models import Plugin
from apps.permissions.services.role_service import assign_role
from apps.standby.models import StandbyLog
from core.utils.timezone_local import business_today
from plugins.audit_log.models import AuditLog
from plugins.ticket_kpi.models import KPIEvidence, MonthlyKPI
from plugins.tl_scorecard.models import PIPRecord

URL = "/api/plugins/ticket_kpi/reports/year-pack/"


class YearPackAccessTests(TestCase):
    def setUp(self):
        media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)
        override = override_settings(MEDIA_ROOT=media)
        override.enable()
        self.addCleanup(override.disable)
        render = patch("apps.reports.export_views.render_url_to_pdf", return_value=b"%PDF-1.4\n%%EOF\n")
        render.start()
        self.addCleanup(render.stop)
        self.api = APIClient()
        self.year = business_today().year - 1
        self.client_obj = Client.objects.create(name="Pack Client", code="PKC")
        self.leader = self._user("pack_leader", "albanian_tl")
        self.member = self._user("pack_member", leader=self.leader, first_name="Jane", last_name="Doe")

    def _user(self, username, *roles, leader=None, **extra):
        user = User.objects.create_user(username, password="x", **extra)
        for role in roles:
            assign_role(user, role)
        if leader:
            user.profile.albanian_tl = leader
            user.profile.save()
        return user

    def _get(self, viewer, subject=None, **params):
        self.api.force_authenticate(viewer)
        query = {"year": self.year, **params}
        if subject is not None:
            query["user_id"] = subject.id
        return self.api.get(URL, query)

    def _files(self, response):
        self.assertEqual(response.status_code, 200, getattr(response, "data", None))
        with zipfile.ZipFile(io.BytesIO(b"".join(response.streaming_content))) as archive:
            return {name: archive.read(name) for name in archive.namelist()}

    def _zip(self, viewer, subject=None):
        return self._files(self._get(viewer, subject))

    def _sheet(self, files, title):
        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        return str(list(workbook[title].values))

    def _documents(self, files):
        return {name: data for name, data in files.items() if name.startswith("documents/")}

    def _evidence(self, status, name, year=None, description=""):
        return KPIEvidence.objects.create(
            user=self.member,
            month=date(year or self.year, 3, 1),
            status=status,
            description=description,
            file=SimpleUploadedFile(name, name.encode()),
        )

    def _overtime(self, description, **fields):
        return OvertimeLog.objects.create(
            user=self.member,
            client=self.client_obj,
            date=date(self.year, 2, 2),
            hours=Decimal("2"),
            description=description,
            **fields,
        )

    def _standby(self, description, **fields):
        return StandbyLog.objects.create(
            user=self.member,
            date=date(self.year, 2, 2),
            hours=Decimal("2"),
            description=description,
            **fields,
        )

    def test_line_manager_exports_a_team_member_under_the_members_name(self):
        self._overtime("member work", status="pending")
        response = self._get(self.leader, self.member)
        files = self._files(response)
        self.assertEqual(
            response["Content-Disposition"], f'attachment; filename="year-pack-jane-doe-{self.year}.zip"'
        )
        self.assertIn("member work", self._sheet(files, "Overtime"))
        manifest = json.loads(files["manifest.json"])
        self.assertEqual(manifest["subject"], "Jane Doe")
        self.assertIn("another account", manifest["scope"])

    def test_outsiders_and_unknown_ids_get_the_same_refusal(self):
        outsider = self._user("pack_outsider_leader", "albanian_tl")
        colleague = self._user("pack_colleague", leader=self.leader)
        responses = [self._get(outsider, self.member), self._get(colleague, self.member)]
        responses.append(self._get(self.leader, user_id=999999))
        self.assertEqual({r.status_code for r in responses}, {403})
        self.assertEqual(len({json.dumps(r.json(), sort_keys=True) for r in responses}), 1)

    def test_a_manager_is_never_a_line_managers_target(self):
        manager = self._user("pack_manager", "italian_tl", leader=self.leader)
        self.assertEqual(self._get(self.leader, manager).status_code, 403)

    def test_non_numeric_user_id_is_rejected(self):
        self.assertEqual(self._get(self.leader, user_id="abc").status_code, 400)

    def test_a_line_manager_gets_only_the_overtime_rows_they_own(self):
        former = self._user("pack_former_leader", "albanian_tl")
        self._user("pack_former_report", leader=former)
        self._overtime("decided by former leader", status="approved", approved_by=former)
        self._overtime("still pending", status="pending")

        files = self._zip(self.leader, self.member)
        self.assertIn("still pending", self._sheet(files, "Overtime"))
        self.assertNotIn("decided by former leader", self._sheet(files, "Overtime"))
        self.assertIn("rows owned by the exporter", json.loads(files["manifest.json"])["scope"])

        admin = self._user("pack_admin", is_staff=True)
        self.assertIn("decided by former leader", self._sheet(self._zip(admin, self.member), "Overtime"))

    def test_a_line_manager_gets_only_the_standby_rows_they_own(self):
        former = self._user("pack_former_standby_leader", "albanian_tl")
        self._user("pack_former_standby_report", leader=former)
        self._standby("decided by former leader", status="approved", approved_by=former)
        self._standby("still pending", status="pending")

        files = self._zip(self.leader, self.member)

        self.assertIn("still pending", self._sheet(files, "Standby"))
        self.assertNotIn("decided by former leader", self._sheet(files, "Standby"))

    def test_disabled_ticket_kpi_plugin_refuses_year_pack(self):
        Plugin.objects.update_or_create(
            name="ticket_kpi",
            defaults={"verbose_name": "Performance Metrics", "version": "1.0.0", "is_enabled": False},
        )

        self.assertEqual(self._get(self.member).status_code, 403)

    def test_hr_who_may_view_anyone_gets_every_row(self):
        hr_leader = self._user("pack_hr_leader", "hr", "albanian_tl")
        self._overtime("decided by member leader", status="approved", approved_by=self.leader)
        files = self._zip(hr_leader, self.member)
        self.assertIn("decided by member leader", self._sheet(files, "Overtime"))

    def test_my_records_stay_out_of_another_persons_pack(self):
        PIPRecord.objects.create(
            employee=self.member,
            tl=self.leader,
            start_date=date(self.year, 1, 10),
            approved_at=timezone.now(),
            shared_notes="SHARED PIP NOTE",
        )
        own = self._zip(self.member)
        self.assertIn("SHARED PIP NOTE", self._sheet(own, "My Records"))
        other = self._zip(self.leader, self.member)
        self.assertNotIn("SHARED PIP NOTE", self._sheet(other, "My Records"))
        self.assertEqual(json.loads(other["manifest.json"])["my_records"], "excluded")

    def test_own_pack_holds_every_document_status_and_only_the_chosen_year(self):
        items = [self._evidence(status, f"{status}.pdf") for status in ("approved", "pending", "rejected")]
        self._evidence("approved", "older.pdf", year=self.year - 1)

        files = self._zip(self.member)

        documents = self._documents(files)
        self.assertEqual(
            set(documents),
            {
                f"documents/{self.year}-03/{item.status}/{item.id}-{item.file.name.rsplit('/', 1)[-1]}"
                for item in items
            },
        )
        self.assertIn(b"approved.pdf", documents.values())
        self.assertEqual(sorted(json.loads(files["manifest.json"])["files"]), sorted(files))

    def test_another_persons_pack_holds_approved_documents_only(self):
        self._evidence("approved", "approved.pdf", description="=HYPERLINK(1)")
        self._evidence("pending", "pending.pdf", description="PENDING DOC")
        self._evidence("rejected", "rejected.pdf", description="REJECTED DOC")

        files = self._zip(self.leader, self.member)

        self.assertEqual(len(self._documents(files)), 1)
        index = self._sheet(files, "Documents")
        self.assertNotIn("PENDING DOC", index)
        self.assertNotIn("REJECTED DOC", index)
        self.assertIn("'=HYPERLINK(1)", index)

    def test_a_document_missing_on_disk_is_listed_not_fatal(self):
        item = self._evidence("approved", "gone.pdf")
        item.file.storage.delete(item.file.name)

        files = self._zip(self.member)

        self.assertFalse(self._documents(files))
        self.assertEqual(len(json.loads(files["manifest.json"])["missing_documents"]), 1)
        self.assertIn("missing", self._sheet(files, "Documents"))

    def test_documents_over_the_size_limit_are_refused_before_anything_is_built(self):
        self._evidence("approved", "big.pdf")
        with patch("apps.dashboard.year_pack.MAX_ARCHIVE_BYTES", 3), patch(
            "apps.dashboard.year_pack._collect_year"
        ) as collect:
            response = self._get(self.member)
        self.assertEqual(response.status_code, 400)
        collect.assert_not_called()

    def test_performance_figures_are_in_the_workbook(self):
        MonthlyKPI.objects.create(
            user=self.member,
            month=date(self.year, 3, 1),
            total_tickets=17,
            closed_tickets=15,
            open_tickets=2,
            sla_compliance_pct=93.5,
        )
        sheet = self._sheet(self._zip(self.leader, self.member), "Performance")
        self.assertIn("17", sheet)
        self.assertIn("93.5", sheet)

    def test_only_exports_of_another_account_are_audited(self):
        self._zip(self.member)
        self.assertFalse(AuditLog.objects.filter(action="export").exists())
        self._zip(self.leader, self.member)
        row = AuditLog.objects.get(action="export")
        self.assertEqual(row.user, self.leader)
        self.assertIn(str(self.member.id), row.description)
