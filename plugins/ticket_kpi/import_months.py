"""Shared multi-month scan, preview, and bucket preparation for ticket uploads."""
from datetime import date, datetime
from typing import Any, Dict, List

from .models import TicketImportBatch
from .standby_matching import classify_standby_records


def _month_date(month_str: str) -> date:
    return datetime.strptime(month_str, '%Y-%m-%d').date()


def prepare_upload_import(
    mapper,
    df,
    effective_mapping: Dict[str, str],
    effective_transforms: Dict[str, Dict[str, str]],
    compute_resolution: bool,
    compute_sla: bool,
    tz,
    owner,
    client_ids: List[int],
) -> Dict[str, Any]:
    """Parse an upload, determine single vs multi-month mode, and classify Standby.

    Returns a dict with:
      - ``import_mode``: ``'multi'`` (>= 2 detected months) or ``'single'``
      - ``scan``: result of ``mapper.scan_opening_months``
      - ``records``: all parsed records (with ``row_index`` and ``is_standby`` set)
      - ``errors``: normalization errors
      - ``resolved_mapping``: resolved ``{our_field: df_column}``
      - ``buckets``: ordered dict ``{'YYYY-MM-01': [record, ...]}`` (multi-month)
      - ``months``: list of ``{'month', 'row_count', 'status'}`` (multi-month)
      - ``unassigned_row_count``: count of rows with no usable opening date
      - ``unassigned_rows``: capped diagnostic list for rows missing opening date
    """
    records, errors, resolved_mapping = mapper.process_file(
        df,
        effective_mapping,
        effective_transforms,
        compute_resolution=compute_resolution,
        compute_sla=compute_sla,
        default_tz=tz,
        tag_standby=True,
    )

    resolved_created_col = resolved_mapping.get('created_at')
    scan = mapper.scan_opening_months(df, resolved_created_col, default_tz=tz)
    import_mode = 'multi' if len(scan['detected_months']) >= 2 else 'single'
    has_opening_time: List[bool] = []
    for rec in records:
        if not resolved_created_col:
            has_opening_time.append(False)
        else:
            raw_val = df.iloc[rec['row_index'] - 1].get(resolved_created_col)
            has_opening_time.append(mapper.has_explicit_time(raw_val))

    classify_standby_records(owner, client_ids, records, has_opening_time, tz)

    if import_mode == 'single':
        return {
            'import_mode': 'single',
            'scan': scan,
            'records': records,
            'errors': errors,
            'resolved_mapping': resolved_mapping,
            'buckets': {},
            'months': [],
            'unassigned_row_count': scan['unassigned_row_count'],
            'unassigned_rows': [],
        }

    buckets: Dict[str, List[Dict[str, Any]]] = {}
    unassigned_rows: List[str] = []
    for rec in records:
        created_at = rec.get('created_at')
        if not created_at:
            if len(unassigned_rows) < 20:
                tid = rec.get('ticket_id') or f"Row {rec['row_index']}"
                unassigned_rows.append(f"Row {rec['row_index']} ({tid}): missing opening date")
            continue
        month_key = created_at.astimezone(tz).strftime('%Y-%m-01')
        buckets.setdefault(month_key, []).append(rec)

    sorted_month_keys = sorted(buckets.keys())
    month_dates = [_month_date(m) for m in sorted_month_keys]
    existing_batches = {
        b.month.strftime('%Y-%m-01'): b
        for b in TicketImportBatch.objects.filter(
            user=owner, month__in=month_dates, is_overridden=False
        ).only('id', 'month', 'reviewed_by_id')
    }

    months_summary: List[Dict[str, Any]] = []
    for m in sorted_month_keys:
        existing = existing_batches.get(m)
        if existing is not None:
            m_status = 'reviewed' if existing.reviewed_by_id is not None else 'existing'
        else:
            m_status = 'ready'
        months_summary.append({
            'month': m,
            'row_count': len(buckets[m]),
            'status': m_status,
        })

    return {
        'import_mode': 'multi',
        'scan': scan,
        'records': records,
        'errors': errors,
        'resolved_mapping': resolved_mapping,
        'buckets': buckets,
        'months': months_summary,
        'unassigned_row_count': scan['unassigned_row_count'],
        'unassigned_rows': unassigned_rows,
    }
