"""One account's year of records as a PDF, an XLSX or a ZIP.

Core owns the dataset, the file formats and the response contract. It never decides who may
export whom and knows nothing about plugin data: the caller passes the row scope, and any
extra sheets and documents (``plugins/ticket_kpi/year_pack.py``).
"""

import io
import json
import math
import shutil
import tempfile
import zipfile
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

import openpyxl
from openpyxl.chart import BarChart, Reference
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas
from django.db.models import Q
from django.http import FileResponse
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.leave_management.models import LeaveRequest
from apps.overtime.models import OvertimeLog
from apps.standby.models import StandbyLog
from core.mixins.permissions import is_hbpr_only, is_hr_only
from core.utils.timezone_local import business_tz

MAX_ROWS_PER_SOURCE = 5000
MAX_ARCHIVE_BYTES = 20 * 1024 * 1024
SPOOL_BYTES = 5 * 1024 * 1024
YEAR_MIN = 2000


@dataclass(frozen=True)
class PackSheet:
    """An extra workbook sheet; ``summary`` lines are also printed in the PDF."""

    title: str
    header: list
    rows: list
    summary: tuple = ()


@dataclass(frozen=True)
class PackDocument:
    """A file copied into the ZIP under ``name``."""

    name: str
    size: int
    open: Callable


def _size_limit_error():
    return ValidationError({"detail": "The generated file exceeds the download size limit."}, code="limit")


def bounded_rows(queryset):
    rows = list(queryset[: MAX_ROWS_PER_SOURCE + 1])
    if len(rows) > MAX_ROWS_PER_SOURCE:
        raise ValidationError({"detail": "This year contains too many records to export at once."}, code="limit")
    return rows


def _cell(value):
    if isinstance(value, str):
        return _safe_text(value)
    return "" if value is None else value


def _safe_text(value):
    """Keep user-provided strings literal in spreadsheets and bounded in files."""
    text = _clean_text(value)
    if text.startswith(("\t", "\r")) or text.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + text
    return text


def _clean_text(value):
    """Strip unsupported characters and bound the length without formula escaping."""
    text = "" if value is None else str(value)
    text = ILLEGAL_CHARACTERS_RE.sub("", text)
    return text[:4000]


def _date_text(value):
    return value.isoformat() if value else ""


def _time_text(value):
    return value.strftime("%H:%M") if value else ""


def _month_label(month):
    return date(month[0], month[1], 1).strftime("%b")


def _visible_records(user, year, end):
    """A strict employee-visible whitelist from the existing My Records sources."""
    from apps.plugins.models import Plugin

    if is_hr_only(user) or is_hbpr_only(user) or Plugin.objects.filter(name="tl_scorecard", is_enabled=False).exists():
        return {"availability": "unavailable", "items": []}

    try:
        from plugins.tl_scorecard.models import EPRCycle, EPRGoal, EPRStageRecord, PIPRecord
    except ImportError:
        return {"availability": "unavailable", "items": []}

    pips = bounded_rows(
        PIPRecord.objects.filter(
            employee_id=user.id,
            approved_at__isnull=False,
            start_date__lte=end,
        )
        .filter(Q(closed_on__isnull=True) | Q(closed_on__gte=date(year, 1, 1)))
        .order_by("start_date", "id")
    )
    cycle = EPRCycle.objects.filter(user_id=user.id, year=year).first()
    epr_cycles = [cycle] if cycle else []
    cycle_ids = [cycle.id for cycle in epr_cycles]
    goals = list(EPRGoal.objects.filter(cycle_id__in=cycle_ids).order_by("id")[: MAX_ROWS_PER_SOURCE + 1])
    shared_stage_records = list(
        EPRStageRecord.objects.filter(cycle_id__in=cycle_ids, shared_with_employee=True).order_by("id")[
            : MAX_ROWS_PER_SOURCE + 1
        ]
    )
    if len(goals) > MAX_ROWS_PER_SOURCE or len(shared_stage_records) > MAX_ROWS_PER_SOURCE:
        raise ValidationError({"detail": "This year contains too many records to export at once."}, code="limit")

    items = []
    for pip in pips:
        items.append(
            {
                "record_type": "Improvement plan",
                "date": _date_text(pip.start_date),
                "status": _clean_text(pip.status),
                "shared_text": _clean_text(pip.shared_notes),
            }
        )
    for cycle in epr_cycles:
        for stage, completed_at in (
            ("Goal setting", cycle.goal_setting_completed_at),
            ("Mid-year", cycle.mid_year_completed_at),
            ("Final review", cycle.final_review_completed_at),
        ):
            if completed_at:
                items.append(
                    {
                        "record_type": "EPR checkpoint",
                        "date": _date_text(timezone.localtime(completed_at, business_tz()).date()),
                        "status": f"{stage} completed",
                        "shared_text": "",
                    }
                )
        for goal in goals:
            items.append(
                {
                    "record_type": "EPR goal",
                    "date": str(year),
                    "status": "",
                    "shared_text": _clean_text(goal.description),
                }
            )
        for record in shared_stage_records:
            items.append(
                {
                    "record_type": "Shared EPR summary",
                    "date": "",
                    "status": _clean_text(record.stage),
                    "shared_text": _clean_text(record.summary),
                }
            )
    if len(items) > MAX_ROWS_PER_SOURCE:
        raise ValidationError({"detail": "This year contains too many records to export at once."}, code="limit")
    return {"availability": "available", "items": items}


def _collect_year(user, year, today, row_scope=None, include_records=True):
    end = min(date(year, 12, 31), today)
    start = date(year, 1, 1)
    if end < start:
        raise ValidationError({"year": "The reporting year has no available dates."})

    restricted = is_hr_only(user) or is_hbpr_only(user)
    availability = {
        "overtime": "unavailable" if restricted else "available",
        "standby": "unavailable" if restricted else "available",
        "leave": "unavailable" if is_hbpr_only(user) else "available",
    }
    overtime = (
        bounded_rows(
            OvertimeLog.objects.filter(row_scope or Q(), user_id=user.id, date__gte=start, date__lte=end)
            .select_related("client")
            .order_by("date", "id")
        )
        if availability["overtime"] == "available"
        else []
    )
    standby = (
        bounded_rows(
            StandbyLog.objects.filter(row_scope or Q(), user_id=user.id, date__gte=start, date__lte=end)
            .prefetch_related("clients")
            .order_by("date", "id")
        )
        if availability["standby"] == "available"
        else []
    )
    leave_values = (
        list(
            LeaveRequest.objects.filter(
                user_id=user.id,
                start_date__lte=end,
                end_date__gte=start,
            )
            .order_by("start_date", "id")
            .values(
                "request_type",
                "start_date",
                "end_date",
                "days_counted",
                "is_half_day",
                "half_day_period",
                "status",
            )[: MAX_ROWS_PER_SOURCE + 1]
        )
        if availability["leave"] == "available"
        else []
    )
    if len(leave_values) > MAX_ROWS_PER_SOURCE:
        raise ValidationError({"detail": "This year contains too many records to export at once."}, code="limit")

    from apps.leave_management.models import leave_days_in_window

    leave_rows = [
        {
            "type": dict(LeaveRequest.REQUEST_TYPE_CHOICES).get(row["request_type"], row["request_type"]),
            "start": row["start_date"],
            "end": row["end_date"],
            "days": Decimal(str(leave_days_in_window(row, start, end))),
            "status": row["status"],
            "half_day": row["half_day_period"] if row["is_half_day"] else "",
            "source": row,
        }
        for row in leave_values
    ]

    metric_names = (
        "overtime_approved",
        "overtime_pending",
        "standby_approved",
        "standby_pending",
        "leave_approved",
        "leave_pending",
    )
    months = {(year, month): {name: Decimal("0") for name in metric_names} for month in range(1, end.month + 1)}
    for row in overtime:
        if row.status in {"approved", "pending"}:
            months[(year, row.date.month)][f"overtime_{row.status}"] += row.hours
    for row in standby:
        if row.status in {"approved", "pending"}:
            months[(year, row.date.month)][f"standby_{row.status}"] += row.hours
    from apps.leave_management.models import leave_days_by_period

    unavailable_month_metrics = set()
    for row in leave_rows:
        if row["status"] in {"approved", "pending"}:
            monthly_days = leave_days_by_period(row["source"], "month", start, end)
            metric_key = f"leave_{row['status']}"
            if sum((Decimal(str(days)) for days in monthly_days.values()), Decimal("0")) != row["days"]:
                first_month = max(start, row["start"]).month
                last_month = min(end, row["end"]).month
                unavailable_month_metrics.update(
                    (year, month, metric_key) for month in range(first_month, last_month + 1)
                )
                continue
            for period, days in monthly_days.items():
                months[(period.year, period.month)][metric_key] += Decimal(str(days))
    for record_year, month, metric_key in unavailable_month_metrics:
        months[(record_year, month)][metric_key] = None

    return {
        "start": start,
        "end": end,
        "overtime": overtime,
        "standby": standby,
        "leave": leave_rows,
        "months": months,
        "employee_name": user.get_full_name().strip() or user.username,
        "my_records": _visible_records(user, year, end) if include_records else {"availability": "excluded", "items": []},
        "availability": availability,
    }


def _build_workbook(data, year, generated_at, coverage, sheets=()):
    wb = openpyxl.Workbook()
    monthly = wb.active
    monthly.title = "Monthly"
    monthly.append(
        [
            "Month",
            "Approved overtime hours",
            "Pending overtime hours",
            "Approved standby hours",
            "Pending standby hours",
            "Approved leave days",
            "Pending leave days",
        ]
    )
    monthly_columns = monthly.max_column
    for (record_year, month), totals in data["months"].items():
        leave_unavailable = data["availability"]["leave"] == "available" and (
            totals["leave_approved"] is None or totals["leave_pending"] is None
        )
        monthly.append(
            [
                _month_label((record_year, month)) + ("*" if leave_unavailable else ""),
                *(
                    (
                        "Unavailable"
                        if data["availability"][source] != "available"
                        else "Data unavailable"
                        if totals[key] is None
                        else float(totals[key])
                    )
                    for key, source in (
                        ("overtime_approved", "overtime"),
                        ("overtime_pending", "overtime"),
                        ("standby_approved", "standby"),
                        ("standby_pending", "standby"),
                        ("leave_approved", "leave"),
                        ("leave_pending", "leave"),
                    )
                ),
            ]
        )
    monthly_last_row = monthly.max_row
    if any(data["availability"][source] == "available" for source in ("overtime", "standby")):
        chart = BarChart()
        chart.type = "col"
        chart.style = 10
        chart.title = f"Personal activity â€” {year}"
        chart.y_axis.title = "Hours"
        chart.x_axis.title = "Month"
        chart.add_data(
            Reference(monthly, min_col=2, max_col=5, min_row=1, max_row=monthly_last_row),
            titles_from_data=True,
        )
        chart.set_categories(Reference(monthly, min_col=1, min_row=2, max_row=monthly_last_row))
        chart.height = 8
        chart.width = 18
        monthly.add_chart(chart, "I5")
    if data["availability"]["leave"] == "available":
        leave_chart = BarChart()
        leave_chart.type = "col"
        leave_chart.style = 10
        leave_chart.title = "Leave days"
        leave_chart.y_axis.title = "Days"
        leave_chart.x_axis.title = "Month"
        leave_chart.add_data(
            Reference(monthly, min_col=6, max_col=7, min_row=1, max_row=monthly_last_row),
            titles_from_data=True,
        )
        leave_chart.set_categories(Reference(monthly, min_col=1, min_row=2, max_row=monthly_last_row))
        leave_chart.height = 8
        leave_chart.width = 18
        monthly.add_chart(leave_chart, "I21")
        if any(
            totals["leave_approved"] is None or totals["leave_pending"] is None for totals in data["months"].values()
        ):
            monthly["I37"] = "* Leave data unavailable for marked months"

    overtime = wb.create_sheet("Overtime")
    overtime.append(["Section status", data["availability"]["overtime"]])
    overtime.append(["Date", "Status", "Hours", "Start", "End", "Client", "Description", "Evidence"])
    for row in data["overtime"]:
        overtime.append(
            [
                _date_text(row.date),
                _safe_text(row.status),
                float(row.hours),
                _time_text(row.start_time),
                _time_text(row.end_time),
                _safe_text(row.client.name if row.client_id else ""),
                _safe_text(row.description),
                _safe_text(row.evidence),
            ]
        )

    standby = wb.create_sheet("Standby")
    standby.append(["Section status", data["availability"]["standby"]])
    standby.append(["Date", "Status", "Hours", "Start", "End", "Clients", "Description", "Evidence"])
    for row in data["standby"]:
        standby.append(
            [
                _date_text(row.date),
                _safe_text(row.status),
                float(row.hours),
                _time_text(row.start_time),
                _time_text(row.end_time),
                _safe_text(", ".join(client.name for client in row.clients.all())),
                _safe_text(row.description),
                _safe_text(row.evidence),
            ]
        )

    leave = wb.create_sheet("Leave")
    leave.append(["Section status", data["availability"]["leave"]])
    leave.append(["Type", "Start", "End", "Days in reporting year", "Status", "Half day"])
    for row in data["leave"]:
        leave.append(
            [
                _safe_text(row["type"]),
                _date_text(row["start"]),
                _date_text(row["end"]),
                float(row["days"]),
                _safe_text(row["status"]),
                _safe_text(row["half_day"]),
            ]
        )

    records = wb.create_sheet("My Records")
    records.append(["Section status", data["my_records"]["availability"]])
    records.append(["Record type", "Date", "Status", "Employee-visible text"])
    for item in data["my_records"]["items"]:
        records.append(
            [
                _safe_text(item["record_type"]),
                _safe_text(item["date"]),
                _safe_text(item["status"]),
                _safe_text(item["shared_text"]),
            ]
        )

    for extra in sheets:
        sheet = wb.create_sheet(extra.title)
        sheet.append(["Section status", "available"])
        sheet.append(extra.header)
        for row in extra.rows:
            sheet.append([_cell(value) for value in row])

    monthly.cell(1, 9, "Generated at")
    monthly.cell(1, 10, generated_at.isoformat())
    monthly.cell(2, 9, "Timezone")
    monthly.cell(2, 10, "Europe/Tirane")
    monthly.cell(3, 9, "Coverage")
    monthly.cell(3, 10, coverage)

    for sheet in wb.worksheets:
        table_header_row = 1 if sheet.title == "Monthly" else 2
        sheet.freeze_panes = "A2" if table_header_row == 1 else "A3"
        header_cells = sheet[1][:monthly_columns] if sheet.title == "Monthly" else sheet[1]
        for cell in header_cells:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="1F4E78")
        if table_header_row == 2:
            for cell in sheet[2]:
                cell.font = Font(bold=True, color="FFFFFF")
                cell.fill = PatternFill("solid", fgColor="1F4E78")
            sheet.auto_filter.ref = f"A2:{sheet.calculate_dimension().split(':')[-1]}"
        else:
            sheet.auto_filter.ref = f"A1:G{monthly_last_row}"
        for column in sheet.columns:
            letter = column[0].column_letter
            width = min(max(max(len(str(cell.value or "")) for cell in column) + 2, 12), 48)
            if sheet.title == "Monthly" and letter in ("I", "J"):
                width = max(width, 20)
            sheet.column_dimensions[letter].width = width
    output = io.BytesIO()
    wb.save(output)
    return output.getvalue()


def _axis_top(peak):
    """Round the chart maximum up to a multiple of four for five integer ticks."""
    return math.ceil(round(peak, 6) / 4) * 4 if peak > 0 else 4


def _value_text(value):
    return "N/A" if value is None else f"{float(value):g}"


def _wrap_text(text, font_name, font_size, max_width):
    """Wrap text to the available width, splitting long unbroken tokens if needed."""
    tokens = []
    for token in str(text).split(" "):
        chunk = ""
        for char in token:
            if chunk and stringWidth(chunk + char, font_name, font_size) > max_width:
                tokens.append(chunk)
                chunk = ""
            chunk += char
        tokens.append(chunk)
    return simpleSplit(" ".join(tokens), font_name, font_size, max_width) or [""]


def _build_pdf(data, year, generated_at, coverage, subject_name, sheets=()):
    output = io.BytesIO()
    page = canvas.Canvas(output, pagesize=A4, pageCompression=1)
    width, height = A4
    page.setTitle(f"Personal year summary {year}")
    page.setFont("Helvetica-Bold", 18)
    page.drawString(20 * mm, height - 24 * mm, f"Personal year summary — {year}")
    page.setFont("Helvetica", 9)
    page.drawString(
        20 * mm,
        height - 30 * mm,
        _wrap_text(f"Employee: {subject_name}", "Helvetica", 9, width - 40 * mm)[0],
    )
    page.drawString(20 * mm, height - 36 * mm, f"Generated {generated_at.isoformat()} (Europe/Tirane)")
    page.drawString(20 * mm, height - 42 * mm, f"Coverage: {coverage}")
    page.drawString(
        20 * mm,
        height - 48 * mm,
        "Historical report at generation time; not certified."
        if "historical" in coverage
        else "Year to date; figures are provisional and may change.",
    )

    totals = {}
    for source, label, rows, value in (
        ("overtime", "overtime hours", data["overtime"], lambda row: row.hours),
        ("standby", "standby hours", data["standby"], lambda row: row.hours),
        ("leave", "leave days", data["leave"], lambda row: row["days"]),
    ):
        if data["availability"][source] == "available":
            for row_status in ("approved", "pending"):
                totals[f"{row_status.title()} {label}"] = sum(
                    (value(row) for row in rows if row.status == row_status)
                    if source != "leave"
                    else (value(row) for row in rows if row["status"] == row_status),
                    Decimal("0"),
                )
    y = height - 60 * mm

    def ensure_space(needed):
        nonlocal y
        if y - needed < 20 * mm:
            page.showPage()
            y = height - 24 * mm

    page.setFont("Helvetica-Bold", 12)
    page.drawString(20 * mm, y, "Year totals")
    y -= 9 * mm
    page.setFont("Helvetica", 10)
    for label, value in totals.items():
        page.drawString(22 * mm, y, f"{label}: {value}")
        y -= 7 * mm
    page.drawString(22 * mm, y, f"My Records: {data['my_records']['availability']}")
    y -= 7 * mm
    page.drawString(
        22 * mm,
        y,
        f"Overtime: {data['availability']['overtime']}; Standby: {data['availability']['standby']}; Leave: {data['availability']['leave']}",
    )
    y -= 12 * mm

    left, chart_width = 52 * mm, width - 72 * mm
    palette = {
        "overtime_approved": colors.HexColor("#276EF1"),
        "overtime_pending": colors.HexColor("#94B9FF"),
        "standby_approved": colors.HexColor("#13A89E"),
        "standby_pending": colors.HexColor("#82D5CF"),
        "leave_approved": colors.HexColor("#E6A23C"),
        "leave_pending": colors.HexColor("#F5CF8D"),
    }
    labels = {
        "overtime_approved": "OT approved",
        "overtime_pending": "OT pending",
        "standby_approved": "Standby approved",
        "standby_pending": "Standby pending",
        "leave_approved": "Approved leave",
        "leave_pending": "Pending leave",
    }

    def series_for(keys):
        return [key for key in keys if data["availability"][key.split("_")[0]] == "available"]

    def draw_monthly_chart(title, keys, chart_height, unit, mark_leave_unavailable=False):
        nonlocal y
        keys = series_for(keys)
        if not keys:
            ensure_space(16 * mm)
            page.setFont("Helvetica-Bold", 10)
            page.setFillColor(colors.black)
            page.drawString(20 * mm, y, title)
            page.setFont("Helvetica", 9)
            page.drawString(left, y - 8 * mm, "Unavailable for your account")
            y -= 16 * mm
            return
        ensure_space(chart_height + 33 * mm + len(keys) * 4.5 * mm)
        page.setFont("Helvetica-Bold", 10)
        page.setFillColor(colors.black)
        page.drawString(20 * mm, y, title)
        baseline = y - 8 * mm - chart_height
        peak = max((float(month.get(key) or 0) for month in data["months"].values() for key in keys), default=0)
        top = _axis_top(peak)
        scale = chart_height / top
        bar_group = chart_width / max(len(data["months"]), 1)
        page.setFont("Helvetica", 7)
        for step in range(5):
            tick_y = baseline + chart_height * step / 4
            if step:
                page.setStrokeColor(colors.HexColor("#E3E8EF"))
                page.line(left, tick_y, left + chart_width, tick_y)
            page.setFillColor(colors.black)
            page.drawRightString(left - 2 * mm, tick_y - 1 * mm, f"{top * step // 4}{unit}")
        page.setStrokeColor(colors.HexColor("#8492A6"))
        page.line(left, baseline, left + chart_width, baseline)
        month_labels = []
        for index, ((record_year, month), monthly) in enumerate(data["months"].items()):
            group_x = left + index * bar_group
            series_width = bar_group / max(len(keys) + 1, 1)
            for offset, key in enumerate(keys):
                page.setFillColor(palette[key])
                page.rect(
                    group_x + offset * series_width,
                    baseline + 1,
                    max(series_width * 0.7, 1),
                    float(monthly.get(key) or 0) * scale,
                    fill=1,
                    stroke=0,
                )
            month_label = _month_label((record_year, month))
            if mark_leave_unavailable and (
                monthly.get("leave_approved") is None or monthly.get("leave_pending") is None
            ):
                month_label += "*"
            month_labels.append(month_label)
            page.setFillColor(colors.black)
            page.setFont("Helvetica", 7)
            page.drawCentredString(group_x + bar_group / 2, baseline - 5 * mm, month_label)
        legend_y = baseline - 12 * mm
        page.setFont("Helvetica", 7)
        legend_step = chart_width / max(len(keys), 1)
        for index, key in enumerate(keys):
            x = left + index * legend_step
            page.setFillColor(palette[key])
            page.rect(x, legend_y, 3 * mm, 3 * mm, fill=1, stroke=0)
            page.setFillColor(colors.black)
            page.drawString(x + 4 * mm, legend_y, labels[key])
        header_y = legend_y - 7 * mm
        page.setFont("Helvetica-Bold", 7)
        for index, month_label in enumerate(month_labels):
            page.drawCentredString(left + index * bar_group + bar_group / 2, header_y, month_label)
        page.setFont("Helvetica", 7)
        for row_index, key in enumerate(keys):
            row_y = header_y - (row_index + 1) * 4.5 * mm
            page.drawString(20 * mm, row_y, labels[key])
            for index, monthly in enumerate(data["months"].values()):
                page.drawCentredString(
                    left + index * bar_group + bar_group / 2, row_y, _value_text(monthly.get(key))
                )
        y = header_y - len(keys) * 4.5 * mm - 6 * mm

    def draw_my_records():
        nonlocal y
        records = data["my_records"]
        ensure_space(19 * mm)
        page.setFillColor(colors.black)
        page.setFont("Helvetica-Bold", 12)
        page.drawString(20 * mm, y, "My Records")
        y -= 9 * mm
        if records["availability"] != "available":
            page.setFont("Helvetica", 10)
            page.drawString(22 * mm, y, "Unavailable for your account")
            y -= 7 * mm
            return
        if not records["items"]:
            page.setFont("Helvetica", 10)
            page.drawString(22 * mm, y, "No employee-visible records")
            y -= 7 * mm
            return
        columns = ((35 * mm, "Type"), (25 * mm, "Date"), (40 * mm, "Status"), (70 * mm, "Text"))

        def draw_table_header():
            nonlocal y
            page.setFont("Helvetica-Bold", 9)
            x = 20 * mm
            for col_width, label in columns:
                page.drawString(x + 1 * mm, y, label)
                x += col_width
            y -= 4 * mm

        draw_table_header()
        for item in records["items"]:
            cells = (item["record_type"], item["date"], item["status"], item["shared_text"])
            wrapped = [
                _wrap_text(text, "Helvetica", 9, col_width - 2 * mm) for text, (col_width, _) in zip(cells, columns)
            ]
            for line_index in range(max(len(lines) for lines in wrapped)):
                if y < 20 * mm:
                    page.showPage()
                    y = height - 24 * mm
                    page.setFillColor(colors.black)
                    page.setFont("Helvetica-Bold", 12)
                    page.drawString(20 * mm, y, "My Records (continued)")
                    y -= 9 * mm
                    draw_table_header()
                page.setFont("Helvetica", 9)
                page.setFillColor(colors.black)
                x = 20 * mm
                for lines, (col_width, _) in zip(wrapped, columns):
                    if line_index < len(lines):
                        page.drawString(x + 1 * mm, y, lines[line_index])
                    x += col_width
                y -= 4 * mm
            y -= 2 * mm

    draw_monthly_chart(
        "Monthly activity - hours",
        ("overtime_approved", "overtime_pending", "standby_approved", "standby_pending"),
        30 * mm,
        "h",
    )
    draw_monthly_chart(
        "Monthly leave days",
        ("leave_approved", "leave_pending"),
        30 * mm,
        "d",
        mark_leave_unavailable=True,
    )
    unavailable_months = [
        _month_label((record_year, month))
        for (record_year, month), values in data["months"].items()
        if values.get("leave_approved") is None or values.get("leave_pending") is None
    ]
    if unavailable_months:
        ensure_space(6 * mm)
        page.setFont("Helvetica", 7)
        page.drawString(left, y, f"* Leave data unavailable: {', '.join(unavailable_months)}")
        y -= 6 * mm
    draw_my_records()
    page.showPage()
    summaries = [sheet for sheet in sheets if sheet.summary]
    if summaries:
        y = height - 24 * mm
        for sheet in summaries:
            if y < 28 * mm:
                page.showPage()
                y = height - 24 * mm
            page.setFont("Helvetica-Bold", 12)
            page.drawString(20 * mm, y, sheet.title)
            y -= 9 * mm
            page.setFont("Helvetica", 10)
            for line in sheet.summary:
                for wrapped_line in _wrap_text(line, "Helvetica", 10, width - 44 * mm):
                    if y < 20 * mm:
                        page.showPage()
                        y = height - 24 * mm
                    page.drawString(22 * mm, y, wrapped_line)
                    y -= 7 * mm
            y -= 5 * mm
        page.showPage()
    page.save()
    return output.getvalue()


EXPORT_FORMATS = {
    "pdf": ("application/pdf", "pdf"),
    "xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"),
    "zip": ("application/zip", "zip"),
}


def parse_year_pack_params(query_params, today):
    """Return ``(year, file format)`` from ``?year=&file=``; DRF reserves ``format``."""
    raw_year = query_params.get("year")
    if raw_year in (None, ""):
        year = today.year
    else:
        try:
            year = int(raw_year)
        except (TypeError, ValueError) as exc:
            raise ValidationError({"year": "Enter a valid reporting year."}) from exc
    if not YEAR_MIN <= year <= today.year:
        raise ValidationError({"year": f"Choose a year between {YEAR_MIN} and {today.year}."})
    fmt = query_params.get("file") or "zip"
    if fmt not in EXPORT_FORMATS:
        raise ValidationError({"file": "Choose pdf, xlsx or zip."})
    return year, fmt


def build_year_pack(
    subject,
    year,
    fmt,
    *,
    today,
    scope,
    row_scope=None,
    include_records=True,
    sheets=(),
    documents=(),
    missing_documents=(),
):
    """Render one format from a single collection; returns ``(file object, data)``.

    ``scope`` is the manifest sentence saying whose view this is. ``row_scope`` narrows the
    overtime and standby rows. Documents go into the ZIP only.
    """
    if fmt == "zip" and sum(document.size for document in documents) > MAX_ARCHIVE_BYTES:
        raise _size_limit_error()
    data = _collect_year(subject, year, today, row_scope, include_records)
    generated_at = datetime.now(business_tz())
    coverage = "year to date (provisional)" if year == today.year else "historical (not certified)"
    subject_name = subject.get_full_name() or subject.username

    def pdf():
        return _build_pdf(data, year, generated_at, coverage, subject_name, sheets)

    def workbook():
        return _build_workbook(data, year, generated_at, coverage, sheets)

    if fmt == "zip":
        output = tempfile.SpooledTemporaryFile(max_size=SPOOL_BYTES)
        manifest = {
            "year": year,
            "subject": subject_name,
            "generated_at": generated_at.isoformat(),
            "timezone": "Europe/Tirane",
            "coverage": coverage,
            "scope": scope,
            "my_records": data["my_records"]["availability"],
            "sources": data["availability"],
            "leave_balance": "unavailable; historical balances are not inferred",
            "files": ["summary.pdf", "details.xlsx", "manifest.json", *(document.name for document in documents)],
            "missing_documents": list(missing_documents),
        }
        with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("summary.pdf", pdf())
            archive.writestr("details.xlsx", workbook())
            for document in documents:
                with document.open() as source, archive.open(document.name, "w") as target:
                    shutil.copyfileobj(source, target)
            archive.writestr("manifest.json", json.dumps(manifest, indent=2))
    else:
        output = io.BytesIO(pdf() if fmt == "pdf" else workbook())
    if output.seek(0, io.SEEK_END) > MAX_ARCHIVE_BYTES:
        output.close()
        raise _size_limit_error()
    output.seek(0)
    return output, data


def year_pack_response(content, data, fmt, filename_stem, has_extra_records=False):
    """The download response, with headers telling an empty report from a restricted one."""
    content_type, extension = EXPORT_FORMATS[fmt]
    response = FileResponse(
        content, as_attachment=True, filename=f"{filename_stem}.{extension}", content_type=content_type
    )
    states = (*data["availability"].values(), data["my_records"]["availability"])
    has_records = has_extra_records or bool(
        data["overtime"] or data["standby"] or data["leave"] or data["my_records"]["items"]
    )
    response["Cache-Control"] = "private, no-store, max-age=0"
    response["Pragma"] = "no-cache"
    response["X-Content-Type-Options"] = "nosniff"
    response["X-Export-Has-Records"] = "true" if has_records else "false"
    response["X-Export-Has-Available-Sections"] = "true" if "available" in states else "false"
    response["X-Export-Has-Unavailable-Sections"] = "true" if "unavailable" in states else "false"
    return response
