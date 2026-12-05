import io
import json
import zipfile
from datetime import date, time, timedelta
from decimal import Decimal
from unittest.mock import patch

import openpyxl
from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.leave_management.models import LeaveRequest
from apps.dashboard.models.calendar import PublicHoliday
from apps.overtime.models import Client, OvertimeLog
from apps.standby.models import StandbyLog
from apps.permissions.services.role_service import assign_role
from apps.permissions.models import Role
from apps.plugins.models import Plugin, PluginPermission
from core.utils.timezone_local import business_today

User = get_user_model()
URL = "/api/plugins/ticket_kpi/reports/year-pack/"


def body(response):
    """The ZIP is streamed from a temporary file; PDF and XLSX are plain bodies."""
    return b"".join(response.streaming_content) if response.streaming else response.content


class YearPackSelfExportTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.employee = User.objects.create_user("year_export_employee", password="x")
        self.other = User.objects.create_user("year_export_other", password="x")
        self.client_obj = Client.objects.create(name="Personal Client", code="PC")
        self.year = business_today().year - 1

    def _bundle(self, subject=None, **params):
        response = self.api.get(URL, {"year": self.year, **params})
        self.assertEqual(response.status_code, 200, getattr(response, "data", None))
        self.assertEqual(response["Content-Type"], "application/zip")
        self.assertIn("no-store", response["Cache-Control"])
        self.assertEqual(
            response["Content-Disposition"],
            f'attachment; filename="year-pack-{subject or self.employee.username}-{params.get("year", self.year)}.zip"',
        )
        with zipfile.ZipFile(io.BytesIO(body(response))) as archive:
            return {name: archive.read(name) for name in archive.namelist()}

    def _admin_bundle_of(self, subject):
        self.api.force_authenticate(User.objects.create_user("year_export_admin", password="x", is_staff=True))
        return self._bundle(subject=subject.username, user_id=subject.id)

    def test_a_cross_origin_page_may_read_the_filename_and_availability_headers(self):
        self.api.force_authenticate(self.employee)

        response = self.api.get(URL, {"year": self.year}, HTTP_ORIGIN=settings.CORS_ALLOWED_ORIGINS[0])

        exposed = {name.strip().lower() for name in response["Access-Control-Expose-Headers"].split(",")}
        self.assertGreaterEqual(
            exposed,
            {
                "content-disposition",
                "x-export-has-records",
                "x-export-has-available-sections",
                "x-export-has-unavailable-sections",
            },
        )

    def test_requires_authentication(self):
        response = self.api.get(URL, {"year": self.year})
        self.assertEqual(response.status_code, 401)

    def test_bundle_contains_summary_workbook_and_scope_manifest(self):
        OvertimeLog.objects.create(
            user=self.employee,
            client=self.client_obj,
            date=date(self.year, 2, 2),
            start_time=time(18),
            end_time=time(20),
            hours=Decimal("2"),
            description="employee overtime",
            evidence="ticket-42",
            status="approved",
        )
        StandbyLog.objects.create(
            user=self.employee,
            date=date(self.year, 3, 3),
            start_time=time(0),
            end_time=time(4),
            hours=Decimal("4"),
            description="employee standby",
            evidence="handover-7",
            status="pending",
        )
        LeaveRequest.objects.create(
            user=self.employee,
            request_type="vacation",
            start_date=date(self.year, 4, 1),
            end_date=date(self.year, 4, 2),
            status="approved",
            reason="PRIVATE reason",
        )
        # The other account's row must never appear, even for staff/superuser callers.
        OvertimeLog.objects.create(
            user=self.other,
            client=self.client_obj,
            date=date(self.year, 2, 5),
            hours=Decimal("9"),
            description="OTHER ACCOUNT SECRET",
            status="approved",
        )
        self.api.force_authenticate(self.employee)

        files = self._bundle(subject_id=self.other.id, user=self.other.id)

        self.assertEqual(set(files), {"summary.pdf", "details.xlsx", "manifest.json"})
        manifest = json.loads(files["manifest.json"])
        self.assertEqual(manifest["year"], self.year)
        self.assertEqual(manifest["scope"], "authenticated account only")
        self.assertIn("historical", manifest["coverage"])
        self.assertEqual(manifest["files"], ["summary.pdf", "details.xlsx", "manifest.json"])
        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        self.assertEqual(
            workbook.sheetnames,
            ["Monthly", "Overtime", "Standby", "Leave", "My Records", "Performance", "Documents"],
        )
        self.assertEqual(len(workbook["Monthly"]._charts), 2)
        rows = " ".join(str(cell.value) for sheet in workbook for row in sheet.iter_rows() for cell in row)
        self.assertIn("employee overtime", rows)
        self.assertIn("employee standby", rows)
        self.assertNotIn("OTHER ACCOUNT SECRET", rows)
        self.assertNotIn("PRIVATE reason", rows)
        from pypdf import PdfReader

        self.assertTrue(files["summary.pdf"].startswith(b"%PDF"))
        pdf_text = " ".join(page.extract_text() for page in PdfReader(io.BytesIO(files["summary.pdf"])).pages)
        self.assertIn("Year totals", pdf_text)
        self.assertNotIn("PRIVATE reason", pdf_text)

    def test_spreadsheet_strings_are_stored_as_literal_text(self):
        entry = OvertimeLog.objects.create(
            user=self.employee,
            client=self.client_obj,
            date=date(self.year, 1, 2),
            hours=Decimal("1"),
            description="=1+1",
            status="approved",
        )
        self.api.force_authenticate(self.employee)

        files = self._bundle()
        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=False)
        description = workbook["Overtime"]["G3"]
        self.assertEqual(description.value, "'=1+1")
        self.assertEqual(description.data_type, "s")
        self.assertEqual(entry.description, "=1+1")

    def test_monthly_leave_reconciles_across_both_year_edges(self):
        report_year = self.year
        LeaveRequest.objects.create(
            user=self.employee,
            request_type="sick",
            start_date=date(report_year - 1, 12, 29),
            end_date=date(report_year, 1, 2),
            days_counted=Decimal("5"),
            status="approved",
        )
        LeaveRequest.objects.create(
            user=self.employee,
            request_type="sick",
            start_date=date(report_year, 11, 30),
            end_date=date(report_year + 1, 1, 4),
            days_counted=Decimal("27"),
            status="approved",
        )
        self.api.force_authenticate(self.employee)

        files = self._bundle(year=report_year)

        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        monthly = workbook["Monthly"]
        headers = {cell.value: cell.column for cell in monthly[1]}
        monthly_leave = sum(
            monthly.cell(row, headers["Approved leave days"]).value or 0 for row in range(2, monthly.max_row + 1)
        )
        leave_sheet = workbook["Leave"]
        leave_headers = {cell.value: cell.column for cell in leave_sheet[2]}
        annual_leave = sum(
            leave_sheet.cell(row, leave_headers["Days in reporting year"]).value or 0
            for row in range(3, leave_sheet.max_row + 1)
            if leave_sheet.cell(row, leave_headers["Status"]).value == "approved"
        )
        self.assertEqual(monthly_leave, annual_leave)
        self.assertGreater(monthly_leave, 0)

    def test_monthly_leave_marks_buckets_unavailable_when_frozen_days_do_not_reconcile(self):
        report_year = 2025
        LeaveRequest.objects.create(
            user=self.employee,
            request_type="sick",
            start_date=date(report_year, 1, 30),
            end_date=date(report_year, 2, 3),
            days_counted=Decimal("2"),
            status="approved",
        )
        self.api.force_authenticate(self.employee)

        files = self._bundle(year=report_year)

        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        monthly = workbook["Monthly"]
        headers = {cell.value: cell.column for cell in monthly[1]}
        self.assertEqual(monthly.cell(2, headers["Approved leave days"]).value, "Data unavailable")
        self.assertEqual(monthly.cell(3, headers["Approved leave days"]).value, "Data unavailable")
        self.assertEqual(monthly["A2"].value, "Jan*")
        self.assertEqual(monthly["A3"].value, "Feb*")
        self.assertIn("Leave data unavailable", monthly["I37"].value)

    def test_late_holidays_mark_months_with_zero_recount_as_unavailable(self):
        report_year = 2025
        LeaveRequest.objects.create(
            user=self.employee,
            request_type="vacation",
            start_date=date(report_year, 1, 30),
            end_date=date(report_year, 2, 3),
            days_counted=Decimal("3"),
            status="approved",
        )
        PublicHoliday.objects.bulk_create(
            [
                PublicHoliday(name="Added later", date=date(report_year, 1, 30), is_global=True),
                PublicHoliday(name="Added later", date=date(report_year, 1, 31), is_global=True),
            ]
        )
        self.api.force_authenticate(self.employee)

        files = self._bundle(year=report_year)

        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        monthly = workbook["Monthly"]
        headers = {cell.value: cell.column for cell in monthly[1]}
        self.assertEqual(monthly.cell(2, headers["Approved leave days"]).value, "Data unavailable")
        self.assertEqual(monthly.cell(3, headers["Approved leave days"]).value, "Data unavailable")

    def test_activity_totals_separate_pending_and_approved_and_exclude_rejected(self):
        for hours, status in (("2", "approved"), ("3", "pending"), ("7", "rejected")):
            OvertimeLog.objects.create(
                user=self.employee,
                client=self.client_obj,
                date=date(self.year, 1, 2),
                hours=Decimal(hours),
                status=status,
            )
            StandbyLog.objects.create(
                user=self.employee,
                date=date(self.year, 1, 2),
                hours=Decimal(hours),
                status=status,
            )
        for days, status in (("1.5", "approved"), ("2", "pending"), ("4", "rejected"), ("3", "cancelled")):
            LeaveRequest.objects.create(
                user=self.employee,
                request_type="sick",
                start_date=date(self.year, 1, 6),
                end_date=date(self.year, 1, 6),
                days_counted=Decimal(days),
                status=status,
            )
        self.api.force_authenticate(self.employee)

        files = self._bundle()

        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        monthly = workbook["Monthly"]
        headers = {cell.value: cell.column for cell in monthly[1]}
        self.assertEqual(monthly.cell(2, headers["Approved overtime hours"]).value, 2)
        self.assertEqual(monthly.cell(2, headers["Pending overtime hours"]).value, 3)
        self.assertEqual(monthly.cell(2, headers["Approved standby hours"]).value, 2)
        self.assertEqual(monthly.cell(2, headers["Pending standby hours"]).value, 3)
        self.assertEqual(monthly.cell(2, headers["Approved leave days"]).value, 1.5)
        self.assertEqual(monthly.cell(2, headers["Pending leave days"]).value, 2)
        pdf_text = " ".join(
            page.extract_text() for page in __import__("pypdf").PdfReader(io.BytesIO(files["summary.pdf"])).pages
        )
        self.assertIn("Approved overtime hours: 2", pdf_text)
        self.assertIn("Pending overtime hours: 3", pdf_text)
        self.assertNotIn("Approved overtime hours: 12", pdf_text)

    def test_spreadsheet_removes_openpyxl_illegal_control_characters(self):
        OvertimeLog.objects.create(
            user=self.employee,
            client=self.client_obj,
            date=date(self.year, 1, 2),
            hours=Decimal("1"),
            evidence="ticket\x0bnote",
            status="approved",
        )
        self.api.force_authenticate(self.employee)

        files = self._bundle()

        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        self.assertEqual(workbook["Overtime"]["H3"].value, "ticketnote")

    def test_my_records_includes_approved_pips_that_overlap_the_reporting_year(self):
        from plugins.tl_scorecard.models import PIPRecord

        PIPRecord.objects.create(
            employee=self.employee,
            tl=self.other,
            status="active",
            start_date=date(self.year - 1, 11, 1),
            approved_at=timezone.now(),
            shared_notes="OPEN PIP CROSSES INTO YEAR",
        )
        PIPRecord.objects.create(
            employee=self.employee,
            tl=self.other,
            status="completed",
            start_date=date(self.year - 1, 8, 1),
            closed_on=date(self.year - 1, 12, 31),
            approved_at=timezone.now(),
            shared_notes="CLOSED BEFORE YEAR",
        )
        self.api.force_authenticate(self.employee)

        files = self._bundle()

        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        records = " ".join(str(cell.value) for row in workbook["My Records"].iter_rows() for cell in row)
        self.assertIn("OPEN PIP CROSSES INTO YEAR", records)
        self.assertNotIn("CLOSED BEFORE YEAR", records)

    def test_missing_scorecard_models_leave_other_export_sections_available(self):
        import builtins

        original_import = builtins.__import__

        def import_without_scorecard(name, *args, **kwargs):
            if name == "plugins.tl_scorecard.models":
                raise ImportError("scorecard plugin is unavailable")
            return original_import(name, *args, **kwargs)

        self.api.force_authenticate(self.employee)
        with patch("builtins.__import__", side_effect=import_without_scorecard):
            files = self._bundle()

        self.assertEqual(json.loads(files["manifest.json"])["my_records"], "unavailable")

    def test_export_rejects_row_and_archive_size_limit_overruns(self):
        OvertimeLog.objects.create(
            user=self.employee,
            client=self.client_obj,
            date=date(self.year, 1, 2),
            hours=Decimal("1"),
            status="approved",
        )
        self.api.force_authenticate(self.employee)
        with patch("apps.dashboard.year_pack.MAX_ROWS_PER_SOURCE", 0):
            row_response = self.api.get(URL, {"year": self.year})
        self.assertEqual(row_response.status_code, 400)

        with patch("apps.dashboard.year_pack.MAX_ARCHIVE_BYTES", 1):
            size_response = self.api.get(URL, {"year": self.year})
        self.assertEqual(size_response.status_code, 400)

    def test_hbpr_only_and_pure_hr_cannot_call_the_endpoint(self):
        permission = PluginPermission.objects.get(plugin_name="ticket_kpi", action="view")
        permission.denied_roles.set(Role.objects.filter(code="hbpr"))
        for role in ("hbpr", "hr"):
            with self.subTest(role=role):
                user = User.objects.create_user(f"year_export_refused_{role}", password="x")
                assign_role(user, role)
                self.api.force_authenticate(user)
                self.assertEqual(self.api.get(URL, {"year": self.year}).status_code, 403)

    def test_all_unavailable_sections_are_distinguishable_from_an_empty_available_report(self):
        hbpr = User.objects.create_user("year_export_hbpr_empty", password="x")
        assign_role(hbpr, "hbpr")
        self.api.force_authenticate(User.objects.create_user("year_export_admin2", password="x", is_staff=True))

        response = self.api.get(URL, {"year": self.year, "user_id": hbpr.id})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["X-Export-Has-Available-Sections"], "false")
        self.assertEqual(response["X-Export-Has-Unavailable-Sections"], "true")

    def test_pure_hr_does_not_receive_personal_overtime_or_standby_sections(self):
        hr = User.objects.create_user("year_export_hr", password="x")
        assign_role(hr, "hr")
        assign_role(hr, "hr")
        OvertimeLog.objects.create(
            user=hr,
            client=self.client_obj,
            date=date(self.year, 1, 2),
            hours=Decimal("3"),
            description="hidden personal OT",
            status="approved",
        )
        files = self._admin_bundle_of(hr)

        manifest = json.loads(files["manifest.json"])
        self.assertEqual(manifest["sources"]["overtime"], "unavailable")
        self.assertEqual(manifest["sources"]["standby"], "unavailable")
        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        self.assertEqual(workbook["Monthly"]["B2"].value, "Unavailable")
        self.assertEqual(len(workbook["Monthly"]._charts), 1)
        self.assertNotIn("hidden personal OT", str(workbook["Overtime"].values))
        self.assertEqual(workbook["My Records"]["B1"].value, "excluded")
        from pypdf import PdfReader

        rectangles = []
        text_positions = []
        headings = {}

        def before_operand(operator, operands, cm, tm):
            if operator == b"re":
                rectangles.append((float(operands[1]), float(operands[1] + operands[3])))

        def visit_text(text, cm, tm, font_dict, font_size):
            text_positions.append((text.strip(), tm[5]))
            if "Monthly activity - hours" in text:
                headings["hours"] = tm[5]
            if "Monthly leave days" in text:
                headings["leave"] = tm[5]

        page = PdfReader(io.BytesIO(files["summary.pdf"])).pages[0]
        page.extract_text(visitor_operand_before=before_operand, visitor_text=visit_text)
        pdf_text = " ".join(text for text, _ in text_positions)
        self.assertIn("Unavailable for your account", pdf_text)
        self.assertEqual(len(rectangles), 12 * 2 + 2)
        month_labels = {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"}
        self.assertFalse(
            any(
                text in month_labels and headings["leave"] < position < headings["hours"]
                for text, position in text_positions
            )
        )

    def test_disabled_scorecard_keeps_personal_dashboard_export_and_marks_my_records_unavailable(self):
        Plugin.objects.update_or_create(name="tl_scorecard", defaults={"is_enabled": False})
        self.api.force_authenticate(self.employee)

        files = self._bundle()

        self.assertEqual(json.loads(files["manifest.json"])["my_records"], "unavailable")
        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        self.assertEqual(workbook["My Records"]["B1"].value, "unavailable")

    def test_manager_and_line_manager_roles_keep_only_their_own_dashboard_rows(self):
        assign_role(self.employee, "italian_tl")
        assign_role(self.employee, "albanian_tl")
        OvertimeLog.objects.create(
            user=self.employee,
            client=self.client_obj,
            date=date(self.year, 1, 2),
            hours=Decimal("2"),
            description="own leader entry",
            status="approved",
        )
        OvertimeLog.objects.create(
            user=self.other,
            client=self.client_obj,
            date=date(self.year, 1, 2),
            hours=Decimal("8"),
            description="direct report entry",
            status="approved",
        )
        self.api.force_authenticate(self.employee)

        files = self._bundle()

        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        rows = list(workbook["Overtime"].values)
        self.assertIn("own leader entry", str(rows))
        self.assertNotIn("direct report entry", str(rows))

    def test_unknown_subject_parameters_never_widen_the_export(self):
        OvertimeLog.objects.create(
            user=self.other,
            client=self.client_obj,
            date=date(self.year, 1, 2),
            hours=Decimal("8"),
            description="not the caller's row",
            status="approved",
        )
        for user in (
            User.objects.create_user("year_export_staff", password="x", is_staff=True),
            User.objects.create_superuser("year_export_root", password="x"),
        ):
            with self.subTest(username=user.username):
                self.api.force_authenticate(user)
                files = self._bundle(subject=user.username, subject_id=self.other.id)
                workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
                self.assertNotIn("not the caller's row", str(list(workbook["Overtime"].values)))

    def test_hbpr_only_gets_unavailable_sections_without_source_counts_or_rows(self):
        hbpr = User.objects.create_user("year_export_hbpr", password="x")
        assign_role(hbpr, "hbpr")
        for model, fields in (
            (OvertimeLog, {"client": self.client_obj, "hours": Decimal("2"), "description": "blocked OT"}),
            (StandbyLog, {"hours": Decimal("3"), "description": "blocked standby"}),
        ):
            model.objects.create(user=hbpr, date=date(self.year, 1, 2), status="approved", **fields)
        files = self._admin_bundle_of(hbpr)

        manifest = json.loads(files["manifest.json"])
        self.assertEqual(
            manifest["sources"],
            {
                "overtime": "unavailable",
                "standby": "unavailable",
                "leave": "unavailable",
            },
        )
        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        self.assertEqual(workbook["Monthly"]["B2"].value, "Unavailable")
        self.assertEqual(workbook["Monthly"]["C2"].value, "Unavailable")
        self.assertEqual(len(workbook["Monthly"]._charts), 0)
        self.assertEqual(workbook["Overtime"].max_row, 2)
        self.assertEqual(workbook["Standby"].max_row, 2)
        from pypdf import PdfReader

        rectangles = []
        text_positions = []

        def before_operand(operator, operands, cm, tm):
            if operator == b"re":
                rectangles.append((float(operands[1]), float(operands[1] + operands[3])))

        def visit_text(text, cm, tm, font_dict, font_size):
            text_positions.append((text.strip(), tm[5]))

        page = PdfReader(io.BytesIO(files["summary.pdf"])).pages[0]
        page.extract_text(visitor_operand_before=before_operand, visitor_text=visit_text)
        pdf_text = " ".join(text for text, _ in text_positions)
        self.assertIn("Unavailable for your account", pdf_text)
        self.assertEqual(rectangles, [])
        month_labels = {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"}
        self.assertFalse(any(text in month_labels for text, _ in text_positions))

    def test_my_records_contains_only_employee_visible_and_shared_fields(self):
        from plugins.tl_scorecard.models import (
            EPRCycle,
            EPRGoal,
            EPRStageRecord,
            OneOnOnePlan,
            OneOnOneSkip,
            PIPRecord,
        )

        PIPRecord.objects.create(
            employee=self.employee,
            tl=self.other,
            status="active",
            start_date=date(self.year, 2, 1),
            approved_at=timezone.now(),
            shared_notes="SHARED PIP TEXT",
            notes="PRIVATE PIP NOTES",
            status_note="PRIVATE PIP DECISION REASON",
            reference_url="https://example.test/pip",
        )
        cycle = EPRCycle.objects.create(user=self.employee, year=self.year)
        EPRGoal.objects.create(cycle=cycle, description="VISIBLE EPR GOAL")
        EPRStageRecord.objects.create(
            cycle=cycle,
            stage="mid_year",
            summary="SHARED EPR SUMMARY",
            shared_with_employee=True,
            recorded_by=self.other,
            reference_url="https://example.test/shared-epr",
        )
        EPRStageRecord.objects.create(
            cycle=cycle,
            stage="goal_setting",
            summary="PRIVATE EPR SUMMARY",
            shared_with_employee=False,
            recorded_by=self.other,
            reference_url="https://example.test/private-epr",
        )
        OneOnOnePlan.objects.create(
            leader=self.other,
            employee=self.employee,
            cadence="weekly",
            cadence_day_of_week=2,
            effective_from=date(self.year, 1, 1),
        )
        OneOnOneSkip.objects.create(
            leader=self.other,
            employee=self.employee,
            slot_date=date(self.year, 2, 3),
            reason="PRIVATE SKIP REASON",
        )
        self.api.force_authenticate(self.employee)

        files = self._bundle()

        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        records = " ".join(str(cell.value) for row in workbook["My Records"].iter_rows() for cell in row)
        self.assertIn("SHARED PIP TEXT", records)
        self.assertIn("VISIBLE EPR GOAL", records)
        self.assertIn("SHARED EPR SUMMARY", records)
        self.assertNotIn("PRIVATE PIP NOTES", records)
        self.assertNotIn("PRIVATE PIP DECISION REASON", records)
        self.assertNotIn("PRIVATE EPR SUMMARY", records)
        self.assertNotIn("PRIVATE SKIP REASON", records)
        self.assertNotIn("Weekly", records)
        self.assertNotIn("example.test", records)

    def test_standalone_pdf_and_xlsx_downloads_use_the_subject_filename(self):
        self.api.force_authenticate(self.employee)

        pdf = self.api.get(URL, {"year": self.year, "file": "pdf"})
        xlsx = self.api.get(URL, {"year": self.year, "file": "xlsx"})

        self.assertEqual(pdf.status_code, 200)
        self.assertEqual(pdf["Content-Type"], "application/pdf")
        self.assertEqual(pdf["Content-Disposition"], f'attachment; filename="year-pack-{self.employee.username}-{self.year}.pdf"')
        self.assertTrue(body(pdf).startswith(b"%PDF"))
        self.assertIn("no-store", pdf["Cache-Control"])
        self.assertEqual(xlsx.status_code, 200)
        self.assertEqual(
            xlsx["Content-Type"],
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        self.assertEqual(xlsx["Content-Disposition"], f'attachment; filename="year-pack-{self.employee.username}-{self.year}.xlsx"')
        self.assertIn("no-store", xlsx["Cache-Control"])
        openpyxl.load_workbook(io.BytesIO(body(xlsx)), data_only=True)

    def test_rejects_unknown_export_format(self):
        self.api.force_authenticate(self.employee)

        response = self.api.get(URL, {"year": self.year, "file": "csv"})

        self.assertEqual(response.status_code, 400)

    def test_rejects_invalid_years(self):
        self.api.force_authenticate(self.employee)
        for value in ("abc", str(business_today().year + 1), "1899"):
            with self.subTest(year=value):
                response = self.api.get(URL, {"year": value})
                self.assertEqual(response.status_code, 400)

    def test_default_year_uses_the_business_year_and_is_marked_provisional(self):
        self.api.force_authenticate(self.employee)

        response = self.api.get(URL)

        self.assertEqual(response.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(body(response))) as archive:
            manifest = json.loads(archive.read("manifest.json"))
        self.assertEqual(manifest["year"], business_today().year)
        self.assertEqual(manifest["coverage"], "year to date (provisional)")
        self.assertEqual(response["X-Export-Has-Records"], "false")

    def test_partial_source_availability_is_reported_without_source_counts(self):
        hr = User.objects.create_user("year_pack_hr_partial", password="x")
        assign_role(hr, "hr")
        admin = User.objects.create_user("year_pack_partial_admin", password="x", is_staff=True)
        self.api.force_authenticate(admin)

        response = self.api.get(URL, {"year": self.year, "user_id": hr.id})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["X-Export-Has-Available-Sections"], "true")
        self.assertEqual(response["X-Export-Has-Unavailable-Sections"], "true")

    def test_pdf_chart_bars_stay_below_report_text(self):
        OvertimeLog.objects.create(
            user=self.employee,
            client=self.client_obj,
            date=date(self.year, 1, 2),
            hours=Decimal("8"),
            status="approved",
        )
        LeaveRequest.objects.create(
            user=self.employee,
            request_type="sick",
            start_date=date(self.year, 1, 6),
            end_date=date(self.year, 1, 6),
            days_counted=Decimal("1"),
            status="approved",
        )
        self.api.force_authenticate(self.employee)
        files = self._bundle()

        from pypdf import PdfReader
        from reportlab.lib.units import mm

        rectangles = []
        headings = {}
        extracted_text = []

        def before_operand(operator, operands, cm, tm):
            if operator == b"re":
                rectangles.append((float(operands[1]), float(operands[1] + operands[3])))

        def visit_text(text, cm, tm, font_dict, font_size):
            extracted_text.append(text)
            if "Monthly activity - hours" in text:
                headings["Monthly activity - hours"] = tm[5]
            if "Monthly leave days" in text:
                headings["Monthly leave days"] = tm[5]

        pdf = PdfReader(io.BytesIO(files["summary.pdf"]))
        for page in pdf.pages:
            page.extract_text(visitor_operand_before=before_operand, visitor_text=visit_text)

        self.assertEqual(set(headings), {"Monthly activity - hours", "Monthly leave days"})
        self.assertEqual(len(rectangles), 12 * 4 + 4 + 12 * 2 + 2)
        hours_rectangles = rectangles[: 12 * 4]
        leave_rectangles = rectangles[12 * 4 + 4 : 12 * 4 + 4 + 12 * 2]
        self.assertLess(max(top for _, top in hours_rectangles), headings["Monthly activity - hours"])
        self.assertLess(max(top for _, top in leave_rectangles), headings["Monthly leave days"])
        self.assertIn("Monthly activity - hours", " ".join(extracted_text))
        self.assertIn("Monthly leave days", " ".join(extracted_text))

        first_page = {}

        def visit_first_page(text, cm, tm, font_dict, font_size):
            if text.startswith("Overtime: "):
                first_page["availability"] = tm[5]
            if "Monthly activity - hours" in text:
                first_page["hours"] = tm[5]

        PdfReader(io.BytesIO(files["summary.pdf"])).pages[0].extract_text(visitor_text=visit_first_page)
        self.assertGreaterEqual(first_page["availability"] - first_page["hours"], 12 * mm - 0.5)

    def test_pdf_shows_employee_name_my_records_and_literal_shared_note(self):
        from plugins.tl_scorecard.models import PIPRecord
        from pypdf import PdfReader

        named = User.objects.create_user(
            "year_pack_named", password="x", first_name="Ada", last_name="Lovelace"
        )
        PIPRecord.objects.create(
            employee=named,
            tl=self.other,
            status="active",
            start_date=date(self.year, 2, 1),
            approved_at=timezone.now(),
            shared_notes="- follow up weekly",
        )
        self.api.force_authenticate(named)

        files = self._bundle(subject="ada-lovelace")
        pdf_text = " ".join(page.extract_text() for page in PdfReader(io.BytesIO(files["summary.pdf"])).pages)

        self.assertIn("Employee: Ada Lovelace", pdf_text)
        self.assertIn("My Records", pdf_text)
        self.assertIn("- follow up weekly", pdf_text)
        self.assertNotIn("'- follow up", pdf_text)

    def test_pdf_monthly_charts_have_labelled_y_axis_and_values_table(self):
        from pypdf import PdfReader

        OvertimeLog.objects.create(
            user=self.employee,
            client=self.client_obj,
            date=date(self.year, 1, 2),
            hours=Decimal("8"),
            status="approved",
        )
        self.api.force_authenticate(self.employee)
        files = self._bundle()
        fragments = [
            text.strip()
            for page in PdfReader(io.BytesIO(files["summary.pdf"])).pages
            for text in (page.extract_text() or "").splitlines()
        ]

        self.assertIn("8h", fragments)
        self.assertIn("8", fragments)
        self.assertGreaterEqual(fragments.count("Jan"), 2)

    def test_leave_sheet_uses_display_labels_for_leave_types(self):
        first_monday = date(self.year, 5, 1)
        first_monday += timedelta(days=(7 - first_monday.weekday()) % 7)
        for offset, request_type in enumerate(("recovery_holiday", "sick")):
            LeaveRequest.objects.create(
                user=self.employee,
                request_type=request_type,
                start_date=first_monday + timedelta(days=offset),
                end_date=first_monday + timedelta(days=offset),
                days_counted=Decimal("1"),
                status="approved",
            )
        self.api.force_authenticate(self.employee)

        files = self._bundle()
        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        leave_types = [row[0].value for row in workbook["Leave"].iter_rows(min_row=3)]

        self.assertIn("Recovery Holiday", leave_types)
        self.assertIn("Sick Leave", leave_types)
        self.assertNotIn("recovery_holiday", leave_types)

    def test_current_year_my_records_exclude_pips_starting_after_today(self):
        from plugins.tl_scorecard.models import PIPRecord

        today = date(self.year + 1, 6, 15)
        for start, note in (
            (date(today.year, 1, 1), "EARLIER PIP IN YEAR"),
            (today + timedelta(days=10), "FUTURE PIP IN YEAR"),
        ):
            PIPRecord.objects.create(
                employee=self.employee,
                tl=self.other,
                status="active",
                start_date=start,
                approved_at=timezone.now(),
                shared_notes=note,
            )
        self.api.force_authenticate(self.employee)

        with patch("plugins.ticket_kpi.viewsets.business_today", return_value=today):
            files = self._bundle(year=today.year)

        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        records = " ".join(str(cell.value) for row in workbook["My Records"].iter_rows() for cell in row)
        self.assertIn("EARLIER PIP IN YEAR", records)
        self.assertNotIn("FUTURE PIP IN YEAR", records)

    def test_my_records_note_formula_is_escaped_in_xlsx_but_literal_in_pdf(self):
        from plugins.tl_scorecard.models import PIPRecord
        from pypdf import PdfReader

        PIPRecord.objects.create(
            employee=self.employee,
            tl=self.other,
            status="active",
            start_date=date(self.year, 2, 1),
            approved_at=timezone.now(),
            shared_notes="=1+1",
        )
        self.api.force_authenticate(self.employee)
        files = self._bundle()

        workbook = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]), data_only=True)
        values = [cell.value for row in workbook["My Records"].iter_rows() for cell in row]
        fragments = [
            text.strip()
            for page in PdfReader(io.BytesIO(files["summary.pdf"])).pages
            for text in (page.extract_text() or "").splitlines()
        ]

        self.assertIn("'=1+1", values)
        self.assertIn("=1+1", fragments)
        self.assertNotIn("'=1+1", fragments)

    def test_safe_text_escapes_leading_tab_and_carriage_return_formulas(self):
        from apps.dashboard.year_pack import _safe_text

        self.assertEqual(_safe_text("\tx"), "'\tx")
        self.assertEqual(_safe_text("\rx"), "'\rx")
        self.assertEqual(_safe_text("\t=1+1"), "'\t=1+1")
        self.assertEqual(_safe_text("  =1+1"), "'  =1+1")
        self.assertEqual(_safe_text("plain"), "plain")

    def test_pdf_my_records_header_is_not_orphaned_at_page_bottom(self):
        from plugins.tl_scorecard.models import PIPRecord
        from pypdf import PdfReader

        for index in range(80):
            PIPRecord.objects.create(
                employee=self.employee,
                tl=self.other,
                status="active",
                start_date=date(self.year, 2, 1),
                approved_at=timezone.now(),
                shared_notes=f"ROW-{index:03d} shared note",
            )
        self.api.force_authenticate(self.employee)

        files = self._bundle()

        for page in PdfReader(io.BytesIO(files["summary.pdf"])).pages:
            lines = (page.extract_text() or "").splitlines()
            if "My Records" in (line.strip() for line in lines):
                self.assertTrue(any("ROW-" in line for line in lines), "My Records heading orphaned from its rows")

    def test_pdf_my_records_paginate_without_losing_rows(self):
        from plugins.tl_scorecard.models import PIPRecord
        from pypdf import PdfReader

        for index in range(80):
            PIPRecord.objects.create(
                employee=self.employee,
                tl=self.other,
                status="active",
                start_date=date(self.year, 2, 1),
                approved_at=timezone.now(),
                shared_notes=f"ROW-{index:03d} shared note",
            )
        self.api.force_authenticate(self.employee)
        files = self._bundle()

        pdf_text = " ".join(page.extract_text() for page in PdfReader(io.BytesIO(files["summary.pdf"])).pages)
        self.assertGreater(len(PdfReader(io.BytesIO(files["summary.pdf"])).pages), 1)
        for index in range(80):
            self.assertIn(f"ROW-{index:03d}", pdf_text)
        self.assertIn("My Records (continued)", pdf_text)

    def test_pdf_long_my_records_note_is_split_line_by_line_inside_the_page(self):
        from plugins.tl_scorecard.models import PIPRecord
        from pypdf import PdfReader
        from reportlab.lib.units import mm

        PIPRecord.objects.create(
            employee=self.employee,
            tl=self.other,
            status="active",
            start_date=date(self.year, 2, 1),
            approved_at=timezone.now(),
            shared_notes=("lorem ipsum dolor sit amet " * 147) + "END-OF-LONG-NOTE-MARKER",
        )
        self.api.force_authenticate(self.employee)
        files = self._bundle()
        pages = PdfReader(io.BytesIO(files["summary.pdf"])).pages
        y_positions = []

        def visit_text(text, cm, tm, font_dict, font_size):
            if text.strip():
                y_positions.append(tm[5])

        for page in pages:
            page.extract_text(visitor_text=visit_text)
        self.assertGreaterEqual(len(pages), 2)
        self.assertGreaterEqual(min(y_positions), 19 * mm)
        self.assertIn("END-OF-LONG-NOTE-MARKER", " ".join(page.extract_text() for page in pages))

    def test_wrap_text_breaks_unspaced_tokens_to_fit_the_column(self):
        from reportlab.lib.units import mm
        from reportlab.pdfbase.pdfmetrics import stringWidth

        from apps.dashboard.year_pack import _wrap_text

        url = "https://example.com/" + "a" * 90
        col_width = 68 * mm
        lines = _wrap_text(url, "Helvetica", 9, col_width)

        self.assertGreater(len(lines), 1)
        self.assertEqual("".join(lines), url)
        for line in lines:
            self.assertLessEqual(stringWidth(line, "Helvetica", 9), col_width)

    def test_monthly_metadata_columns_are_sized_and_filter_stays_on_table(self):
        self.api.force_authenticate(self.employee)
        files = self._bundle()
        monthly = openpyxl.load_workbook(io.BytesIO(files["details.xlsx"]))["Monthly"]

        self.assertGreaterEqual(monthly.column_dimensions["I"].width, 20)
        self.assertGreaterEqual(monthly.column_dimensions["J"].width, 20)
        self.assertEqual(monthly.auto_filter.ref, "A1:G13")
