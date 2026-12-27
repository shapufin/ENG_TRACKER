"""Server-side paging of the governance records an HBPR may read.

The page is produced by the **existing** resource viewsets (their scoped
``get_queryset`` and their redacting serializers), so this module holds no
second copy of the security logic: whatever the viewset would list for this
HBPR is exactly what can appear here. It only adds the common filters and the
limit/offset window.
"""
import re
from dataclasses import dataclass
from typing import Callable

from django.utils import timezone
from rest_framework.exceptions import ValidationError

from . import csv_export
from .csv_export import build_records_csv

from .viewsets import (
    AbsenceViewSet,
    IdleFlagViewSet,
    MeetingViewSet,
    PIPRecordViewSet,
    PromotionFlagViewSet,
    ReviewDeliveryViewSet,
)

MAX_LIMIT = 100
_PERIOD = re.compile(r'^(\d{4})-(0[1-9]|1[0-2])$')


def _equals(field):
    return lambda qs, value: qs.filter(**{field: value})


def _absence_status(qs, value):
    if value == 'addressed':
        return qs.filter(addressed_on__isnull=False)
    if value == 'open':
        return qs.filter(addressed_on__isnull=True)
    raise ValidationError({'status': 'status must be "open" or "addressed".'})


def _pip_status(qs, value):
    if value == 'draft':
        return qs.filter(status__in=('draft', 'active'), approved_at__isnull=True)
    if value == 'active':
        return qs.filter(status='active', approved_at__isnull=False)
    return qs.filter(status=value)


@dataclass(frozen=True)
class RecordSpec:
    viewset: type
    leader_field: str
    date_field: str
    status_filter: Callable | None = None
    statuses: tuple = ()


# Keys are the `?kind=` vocabulary shared with the notification deep links.
RECORD_SPECS = {
    'meetings': RecordSpec(
        MeetingViewSet, 'organizer', 'occurred_on', _equals('meeting_type'),
        ('team_meeting', 'tl_sync'),
    ),
    'idle': RecordSpec(
        IdleFlagViewSet, 'flagged_by', 'flagged_on', _equals('status'), ('open', 'resolved'),
    ),
    'absences': RecordSpec(
        AbsenceViewSet, 'flagged_by', 'absence_date', _absence_status, ('open', 'addressed'),
    ),
    'reviews': RecordSpec(ReviewDeliveryViewSet, 'leader', 'delivered_on'),
    'pips': RecordSpec(
        PIPRecordViewSet, 'tl', 'start_date', _pip_status,
        ('draft', 'active', 'completed', 'cancelled'),
    ),
    'promotions': RecordSpec(
        PromotionFlagViewSet, 'nominated_by', 'nominated_on', _equals('status'),
        ('nominated', 'promoted', 'declined'),
    ),
}


def parse_period(raw):
    if not raw:
        return None
    match = _PERIOD.match(raw)
    if not match:
        raise ValidationError({'period': 'period must be YYYY-MM.'})
    return int(match.group(1)), int(match.group(2))


def _scoped_qs(request, *, kind, leader=None, status=None, period=None):
    """The resource viewset's own scoped queryset plus the common filters.

    No serialization happens here, so this is also what the counts endpoint
    uses: whatever the viewset would list for this HBPR is exactly what gets
    counted — there is no second copy of the scope logic.
    """
    spec = RECORD_SPECS.get(kind)
    if spec is None:
        raise ValidationError({'kind': f'kind must be one of {sorted(RECORD_SPECS)}.'})

    view = spec.viewset()
    view.request = request
    view.action = 'list'
    view.format_kwarg = None
    view.args = ()
    view.kwargs = {}

    qs = view.get_queryset()
    if leader is not None:
        qs = qs.filter(**{spec.leader_field: leader})
    if status:
        if spec.status_filter is None:
            raise ValidationError({'status': f'{kind} records have no status filter.'})
        qs = spec.status_filter(qs, status)
    parsed = parse_period(period)
    if parsed:
        year, month = parsed
        qs = qs.filter(**{f'{spec.date_field}__year': year, f'{spec.date_field}__month': month})
    return spec, view, qs


def records_summary(request, *, leader=None, period=None):
    """``{kind: count}`` for every record kind under the same scope as the pages.

    Deliberately no ``status`` filter: statuses are per-kind vocabularies, so
    one value cannot apply to all six counts. The sidebar shows these
    leader+period counts; the active kind's own page total (status included)
    stays the precise filtered number.
    """
    return {
        kind: _scoped_qs(request, kind=kind, leader=leader, period=period)[2].count()
        for kind in RECORD_SPECS
    }


def records_csv(request, *, kind, leader=None, status=None, period=None):
    """``(filename, content)`` for a full filtered CSV download.

    Same scope, filters and redacting serializer as the page — the download
    can never contain more (or less redacted) than the JSON list. Capped:
    a huge export is a 400 asking for narrower filters, never a timeout.
    """
    spec, view, qs = _scoped_qs(
        request, kind=kind, leader=leader, status=status, period=period)
    total = qs.count()
    if total > csv_export.CSV_MAX_ROWS:
        raise ValidationError({
            'file_format': (
                f'{total} rows exceed the {csv_export.CSV_MAX_ROWS}-row CSV limit — '
                'refine the filters.'
            ),
        })
    serializer = view.get_serializer(qs, many=True)
    stamp = timezone.now().strftime('%Y%m%d')
    rows = serializer.data
    if kind == 'pips':
        for row in rows:
            if row['status'] == 'active' and row['approved_at'] is None:
                row['status'] = 'draft'
    return f'hbpr-{kind}-records-{stamp}.csv', build_records_csv(rows, getattr(view, 'csv_exclude', ()))


def records_page(request, *, kind, leader=None, status=None, period=None, limit=25, offset=0):
    """``{count, results}`` for one record kind, scoped and redacted by its viewset."""
    spec, view, qs = _scoped_qs(request, kind=kind, leader=leader, status=status, period=period)

    total = qs.count()
    # The models order by their date alone; break ties on pk so offset paging is stable.
    window = list(qs.order_by(f'-{spec.date_field}', '-pk')[offset:offset + limit])
    serializer = view.get_serializer(window, many=True)
    return {'count': total, 'results': serializer.data}
