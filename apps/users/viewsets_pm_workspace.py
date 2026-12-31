"""Read API for the Project Manager workspace (``PM_MOCKUP/DESIGN.md``, owner ruling 2026-12-18).

Read only. Every row is bounded by ``get_pm_scope``: the Line Managers paired
with the viewer today and their active linked team members. Never wages,
payroll amounts, private notes, employee leave reasons or types, or OT/standby
descriptions/evidence/rejection reasons. Deciding a Line Manager's pending
leave stays on the leave endpoints; OT/standby remain strictly read-only (R4).
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from io import BytesIO

from django.contrib.auth import get_user_model
from django.db.models import Prefetch, Q
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from openpyxl import Workbook
from rest_framework import permissions, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from apps.leave_management.models import LeaveBalance, LeaveRequest
from apps.leave_management.services.pm_privacy import redact_pm_leave_notes
from apps.leave_management.models.core import (
    count_leave_days, global_holiday_dates, leave_days_in_window, plain_days,
)
from apps.leave_management.services.carry_over import ensure_year_end_rollover, spendable_balances_q
from apps.overtime.models import Client, OvertimeLog
from apps.standby.models import StandbyLog
from core.utils.csv_safe import xlsx_safe_row
from core.utils.timezone_local import business_today, business_tz

from .services.pm_hours import team_month_q
from .pm_permissions import IsProjectManager
from .services.pm_scope import get_pm_scope
from .models import ApprovalPeriodCloseMember, TeamMembership, Tech

User = get_user_model()

# A month view plus neighbours, or a whole year.
MAX_WINDOW_DAYS = 400
DEFAULT_STATUSES = ('pending', 'approved')
HISTORY_STATUSES = ('pending', 'approved', 'rejected', 'cancelled')

# SLA thresholds aligned with PM_MOCKUP/src/hooks/usePmManagement.ts.
SLA_PENDING_THRESHOLD = 5
SLA_NEAR_PENDING_THRESHOLD = 4
SLA_NEAR_AGE_DAYS = 3
SLA_WINDOW_DAYS = 30


HOUR_FIELDS = tuple(
    f'{prefix}{kind}_hours' for kind in ('overtime', 'standby') for prefix in ('', 'approved_', 'pending_')
)


def _add_hours(bucket: dict, kind: str, status: str, hours: float) -> None:
    """Add one non-rejected row; the unprefixed total is approved plus pending."""
    bucket[f'{kind}_hours'] += hours
    bucket[f"{'approved' if status == 'approved' else 'pending'}_{kind}_hours"] += hours


def _display_name(user) -> str:
    return user.get_full_name() or user.username


def _team_period_close(period_start: date, member_ids: set[int]):
    """Return closure metadata only when every currently scoped member is snapshotted closed."""
    if not member_ids:
        return None, None

    memberships = list(
        ApprovalPeriodCloseMember.objects.filter(
            close__boundary__period=period_start,
            user_id__in=member_ids,
        )
        .select_related('close__closed_by')
        .order_by('user_id', 'close__closed_at', 'close_id')
    )
    earliest_close_by_user = {}
    for membership in memberships:
        earliest_close_by_user.setdefault(membership.user_id, membership.close)
    if set(earliest_close_by_user) != member_ids:
        return None, None

    # A later redundant close must not rewrite the date a member was first closed.
    closes = {close.pk: close for close in earliest_close_by_user.values()}
    if len(closes) == 1:
        close = next(iter(closes.values()))
        if close.scope_type == 'auto_cutoff':
            closed_by_name = 'System'
        elif close.closed_by:
            closed_by_name = _display_name(close.closed_by)
        else:
            closed_by_name = 'Unknown'
    else:
        closed_by_name = 'Multiple scopes'

    closed_at = max(close.closed_at for close in closes.values())
    return closed_at, closed_by_name


def _parse_iso_date(value: str | None, param_name: str) -> date:
    if not value:
        raise ValidationError({param_name: f'Query parameter "{param_name}" (YYYY-MM-DD) is required.'})
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise ValidationError({param_name: f'Invalid ISO date for "{param_name}".'}) from exc


def _load_users(user_ids) -> list:
    if not user_ids:
        return []
    return list(
        User.objects.filter(pk__in=user_ids, is_active=True)
        .select_related('profile')
        .prefetch_related(
            Prefetch('profile__clients', queryset=Client.objects.filter(is_active=True, is_deleted=False)),
            Prefetch('profile__techs', queryset=Tech.objects.filter(is_active=True, is_deleted=False)),
            Prefetch('profile__team_memberships', queryset=TeamMembership.objects.filter(
                is_deleted=False, team__is_active=True, team__is_deleted=False,
            ).select_related('team')),
        )
        .order_by('first_name', 'last_name', 'username')
    )


def _vacation_balances(user_ids, today: date) -> dict[int, dict]:
    """Current business-year vacation balance per user; absent means unavailable."""
    if not user_ids:
        return {}
    ensure_year_end_rollover()
    rows = LeaveBalance.objects.filter(
        spendable_balances_q(today.year), user_id__in=user_ids, leave_type='vacation',
    )
    by_user: dict[int, list] = {}
    for row in rows:
        by_user.setdefault(row.user_id, []).append(row)
    result: dict[int, dict] = {}
    for user_id, mine in by_user.items():
        live = [row for row in mine if not (row.is_carry_over and row.expires_at and today > row.expires_at)]
        if not live:
            continue
        result[user_id] = {
            'year': today.year,
            'allowance': plain_days(sum(row.get_yearly_entitlement() for row in live if not row.is_carry_over)),
            'carry_over': plain_days(sum(row.total_days for row in live if row.is_carry_over)),
            'used': plain_days(sum(row.used_days for row in live)),
            'pending': plain_days(sum(row.pending_days for row in live)),
            'remaining': plain_days(sum(row.get_effective_available_days() for row in live)),
        }
    return result


def _away_today_ids(user_ids, today: date) -> set[int]:
    if not user_ids:
        return set()
    return set(
        LeaveRequest.objects.filter(
            user_id__in=user_ids,
            status='approved',
            start_date__lte=today,
            end_date__gte=today,
        ).values_list('user_id', flat=True)
    )


def _parse_iso_month(value: str | None, today: date) -> tuple[int, int]:
    """Parse ``YYYY-MM`` query param; defaults to current business month."""
    if not value:
        return today.year, today.month
    parts = value.strip().split('-')
    if len(parts) != 2 or not (parts[0].isascii() and parts[0].isdigit() and parts[1].isascii() and parts[1].isdigit()):
        raise ValidationError({'month': 'Query parameter "month" must be formatted as YYYY-MM.'})
    year, month = int(parts[0]), int(parts[1])
    if year < 2000 or year > 2100 or month < 1 or month > 12:
        raise ValidationError({'month': 'Query parameter "month" is out of range.'})
    return year, month


def _month_bounds(year: int, month: int) -> tuple[date, date]:
    start = date(year, month, 1)
    next_month = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
    return start, next_month - timedelta(days=1)


def _effective_period_month(resolved: date | None, requested: date | None, work_date: date) -> str:
    target = resolved or requested or work_date
    return f'{target.year:04d}-{target.month:02d}'


def _team_sla_metrics(
    members_by_lm: dict[int, set[int]],
    member_ids: set[int],
    today: date,
) -> dict[int, dict]:
    """Compute per-LM queue counts and 30-day SLA series in 3 bulk queries.

    Daily pending counts are reconstructed from ``submitted_at``/``created_at``
    and ``approved_at`` because historical queue snapshots are not stored.
    """
    tz = business_tz()
    window_start = today - timedelta(days=SLA_WINDOW_DAYS - 1)
    window_start_dt = datetime.combine(window_start, time.min, tzinfo=tz)
    days = [window_start + timedelta(days=offset) for offset in range(SLA_WINDOW_DAYS)]

    def _empty_metrics() -> dict:
        return {
            'team_queue_count': 0,
            'waiting_on_him': 0,  # Backward-compatible API alias.
            'pending_leave_team_count': 0,
            'pending_overtime_count': 0,
            'pending_standby_count': 0,
            'oldest_team_pending_days': None,
            'avg_decision_hours_30d': None,
            'sla_threshold': SLA_PENDING_THRESHOLD,
            'sla_status': 'healthy',
            'breaches_this_month': 0,
            'sla_series_30d': [
                {'date': d.isoformat(), 'pending_count': 0, 'breached': False} for d in days
            ],
        }

    if not member_ids:
        return {lm_id: _empty_metrics() for lm_id in members_by_lm}

    def _load_records(model, kind: str) -> dict[int, list[tuple]]:
        rows = (
            model.objects.filter(user_id__in=member_ids)
            .filter(Q(status='pending') | Q(approved_at__gte=window_start_dt))
            .values_list('user_id', 'status', 'submitted_at', 'created_at', 'approved_at', 'approved_by_id')
        )
        grouped: dict[int, list[tuple]] = {}
        for user_id, status, submitted_at, created_at, approved_at, decider_id in rows:
            stamp = submitted_at or created_at
            grouped.setdefault(user_id, []).append((kind, status, stamp, approved_at, decider_id))
        return grouped

    by_user: dict[int, list[tuple]] = {}
    for model, kind in ((LeaveRequest, 'leave'), (OvertimeLog, 'overtime'), (StandbyLog, 'standby')):
        for user_id, items in _load_records(model, kind).items():
            by_user.setdefault(user_id, []).extend(items)

    metrics: dict[int, dict] = {}
    for lm_id, lm_member_ids in members_by_lm.items():
        pending_leave = 0
        pending_ot = 0
        pending_sb = 0
        oldest_days: int | None = None
        decision_hours: list[float] = []
        daily_counts = [0] * SLA_WINDOW_DAYS

        for member_id in lm_member_ids:
            for kind, status, stamp, approved_at, decider_id in by_user.get(member_id, ()):
                submitted_date = stamp.astimezone(tz).date() if stamp is not None else None
                decided_date = approved_at.astimezone(tz).date() if approved_at is not None else None

                if status == 'pending':
                    if kind == 'leave':
                        pending_leave += 1
                    elif kind == 'overtime':
                        pending_ot += 1
                    else:
                        pending_sb += 1
                    if submitted_date is not None:
                        age_days = max(0, (today - submitted_date).days)
                        if oldest_days is None or age_days > oldest_days:
                            oldest_days = age_days
                elif (
                    # Decisions by HR, an admin or a former leader are not this leader's speed.
                    decider_id == lm_id and approved_at is not None
                    and stamp is not None and approved_at >= window_start_dt
                ):
                    delta_h = max(0.0, (approved_at - stamp).total_seconds() / 3600.0)
                    decision_hours.append(delta_h)

                if submitted_date is None:
                    continue
                for idx, day in enumerate(days):
                    if submitted_date <= day and (status == 'pending' or (decided_date is not None and decided_date > day)):
                        daily_counts[idx] += 1

        waiting = pending_leave + pending_ot + pending_sb
        if waiting > SLA_PENDING_THRESHOLD:
            sla_status = 'breached'
        elif waiting >= SLA_NEAR_PENDING_THRESHOLD or (oldest_days is not None and oldest_days >= SLA_NEAR_AGE_DAYS):
            sla_status = 'near_sla'
        else:
            sla_status = 'healthy'

        series = []
        breaches_this_month = 0
        for day, count in zip(days, daily_counts):
            breached = count > SLA_PENDING_THRESHOLD
            if breached and day.year == today.year and day.month == today.month:
                breaches_this_month += 1
            series.append({'date': day.isoformat(), 'pending_count': count, 'breached': breached})

        metrics[lm_id] = {
            'team_queue_count': waiting,
            'waiting_on_him': waiting,  # Backward-compatible API alias.
            'pending_leave_team_count': pending_leave,
            'pending_overtime_count': pending_ot,
            'pending_standby_count': pending_sb,
            'oldest_team_pending_days': oldest_days,
            'avg_decision_hours_30d': round(sum(decision_hours) / len(decision_hours), 1) if decision_hours else None,
            'sla_threshold': SLA_PENDING_THRESHOLD,
            'sla_status': sla_status,
            'breaches_this_month': breaches_this_month,
            'sla_series_30d': series,
        }
    return metrics


def _pending_lm_stats(lm_ids: set[int], today: date) -> dict[int, tuple[int, int | None]]:
    """Return ``{lm_id: (pending_count, oldest_waiting_days)}`` for own leave."""
    if not lm_ids:
        return {}
    rows = LeaveRequest.objects.filter(user_id__in=lm_ids, status='pending').values_list(
        'user_id', 'submitted_at', 'created_at'
    )
    counts: dict[int, int] = {}
    oldest: dict[int, int] = {}
    for user_id, submitted_at, created_at in rows:
        counts[user_id] = counts.get(user_id, 0) + 1
        stamp = submitted_at or created_at
        if stamp is not None:
            wait_days = max(0, (today - stamp.astimezone(business_tz()).date()).days)
            if user_id not in oldest or wait_days > oldest[user_id]:
                oldest[user_id] = wait_days
    return {lm_id: (counts.get(lm_id, 0), oldest.get(lm_id)) for lm_id in lm_ids}


def _primary_team_name(profile) -> str | None:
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


def _person_payload(user, *, balances: dict[int, dict], away_ids: set[int]) -> dict:
    profile = getattr(user, 'profile', None)
    return {
        'id': user.id,
        'name': _display_name(user),
        'team_name': _primary_team_name(profile),
        'seniority': profile.get_seniority_level_display() if profile and profile.seniority_level else None,
        'techs': sorted(tech.name for tech in profile.techs.all()) if profile else [],
        'clients': sorted(client.name for client in profile.clients.all()) if profile else [],
        'on_leave_today': user.id in away_ids,
        'balance': balances.get(user.id),
    }


class PmWorkspaceViewSet(viewsets.ViewSet):
    permission_classes = [permissions.IsAuthenticated, IsProjectManager]

    @property
    def throttle_scope(self):
        # Throttle workbook downloads only so JSON reads do not drain the export budget.
        if (
            getattr(self, 'action', None) == 'line_manager_overtime_standby'
            and self.request.query_params.get('export')
        ):
            return 'export'
        return None

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    @action(detail=False, methods=['get'], url_path='line-managers')
    def line_managers(self, request):
        today = business_today()
        scope = get_pm_scope(request.user, on=today)
        lm_users = _load_users(scope.line_manager_ids)
        members_by_lm = scope.members_by_lm
        balances = _vacation_balances(scope.line_manager_ids, today)
        away_ids = _away_today_ids(scope.all_visible_user_ids, today)
        pending_stats = _pending_lm_stats(scope.line_manager_ids, today)
        sla_by_lm = _team_sla_metrics(members_by_lm, scope.member_ids, today)

        results = []
        for user in lm_users:
            member_ids = members_by_lm.get(user.id, set())
            pending_count, oldest_waiting_days = pending_stats.get(user.id, (0, None))
            profile = getattr(user, 'profile', None)
            sla = sla_by_lm.get(user.id, {})
            results.append({
                'id': user.id,
                'name': _display_name(user),
                'team_name': _primary_team_name(profile),
                'seniority': profile.get_seniority_level_display() if profile and profile.seniority_level else None,
                'clients': sorted(client.name for client in profile.clients.all()) if profile else [],
                'team_size': len(member_ids),
                'away_today': sum(1 for member_id in member_ids if member_id in away_ids),
                'on_leave_today': user.id in away_ids,
                'pending_leave_count': pending_count,
                'oldest_pending_days': oldest_waiting_days,
                'balance': balances.get(user.id),
                **sla,
            })
        return Response({'results': results, 'business_today': today.isoformat()})

    @extend_schema(
        parameters=[
            OpenApiParameter('month', OpenApiTypes.STR, required=False, description='YYYY-MM (defaults to current business month)'),
            OpenApiParameter('export', OpenApiTypes.STR, required=False, description='Use xlsx for a scoped workbook download.'),
            OpenApiParameter('user_id', OpenApiTypes.INT, required=False, description='Optional paired team member ID for an employee workbook.'),
        ],
        responses={200: OpenApiTypes.OBJECT},
    )
    @action(detail=False, methods=['get'], url_path=r'line-managers/(?P<lm_id>\d+)/overtime-standby')
    def line_manager_overtime_standby(self, request, lm_id: str):
        """Read-only Overtime & Standby summary/ledger for one paired LM's team (R4)."""
        today = business_today()
        target_lm_id = int(lm_id)
        scope = get_pm_scope(request.user, on=today)
        if target_lm_id not in scope.line_manager_ids:
            raise NotFound('Line Manager not found in your paired scope.')
        year, month = _parse_iso_month(request.query_params.get('month'), today)
        period_start, period_end = _month_bounds(year, month)
        month_key = f'{year:04d}-{month:02d}'

        member_ids = scope.members_by_lm.get(target_lm_id, set())
        members = _load_users(member_ids)
        member_meta = {}
        for user in members:
            profile = getattr(user, 'profile', None)
            member_meta[user.id] = {
                'user_id': user.id,
                'user_name': _display_name(user),
                'team_name': _primary_team_name(profile),
                'seniority': profile.get_seniority_level_display() if profile and profile.seniority_level else None,
                'clients': sorted(client.name for client in profile.clients.all()) if profile else [],
                **dict.fromkeys(HOUR_FIELDS, 0.0),
                'overtime_count': 0,
                'standby_shifts': 0,
                'carried_count': 0,
                'pending_count': 0,
            }

        closed_at, closed_by_name = _team_period_close(period_start, member_ids)
        closed_ids = set(ApprovalPeriodCloseMember.objects.filter(
            close__boundary__period=period_start, user_id__in=member_ids,
        ).values_list('user_id', flat=True))
        for user_id, row in member_meta.items():
            row['period_status'] = 'closed' if user_id in closed_ids else 'open'

        entries: list[dict] = []
        summary = {
            **dict.fromkeys(HOUR_FIELDS, 0.0),
            'overtime_count': 0,
            'standby_shifts': 0,
            'carried_count': 0,
            'pending_count': 0,
            'approved_count': 0,
            'rejected_count': 0,
        }

        if member_ids:
            month_q = team_month_q(target_lm_id, member_ids, period_start, period_end)
            ot_rows = (
                OvertimeLog.objects.filter(month_q)
                .select_related('user', 'client')
                .order_by('-date', '-id')
            )
            for row in ot_rows:
                payroll_month = _effective_period_month(row.resolved_settlement_period, row.requested_processing_period, row.date)
                work_month = f'{row.date.year:04d}-{row.date.month:02d}'
                carried_from = work_month if work_month != payroll_month else None
                hours_val = float(row.hours)
                if row.client_id:
                    is_archived = not row.client.is_active or row.client.is_deleted
                    client_names = [f'{row.client.name} (archived)' if is_archived else row.client.name]
                else:
                    client_names = []
                entries.append({
                    'id': row.id,
                    'category': 'overtime',
                    'user_id': row.user_id,
                    'user_name': _display_name(row.user),
                    'work_date': row.date.isoformat(),
                    'payroll_month': payroll_month,
                    'carried_over_from_month': carried_from,
                    'hours': hours_val,
                    'start_time': row.start_time.strftime('%H:%M') if row.start_time else None,
                    'end_time': row.end_time.strftime('%H:%M') if row.end_time else None,
                    'status': row.status,
                    'clients': client_names,
                    'decided_at': row.approved_at.isoformat() if row.approved_at else None,
                })
                if row.status != 'rejected':
                    _add_hours(summary, 'overtime', row.status, hours_val)
                    summary['overtime_count'] += 1
                    if carried_from:
                        summary['carried_count'] += 1
                if row.status == 'pending':
                    summary['pending_count'] += 1
                elif row.status == 'approved':
                    summary['approved_count'] += 1
                elif row.status == 'rejected':
                    summary['rejected_count'] += 1
                rollup = member_meta.get(row.user_id)
                if rollup is not None:
                    if row.status != 'rejected':
                        _add_hours(rollup, 'overtime', row.status, hours_val)
                        rollup['overtime_count'] += 1
                        if carried_from:
                            rollup['carried_count'] += 1
                    if row.status == 'pending':
                        rollup['pending_count'] += 1

            sb_rows = (
                StandbyLog.objects.filter(month_q)
                .select_related('user')
                .prefetch_related('clients')
                .order_by('-date', '-id')
            )
            for row in sb_rows:
                payroll_month = _effective_period_month(row.resolved_settlement_period, row.requested_processing_period, row.date)
                work_month = f'{row.date.year:04d}-{row.date.month:02d}'
                carried_from = work_month if work_month != payroll_month else None
                hours_val = float(row.hours)
                client_names = sorted(
                    f'{client.name} (archived)' if (not client.is_active or client.is_deleted) else client.name
                    for client in row.clients.all()
                )
                entries.append({
                    'id': row.id,
                    'category': 'standby',
                    'user_id': row.user_id,
                    'user_name': _display_name(row.user),
                    'work_date': row.date.isoformat(),
                    'payroll_month': payroll_month,
                    'carried_over_from_month': carried_from,
                    'hours': hours_val,
                    'start_time': row.start_time.strftime('%H:%M') if row.start_time else None,
                    'end_time': row.end_time.strftime('%H:%M') if row.end_time else None,
                    'status': row.status,
                    'clients': client_names,
                    'decided_at': row.approved_at.isoformat() if row.approved_at else None,
                })
                if row.status != 'rejected':
                    _add_hours(summary, 'standby', row.status, hours_val)
                    summary['standby_shifts'] += 1
                    if carried_from:
                        summary['carried_count'] += 1
                if row.status == 'pending':
                    summary['pending_count'] += 1
                elif row.status == 'approved':
                    summary['approved_count'] += 1
                elif row.status == 'rejected':
                    summary['rejected_count'] += 1
                rollup = member_meta.get(row.user_id)
                if rollup is not None:
                    if row.status != 'rejected':
                        _add_hours(rollup, 'standby', row.status, hours_val)
                        rollup['standby_shifts'] += 1
                        if carried_from:
                            rollup['carried_count'] += 1
                    if row.status == 'pending':
                        rollup['pending_count'] += 1

        for bucket in (summary, *member_meta.values()):
            for field in HOUR_FIELDS:
                bucket[field] = round(bucket[field], 2)

        entries.sort(key=lambda item: (item['work_date'], item['id']), reverse=True)
        member_rows = sorted(
            member_meta.values(),
            key=lambda item: (-(item['overtime_hours'] + item['standby_hours']), item['user_name'].lower()),
        )

        payload = {
            'line_manager_id': target_lm_id,
            'month': month_key,
            'period_status': 'closed' if closed_at is not None else 'open',
            'closed_at': closed_at.isoformat() if closed_at else None,
            'closed_by_name': closed_by_name,
            'summary': summary,
            'members': member_rows,
            'entries': entries,
            'business_today': today.isoformat(),
        }
        export_format = request.query_params.get('export')
        if export_format not in (None, 'xlsx'):
            raise ValidationError({'export': 'Only xlsx export is supported.'})
        if export_format is None:
            return Response(payload)

        export_user_id = request.query_params.get('user_id')
        export_closed_at = closed_at
        export_closed_by_name = closed_by_name
        if export_user_id:
            try:
                export_user_id = int(export_user_id)
            except (TypeError, ValueError) as exc:
                raise ValidationError({'user_id': 'Must be a valid user ID.'}) from exc
            if export_user_id not in member_ids:
                raise NotFound('Employee not found in this paired team.')
            member_rows = [member for member in member_rows if member['user_id'] == export_user_id]
            if not member_rows:
                raise NotFound('Employee not found in this paired team.')
            export_closed_at, export_closed_by_name = _team_period_close(
                period_start,
                {export_user_id},
            )
            entries = [entry for entry in entries if entry['user_id'] == export_user_id]
            member = member_rows[0]
            summary = {
                **{field: member[field] for field in HOUR_FIELDS},
                'overtime_count': member['overtime_count'],
                'standby_shifts': member['standby_shifts'],
                'carried_count': member['carried_count'],
                'pending_count': member['pending_count'],
                'approved_count': sum(entry['status'] == 'approved' for entry in entries),
                'rejected_count': sum(entry['status'] == 'rejected' for entry in entries),
            }

        workbook = Workbook()
        summary_sheet = workbook.active
        summary_sheet.title = 'Summary'
        summary_rows = [
            ['Line Manager ID', target_lm_id],
            ['Selected month', month_key],
            ['Period status', 'Closed' if export_closed_at else 'Provisional (open)'],
            *([] if export_closed_at else [['Notice', (
                f'Hours as of {timezone.now().astimezone(business_tz()):%Y-%m-%d %H:%M} Europe/Tirane; '
                'they may still change or move to a later payroll month. Do not use as final payroll.'
            )]]),
            [
                'Closed at',
                export_closed_at.astimezone(business_tz()).isoformat(timespec='minutes')
                if export_closed_at
                else '',
            ],
            ['Closed by', export_closed_by_name or ''],
            ['Approved overtime hours', summary['approved_overtime_hours']],
            ['Pending overtime hours', summary['pending_overtime_hours']],
            ['Overtime entries', summary['overtime_count']],
            ['Approved standby hours', summary['approved_standby_hours']],
            ['Pending standby hours', summary['pending_standby_hours']],
            ['Standby shifts', summary['standby_shifts']],
            ['Carried entries', summary['carried_count']],
            ['Pending entries', summary['pending_count']],
            ['Approved entries', summary['approved_count']],
            ['Rejected entries', summary['rejected_count']],
        ]
        if export_user_id:
            summary_rows.insert(0, ['Employee', member_rows[0]['user_name']])
        for row in summary_rows:
            summary_sheet.append(xlsx_safe_row(row))
        summary_sheet.column_dimensions['A'].width = 24
        summary_sheet.column_dimensions['B'].width = 28

        team_sheet = workbook.create_sheet('Employee' if export_user_id else 'Team')
        team_headers = [
            'Employee', 'Team', 'Seniority', 'Clients', 'Approved overtime hours', 'Pending overtime hours',
            'Overtime entries', 'Approved standby hours', 'Pending standby hours', 'Standby shifts',
            'Carried entries', 'Pending entries',
        ]
        team_sheet.append(xlsx_safe_row(team_headers))
        for member in member_rows:
            team_sheet.append(xlsx_safe_row([
                member['user_name'], member['team_name'], member['seniority'], ', '.join(member['clients']),
                member['approved_overtime_hours'], member['pending_overtime_hours'], member['overtime_count'],
                member['approved_standby_hours'], member['pending_standby_hours'], member['standby_shifts'],
                member['carried_count'], member['pending_count'],
            ]))
        team_sheet.freeze_panes = 'A2'
        team_sheet.auto_filter.ref = team_sheet.dimensions
        for column, width in {'A': 28, 'B': 24, 'C': 16, 'D': 32, **dict.fromkeys('EFGHIJKL', 24)}.items():
            team_sheet.column_dimensions[column].width = width

        entries_sheet = workbook.create_sheet('Entries')
        entry_headers = [
            'Employee', 'Work date', 'Category', 'Payroll month', 'Carried from', 'Hours',
            'Start', 'End', 'Status', 'Clients',
        ]
        entries_sheet.append(xlsx_safe_row(entry_headers))
        for entry in entries:
            entries_sheet.append(xlsx_safe_row([
                entry['user_name'], entry['work_date'], entry['category'].title(), entry['payroll_month'],
                entry['carried_over_from_month'] or '', entry['hours'], entry['start_time'] or '',
                entry['end_time'] or '', entry['status'].title(), ', '.join(entry['clients']),
            ]))
        entries_sheet.freeze_panes = 'A2'
        entries_sheet.auto_filter.ref = entries_sheet.dimensions
        for column, width in {'A': 28, 'B': 14, 'C': 14, 'D': 16, 'E': 16, 'F': 12, 'G': 12, 'H': 12, 'I': 14, 'J': 32}.items():
            entries_sheet.column_dimensions[column].width = width

        output = BytesIO()
        workbook.save(output)
        response = HttpResponse(
            output.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        subject = f'employee-{export_user_id}' if export_user_id else f'lm-{target_lm_id}'
        suffix = '' if export_closed_at else '-provisional'
        response['Content-Disposition'] = (
            f'attachment; filename="pm-ot-standby-{subject}-{month_key}{suffix}.xlsx"'
        )
        return response

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    @action(detail=False, methods=['get'], url_path=r'line-managers/(?P<lm_id>\d+)/team')
    def line_manager_team(self, request, lm_id: str):
        today = business_today()
        target_lm_id = int(lm_id)
        scope = get_pm_scope(request.user, on=today)
        if target_lm_id not in scope.line_manager_ids:
            raise NotFound('Line Manager not found in your paired scope.')
        member_ids = scope.members_by_lm.get(target_lm_id, set())
        members = _load_users(member_ids)
        balances = _vacation_balances(member_ids, today)
        away_ids = _away_today_ids(member_ids, today)
        return Response({
            'line_manager_id': target_lm_id,
            'results': [_person_payload(user, balances=balances, away_ids=away_ids) for user in members],
            'business_today': today.isoformat(),
        })

    @extend_schema(
        parameters=[
            OpenApiParameter('from', OpenApiTypes.DATE, required=True),
            OpenApiParameter('to', OpenApiTypes.DATE, required=True),
            OpenApiParameter('history', OpenApiTypes.STR, required=False),
        ],
        responses={200: OpenApiTypes.OBJECT},
    )
    @action(detail=False, methods=['get'], url_path='leave')
    def leave(self, request):
        date_from = _parse_iso_date(request.query_params.get('from'), 'from')
        date_to = _parse_iso_date(request.query_params.get('to'), 'to')
        if date_to < date_from:
            raise ValidationError({'to': '"to" must be on or after "from".'})
        if (date_to - date_from).days + 1 > MAX_WINDOW_DAYS:
            raise ValidationError({'to': f'Date window cannot exceed {MAX_WINDOW_DAYS} days.'})

        include_history = request.query_params.get('history') == 'all'
        today = business_today()
        scope = get_pm_scope(request.user, on=today)
        if not scope.all_visible_user_ids:
            return Response({'results': [], 'holidays': [], 'from': date_from.isoformat(), 'to': date_to.isoformat(), 'business_today': today.isoformat()})

        people = {user.id: user for user in _load_users(scope.all_visible_user_ids)}
        if include_history:
            status_q = Q(user_id__in=scope.line_manager_ids, status__in=HISTORY_STATUSES) | Q(
                user_id__in=scope.member_ids, status__in=DEFAULT_STATUSES
            )
        else:
            status_q = Q(user_id__in=scope.all_visible_user_ids, status__in=DEFAULT_STATUSES)

        rows = list(
            LeaveRequest.objects.filter(status_q, start_date__lte=date_to, end_date__gte=date_from)
            .select_related('user', 'approved_by')
            .order_by('start_date', 'id')
        )
        # An employee's count must not differ by leave type, or the PM could infer it: every member
        # row is counted as weekdays minus global holidays. The span covers whole requests and the
        # window, whose holidays the client shades and skips.
        holidays = global_holiday_dates(
            min([date_from, *(row.start_date for row in rows)]),
            max([date_to, *(row.end_date for row in rows)]))

        results = []
        for row in rows:
            is_lm = row.user_id in scope.line_manager_ids
            person = people.get(row.user_id)
            profile = getattr(person, 'profile', None) if person else None
            clients = sorted(client.name for client in profile.clients.all()) if profile else []
            lm_ids = [row.user_id] if is_lm else scope.member_to_lm_ids.get(row.user_id, [])
            row_dict = {
                'start_date': row.start_date,
                'end_date': row.end_date,
                'request_type': row.request_type,
                'days_counted': row.days_counted,
                'is_half_day': row.is_half_day,
            }
            if not is_lm:
                row_dict.update(request_type='vacation', days_counted=None, is_half_day=False)
                counted = count_leave_days(row.start_date, row.end_date, holidays)
            else:
                counted = row.days_counted
            item = {
                'id': row.id,
                'user_id': row.user_id,
                'user_name': _display_name(row.user),
                'is_line_manager': is_lm,
                'line_manager_ids': lm_ids,
                'team_name': _primary_team_name(profile),
                'seniority': profile.get_seniority_level_display() if profile and profile.seniority_level else None,
                'clients': clients,
                # Owner ruling: the PM never learns the type of an employee's leave.
                'request_type': row.request_type if is_lm else 'leave',
                'status': row.status,
                'start_date': row.start_date.isoformat(),
                'end_date': row.end_date.isoformat(),
                'days_in_window': plain_days(leave_days_in_window(row_dict, start=date_from, end=date_to, holidays=holidays)),
                'days_counted': plain_days(counted) if counted is not None else None,
                'is_half_day': is_lm and bool(row.is_half_day),
                'half_day_period': row.half_day_period if is_lm else None,
                'decided_by': _display_name(row.approved_by) if row.approved_by_id else None,
                'decided_at': row.approved_at.isoformat() if row.approved_at else None,
            }
            if is_lm:
                # PM decides paired Line Manager leave; employees' reasons stay redacted.
                item['reason'] = row.reason
                item['rejection_reason'] = row.rejection_reason
                redact_pm_leave_notes(item, row, today)
            results.append(item)

        return Response({
            'results': results,
            'holidays': [day.isoformat() for day in sorted(holidays) if date_from <= day <= date_to],
            'from': date_from.isoformat(),
            'to': date_to.isoformat(),
            'business_today': today.isoformat(),
        })
