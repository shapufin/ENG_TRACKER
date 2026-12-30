"""Read-only PM Scorecard & Governance Explorer API (``PM_MOCKUP/DESIGN.md`` §§3–5, 9).

Dedicated endpoints for Project Managers — never mixes with ``HbprViewSet`` and
never requires ``permissions.0010`` (HBPR plugin view grant). Scoped strictly
through ``apps.users.services.pm_scope.get_pm_scope`` to paired Line Managers
and their active linked team members.

Privacy guardrails:
- Private ``notes``, ``MeetingAttendee.notes``, and ``reference_url`` are NEVER
  selected or returned.
- ``Meeting.shared_summary`` is returned only when ``shared_at`` is set;
  otherwise ``None`` (rendered as "Summary restricted or unavailable").
- A 1-on-1 appears only while its Line Manager shares it with this PM and the
  employee already has the minutes (owner ruling Q1, 2026-12-24). Until then no
  door shows it, not even that it took place.
- A squad meeting appears when the Line Manager wrote a ``pm_note`` or shared its minutes
  while paired with this PM; only the second one opens the minutes (rulings 2026-12-22 and -28).
- Minutes of a template meeting are the partner text (``partner_summary``).
- ``EPR`` is intentionally excluded (separate scorecard domain per DESIGN.md §4).
"""

from __future__ import annotations

from datetime import date
from io import BytesIO

from django.contrib.auth import get_user_model
from django.db import connection, transaction
from django.db.models import BigIntegerField, Case, CharField, Count, DateField, F, Func, Prefetch, Q, TextField, Value, When
from django.db.models.functions import Cast, Coalesce, Collate, Concat, NullIf
from django.db.models.sql.constants import CURSOR
from django.http import HttpResponse
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from openpyxl import Workbook
from rest_framework import permissions, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from apps.leave_management.models import LeaveRequest
from apps.users.models import TeamMembership
from apps.users.pm_permissions import IsProjectManager
from apps.users.services.pm_scope import get_pm_scope
from apps.users.services.team_leaders import italian_tl_user_ids
from core.mixins.permissions import PluginEnabledMixin
from core.utils.csv_safe import CELL_LIMIT, xlsx_safe_row
from core.utils.timezone_local import business_today, business_tz

from . import meeting_release
from .meeting_access import pm_share_ids
from .meeting_minutes import copy_for, for_reader, shared_text, shared_view
from .models import PARTNER_SHARED, Absence, IdleFlag, Meeting, PIPRecord, PromotionFlag, ReviewDelivery
from .names import display_name

User = get_user_model()

VALID_KINDS = ('meeting', 'idle', 'absence', 'review', 'pip', 'promotion')
DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100
# Above this a workbook is refused, never cut short.
EXPORT_MAX_ROWS = 20_000
EXPORT_BATCH = 500
KIND_LABELS = {
    'meeting': 'Meeting', 'idle': 'Idle', 'absence': 'Absence', 'review': 'Review', 'pip': 'PIP',
    'promotion': 'Promotion',
}
SEARCH_KEY_BATCH_SIZE = 512
_STRIP_CHARS = ''.join(chr(value) for value in (
    *range(0x09, 0x0E), *range(0x1C, 0x21), 0x85, 0xA0, 0x1680,
    *range(0x2000, 0x200B), 0x2028, 0x2029, 0x202F, 0x205F, 0x3000,
))


def _display_name(user) -> str:
    return display_name(user) or ''


def _parse_optional_date(value: str | None, param: str) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise ValidationError({param: f'Invalid ISO date for "{param}".'}) from exc


def _parse_positive_int(value: str | None, param: str, *, default: int | None = None, maximum: int | None = None) -> int | None:
    if value is None or value == '':
        return default
    try:
        parsed = int(value)
    except (TypeError, ValueError) as exc:
        raise ValidationError({param: f'"{param}" must be an integer.'}) from exc
    if parsed < 1:
        raise ValidationError({param: f'"{param}" must be at least 1.'})
    if maximum is not None and parsed > maximum:
        return maximum
    return parsed


def _primary_team_name(user) -> str | None:
    profile = getattr(user, 'profile', None)
    if profile is None:
        return None
    memberships = [membership for membership in profile.team_memberships.all()
                   if not membership.is_deleted and membership.team.is_active and not membership.team.is_deleted]
    for membership in memberships:
        if membership.is_primary_team and membership.team_id:
            return membership.team.name
    for membership in memberships:
        if membership.team_id:
            return membership.team.name
    return None


def _lm_for_record(owner_user_id: int | None, scope) -> list[int]:
    if owner_user_id is None:
        return []
    if owner_user_id in scope.line_manager_ids:
        return [owner_user_id]
    return scope.member_to_lm_ids.get(owner_user_id, [])


def _meeting_content_label(pm_note, minutes) -> str:
    """The Status of a meeting for this PM: what they may read of it. List, search, detail and workbook use it."""
    if pm_note:
        return 'Note and minutes' if minutes else 'Note only'
    return 'Minutes only' if minutes else 'No shared content'


def _search_haystack(title, person, line_manager, team, kind, status_label, shared_summary, pm_note):
    return ' '.join([
        title, person, line_manager, team or '', kind, status_label, shared_summary or '', pm_note or '',
    ]).lower()


def _matches_filters(item: dict, *, lm_id: int | None, kind: str | None, status_filter: str | None, date_from: date | None, date_to: date | None, search: str) -> bool:
    if kind and item['kind'] != kind:
        return False
    if lm_id is not None and lm_id not in item['line_manager_ids']:
        return False
    if status_filter and status_filter != 'all':
        if kind == 'meeting':
            if status_filter == 'one_on_one' and not item['is_one_on_one']:
                return False
            if status_filter in ('team_ops', 'team_meeting') and item['is_one_on_one']:
                return False
        elif item['status'] != status_filter:
            return False
    rec_date = date.fromisoformat(item['recorded_date'])
    if date_from and rec_date < date_from:
        return False
    if date_to and rec_date > date_to:
        return False
    if search:
        haystack = _search_haystack(
            item['title'], item['person_name'], item['line_manager_name'], item['team_name'],
            item['kind'], item['status_label'], item['shared_summary'], item['pm_note'],
        )
        if search not in haystack:
            return False
    return True


# What `copy_for` reads.
_COPY_FIELDS = ('published_minutes', 'release_due_at', 'release_minutes', 'finalised_at')


def _shared_squad_minutes(scope):
    return PARTNER_SHARED & Q(pk__in=pm_share_ids(scope))


def _note_in_reach(scope):
    """A note written for this PM: the meeting is not older than the pairing in effect.
    A note has no sending time of its own, so the meeting's date stands for it."""
    reach = Q(pk__in=[])
    for leader_id, first_day in scope.since.items():
        reach |= Q(organizer_id=leader_id, occurred_on__gte=first_day)
    return ~Q(pm_note='') & reach


def _meeting_minutes(scope):
    """The minutes this PM may read, or ''. A squad meeting can be listed for its note alone.

    Partner text, else the text of an old row, as in ``SharedOneOnOneSerializer.get_summary``."""
    return Case(
        When(Q(release_due_at__isnull=False) & _shared_squad_minutes(scope), then=F('final_partner_summary')),
        When(release_due_at__isnull=False, then=Value('')),
        When(shared_at__isnull=True, then=Value('')),
        When(Q(meeting_type='team_meeting') & ~_shared_squad_minutes(scope), then=Value('')),
        When(~Q(partner_summary=''), then=F('partner_summary')),
        default=F('shared_summary'), output_field=TextField(),
    )


def _open_items(minutes) -> list:
    """Items of a reader's version that were not closed when the minutes were shared."""
    return [item for item in minutes['action_items'] if item.get('status') not in ('closed', 'dropped')]


def _attach_meeting_facts(rows: list[dict]) -> None:
    """Signals and action counts for the PM Meetings list, from the shared copy only.

    A row without ``shared_summary`` is one whose minutes this PM may not read, so it has none."""
    meeting_rows = [row for row in rows if row['kind'] == 'meeting']
    readable = [row['record_id'] for row in meeting_rows if row['shared_summary']]
    meetings = Meeting.objects.only('id', 'template_version', *_COPY_FIELDS).in_bulk(readable)
    for row in meeting_rows:
        meeting = meetings.get(row['record_id'])
        view = shared_view(meeting, 'partner', reasons=True) if meeting else None
        if view is None:
            row['facts'] = None
            continue
        open_items = _open_items(for_reader(copy_for(meeting, 'partner'), 'partner'))
        row['facts'] = {
            'template_version': meeting.template_version,
            'signals': view['summary'],
            'open_actions': len(open_items),
            'escalations': sum(1 for item in open_items if item.get('escalate')),
        }


def _meeting_totals(scope, *, lm_filter: int | None = None) -> dict:
    """Whole-list figures. Open items are carried from one meeting to the next, so they are
    counted in the latest readable minutes of each person or squad only. A meeting without a team
    is the whole squad's, so it stands for the older per-team minutes of that leader too."""
    rows = (
        _scoped_record_querysets(scope, lm_filter=lm_filter)['meeting']
        .annotate(_pm_minutes=_meeting_minutes(scope))
        .annotate(
            _pm_readable=Case(When(_pm_minutes='', then=Value(False)), default=Value(True)),
            _pm_published=Case(
                When(finalised_at__isnull=False, then=Value(True)),
                When(Q(published_minutes__isnull=False) & ~Q(published_minutes={}), then=Value(True)),
                default=Value(False)),
        )
        .order_by('-occurred_on', '-pk')
        .values_list(
            'pk', 'organizer_id', 'meeting_type', 'counterparty_id', 'team_id', '_pm_note',
            '_pm_readable', '_pm_published')
    )
    totals = {'shared': 0, 'notes': 0, 'open_actions': 0, 'escalations': 0}
    seen = set()
    latest = []
    for pk, leader, kind, counterparty, team, pm_note, readable, published in rows:
        totals['notes'] += bool(pm_note)
        if not readable:
            continue
        totals['shared'] += 1
        thread = (leader, kind, team if kind == 'team_meeting' else counterparty)
        # (Rows come newest first, so the teamless meeting is seen before the ones it replaced.)
        if published and thread not in seen and (leader, kind, None) not in seen:
            seen.add(thread)
            latest.append(pk)
    for meeting in Meeting.objects.filter(pk__in=latest).only('id', *_COPY_FIELDS):
        open_items = _open_items(for_reader(copy_for(meeting, 'partner'), 'partner'))
        totals['open_actions'] += len(open_items)
        totals['escalations'] += sum(1 for item in open_items if item.get('escalate'))
    return totals


def _scoped_record_querysets(scope, *, lm_filter: int | None = None):
    """Apply the same current-owner boundary to list, detail, and counts."""
    leaders = {lm_filter} if lm_filter is not None else set(scope.line_manager_ids)

    def pairs(owner_field, subject_field):
        condition = Q(pk__in=[])
        for leader_id in leaders:
            member_ids = [member for member, ids in scope.member_to_lm_ids.items() if leader_id in ids]
            if member_ids:
                condition |= Q(**{owner_field: leader_id, f'{subject_field}__in': member_ids})
        return condition

    meetings = (
        (
            Q(meeting_type='one_on_one', shared_at__isnull=False,
              pk__in=pm_share_ids(scope))
            & pairs('organizer_id', 'counterparty_id')
        )
        | Q(
            meeting_type='tl_sync', organizer_id__in=leaders,
            counterparty_id__in=italian_tl_user_ids(), counterparty__is_active=True,
        )
        | (Q(meeting_type='team_meeting', organizer_id__in=leaders)
           & (_note_in_reach(scope) | _shared_squad_minutes(scope)))
    )
    return {
        'meeting': Meeting.objects.filter(meetings).annotate(_pm_note=Case(
            When(_note_in_reach(scope), then=F('pm_note')), default=Value(''), output_field=TextField(),
        )),
        'idle': IdleFlag.objects.filter(pairs('flagged_by_id', 'employee_id')),
        'absence': Absence.objects.filter(pairs('flagged_by_id', 'employee_id')),
        'review': ReviewDelivery.objects.filter(leader_id__in=leaders),
        'pip': PIPRecord.objects.filter(pairs('tl_id', 'employee_id')),
        'promotion': PromotionFlag.objects.filter(pairs('nominated_by_id', 'employee_id')),
    }


def _record_search_name(prefix, *, fallback=None):
    # Match User.get_full_name().strip(), including non-ASCII whitespace.
    strip_function = 'TRIM' if connection.vendor == 'sqlite' else 'BTRIM'
    full_name = Func(
        Concat(F(f'{prefix}first_name'), Value(' '), F(f'{prefix}last_name')),
        Value(_STRIP_CHARS), function=strip_function, output_field=TextField(),
    )
    if fallback is None:
        fallback = F(f'{prefix}username')
    return Coalesce(NullIf(full_name, Value('')), fallback, output_field=TextField())


def _record_label(field, choices):
    return Case(
        *(When(**{field: value}, then=Value(label)) for value, label in choices),
        default=F(field), output_field=TextField(),
    )


def _record_lm_value(owner_field, lm_users, getter):
    return Case(
        *(When(**{owner_field: pk}, then=Value(getter(user) or '')) for pk, user in lm_users.items()),
        default=Value(''), output_field=TextField(),
    )


def _record_key_querysets(
    scope, lm_users, *, lm_filter, kind_filter, status_filter, date_from, date_to, search, subtype_filter=None,
    meetings=True, with_text=False,
):
    """Filter and project only the sortable keys needed for a records page.

    ``with_text`` drops meetings and PIPs that hold nothing a PM could read."""
    scoped = _scoped_record_querysets(scope, lm_filter=lm_filter)
    owners = {'meeting': 'organizer_id', 'idle': 'flagged_by_id', 'absence': 'flagged_by_id',
              'review': 'leader_id', 'pip': 'tl_id', 'promotion': 'nominated_by_id'}
    dates = {'meeting': 'occurred_on', 'idle': 'flagged_on', 'absence': 'absence_date',
             'review': 'delivered_on', 'pip': 'start_date', 'promotion': 'nominated_on'}
    result = []
    for kind, queryset in scoped.items():
        if kind_filter is not None and kind != kind_filter:
            continue
        if kind == 'meeting' and not meetings:
            continue
        if with_text and kind == 'meeting':
            queryset = queryset.alias(_pm_text=_meeting_minutes(scope)).exclude(_pm_text='', _pm_note='')
        elif with_text and kind == 'pip':
            queryset = queryset.exclude(shared_notes='')
        if date_from:
            queryset = queryset.filter(**{f'{dates[kind]}__gte': date_from})
        if date_to:
            queryset = queryset.filter(**{f'{dates[kind]}__lte': date_to})

        if kind == 'meeting':
            effective_status = Case(
                When(~Q(_pm_note=''), then=Value('shared')),
                When(Q(release_due_at__isnull=True, shared_at__isnull=False) & ~Q(shared_summary=''),
                     then=Value('shared')),
                When(finalised_at__isnull=False, then=Value('shared')),
                default=Value('restricted'), output_field=CharField(),
            )
        elif kind == 'absence':
            effective_status = Case(
                When(addressed_on__isnull=False, then=Value('addressed')),
                default=Value('unaddressed'), output_field=CharField(),
            )
        elif kind == 'pip':
            effective_status = Case(
                When(approved_at__isnull=True, status__in=('draft', 'active'), then=Value('awaiting_approval')),
                default=F('status'), output_field=CharField(),
            )
        elif kind == 'review':
            effective_status = Value('delivered', output_field=CharField())
        else:
            effective_status = F('status')
        queryset = queryset.annotate(_pm_status=effective_status)
        if kind == 'meeting' and subtype_filter:
            queryset = queryset.filter(meeting_type=subtype_filter)
        if status_filter and status_filter != 'all':
            if kind_filter == 'meeting':
                if status_filter == 'one_on_one':
                    queryset = queryset.filter(meeting_type='one_on_one')
                else:
                    queryset = queryset.exclude(meeting_type='one_on_one')
            else:
                queryset = queryset.filter(_pm_status=status_filter)

        if search:
            person_prefix = 'leader__' if kind == 'review' else 'employee__'
            if kind == 'meeting':
                counterparty = Case(
                    When(counterparty_id__in=scope.all_visible_user_ids,
                         then=_record_search_name('counterparty__')),
                    default=_record_search_name('counterparty__', fallback=Value('Manager')),
                    output_field=TextField(),
                )
                person = Case(
                    When(meeting_type__in=('one_on_one', 'tl_sync'), then=counterparty),
                    default=_record_search_name('organizer__'), output_field=TextField(),
                )
                title = _record_label('meeting_type', Meeting.MEETING_TYPE_CHOICES)
                label = Value('', output_field=TextField())  # set by _search_record_page
                shared = _meeting_minutes(scope)
                team = Case(When(meeting_type='team_meeting', then=Coalesce(F('team__name'), Value(''))),
                            default=Value(''), output_field=TextField())
            else:
                person = _record_search_name(person_prefix)
                title_prefix = {'idle': 'Idle flag — ', 'absence': 'Unplanned absence — ',
                                'pip': 'PIP — ', 'promotion': 'Promotion nomination — '}
                title = (Concat(Value('Management review — '), F('period'), output_field=TextField())
                         if kind == 'review' else Concat(Value(title_prefix[kind]), person, output_field=TextField()))
                if kind == 'absence':
                    label = Case(When(addressed_on__isnull=False, then=Value('Addressed')),
                                 default=Value('Unaddressed'), output_field=TextField())
                elif kind == 'pip':
                    label = Case(When(_pm_status='awaiting_approval', then=Value('Awaiting approval')),
                                 default=_record_label('status', PIPRecord.STATUS_CHOICES), output_field=TextField())
                elif kind == 'review':
                    label = Value('Delivered', output_field=TextField())
                else:
                    choices = IdleFlag.STATUS_CHOICES if kind == 'idle' else PromotionFlag.STATUS_CHOICES
                    label = _record_label('status', choices)
                if kind == 'review':
                    shared = Concat(Value('Delivered to '), F('recipient'), Value(' for '), F('period'),
                                    Value('.'), output_field=TextField())
                elif kind in ('idle', 'pip'):
                    shared = F({'idle': 'productivity_task', 'pip': 'shared_notes'}[kind])
                else:
                    shared = Value('', output_field=TextField())
                team = _record_lm_value(owners[kind], lm_users, _primary_team_name)

            lm_name = _record_lm_value(owners[kind], lm_users, _display_name)
            if kind == 'meeting':
                person_id = Case(
                    When(meeting_type__in=('one_on_one', 'tl_sync'),
                         counterparty_id__in=scope.all_visible_user_ids, then=F('counterparty_id')),
                    When(meeting_type='team_meeting', then=F('organizer_id')),
                    default=Value(None), output_field=BigIntegerField(),
                )
                subtype = F('meeting_type')
            else:
                person_id = F('leader_id' if kind == 'review' else 'employee_id')
                subtype = Value(None, output_field=CharField())
            metadata_date_field = {'idle': 'resolved_on', 'absence': 'addressed_on',
                                   'pip': 'closed_on', 'promotion': 'decided_on'}.get(kind)
            metadata_date = F(metadata_date_field) if metadata_date_field else Value(None, output_field=DateField())
            decision = {'idle': 'Line Manager', 'absence': 'Line Manager', 'review': 'Ops / GM',
                        'pip': 'Staff / HR', 'promotion': 'Staff / HR'}.get(kind)
            queryset = queryset.annotate(
                _pm_person_id=Cast(person_id, output_field=BigIntegerField()),
                _pm_person_name=Cast(person, output_field=TextField()),
                _pm_owner=Cast(F(owners[kind]), output_field=BigIntegerField()),
                _pm_lm_name=Cast(lm_name, output_field=TextField()),
                _pm_team=NullIf(team, Value(''), output_field=TextField()),
                _pm_title=Cast(title, output_field=TextField()),
                _pm_response_status=Cast(F('_pm_status'), output_field=TextField()),
                _pm_label=Cast(label, output_field=TextField()),
                _pm_summary=NullIf(shared, Value(''), output_field=TextField()),
                _pm_note_text=(NullIf(F('_pm_note'), Value(''), output_field=TextField()) if kind == 'meeting'
                               else Value(None, output_field=TextField())),
                _pm_subtype=Cast(subtype, output_field=TextField()),
                _pm_decision=Value(decision, output_field=TextField()),
                _pm_meta_date=metadata_date,
                _pm_period=Cast(F('period'), output_field=TextField()) if kind == 'review' else Value(None, output_field=TextField()),
                _pm_recipient=Cast(F('recipient'), output_field=TextField()) if kind == 'review' else Value(None, output_field=TextField()),
            )

        sort_key = Concat(Value(f'{kind}-'), Cast('pk', output_field=CharField()), output_field=CharField())
        if connection.vendor in ('sqlite', 'postgresql'):
            sort_key = Collate(sort_key, 'BINARY' if connection.vendor == 'sqlite' else 'C')
        projected = [
            '_pm_person_id', '_pm_person_name', '_pm_owner', '_pm_lm_name', '_pm_team',
            '_pm_title', '_pm_response_status', '_pm_label', '_pm_summary', '_pm_note_text', '_pm_subtype', '_pm_decision',
            '_pm_meta_date', '_pm_period', '_pm_recipient',
        ] if search else []
        queryset = queryset.order_by().annotate(
            _pm_date=F(dates[kind]), _pm_kind=Value(kind, output_field=CharField()), _pm_id=F('pk'),
            _pm_sort=sort_key,
        ).values('_pm_date', '_pm_kind', '_pm_id', '_pm_sort', *projected)
        result.append(queryset)
    return result


def _record_from_projection(row, scope):
    kind, recorded = row['_pm_kind'], row['_pm_date'].isoformat()
    extra_date = row['_pm_meta_date'].isoformat() if row['_pm_meta_date'] else None
    metadata = {
        'meeting': {},
        'idle': {'idle_week': recorded, 'resolved_on': extra_date},
        'absence': {'absence_dates': recorded, 'addressed_on': extra_date},
        'review': {'period': row['_pm_period'], 'recipient': row['_pm_recipient']},
        'pip': {'closed_on': extra_date},
        'promotion': {'decided_on': extra_date},
    }[kind]
    return {
        'id': row['_pm_sort'], 'record_id': row['_pm_id'], 'kind': kind,
        'is_one_on_one': kind == 'meeting' and row['_pm_subtype'] == 'one_on_one',
        'subtype': row['_pm_subtype'], 'title': row['_pm_title'], 'recorded_date': recorded,
        'status': row['_pm_response_status'], 'status_label': row['_pm_label'],
        'person_id': row['_pm_person_id'], 'person_name': row['_pm_person_name'],
        'is_person_employee': row['_pm_person_id'] in scope.member_ids,
        'line_manager_ids': [row['_pm_owner']], 'line_manager_id': row['_pm_owner'],
        'line_manager_name': row['_pm_lm_name'], 'team_name': row['_pm_team'],
        'decision_owner': row['_pm_decision'], 'shared_summary': row['_pm_summary'], 'pm_note': row['_pm_note_text'],
        'metadata': metadata,
    }


def _with_current_text(rows):
    """Replace the stored minutes of template meetings in projected rows (see ``shared_text``)."""
    readable = [row for row in rows if row['_pm_kind'] == 'meeting' and row['_pm_summary']]
    meetings = Meeting.objects.only('id', *_COPY_FIELDS).in_bulk([row['_pm_id'] for row in readable])
    for row in readable:
        row['_pm_summary'] = shared_text(meetings[row['_pm_id']], row['_pm_summary'], 'partner')
    return rows


def _search_record_page(keys, scope, search, start, page_size):
    """Count and retain one page from a single statement snapshot in bounded batches."""
    total, results = 0, []
    names = tuple(keys.query.selected)
    # A transaction-scoped chunked cursor is safe with transaction pooling and
    # closes before the connection is returned, even when ORM cursors are disabled.
    with transaction.atomic(using=keys.db):
        compiler = keys.query.get_compiler(using=keys.db)
        cursor = compiler.execute_sql(CURSOR, chunked_fetch=True)
        if cursor is None:
            return total, results
        try:
            batches = iter(lambda: cursor.fetchmany(SEARCH_KEY_BATCH_SIZE), [])
            rows = (
                row for batch in batches
                for row in _with_current_text(
                    [dict(zip(names, values)) for values in compiler.results_iter(results=[batch])])
            )
            for row in rows:
                if row['_pm_kind'] == 'meeting':
                    row['_pm_label'] = _meeting_content_label(row['_pm_note_text'], row['_pm_summary'])
                haystack = _search_haystack(
                    row['_pm_title'], row['_pm_person_name'], row['_pm_lm_name'], row['_pm_team'],
                    row['_pm_kind'], row['_pm_label'], row['_pm_summary'], row['_pm_note_text'],
                )
                if search in haystack:
                    if start <= total < start + page_size:
                        results.append(_record_from_projection(row, scope))
                    total += 1
        finally:
            cursor.close()
    return total, results


def _serialize_records_for_scope(
    scope, lm_users: dict[int, User], *, lm_filter: int | None = None,
    record_kind: str | None = None, record_id: int | None = None, record_ids: dict[str, list[int]] | None = None,
) -> list[dict]:
    if not scope.line_manager_ids:
        return []
    records: list[dict] = []
    querysets = _scoped_record_querysets(scope, lm_filter=lm_filter)

    def _select(queryset, kind):
        if record_kind is not None and record_kind != kind:
            return queryset.none()
        if record_ids is not None:
            return queryset.filter(pk__in=record_ids.get(kind, []))
        return queryset.filter(pk=record_id) if record_id is not None else queryset

    def _lm_meta(lm_ids: list[int]) -> tuple[str, str | None]:
        for candidate in lm_ids:
            if candidate in lm_users:
                u = lm_users[candidate]
                return _display_name(u), _primary_team_name(u)
        return '', None

    def _record_lm_ids(employee_id: int, owner_id: int) -> list[int]:
        return [owner_id] if owner_id in scope.member_to_lm_ids.get(employee_id, []) else []

    def _name_fields(relation):
        return tuple(f'{relation}__{field}' for field in ('id', 'username', 'first_name', 'last_name'))

    # 1. Meetings: the person shown must remain in the current PM scope.
    meetings = _select((
        querysets['meeting']
        .select_related('organizer', 'counterparty', 'team')
        .only('id', 'meeting_type', 'organizer_id', 'counterparty_id', 'team_id', 'team__name', 'occurred_on',
              *_COPY_FIELDS,
              *_name_fields('organizer'), *_name_fields('counterparty'))
        .annotate(_pm_minutes=_meeting_minutes(scope))
        .distinct()
    ), 'meeting')
    for row in meetings:
        if row.meeting_type == 'one_on_one':
            lm_ids = _record_lm_ids(row.counterparty_id, row.organizer_id)
        else:
            lm_ids = [row.organizer_id]
        if not lm_ids or (lm_filter is not None and lm_filter not in lm_ids):
            continue
        lm_name, team_name = _lm_meta(lm_ids)
        is_one_on_one = row.meeting_type == 'one_on_one'
        person = row.counterparty if row.meeting_type in ('one_on_one', 'tl_sync') else row.organizer
        if person and row.meeting_type == 'tl_sync' and person.id not in scope.all_visible_user_ids:
            person_name = person.get_full_name() or 'Manager'
        else:
            person_name = _display_name(person)
        shared = shared_text(row, row._pm_minutes, 'partner') or None
        pm_note = row._pm_note or None
        records.append({
            'id': f'meeting-{row.id}',
            'record_id': row.id,
            'kind': 'meeting',
            'is_one_on_one': is_one_on_one,
            'subtype': row.meeting_type,
            'title': row.get_meeting_type_display(),
            'recorded_date': row.occurred_on.isoformat(),
            'status': 'shared' if (shared or pm_note) else 'restricted',
            'status_label': _meeting_content_label(pm_note, shared),
            'person_id': person.id if person and person.id in scope.all_visible_user_ids else None,
            'person_name': person_name,
            'is_person_employee': bool(person and person.id in scope.member_ids),
            'line_manager_ids': lm_ids,
            'line_manager_id': lm_ids[0],
            'line_manager_name': lm_name,
            'team_name': row.team.name if row.meeting_type == 'team_meeting' and row.team_id else None,
            'decision_owner': None,
            'shared_summary': shared,
            'pm_note': pm_note,
            'metadata': {},
        })

    # 2. Idle flags
    idle_rows = _select((
        querysets['idle']
        .select_related('employee')
        .only('id', 'employee_id', 'flagged_by_id', 'flagged_on', 'status', 'productivity_task',
              'resolved_on', *_name_fields('employee'))
        .distinct()
    ), 'idle')
    for row in idle_rows:
        lm_ids = _record_lm_ids(row.employee_id, row.flagged_by_id)
        if not lm_ids or (lm_filter is not None and lm_filter not in lm_ids):
            continue
        lm_name, team_name = _lm_meta(lm_ids)
        records.append({
            'id': f'idle-{row.id}',
            'record_id': row.id,
            'kind': 'idle',
            'is_one_on_one': False,
            'subtype': None,
            'title': f'Idle flag — {_display_name(row.employee)}',
            'recorded_date': row.flagged_on.isoformat(),
            'status': row.status,
            'status_label': row.get_status_display(),
            'person_id': row.employee_id,
            'person_name': _display_name(row.employee),
            'is_person_employee': row.employee_id in scope.member_ids,
            'line_manager_ids': lm_ids,
            'line_manager_id': lm_ids[0],
            'line_manager_name': lm_name,
            'team_name': team_name,
            'decision_owner': 'Line Manager',
            'shared_summary': row.productivity_task or None,
            'pm_note': None,
            'metadata': {
                'idle_week': row.flagged_on.isoformat(),
                'resolved_on': row.resolved_on.isoformat() if row.resolved_on else None,
            },
        })

    # 3. Absences (never expose raw medical/private notes)
    absence_rows = _select((
        querysets['absence']
        .select_related('employee')
        .only('id', 'employee_id', 'flagged_by_id', 'absence_date', 'addressed_on', *_name_fields('employee'))
        .distinct()
    ), 'absence')
    for row in absence_rows:
        lm_ids = _record_lm_ids(row.employee_id, row.flagged_by_id)
        if not lm_ids or (lm_filter is not None and lm_filter not in lm_ids):
            continue
        lm_name, team_name = _lm_meta(lm_ids)
        addressed = row.addressed_on is not None
        records.append({
            'id': f'absence-{row.id}',
            'record_id': row.id,
            'kind': 'absence',
            'is_one_on_one': False,
            'subtype': None,
            'title': f'Unplanned absence — {_display_name(row.employee)}',
            'recorded_date': row.absence_date.isoformat(),
            'status': 'addressed' if addressed else 'unaddressed',
            'status_label': 'Addressed' if addressed else 'Unaddressed',
            'person_id': row.employee_id,
            'person_name': _display_name(row.employee),
            'is_person_employee': row.employee_id in scope.member_ids,
            'line_manager_ids': lm_ids,
            'line_manager_id': lm_ids[0],
            'line_manager_name': lm_name,
            'team_name': team_name,
            'decision_owner': 'Line Manager',
            'shared_summary': None,
            'pm_note': None,
            'metadata': {
                'absence_dates': row.absence_date.isoformat(),
                'addressed_on': row.addressed_on.isoformat() if row.addressed_on else None,
            },
        })

    # 4. Management review deliveries
    reviews = _select(querysets['review'].select_related('leader').only(
        'id', 'leader_id', 'period', 'recipient', 'delivered_on', *_name_fields('leader'),
    ), 'review')
    for row in reviews:
        lm_name, team_name = _lm_meta([row.leader_id])
        records.append({
            'id': f'review-{row.id}',
            'record_id': row.id,
            'kind': 'review',
            'is_one_on_one': False,
            'subtype': None,
            'title': f'Management review — {row.period}',
            'recorded_date': row.delivered_on.isoformat(),
            'status': 'delivered',
            'status_label': 'Delivered',
            'person_id': row.leader_id,
            'person_name': _display_name(row.leader),
            'is_person_employee': False,
            'line_manager_ids': [row.leader_id],
            'line_manager_id': row.leader_id,
            'line_manager_name': lm_name,
            'team_name': team_name,
            'decision_owner': 'Ops / GM',
            'shared_summary': f'Delivered to {row.recipient} for {row.period}.',
            'pm_note': None,
            'metadata': {'period': row.period, 'recipient': row.recipient},
        })

    # 5. PIP records (shared_notes only; private notes & reference_url excluded)
    pips = _select((
        querysets['pip']
        .select_related('employee')
        .only('id', 'employee_id', 'tl_id', 'status', 'start_date', 'approved_at', 'shared_notes',
              'closed_on', *_name_fields('employee'))
        .distinct()
    ), 'pip')
    for row in pips:
        lm_ids = _record_lm_ids(row.employee_id, row.tl_id)
        if not lm_ids or (lm_filter is not None and lm_filter not in lm_ids):
            continue
        lm_name, team_name = _lm_meta(lm_ids)
        if row.awaiting_approval:
            pip_status = 'awaiting_approval'
            pip_label = 'Awaiting approval'
        else:
            pip_status = row.status
            pip_label = row.get_status_display()
        records.append({
            'id': f'pip-{row.id}',
            'record_id': row.id,
            'kind': 'pip',
            'is_one_on_one': False,
            'subtype': None,
            'title': f'PIP — {_display_name(row.employee)}',
            'recorded_date': row.start_date.isoformat(),
            'status': pip_status,
            'status_label': pip_label,
            'person_id': row.employee_id,
            'person_name': _display_name(row.employee),
            'is_person_employee': row.employee_id in scope.member_ids,
            'line_manager_ids': lm_ids,
            'line_manager_id': lm_ids[0],
            'line_manager_name': lm_name,
            'team_name': team_name,
            'decision_owner': 'Staff / HR',
            'shared_summary': row.shared_notes or None,
            'pm_note': None,
            'metadata': {
                'closed_on': row.closed_on.isoformat() if row.closed_on else None,
            },
        })

    # 6. Promotion nominations (owner ruling: neither decision_note nor private notes)
    promotions = _select((
        querysets['promotion']
        .select_related('employee')
        .only('id', 'employee_id', 'nominated_by_id', 'nominated_on', 'status',
              'decided_on', *_name_fields('employee'))
        .distinct()
    ), 'promotion')
    for row in promotions:
        lm_ids = _record_lm_ids(row.employee_id, row.nominated_by_id)
        if not lm_ids or (lm_filter is not None and lm_filter not in lm_ids):
            continue
        lm_name, team_name = _lm_meta(lm_ids)
        records.append({
            'id': f'promotion-{row.id}',
            'record_id': row.id,
            'kind': 'promotion',
            'is_one_on_one': False,
            'subtype': None,
            'title': f'Promotion nomination — {_display_name(row.employee)}',
            'recorded_date': row.nominated_on.isoformat(),
            'status': row.status,
            'status_label': row.get_status_display(),
            'person_id': row.employee_id,
            'person_name': _display_name(row.employee),
            'is_person_employee': row.employee_id in scope.member_ids,
            'line_manager_ids': lm_ids,
            'line_manager_id': lm_ids[0],
            'line_manager_name': lm_name,
            'team_name': team_name,
            'decision_owner': 'Staff / HR',
            'shared_summary': None,
            'pm_note': None,
            'metadata': {
                'decided_on': row.decided_on.isoformat() if row.decided_on else None,
            },
        })

    records.sort(key=lambda r: (r['recorded_date'], r['id']), reverse=True)
    return records


def _load_lm_users(lm_ids: set[int]) -> dict[int, User]:
    if not lm_ids:
        return {}
    return {
        u.id: u
        for u in User.objects.filter(pk__in=lm_ids, is_active=True)
        .select_related('profile')
        .only('id', 'username', 'first_name', 'last_name', 'profile__id', 'profile__user_id')
        .prefetch_related(Prefetch('profile__team_memberships', queryset=TeamMembership.objects.filter(
            is_deleted=False, team__is_active=True, team__is_deleted=False,
        ).select_related('team')))
    }


class PmScorecardViewSet(PluginEnabledMixin, viewsets.ViewSet):
    permission_classes = [permissions.IsAuthenticated, IsProjectManager]
    throttle_scope = None  # only the workbook action sets one

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if kwargs.get('kind', 'meeting') == 'meeting':
            meeting_release.release_due()

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    @action(detail=False, methods=['get'], url_path='overview')
    def overview(self, request):
        today = business_today()
        scope = get_pm_scope(request.user, on=today)
        lm_users = _load_lm_users(scope.line_manager_ids)
        members_by_lm = scope.members_by_lm
        querysets = _scoped_record_querysets(scope)
        summary = {lm_id: {'record_count': 0, 'open_idle_count': 0, 'unaddressed_absence_count': 0,
                           'active_pip_count': 0, 'awaiting_pip_count': 0} for lm_id in scope.line_manager_ids}
        signals = {'pips_awaiting_approval': 0, 'unaddressed_absences': 0, 'idle_this_month': 0}
        owners = {'idle': 'flagged_by_id', 'absence': 'flagged_by_id',
                  'review': 'leader_id', 'pip': 'tl_id', 'promotion': 'nominated_by_id'}
        awaiting = Q(approved_at__isnull=True, status__in=('draft', 'active'))
        for kind, queryset in querysets.items():
            aggregates = {'total': Count('pk')}
            if kind == 'idle':
                aggregates['open_rows'] = Count('pk', filter=Q(status='open'))
                # People, not flags: someone flagged every day is still one member.
                signals['idle_this_month'] = queryset.order_by().filter(
                    flagged_on__year=today.year, flagged_on__month=today.month,
                ).values('employee_id').distinct().count()
            elif kind == 'absence':
                aggregates['unaddressed'] = Count('pk', filter=Q(addressed_on__isnull=True))
            elif kind == 'pip':
                aggregates.update(awaiting=Count('pk', filter=awaiting),
                                  active=Count('pk', filter=Q(status='active', approved_at__isnull=False)))
            if kind == 'meeting':  # not on the Records tab this count opens
                continue
            for counts in queryset.order_by().values(owners[kind]).annotate(**aggregates):
                leader_id = counts[owners[kind]]
                summary[leader_id]['record_count'] += counts['total']
                if kind == 'idle':
                    summary[leader_id]['open_idle_count'] += counts['open_rows']
                elif kind == 'absence':
                    summary[leader_id]['unaddressed_absence_count'] += counts['unaddressed']
                    signals['unaddressed_absences'] += counts['unaddressed']
                elif kind == 'pip':
                    summary[leader_id]['active_pip_count'] += counts['active']
                    summary[leader_id]['awaiting_pip_count'] += counts['awaiting']
                    signals['pips_awaiting_approval'] += counts['awaiting']

        pending_rows = LeaveRequest.objects.filter(
            user_id__in=scope.line_manager_ids, status='pending'
        ).values_list('user_id', 'submitted_at', 'created_at')
        pending_count = 0
        oldest_pending_days: int | None = None
        for _, submitted_at, created_at in pending_rows:
            pending_count += 1
            stamp = submitted_at or created_at
            if stamp is not None:
                wait = max(0, (today - stamp.astimezone(business_tz()).date()).days)
                if oldest_pending_days is None or wait > oldest_pending_days:
                    oldest_pending_days = wait

        per_lm = []
        for lm_id, lm_user in sorted(lm_users.items(), key=lambda pair: _display_name(pair[1]).lower()):
            per_lm.append({
                'id': lm_id,
                'name': _display_name(lm_user),
                'team_name': _primary_team_name(lm_user),
                'team_size': len(members_by_lm.get(lm_id, set())),
                **summary[lm_id],
            })

        return Response({
            'business_today': today.isoformat(),
            'pending_leave_count': pending_count,
            'oldest_pending_days': oldest_pending_days,
            'total_records': sum(item['record_count'] for item in summary.values()),
            'signals': signals,
            'line_managers': per_lm,
        })

    @staticmethod
    def _record_query(request, *, with_text=False):
        """Parse the shared filters once, so the list and the workbook cannot differ."""
        kind = (request.query_params.get('type') or '').strip().lower() or None
        if kind is not None and kind not in VALID_KINDS:
            raise ValidationError({'type': f'Invalid record type "{kind}".'})
        status_filter = (request.query_params.get('status') or '').strip().lower().replace(' ', '_') or None
        if kind == 'pip' and status_filter == 'in_progress':
            status_filter = 'active'
        if kind == 'meeting' and status_filter not in (None, 'all', 'one_on_one', 'team_meeting', 'team_ops'):
            raise ValidationError({'status': 'Invalid meeting status.'})
        subtype = (request.query_params.get('subtype') or '').strip().lower() or None
        if subtype is not None and (kind != 'meeting' or subtype not in dict(Meeting.MEETING_TYPE_CHOICES)):
            raise ValidationError({'subtype': 'Invalid meeting subtype.'})
        lm_id = _parse_positive_int(request.query_params.get('line_manager_id'), 'line_manager_id')
        date_from = _parse_optional_date(request.query_params.get('from'), 'from')
        date_to = _parse_optional_date(request.query_params.get('to'), 'to')
        if date_from and date_to and date_to < date_from:
            raise ValidationError({'to': '"to" must be on or after "from".'})
        search = (request.query_params.get('search') or '').strip().lower()

        today = business_today()
        scope = get_pm_scope(request.user, on=today)
        if lm_id is not None and lm_id not in scope.line_manager_ids:
            raise NotFound('Line Manager not found in your paired scope.')
        lm_users = _load_lm_users(scope.line_manager_ids)
        key_queries = _record_key_querysets(
            scope, lm_users, lm_filter=lm_id, kind_filter=kind, status_filter=status_filter,
            date_from=date_from, date_to=date_to, search=search, subtype_filter=subtype,
            # The Records tab: meetings have their own page.
            meetings=request.query_params.get('meetings') != 'false', with_text=with_text,
        )
        return scope, lm_users, lm_id, search, key_queries

    @extend_schema(
        parameters=[
            OpenApiParameter('line_manager_id', OpenApiTypes.INT, required=False),
            OpenApiParameter('type', OpenApiTypes.STR, required=False),
            OpenApiParameter('status', OpenApiTypes.STR, required=False),
            OpenApiParameter('from', OpenApiTypes.DATE, required=False),
            OpenApiParameter('to', OpenApiTypes.DATE, required=False),
            OpenApiParameter('search', OpenApiTypes.STR, required=False),
            OpenApiParameter('subtype', OpenApiTypes.STR, required=False),
            OpenApiParameter('meetings', OpenApiTypes.BOOL, required=False),
            OpenApiParameter('page', OpenApiTypes.INT, required=False),
            OpenApiParameter('page_size', OpenApiTypes.INT, required=False),
        ],
        responses={200: OpenApiTypes.OBJECT},
    )
    @action(detail=False, methods=['get'], url_path='records')
    def records(self, request):
        page = _parse_positive_int(request.query_params.get('page'), 'page', default=1) or 1
        page_size = _parse_positive_int(
            request.query_params.get('page_size'), 'page_size', default=DEFAULT_PAGE_SIZE, maximum=MAX_PAGE_SIZE
        ) or DEFAULT_PAGE_SIZE
        scope, lm_users, lm_id, search, key_queries = self._record_query(request)
        start = (page - 1) * page_size
        if key_queries and search:
            keys = key_queries[0].union(*key_queries[1:], all=True) if len(key_queries) > 1 else key_queries[0]
            total, results = _search_record_page(
                keys.order_by('-_pm_date', '-_pm_sort'), scope, search, start, page_size,
            )
        elif key_queries:
            keys = key_queries[0].union(*key_queries[1:], all=True) if len(key_queries) > 1 else key_queries[0]
            total = keys.count()
            page_keys = (list(keys.order_by('-_pm_date', '-_pm_sort')[start:start + page_size])
                         if start < total else [])
            selected: dict[str, list[int]] = {}
            for key in page_keys:
                selected.setdefault(key['_pm_kind'], []).append(key['_pm_id'])
            results = _serialize_records_for_scope(scope, lm_users, lm_filter=lm_id, record_ids=selected)
        else:
            total, results = 0, []
        _attach_meeting_facts(results)
        return Response({
            'count': total,
            'page': page,
            'page_size': page_size,
            'results': results,
        })

    @extend_schema(
        parameters=[
            OpenApiParameter('line_manager_id', OpenApiTypes.INT, required=False),
            OpenApiParameter('type', OpenApiTypes.STR, required=False),
        ],
        responses={200: OpenApiTypes.OBJECT},
    )
    @action(detail=False, methods=['get'], url_path='records/latest-note')
    def latest_note(self, request):
        """The newest meeting or PIP of the list that carries text for this PM, or ``null``."""
        if (request.query_params.get('type') or '').strip().lower() not in ('meeting', 'pip'):
            raise ValidationError({'type': 'Choose "meeting" or "pip".'})
        scope, lm_users, lm_id, search, key_queries = self._record_query(request, with_text=True)
        if search:
            raise ValidationError({'search': 'Search is not supported here.'})
        record = None
        if key_queries:
            keys = key_queries[0].union(*key_queries[1:], all=True) if len(key_queries) > 1 else key_queries[0]
            keys = keys.order_by('-_pm_date', '-_pm_sort')
            start = 0
            # Serialized exactly as the list is, so no sharing rule is restated here.
            while record is None and (page_keys := list(keys[start:start + MAX_PAGE_SIZE])):
                selected: dict[str, list[int]] = {}
                for key in page_keys:
                    selected.setdefault(key['_pm_kind'], []).append(key['_pm_id'])
                rows = _serialize_records_for_scope(scope, lm_users, lm_filter=lm_id, record_ids=selected)
                record = next((row for row in rows
                               if (row['shared_summary'] or '').strip() or (row['pm_note'] or '').strip()), None)
                start += MAX_PAGE_SIZE
        if record:
            _attach_meeting_facts([record])
        return Response({'record': record})

    @extend_schema(
        parameters=[OpenApiParameter('line_manager_id', OpenApiTypes.INT, required=False)],
        responses={200: OpenApiTypes.OBJECT},
    )
    @action(detail=False, methods=['get'], url_path='meeting-totals')
    def meeting_totals(self, request):
        scope = get_pm_scope(request.user, on=business_today())
        lm_id = _parse_positive_int(request.query_params.get('line_manager_id'), 'line_manager_id')
        if lm_id is not None and lm_id not in scope.line_manager_ids:
            raise NotFound('Line Manager not found in your paired scope.')
        return Response(_meeting_totals(scope, lm_filter=lm_id))

    @extend_schema(responses={200: OpenApiTypes.BINARY})
    @action(detail=False, methods=['get'], url_path='records/export', throttle_scope='export')
    def records_export(self, request):
        """Every matching record as one workbook: complete, or refused with a reason."""
        scope, lm_users, lm_id, search, key_queries = self._record_query(request)
        rows, total = [], 0
        if key_queries:
            keys = key_queries[0].union(*key_queries[1:], all=True) if len(key_queries) > 1 else key_queries[0]
            keys = keys.order_by('-_pm_date', '-_pm_sort')
            if search:
                total, rows = _search_record_page(keys, scope, search, 0, EXPORT_MAX_ROWS)
            else:
                key_rows = list(keys[:EXPORT_MAX_ROWS + 1])
                total = len(key_rows)
        if total > EXPORT_MAX_ROWS:
            raise ValidationError({
                'detail': f'More than {EXPORT_MAX_ROWS:,} records match. Narrow the filters and export again.'
            })
        if not search and total:
            for start in range(0, total, EXPORT_BATCH):
                selected: dict[str, list[int]] = {}
                for key in key_rows[start:start + EXPORT_BATCH]:
                    selected.setdefault(key['_pm_kind'], []).append(key['_pm_id'])
                rows += _serialize_records_for_scope(scope, lm_users, lm_filter=lm_id, record_ids=selected)

        book = Workbook()
        sheet = book.active
        sheet.title = 'Records'
        sheet.append([
            'Date', 'Type', 'Subtype', 'Line Manager', 'Team', 'Person', 'Record', 'Status',
            'Decision Owner', 'Note for PM', 'Shared Summary',
        ])
        for row in rows:
            summary = row['shared_summary'] or ''
            # A cell that is too long is cut without a word, so the rest goes on in the next row.
            for start in range(0, max(len(summary), 1), CELL_LIMIT):
                sheet.append(xlsx_safe_row([
                    row['recorded_date'], KIND_LABELS[row['kind']], '1-on-1' if row['is_one_on_one'] else '',
                    row['line_manager_name'], row['team_name'] or '', row['person_name'],
                    row['title'] + (', continued' if start else ''), row['status_label'],
                    row['decision_owner'] or '', '' if start else row['pm_note'] or '',
                    summary[start:start + CELL_LIMIT],
                ]))
        sheet.freeze_panes = 'A2'
        sheet.auto_filter.ref = sheet.dimensions
        for column, width in zip('ABCDEFGHIJK', (12, 12, 10, 26, 24, 26, 36, 20, 16, 50, 50)):
            sheet.column_dimensions[column].width = width
        output = BytesIO()
        book.save(output)
        response = HttpResponse(
            output.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        name = 'pm-meetings' if request.query_params.get('type') == 'meeting' else 'pm-scorecard-records'
        filename = f'{name}-{business_today().isoformat()}.xlsx'
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    @action(detail=False, methods=['get'], url_path=r'records/(?P<kind>[a-z]+)/(?P<pk>\d+)')
    def record_detail(self, request, kind: str, pk: str):
        kind_lower = kind.lower()
        if kind_lower not in VALID_KINDS:
            raise NotFound('Governance record not found.')
        today = business_today()
        scope = get_pm_scope(request.user, on=today)
        lm_users = _load_lm_users(scope.line_manager_ids)
        target_id = int(pk)
        for item in _serialize_records_for_scope(scope, lm_users, record_kind=kind_lower, record_id=target_id):
            if item['kind'] == kind_lower and item['record_id'] == target_id:
                if kind_lower == 'meeting':
                    # The text is there only while this PM may read the minutes, so the parts follow it.
                    item['minutes'] = (
                        shared_view(Meeting.objects.get(pk=target_id), 'partner', reasons=True) if item['shared_summary'] else None)
                return Response(item)
        raise NotFound('Governance record not found.')
