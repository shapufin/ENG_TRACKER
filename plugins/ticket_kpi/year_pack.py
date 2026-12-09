"""The Performance page's year pack: the core year records plus ticket figures and documents.

Who may ask for whose pack is decided by the viewset; this module decides what that pack holds:

- own pack: every record the account owns, My Records included, documents of every status;
- another account's pack: no My Records, approved documents only, and for a viewer without
  org-wide read (staff, HR) only the overtime and standby rows they own (owner rule).
"""

from functools import partial
from pathlib import PurePosixPath

from django.utils.text import slugify

from apps.dashboard.year_pack import (
    PackDocument,
    PackSheet,
    bounded_rows,
    build_year_pack,
    build_year_pack_payload,
    year_pack_response,
)
from apps.reports.export_views import render_pdf_export
from apps.users.services.leader_ownership import owned_by_leader_q
from core.utils.timezone_local import business_tz

from .analytics import compute_yearly_summary
from .models import KPIEvidence, MonthlyKPI

KPI_COLUMNS = (
    ("Total tickets", "total_tickets"),
    ("Closed", "closed_tickets"),
    ("Open", "open_tickets"),
    ("Average resolution hours", "avg_resolution_hours"),
    ("Median resolution hours", "p50_resolution_hours"),
    ("90th percentile hours", "p90_resolution_hours"),
    ("SLA compliance %", "sla_compliance_pct"),
    ("SLA breaches", "sla_breached_count"),
)


def _performance_sheet(subject, year):
    months = bounded_rows(MonthlyKPI.objects.filter(user=subject, month__year=year).order_by("month"))
    summary = compute_yearly_summary(year, [subject.id])
    figures = (
        ("Tickets", summary["total_tickets"]),
        ("Average resolution hours", summary.get("avg_resolution_hours")),
        ("SLA compliance %", summary.get("sla_compliance_pct")),
    )
    return PackSheet(
        title="Performance",
        header=["Month", *(label for label, _ in KPI_COLUMNS)],
        rows=[[kpi.month.strftime("%Y-%m"), *(getattr(kpi, field) for _, field in KPI_COLUMNS)] for kpi in months],
        summary=tuple(f"{label}: {'no data' if value is None else value}" for label, value in figures),
    )


def _documents(subject, year, approved_only):
    """Return ``(index sheet, files to copy, names of files missing from storage)``."""
    queryset = KPIEvidence.objects.filter(user=subject, month__year=year).select_related("reviewed_by")
    if approved_only:
        queryset = queryset.filter(status="approved")
    rows, files, missing = [], [], []
    for item in bounded_rows(queryset.order_by("month", "id")):
        month = item.month.strftime("%Y-%m")
        filename = PurePosixPath(item.file.name or "").name
        name = f"documents/{month}/{item.status}/{item.id}-{filename}"
        storage = item.file.storage
        present = bool(filename) and storage.exists(item.file.name)
        if present:
            files.append(PackDocument(name, item.file.size, partial(storage.open, item.file.name, "rb")))
        else:
            missing.append(name)
        reviewer = item.reviewed_by
        rows.append(
            [
                month,
                item.get_evidence_type_display(),
                item.status,
                name,
                item.description,
                (reviewer.get_full_name() or reviewer.username) if reviewer else "",
                item.reviewed_at.astimezone(business_tz()).date().isoformat() if item.reviewed_at else "",
                "included" if present else "missing",
            ]
        )
    header = ["Month", "Type", "Status", "File in ZIP", "Description", "Reviewed by", "Reviewed on", "File"]
    return PackSheet(title="Documents", header=header, rows=rows), files, missing


class PdfRenderRefused(Exception):
    """The renderer answered with an error response; ``response`` is what the caller returns."""

    def __init__(self, response):
        self.response = response
        super().__init__(f"PDF render answered {response.status_code}")


def _pack_scope(viewer, subject):
    """``(own, row scope, manifest scope sentence)`` for ``viewer`` exporting ``subject``."""
    own = viewer.id == subject.id
    org_wide = own or viewer.is_staff or viewer.is_superuser or viewer.profile.is_hr
    row_scope = None if org_wide else owned_by_leader_q(viewer.id)
    if own:
        scope = "authenticated account only"
    else:
        scope = "exported by another account: My Records excluded, approved documents only"
        if row_scope is not None:
            scope += ", overtime and standby limited to rows owned by the exporter"
    return own, row_scope, scope


def subject_year_pack_payload(viewer, subject, year, today):
    """The print payload of ``subject``'s pack as ``viewer`` may see it (the ``ticket_kpi.year_pack`` kind)."""
    own, row_scope, scope = _pack_scope(viewer, subject)
    payload = build_year_pack_payload(
        subject,
        year,
        today=today,
        scope=scope,
        row_scope=row_scope,
        include_records=own,
        sheets=(_performance_sheet(subject, year),),
    )
    return {**payload, "viewer": viewer.get_full_name() or viewer.username}


def _render_summary_pdf(viewer, subject, year):
    def render():
        response = render_pdf_export(
            viewer,
            "ticket_kpi.year_pack",
            {"year": year, "user_id": None if viewer.id == subject.id else subject.id},
        )
        if response.status_code != 200:
            raise PdfRenderRefused(response)
        return response.content

    return render


def subject_year_pack_response(viewer, subject, year, fmt, today):
    """Build ``subject``'s pack as ``viewer`` may see it and return the download response."""
    own, row_scope, scope = _pack_scope(viewer, subject)
    performance = _performance_sheet(subject, year)
    index, files, missing = _documents(subject, year, approved_only=not own)
    try:
        content, data = build_year_pack(
            subject,
            year,
            fmt,
            today=today,
            scope=scope,
            row_scope=row_scope,
            include_records=own,
            sheets=(performance, index),
            documents=files,
            missing_documents=missing,
            render_pdf=_render_summary_pdf(viewer, subject, year),
        )
    except PdfRenderRefused as exc:
        return exc.response
    person = slugify(subject.get_full_name()) or slugify(subject.username) or str(subject.id)
    return year_pack_response(
        content, data, fmt, f"year-pack-{person}-{year}", has_extra_records=bool(performance.rows or index.rows)
    )
