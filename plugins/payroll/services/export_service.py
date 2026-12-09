"""Export service for the Payroll plugin.

Generates Excel run summaries and individual payslip PDFs from
finalized (or draft) payroll data.
"""
from __future__ import annotations

import io
import logging
import math
import random
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from decimal import Decimal, InvalidOperation

from core.utils.csv_safe import xlsx_safe

logger = logging.getLogger(__name__)

# Must match the fixed dropdown labels in
# frontend/src/plugins/payroll/components/PayrollRuleSetEditorDialog.tsx:41-45
# so the same category reads the same way in Settings, the PDF, and Excel.
# (The editor lists only selectable categories; band codes below are export-only.)
OVERTIME_CATEGORY_LABELS = {
    'weekday_day': 'Weekday — Daytime',
    'weekday_night': 'Weekday — Night',
    'weekend_day': 'Weekend — Daytime',
    'weekend_night': 'Weekend — Night',
    'holiday': 'Public Holiday',
    # Banded pricing (rule sets with overtime_pricing='banded'); these appear
    # only in line breakdowns, never as selectable rule-set categories.
    'ot_day': 'Overtime — Daytime',
    'ot_evening': 'Overtime — Evening',
    'ot_night': 'Overtime — Night',
    'wh_ot_day': 'Weekend/Holiday Overtime — Daytime',
    'wh_ot_evening': 'Weekend/Holiday Overtime — Evening',
    'wh_ot_night': 'Weekend/Holiday Overtime — Night',
}


def _excel_text(value: str) -> str:
    return xlsx_safe(value)


def _employee_code(user) -> str:
    profile = getattr(user, 'profile', None)
    return (profile.code if profile is not None else None) or ''


def run_branding(run) -> tuple[str, str]:
    """``(organization_name, payslip_footer)`` for ``run``.

    Read from the run's configuration snapshot so editing Settings never
    rewrites an old payslip; runs generated before the snapshot carried
    branding fall back to the live configuration.
    """
    from ..models import PayrollConfiguration

    snapshot = run.configuration_snapshot or {}
    if 'organization_name' in snapshot and 'payslip_footer' in snapshot:
        return snapshot['organization_name'] or '', snapshot['payslip_footer'] or ''
    config = PayrollConfiguration.get_singleton()
    return config.organization_name or '', config.payslip_footer or ''


def _dec(value, default: str = '0') -> Decimal:
    """Parse a possibly-string-or-missing JSON value into a Decimal."""
    if value is None or value == '':
        value = default
    try:
        return Decimal(str(value))
    except InvalidOperation:
        return Decimal(default)


def _pct(part: Decimal, whole: Decimal) -> Decimal:
    """Percentage of ``part`` over ``whole``; 0 when ``whole`` is 0."""
    if not whole:
        return Decimal('0')
    return (part / whole) * Decimal('100')


def _overtime_rows(line) -> list[dict]:
    """Per-category overtime rows for display, derived from
    ``line.overtime_breakdown['categories']`` (list of
    ``{'code', 'hours', 'multiplier', 'amount'}`` with string-decimal values).
    """
    categories = (line.overtime_breakdown or {}).get('categories', [])
    total_gross = line.total_gross
    rows = []
    for cat in categories:
        code = cat.get('code', '')
        amount = _dec(cat.get('amount'))
        rows.append({
            'code': code,
            'label': OVERTIME_CATEGORY_LABELS.get(code, code),
            'hours': _dec(cat.get('hours')),
            'multiplier_pct': _dec(cat.get('multiplier')) * Decimal('100'),
            'amount': amount,
            'pct_of_gross': _pct(amount, total_gross),
        })
    return rows


def _standby_rows(line) -> list[dict]:
    """Weekday/weekend standby rows, derived from
    ``line.calculation_trace['standby']``. Zero-hour buckets are omitted.
    """
    standby = (line.calculation_trace or {}).get('standby') or {}
    total_gross = line.total_gross
    rows = []
    for label, hours_key, rate_key in (
        ('Weekday Standby', 'weekday_hours', 'weekday_rate'),
        ('Weekend Standby', 'weekend_hours', 'weekend_rate'),
    ):
        hours = _dec(standby.get(hours_key))
        if not hours:
            continue
        rate = _dec(standby.get(rate_key))
        amount = hours * rate
        rows.append({
            'label': label, 'hours': hours, 'rate': rate, 'amount': amount,
            'pct_of_gross': _pct(amount, total_gross),
        })
    return rows


def _clock_range(start, end) -> str:
    return f'{start:%H:%M}-{end:%H:%M}'


def _overtime_reference(log) -> str:
    """Tickets, call or other evidence the employee attached to an entry."""
    parts = [*(log.ticket_references or []), log.evidence, log.reference_code]
    return ', '.join(dict.fromkeys(str(p).strip() for p in parts if p and str(p).strip()))


def _overtime_block_rows(source_entries) -> list[dict]:
    """One row per paid block: the paid window, every worked time range with
    its reference, the minutes worked and the hours paid in this run.

    ``source_entries`` are the run's ``PayrollRunEntry`` rows (kind overtime).
    Entries typed as plain hours have no times and get a row of their own.
    """
    from apps.overtime.models import OvertimeLog

    entries = list(source_entries)
    logs = OvertimeLog.objects.in_bulk([e.source_id for e in entries])
    rows: dict[tuple, dict] = {}
    for entry in entries:
        log = logs.get(entry.source_id)
        if log is None:
            continue
        timed = bool(log.start_time and log.end_time and log.paid_window_start)
        key = (entry.user_id, entry.work_date, log.paid_window_start, log.paid_window_end) if timed \
            else (entry.user_id, entry.work_date, None, entry.source_id)
        row = rows.setdefault(key, {
            'user_id': entry.user_id, 'date': entry.work_date,
            'window': _clock_range(log.paid_window_start, log.paid_window_end) if timed else '—',
            'entries': [], 'minutes': 0, 'hours': Decimal('0'),
        })
        reference = _overtime_reference(log)
        if timed:
            worked = (log.end_time.hour * 60 + log.end_time.minute) - (log.start_time.hour * 60 + log.start_time.minute)
            row['minutes'] += worked if worked > 0 else worked + 24 * 60
            label = _clock_range(log.start_time, log.end_time)
        else:
            label = 'no times'
        row['entries'].append(f'{label} {reference}'.strip())
        row['hours'] += entry.hours
    return sorted(rows.values(), key=lambda r: (r['user_id'], r['date'], r['window']))


def _trace_amount_rate_base(trace: dict, key: str) -> tuple[Decimal, Decimal, Decimal]:
    """Read a ``{'base','rate','amount'}`` trace entry as Decimals."""
    entry = (trace or {}).get(key) or {}
    return _dec(entry.get('base')), _dec(entry.get('rate')), _dec(entry.get('amount'))


def _run_summary_metrics(run, lines: list) -> list[tuple[str, Decimal, str]]:
    """Run-level totals plus derived percentages, shared by the Excel Summary
    sheet and the consolidated PDF cover page. Each tuple is
    ``(label, value, kind)`` where ``kind`` is ``'amount'``, ``'count'``, or
    ``'pct'`` (value already scaled to a percentage number, e.g. ``9.5``).
    """
    totals = run.totals or {}
    total_gross = _dec(totals.get('total_gross'))
    total_employer_cost = _dec(totals.get('total_employer_cost'))
    total_overtime = _dec(totals.get('total_overtime'))
    avg_effective_tax = (
        sum((_pct(line.income_tax, line.total_gross) for line in lines), Decimal('0')) / len(lines)
        if lines else Decimal('0')
    )
    return [
        ('Total Gross', total_gross, 'amount'),
        ('Total Employee Deductions', _dec(totals.get('total_deductions')), 'amount'),
        ('Total Net Pay', _dec(totals.get('total_net')), 'amount'),
        ('Total Employer Cost', total_employer_cost, 'amount'),
        ('Total Overtime', total_overtime, 'amount'),
        ('Total Standby', _dec(totals.get('total_standby')), 'amount'),
        ('Employee Count', Decimal(int(totals.get('line_count', len(lines)) or 0)), 'count'),
        ('Overtime % of Total Gross', _pct(total_overtime, total_gross), 'pct'),
        ('Average Effective Tax Rate', avg_effective_tax, 'pct'),
        ('Employer Overhead %', _pct(total_employer_cost - total_gross, total_gross), 'pct'),
    ]


def _format_bracket(bracket: dict) -> str:
    """Render one ``calculation_trace['income_tax']['brackets']`` entry,
    e.g. ``'30,000–200,000 @ 13%'`` or ``'200,000+ @ 23%'``."""
    lower = _dec(bracket.get('lower'))
    upper_raw = bracket.get('upper')
    rate = _dec(bracket.get('rate')) * Decimal('100')
    if upper_raw in (None, 'inf'):
        range_text = f'{lower:,.0f}+'
    else:
        range_text = f'{lower:,.0f}–{_dec(upper_raw):,.0f}'
    return f'{range_text} @ {rate:.0f}%'


# ---------------------------------------------------------------------------
# Excel export
# ---------------------------------------------------------------------------

_HEADER_FILL_COLOR = 'FF1E3A8A'  # indigo-900
_HEADER_FONT_COLOR = 'FFFFFFFF'
_THIN_BORDER_COLOR = 'FFB0B0B0'


def _style_header_row(ws, ncols: int, row: int = 1) -> None:
    from openpyxl.styles import Font, PatternFill, Alignment

    fill = PatternFill(start_color=_HEADER_FILL_COLOR, end_color=_HEADER_FILL_COLOR, fill_type='solid')
    font = Font(bold=True, color=_HEADER_FONT_COLOR)
    for col in range(1, ncols + 1):
        cell = ws.cell(row=row, column=col)
        cell.fill = fill
        cell.font = font
        cell.alignment = Alignment(horizontal='center')


def _apply_borders(ws, min_row: int, max_row: int, ncols: int) -> None:
    from openpyxl.styles import Border, Side

    border = Border(*(Side(style='thin', color=_THIN_BORDER_COLOR) for _ in range(4)))
    for row in ws.iter_rows(min_row=min_row, max_row=max_row, min_col=1, max_col=ncols):
        for cell in row:
            cell.border = border


def generate_payroll_excel(run) -> io.BytesIO:
    """Generate a multi-sheet Excel file for a payroll run.

    Returns a ``BytesIO`` stream positioned at 0, suitable for
    ``FileResponse`` streaming.

    Sheets:
    1. Summary — run-level totals plus derived percentage metrics.
    2. Employee Breakdown — one row per employee with all line items.
    3. Overtime Detail — per-category overtime hours/amounts, human labels.
    4. Tax & Contributions Detail — per-employee contribution/tax breakdown
       against the run's actual rule-set schedule.
    5. Carryover Detail — carried-over overtime/standby from prior periods.
    6. Overtime Entries — one row per paid block with every worked time range
       and its reference.
    """
    import openpyxl
    from openpyxl.styles import Alignment, Font
    from openpyxl.utils import get_column_letter
    from django.utils import timezone

    wb = openpyxl.Workbook()
    org, _footer = run_branding(run)
    lines = list(run.lines.all().select_related('user', 'user__profile').order_by('user__username'))

    def full_name(user) -> str:
        return f'{user.first_name} {user.last_name}'.strip() or user.username

    # --- Sheet 1: Summary ---
    ws_summary = wb.active
    ws_summary.title = 'Summary'
    r = 1
    if org:
        ws_summary.cell(row=r, column=1, value=_excel_text(org)).font = Font(bold=True, size=14)
        r += 1
    ws_summary.cell(row=r, column=1, value=f'Payroll Run {run.year}-{run.month:02d}').font = Font(bold=True, size=13)
    r += 1
    ws_summary.cell(row=r, column=1, value=f'Status: {run.status}')
    r += 1
    ws_summary.cell(row=r, column=1, value=f'Rule Set: {run.rule_set.name} v{run.rule_set.version} ({run.rule_set.validation_status})')
    r += 1
    ws_summary.cell(row=r, column=1, value=f'Created: {run.created_at.strftime("%Y-%m-%d %H:%M")}')
    r += 1
    ws_summary.cell(row=r, column=1, value=f'Generated: {timezone.now().strftime("%Y-%m-%d %H:%M")}')
    r += 2

    _METRIC_FORMATS = {'amount': '#,##0', 'count': '0', 'pct': '0.00"%"'}
    header_row = r
    ws_summary.cell(row=r, column=1, value='Metric').font = Font(bold=True)
    ws_summary.cell(row=r, column=2, value='Value').font = Font(bold=True)
    r += 1
    for label, value, kind in _run_summary_metrics(run, lines):
        ws_summary.cell(row=r, column=1, value=label)
        cell = ws_summary.cell(row=r, column=2, value=float(value))
        cell.number_format = _METRIC_FORMATS[kind]
        r += 1
    _style_header_row(ws_summary, 2, row=header_row)
    _apply_borders(ws_summary, header_row, r - 1, 2)
    ws_summary.column_dimensions['A'].width = 32
    ws_summary.column_dimensions['B'].width = 18

    # --- Sheet 2: Employee Breakdown ---
    ws_emp = wb.create_sheet('Employee Breakdown')
    headers = [
        'User', 'Gross Wage', 'Overtime Hours', 'Overtime Amount',
        'Standby Hours', 'Standby Amount', 'Carryover Amount', 'Total Gross',
        'Employee Social', 'Employee Health', 'Income Tax',
        'Total Deductions', 'Net Pay', 'Employer Social',
        'Employer Health', 'Employer Cost',
        'Overtime % Gross', 'Effective Tax Rate %', 'Total Deduction % Gross',
        'Code',  # last: consumers read this sheet by column position
    ]
    for col, header in enumerate(headers, 1):
        ws_emp.cell(row=1, column=col, value=header)

    row = 2
    for line in lines:
        carryover_amount = sum(
            (_dec(item.get('overtime_amount')) + _dec(item.get('standby_amount'))
             for item in (line.carryover_breakdown or {}).get('carried_over', [])),
            Decimal('0'),
        )
        values = [
            _excel_text(full_name(line.user)),
            float(line.gross_monthly_wage),
            float(line.overtime_hours),
            float(line.overtime_amount),
            float(line.standby_hours),
            float(line.standby_amount),
            float(carryover_amount),
            float(line.total_gross),
            float(line.employee_social),
            float(line.employee_health),
            float(line.income_tax),
            float(line.total_employee_deductions),
            float(line.net_pay),
            float(line.employer_social),
            float(line.employer_health),
            float(line.total_employer_cost),
            float(_pct(line.overtime_amount, line.total_gross)),
            float(_pct(line.income_tax, line.total_gross)),
            float(_pct(line.total_employee_deductions, line.total_gross)),
            _excel_text(_employee_code(line.user)),
        ]
        for col, val in enumerate(values, 1):
            cell = ws_emp.cell(row=row, column=col, value=val)
            if col in (3, 5):
                cell.number_format = '#,##0.00'
            elif col in (17, 18, 19):
                cell.number_format = '0.00"%"'
            elif 2 <= col < len(headers):
                cell.number_format = '#,##0'
        row += 1

    _style_header_row(ws_emp, len(headers))
    _apply_borders(ws_emp, 1, row - 1, len(headers))
    ws_emp.freeze_panes = 'A2'
    ws_emp.auto_filter.ref = f'A1:{get_column_letter(len(headers))}{row - 1}'
    for col in range(1, len(headers) + 1):
        ws_emp.column_dimensions[get_column_letter(col)].width = 20

    # --- Sheet 3: Overtime Detail ---
    ws_ot = wb.create_sheet('Overtime Detail')
    ot_headers = ['User', 'Category', 'Hours', 'Multiplier', 'Amount', '% of Employee Gross', 'Code']
    for col, header in enumerate(ot_headers, 1):
        ws_ot.cell(row=1, column=col, value=header)

    row = 2
    for line in lines:
        rows = _overtime_rows(line)
        if not rows:
            ws_ot.cell(row=row, column=1, value=_excel_text(full_name(line.user)))
            ws_ot.cell(row=row, column=2, value='(none)')
            ws_ot.cell(row=row, column=7, value=_excel_text(_employee_code(line.user)))
            row += 1
            continue
        for entry in rows:
            ws_ot.cell(row=row, column=1, value=_excel_text(full_name(line.user)))
            ws_ot.cell(row=row, column=7, value=_excel_text(_employee_code(line.user)))
            ws_ot.cell(row=row, column=2, value=entry['label'])
            ws_ot.cell(row=row, column=3, value=float(entry['hours'])).number_format = '#,##0.00'
            mult_cell = ws_ot.cell(row=row, column=4, value=float(entry['multiplier_pct']) / 100)
            mult_cell.number_format = '0%'
            ws_ot.cell(row=row, column=5, value=float(entry['amount'])).number_format = '#,##0'
            ws_ot.cell(row=row, column=6, value=float(entry['pct_of_gross'])).number_format = '0.00"%"'
            row += 1

    _style_header_row(ws_ot, len(ot_headers))
    _apply_borders(ws_ot, 1, row - 1, len(ot_headers))
    for col in range(1, len(ot_headers) + 1):
        ws_ot.column_dimensions[get_column_letter(col)].width = 20

    # --- Sheet 4: Tax & Contributions Detail ---
    ws_tax = wb.create_sheet('Tax & Contributions Detail')
    brackets = list(run.rule_set.tax_brackets.order_by('order', 'lower_bound'))
    bracket_summary = '; '.join(
        f'{b.lower_bound:,.0f}'
        f'{"+" if b.upper_bound is None else f"–{b.upper_bound:,.0f}"} @ {b.rate * 100:.1f}%'
        for b in brackets
    )
    ws_tax.cell(row=1, column=1, value=f'Tax brackets ({run.rule_set.name} v{run.rule_set.version}): {bracket_summary}').font = Font(bold=True)
    ws_tax.merge_cells('A1:N1')

    tax_headers = [
        'User', 'Contribution Base (Social)', 'Employee Social Rate %', 'Employee Social Amount',
        'Contribution Base (Health)', 'Employee Health Rate %', 'Employee Health Amount',
        'Tax Base', 'Income Tax Amount', 'Effective Tax Rate %',
        'Employer Social Rate %', 'Employer Social Amount',
        'Employer Health Rate %', 'Employer Health Amount',
    ]
    header_row = 3
    for col, header in enumerate(tax_headers, 1):
        ws_tax.cell(row=header_row, column=col, value=header)

    row = header_row + 1
    for line in lines:
        trace = line.calculation_trace or {}
        emp_soc_base, emp_soc_rate, emp_soc_amt = _trace_amount_rate_base(trace, 'employee_social')
        emp_health_base, emp_health_rate, emp_health_amt = _trace_amount_rate_base(trace, 'employee_health')
        er_soc_base, er_soc_rate, er_soc_amt = _trace_amount_rate_base(trace, 'employer_social')
        er_health_base, er_health_rate, er_health_amt = _trace_amount_rate_base(trace, 'employer_health')
        tax_info = trace.get('income_tax') or {}
        tax_base = _dec(tax_info.get('tax_base'))
        values = [
            _excel_text(full_name(line.user)),
            float(emp_soc_base), float(emp_soc_rate * 100), float(emp_soc_amt),
            float(emp_health_base), float(emp_health_rate * 100), float(emp_health_amt),
            float(tax_base), float(line.income_tax), float(_pct(line.income_tax, line.total_gross)),
            float(er_soc_rate * 100), float(er_soc_amt),
            float(er_health_rate * 100), float(er_health_amt),
        ]
        for col, val in enumerate(values, 1):
            cell = ws_tax.cell(row=row, column=col, value=val)
            if col in (3, 6, 10, 11, 13):
                cell.number_format = '0.00"%"'
            elif col >= 2:
                cell.number_format = '#,##0'
        row += 1

    _style_header_row(ws_tax, len(tax_headers), row=header_row)
    _apply_borders(ws_tax, header_row, row - 1, len(tax_headers))
    ws_tax.freeze_panes = f'A{header_row + 1}'
    for col in range(1, len(tax_headers) + 1):
        ws_tax.column_dimensions[get_column_letter(col)].width = 22

    # --- Sheet 5: Carryover Detail ---
    ws_carry = wb.create_sheet('Carryover Detail')
    carry_headers = [
        'User', 'From Period', 'Requested Period', 'Resolved Period',
        'Resolution Reason', 'Work Dates', 'Overtime Hours',
        'Overtime Amount', 'Standby Hours', 'Standby Amount',
    ]
    for col, header in enumerate(carry_headers, 1):
        ws_carry.cell(row=1, column=col, value=header)
    row = 2
    for line in lines:
        for item in (line.carryover_breakdown or {}).get('carried_over', []):
            values = [
                _excel_text(full_name(line.user)), item.get('from_period', ''),
                item.get('requested_period', ''), item.get('resolved_period', ''),
                item.get('resolution_reason', ''), ', '.join(item.get('work_dates', [])),
                float(item.get('overtime_hours', 0)), float(item.get('overtime_amount', 0)),
                float(item.get('standby_hours', 0)), float(item.get('standby_amount', 0)),
            ]
            for col, value in enumerate(values, 1):
                ws_carry.cell(row=row, column=col, value=value)
            row += 1
    _style_header_row(ws_carry, len(carry_headers))
    if row > 2:
        _apply_borders(ws_carry, 1, row - 1, len(carry_headers))
    ws_carry.freeze_panes = 'A2'
    ws_carry.auto_filter.ref = f'A1:{get_column_letter(len(carry_headers))}{max(row - 1, 1)}'
    for col in range(1, len(carry_headers) + 1):
        ws_carry.column_dimensions[get_column_letter(col)].width = 20

    # --- Sheet 6: Overtime Entries (appended last: other sheets are read by position) ---
    ws_entries = wb.create_sheet('Overtime Entries')
    entry_headers = ['Employee', 'Date', 'Paid Window', 'Entries (time, reference)', 'Worked (min)', 'Paid Hours']
    for col, header in enumerate(entry_headers, 1):
        ws_entries.cell(row=1, column=col, value=header)
    names = {line.user_id: full_name(line.user) for line in lines}
    row = 2
    for block in _overtime_block_rows(run.source_entries.filter(source_kind='overtime')):
        values = [
            _excel_text(names.get(block['user_id'], '')), block['date'].isoformat(), block['window'],
            _excel_text('\n'.join(block['entries'])), block['minutes'], float(block['hours']),
        ]
        for col, value in enumerate(values, 1):
            cell = ws_entries.cell(row=row, column=col, value=value)
            if col == 4:
                cell.alignment = Alignment(wrap_text=True, vertical='top')
        row += 1
    _style_header_row(ws_entries, len(entry_headers))
    if row > 2:
        _apply_borders(ws_entries, 1, row - 1, len(entry_headers))
    ws_entries.freeze_panes = 'A2'
    ws_entries.auto_filter.ref = f'A1:{get_column_letter(len(entry_headers))}{max(row - 1, 1)}'
    for col, width in enumerate((22, 12, 14, 48, 14, 12), 1):
        ws_entries.column_dimensions[get_column_letter(col)].width = width

    # Save to BytesIO stream for FileResponse streaming
    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    return output


# ---------------------------------------------------------------------------
# PDF: the browser prints the React route; see plugins/payroll/export_kinds.py
# ---------------------------------------------------------------------------

RUN_PDF_CHUNK_SIZE = 50
# All chunks of one interactive run PDF must finish inside this, below gunicorn's 120 s worker timeout.
PDF_INTERACTIVE_TOTAL_DEADLINE_SECONDS = 90


def _money(value) -> str:
    """The exact two-decimal string the print payload carries; the browser only formats it."""
    return f'{Decimal(value):.2f}'


def run_pdf_title(period_label: str) -> str:
    return f'Payroll run {period_label}'


def payslip_pdf_title(period_label: str) -> str:
    return f'Payslip {period_label}'


def run_pdf_chunk_count(run) -> int:
    """Renders needed for ``run``: the cover plus every payslip, ``RUN_PDF_CHUNK_SIZE`` payslips each."""
    return max(1, -(-run.lines.count() // RUN_PDF_CHUNK_SIZE))


def merge_pdfs(parts: list[bytes], title: str) -> bytes:
    """Concatenate validated renders; the page count of the result must equal the sum of the parts."""
    from pypdf import PdfReader, PdfWriter

    from core.utils.pdf_render import RenderFailed

    writer = PdfWriter()
    expected = 0
    try:
        for part in parts:
            pages = PdfReader(io.BytesIO(part), strict=False).pages
            expected += len(pages)
            for page in pages:
                writer.add_page(page)
        writer.add_metadata({'/Title': title, '/Producer': 'Engineering Tracker', '/Creator': 'Engineering Tracker'})
        merged = io.BytesIO()
        writer.write(merged)
        data = merged.getvalue()
        if len(PdfReader(io.BytesIO(data), strict=False).pages) != expected:
            raise RenderFailed('The merged PDF lost pages.')
    except RenderFailed:
        raise
    except Exception:
        # pypdf raises parser and stream errors of many types on malformed input.
        raise RenderFailed('The rendered PDFs could not be merged.') from None
    return data


def _render_system_pdf(kind: str, params: dict, *, title: str, marker: str, timeout: int | None = None) -> bytes:
    """One validated render for a batch caller: system ticket, no request, no JWT."""
    from urllib.parse import urlencode

    from django.conf import settings

    from apps.reports.export_registry import get_export_kind
    from core.utils.export_token import delete_ticket_safe, mint_system_ticket
    from core.utils.pdf_render import render_url_to_pdf

    ticket, token = mint_system_ticket(kind, params)
    try:
        origin = settings.PDF_RENDER_ORIGIN.rstrip('/')
        url = f'{origin}/export/{get_export_kind(kind).route}?{urlencode({"token": token})}'
        return render_url_to_pdf(
            url, title=title, expected_marker=marker,
            timeout=settings.PDF_BATCH_RENDER_TIMEOUT_SECONDS if timeout is None else timeout,
        )
    finally:
        delete_ticket_safe(ticket.pk)


def generate_payslip_pdf(line) -> io.BytesIO:
    """One employee's payslip of a finalized run, rendered through a system ticket.

    Returns a ``BytesIO`` positioned at 0. Raises the typed renderer errors of
    ``core.utils.pdf_render``; there is no fallback generator.
    """
    run = line.run
    data = _render_system_pdf(
        'payroll.payslip', {'run_id': run.pk, 'line_id': line.pk},
        title=payslip_pdf_title(run.period_label), marker=run.period_label,
    )
    return io.BytesIO(data)


class YearCloseRenderError(Exception):
    """A payslip could not be rendered for a Year Close bundle; ``line_id`` is ``None`` for run-level failures."""

    def __init__(self, line_id, reason: str):
        self.line_id = line_id
        self.reason = reason
        super().__init__(f'Payslip line {line_id}: {reason}' if line_id is not None else reason)


# Wait before retry 1, retry 2, ...; a renderer that is busy or restarting needs seconds, not milliseconds.
RENDER_RETRY_BACKOFF_SECONDS = (2, 8)


def _render_system_pdf_with_retries(kind, params, *, title, marker, line_id, sleep) -> bytes:
    """One system render, retrying only transient renderer errors with a fresh ticket each time."""
    from django.conf import settings

    from core.utils.pdf_render import RenderFailed, RendererBusy, RendererTimeout, RendererUnavailable

    retries = settings.PDF_RENDER_RETRIES
    attempt = 0
    while True:
        try:
            return _render_system_pdf(kind, params, title=title, marker=marker)
        except (RendererBusy, RendererUnavailable, RendererTimeout) as exc:
            if attempt >= retries:
                raise YearCloseRenderError(
                    line_id, f'{type(exc).__name__} after {attempt + 1} attempts: {exc}',
                ) from exc
            backoff = RENDER_RETRY_BACKOFF_SECONDS[min(attempt, len(RENDER_RETRY_BACKOFF_SECONDS) - 1)]
            sleep(backoff + random.uniform(0, 0.5))
            attempt += 1
        except RenderFailed as exc:
            # A page error, invalid PDF or wrong marker is a data or code bug: never retried.
            raise YearCloseRenderError(line_id, f'RenderFailed: {exc}') from exc


def _render_payslip_with_retries(line, sleep) -> bytes:
    """Pool worker: render one payslip, then release this thread's database connections.

    ``close_old_connections`` keeps a connection that is younger than ``CONN_MAX_AGE`` (60 s in
    production), so every batch thread would leak one; ``close_all`` closes the thread's own.
    """
    from django.db import connections

    run = line.run
    try:
        return _render_system_pdf_with_retries(
            'payroll.payslip', {'run_id': run.pk, 'line_id': line.pk},
            title=payslip_pdf_title(run.period_label), marker=run.period_label, line_id=line.pk, sleep=sleep,
        )
    finally:
        connections.close_all()


def generate_payslip_pdfs(lines, *, sleep=None) -> dict[int, bytes]:
    """Render every payslip in ``lines`` on a bounded pool; the result is ordered by line id.

    The first hard failure (or exhausted retries) cancels the pending renders and raises
    ``YearCloseRenderError``, so no partial set ever reaches a checksummed archive.
    """
    from django.conf import settings

    sleep = sleep or time.sleep
    lines = sorted(lines, key=lambda line: line.pk)
    if not lines:
        return {}
    executor = ThreadPoolExecutor(max_workers=max(1, settings.EXPORT_RENDER_CONCURRENCY))
    try:
        futures = {executor.submit(_render_payslip_with_retries, line, sleep): line.pk for line in lines}
        results: dict[int, bytes] = {}
        for future in as_completed(futures):
            results[futures[future]] = future.result()
    except BaseException:
        executor.shutdown(wait=True, cancel_futures=True)
        raise
    executor.shutdown(wait=True)
    return {line.pk: results[line.pk] for line in lines}


def generate_payroll_pdf(run, *, retry=False, sleep=None) -> io.BytesIO:
    """One consolidated PDF for a finalized run: the cover, then every payslip on its own page.

    Runs over ``RUN_PDF_CHUNK_SIZE`` payslips render in chunks that are merged. ``retry=True``
    (batch callers such as Year Close) retries transient renderer errors like the payslips do and
    raises ``YearCloseRenderError``; interactive requests keep the single attempt.
    Returns a ``BytesIO`` positioned at 0.
    """
    from django.conf import settings

    from core.utils.pdf_render import RendererTimeout

    title = run_pdf_title(run.period_label)
    sleep = sleep or time.sleep
    parts = []
    deadline = time.monotonic() + PDF_INTERACTIVE_TOTAL_DEADLINE_SECONDS
    for chunk in range(run_pdf_chunk_count(run)):
        params = {'run_id': run.pk, 'chunk': chunk}
        if retry:
            parts.append(_render_system_pdf_with_retries(
                'payroll.run', params, title=title, marker=run.period_label, line_id=None, sleep=sleep,
            ))
        else:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise RendererTimeout('The payroll PDF took too long to render.')
            parts.append(_render_system_pdf(
                'payroll.run', params, title=title, marker=run.period_label,
                timeout=min(settings.PDF_BATCH_RENDER_TIMEOUT_SECONDS, math.ceil(remaining)),
            ))
    return io.BytesIO(parts[0] if len(parts) == 1 else merge_pdfs(parts, title))
