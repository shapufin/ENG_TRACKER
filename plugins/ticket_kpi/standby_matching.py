"""Standby turn classification for imported KPI tickets.

Checks whether a ticket's opening timestamp falls inside an approved
``StandbyLog`` shift for the batch owner in the business timezone.
"""
from datetime import datetime, timedelta
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

from apps.standby.models.core import StandbyLog


def _local_interval(log: StandbyLog, tz) -> Tuple[datetime, datetime]:
    """Return half-open [start, end) aware datetimes in ``tz`` for a StandbyLog."""
    start_dt = datetime.combine(log.date, log.start_time, tzinfo=tz)
    end_date = log.date + timedelta(days=1) if log.end_time <= log.start_time else log.date
    end_dt = datetime.combine(end_date, log.end_time, tzinfo=tz)
    return start_dt, end_dt


def classify_standby_records(
    owner,
    client_ids: Iterable[int],
    records: List[Dict[str, Any]],
    has_opening_time: Optional[List[bool]],
    tz,
) -> None:
    """Populate ``record['is_standby']`` in-place on parsed ticket dicts.

    - ``True``: ticket opened inside an approved ``StandbyLog`` turn for ``owner``
      (matching ``client_ids`` when provided).
    - ``False``: ticket has a usable opening timestamp outside any qualifying turn.
    - ``None``: ticket has no usable opening timestamp (e.g. missing or date-only).
    """
    selected_clients: Set[int] = {int(cid) for cid in client_ids if cid is not None}
    local_times: List[Optional[datetime]] = []
    min_date = None
    max_date = None

    for idx, rec in enumerate(records):
        created_at = rec.get('created_at')
        usable = bool(created_at) and (
            has_opening_time[idx] if has_opening_time is not None else True
        )
        if not usable:
            local_times.append(None)
            continue
        local_dt = created_at.astimezone(tz)
        local_times.append(local_dt)
        d = local_dt.date()
        if min_date is None or d < min_date:
            min_date = d
        if max_date is None or d > max_date:
            max_date = d

    if min_date is None or max_date is None:
        for rec in records:
            rec['is_standby'] = None
        return

    logs_qs = StandbyLog.objects.filter(
        user=owner,
        status='approved',
        is_deleted=False,
        start_time__isnull=False,
        end_time__isnull=False,
        date__gte=min_date - timedelta(days=1),
        date__lte=max_date,
    )
    if selected_clients:
        logs_qs = logs_qs.prefetch_related('clients')

    intervals_by_date: Dict[Any, List[Tuple[datetime, datetime]]] = {}
    for log in logs_qs:
        if selected_clients:
            log_clients = {c.id for c in log.clients.all()}
            if not (log_clients & selected_clients):
                continue
        interval = _local_interval(log, tz)
        intervals_by_date.setdefault(log.date, []).append(interval)

    for idx, rec in enumerate(records):
        local_dt = local_times[idx]
        if local_dt is None:
            rec['is_standby'] = None
            continue
        d = local_dt.date()
        candidates = (
            intervals_by_date.get(d, [])
            + intervals_by_date.get(d - timedelta(days=1), [])
        )
        rec['is_standby'] = any(start <= local_dt < end for start, end in candidates)
