"""Read API for the Project Manager workspace (``PM_MOCKUP/DESIGN.md``, owner ruling 2026-12-18).

Read only. Every row is bounded by ``get_pm_scope``: the Line Managers paired
with the viewer today and their active linked team members. Never wages,
payroll, private notes, overtime/standby rows, or employee leave reasons.
Deciding a Line Manager's pending leave stays on the leave endpoints.
"""

from __future__ import annotations

from datetime import date

from django.contrib.auth import get_user_model
from django.db.models import Prefetch, Q
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import permissions, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from apps.leave_management.models import LeaveBalance, LeaveRequest
from apps.leave_management.services.pm_privacy import redact_pm_leave_notes
from apps.leave_management.models.core import global_holiday_dates, leave_days_in_window, plain_days
from apps.leave_management.services.carry_over import ensure_year_end_rollover
from apps.overtime.models import Client
from core.utils.timezone_local import business_today, business_tz

from .services.pm_scope import get_pm_scope, is_pm
from .models import TeamMembership, Tech

User = get_user_model()

# A month view plus neighbours, or a whole year.
MAX_WINDOW_DAYS = 400
DEFAULT_STATUSES = ('pending', 'approved')
HISTORY_STATUSES = ('pending', 'approved', 'rejected', 'cancelled')


class IsProjectManager(permissions.BasePermission):
    message = 'Only Project Managers can access this endpoint.'

    def has_permission(self, request, view):
        return is_pm(request.user)


def _display_name(user) -> str:
    return user.get_full_name() or user.username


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
    rows = LeaveBalance.objects.filter(user_id__in=user_ids, leave_type='vacation').filter(
        Q(year=today.year, is_carry_over=False) | Q(year=today.year - 1, is_carry_over=True)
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

        results = []
        for user in lm_users:
            member_ids = members_by_lm.get(user.id, set())
            pending_count, oldest_waiting_days = pending_stats.get(user.id, (0, None))
            profile = getattr(user, 'profile', None)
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
            })
        return Response({'results': results, 'business_today': today.isoformat()})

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
        if (date_to - date_from).days > MAX_WINDOW_DAYS:
            raise ValidationError({'to': f'Date window cannot exceed {MAX_WINDOW_DAYS} days.'})

        include_history = request.query_params.get('history') == 'all'
        today = business_today()
        scope = get_pm_scope(request.user, on=today)
        if not scope.all_visible_user_ids:
            return Response({'results': [], 'from': date_from.isoformat(), 'to': date_to.isoformat(), 'business_today': today.isoformat()})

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
        needs_holidays = any(
            row.request_type == 'vacation' and (
                row.days_counted is None or row.start_date < date_from or row.end_date > date_to
            ) for row in rows
        )
        holidays = global_holiday_dates(date_from, date_to) if needs_holidays else None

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
            item = {
                'id': row.id,
                'user_id': row.user_id,
                'user_name': _display_name(row.user),
                'is_line_manager': is_lm,
                'line_manager_ids': lm_ids,
                'team_name': _primary_team_name(profile),
                'seniority': profile.get_seniority_level_display() if profile and profile.seniority_level else None,
                'clients': clients,
                'request_type': row.request_type,
                'status': row.status,
                'start_date': row.start_date.isoformat(),
                'end_date': row.end_date.isoformat(),
                'days_in_window': plain_days(leave_days_in_window(row_dict, start=date_from, end=date_to, holidays=holidays)),
                'days_counted': plain_days(row.days_counted) if row.days_counted is not None else None,
                'is_half_day': bool(row.is_half_day),
                'half_day_period': row.half_day_period,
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
            'from': date_from.isoformat(),
            'to': date_to.isoformat(),
            'business_today': today.isoformat(),
        })
