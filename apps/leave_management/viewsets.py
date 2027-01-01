"""
Leave management app viewsets.
"""

from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework import viewsets, filters, status, permissions
from core.mixins.cache import CacheInvalidationMixin
from core.utils.cache import (
    build_query_fingerprint,
    get_cached_response_data,
    set_cached_response_data,
)
from apps.core.cache_constants import CacheKey, CacheTTL
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import APIException, ValidationError, PermissionDenied
from django_filters.rest_framework import DjangoFilterBackend
from django.utils import timezone
from django.utils.dateparse import parse_date
from django.db import transaction
from django.db.models import Count, Max, Min, Prefetch, Q
from django.db.models.functions import TruncMonth
from core.pagination import LargeResultsPagination
from core.mixins.permissions import (
    HbprBlockedMixin,
    SuperuserPermissionMixin,
    PersonalOnlyFilterMixin,
    TeamLeaderFilterMixin,
    BulkActionMixin,
    HRReadOnlyMixin,
    has_hr_role,
    has_team_leader_role,
    resolve_target_user,
)
from .models import LeaveBalance, LeaveRequest, GlobalSettings, count_leave_days
from core.utils.row_lock import lock_person
from .services.balance_edits import balance_conflict, locked_balance
from .models.core import counted_days, global_holiday_dates, leave_days_in_window, plain_days
from .services.carry_over import (
    carry_over_expiry_for,
    ensure_year_end_rollover,
    is_closed_year,
    move_request_days,
    plan_vacation_split,
    rebind_vacation_split,
    reserve_vacation_days,
    spendable_balances_q,
)
from .filters import LeaveRequestFilter
from .services.pm_privacy import leave_visibility
try:
    from plugins.notifications.idempotency import idempotency_scope, IdempotencyReplay
except ImportError:
    from contextlib import nullcontext

    class IdempotencyReplay(Exception):
        """No-op fallback when the notifications plugin is not installed."""
        def __init__(self, response):
            self.response = response

    def idempotency_scope(request, endpoint):
        """No-op fallback: yields None (no idempotency tracking)."""
        return nullcontext(None)

from .serializers import (
    GlobalSettingsSerializer,
    LeaveBalanceSerializer,
    LeaveBalanceSummarySerializer,
    LeaveRequestSerializer,
    LeaveRequestCreateSerializer,
)
from core.utils.timezone_local import business_today
from core.utils.admin_logs import optional_iso_date, parse_int_param, search_terms


class LeaveStatusConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = 'This leave request has changed status. Refresh it before deciding.'


def _admin_leave_days_in_window(row, start, end, holidays):
    """Use the report's clipping rules with holidays loaded for the whole batch."""
    if row['request_type'] != 'vacation':
        return leave_days_in_window(row, start, end)

    first = max(row['start_date'], start) if start else row['start_date']
    last = min(row['end_date'], end) if end else row['end_date']
    if (first, last) == (row['start_date'], row['end_date']):
        if row['days_counted'] is None:
            return counted_days(row, holidays)
        return leave_days_in_window(row, start, end)
    return plain_days(count_leave_days(first, last, holidays))


class AlreadyDecided(APIException):
    """A Project Manager acting on a request someone else already decided (PR3, 409)."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = 'This request was already decided.'
    default_code = 'already_decided'

    def __init__(self):
        super().__init__({'error': self.default_detail})


def ensure_current_year_balance(user, year, *, for_write=True):
    """Ensure a current-year vacation balance exists and hire_date is set.

    Shared by LeaveBalanceViewSet (summary) and LeaveRequestViewSet (create).
    Previously only existed as a method on LeaveRequestViewSet while
    LeaveBalanceViewSet.user_balance_summary called ``self._ensure…`` → 500.
    """
    ensure_year_end_rollover(for_write=for_write)
    profile = getattr(user, 'profile', None)
    today = business_today()
    hire_date = None

    if profile:
        hire_date = getattr(profile, 'hire_date', None)

    if not hire_date:
        hire_date = user.date_joined.date() if getattr(user, 'date_joined', None) else today
        if profile:
            profile.hire_date = hire_date
            profile.save(update_fields=['hire_date'])

    settings_obj, _ = GlobalSettings.objects.get_or_create(pk=1)

    balance, created = LeaveBalance.objects.get_or_create(
        user=user,
        leave_type='vacation',
        is_carry_over=False,
        year=year,
        defaults={
            'total_days': settings_obj.default_yearly_leave_days,
            'accrual_start_date': hire_date,
        },
    )

    if not created and not balance.accrual_start_date:
        balance.accrual_start_date = hire_date
        balance.save(update_fields=['accrual_start_date'])
    return balance


class LeaveBalanceViewSet(HbprBlockedMixin, CacheInvalidationMixin, SuperuserPermissionMixin, HRReadOnlyMixin, PersonalOnlyFilterMixin, viewsets.ModelViewSet):
    """ViewSet for LeaveBalance model. Admin/HR can update; regular users read-only."""
    allow_staff_global_view = False
    staff_global_view_actions = {'team_balances'}
    # The admin balances page loads the whole roster in large pages.
    pagination_class = LargeResultsPagination
    queryset = LeaveBalance.objects.select_related('user').order_by('user', '-year', 'leave_type', 'pk')
    serializer_class = LeaveBalanceSerializer
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ['user__username', 'user__first_name', 'user__last_name']
    filterset_fields = ['user', 'leave_type', 'year']

    def list(self, request, *args, **kwargs):
        # The admin balances page can be the first read of a new year: roll the year over first
        # (idempotent, once per year) so carry-over rows exist before they are listed.
        ensure_year_end_rollover()
        return super().list(request, *args, **kwargs)

    def get_queryset(self):
        user_id = self.request.query_params.get('user')
        if user_id:
            try:
                user_id = int(user_id)
            except (ValueError, TypeError) as exc:
                raise ValidationError({'user': 'A valid user ID is required.'}) from exc

            user = self.request.user
            allowed_ids = {user.id}
            profile = getattr(user, 'profile', None)
            if user.is_staff or user.is_superuser or (profile and profile.is_hr):
                return self.queryset.filter(user_id=user_id)
            if profile and profile.is_team_leader:
                allowed_ids.update(profile.get_team_member_ids())
            if user_id not in allowed_ids:
                raise PermissionDenied('You cannot view this user\'s leave balance.')
            return self.queryset.filter(user_id=user_id)
        return super().get_queryset()

    def get_permissions(self):
        # Already handled by SuperuserPermissionMixin for superusers
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [permissions.IsAdminUser()]
        return [permissions.IsAuthenticated()]

    def perform_create(self, serializer):
        """Override to add cache invalidation."""
        serializer.save()
        self.invalidate_related_cache()

    @transaction.atomic
    def perform_update(self, serializer):
        serializer.instance = locked_balance(serializer.instance, serializer.validated_data.get('user'))
        if conflict := balance_conflict(serializer.instance, serializer.validated_data):
            raise ValidationError(conflict)
        serializer.save()
        self.invalidate_related_cache()

    @transaction.atomic
    def perform_destroy(self, instance):
        instance = locked_balance(instance)
        if conflict := balance_conflict(instance):
            raise ValidationError(conflict)
        instance.delete()
        self.invalidate_related_cache()

    @action(detail=False, methods=['get'])
    def team_balances(self, request):
        """
        Get leave balances for TL's team members.
        Only accessible by team leaders and above.
        workspace_ids is optional; when omitted, all team members' balances are returned.
        """
        ensure_year_end_rollover()
        user = request.user

        queryset = LeaveBalance.objects.all().select_related('user')

        try:
            queryset = self._filter_team_leader_queryset(queryset, user)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        # Apply filters
        year = request.query_params.get('year')
        leave_type = request.query_params.get('leave_type')
        if year:
            from core.utils.admin_logs import parse_int_param
            queryset = queryset.filter(year=parse_int_param(year, 'year'))
        if leave_type:
            queryset = queryset.filter(leave_type=leave_type)

        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'])
    def user_balance_summary(self, request):
        """
        Get comprehensive balance summary for the current user.
        Returns carry-over, current year, used days, pending days, and accrual progress.
        """
        user = request.user
        current_year = business_today().year

        # Ensure balance records exist (shared helper — not a method on this class)
        ensure_current_year_balance(user, current_year, for_write=False)

        # Get all balances for the user
        balances = LeaveBalance.objects.filter(user=user).select_related('user')

        summary = {
            'user_id': user.id,
            'username': user.username,
            'full_name': f"{user.first_name} {user.last_name}".strip() or user.username,
            'year': current_year,
            'vacation': self._get_leave_type_summary(balances, 'vacation', current_year),
        }
        serializer = LeaveBalanceSummarySerializer(summary)
        return Response(serializer.data)

    def _get_leave_type_summary(self, balances, leave_type, current_year):
        """Get summary for a specific leave type."""
        type_balances = balances.filter(leave_type=leave_type)

        # Carry-over rows are stored under the *previous* calendar year
        # (see _deduct_balance / _fetch_vacation_balances). Filtering
        # year=current_year always returned None — silent empty UI summary.
        carry_over = type_balances.filter(
            is_carry_over=True, year=current_year - 1
        ).first()
        current = type_balances.filter(is_carry_over=False, year=current_year).first()

        summary = {
            'carry_over': None,
            'current_year': None,
            'total_available': 0,
            'total_used': 0,
            'total_pending': 0,
        }

        if carry_over:
            summary['carry_over'] = {
                'id': carry_over.id,
                'total_days': float(carry_over.total_days),
                'used_days': float(carry_over.used_days),
                'pending_days': float(carry_over.pending_days),
                'available_days': float(carry_over.available_days),
                'effective_available_days': float(carry_over.get_effective_available_days()),
                'expires_at': carry_over.expires_at,
                'is_expired': carry_over.is_expired,
            }
            summary['total_available'] += summary['carry_over']['effective_available_days']

        if current:
            summary['current_year'] = {
                'id': current.id,
                'total_days': float(current.total_days),
                'used_days': float(current.used_days),
                'pending_days': float(current.pending_days),
                'available_days': float(current.available_days),
                'effective_available_days': float(current.get_effective_available_days()),
                'accrual_start_date': current.accrual_start_date,
                'monthly_accrued_days': float(current.get_monthly_accrued_days()),
                'yearly_entitlement': float(current.get_yearly_entitlement()),
                'live_accrued_balance': float(current.get_live_accrued_balance()),
            }
            summary['total_available'] += summary['current_year']['effective_available_days']
            summary['total_used'] += float(current.used_days)
            summary['total_pending'] += float(current.pending_days)

        return summary


class GlobalSettingsViewSet(HbprBlockedMixin, CacheInvalidationMixin, SuperuserPermissionMixin, viewsets.ModelViewSet):
    """ViewSet for GlobalSettings singleton. Admin write, all authenticated read."""
    queryset = GlobalSettings.objects.all().order_by('id')
    serializer_class = GlobalSettingsSerializer

    def get_permissions(self):
        # Already handled by SuperuserPermissionMixin for superusers
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [permissions.IsAdminUser()]
        return [permissions.IsAuthenticated()]

    def get_object(self):
        # Return singleton - create if not exists
        obj, _ = GlobalSettings.objects.get_or_create(pk=1)
        return obj

    def list(self, request, *args, **kwargs):
        # Read on nearly every business-day/leave validation path (per
        # CLAUDE.md invariant) — cache it, invalidated below on every write.
        # Checked before the get_or_create query below so a cache hit costs
        # zero DB queries, not one.
        cache_key = CacheKey.dashboard_reference(
            'global_settings', build_query_fingerprint(request)
        )
        cached = get_cached_response_data(cache_key)
        if cached is not None:
            return Response(cached)
        # The frontend only ever calls list(), never retrieve() — ensure the
        # singleton exists here too, or a DB with no leave requests yet
        # (nothing else creates pk=1) returns an empty page forever.
        GlobalSettings.objects.get_or_create(pk=1)
        response = super().list(request, *args, **kwargs)
        set_cached_response_data(cache_key, response.data, CacheTTL.LONG)
        return response

    def perform_update(self, serializer):
        new_mfa = serializer.validated_data.get('mfa_required')
        mfa_changed = new_mfa is not None and new_mfa != serializer.instance.mfa_required
        if mfa_changed and not self.request.user.is_superuser:
            # Forcing a second factor on everyone is a security-policy change.
            raise PermissionDenied('Only a superuser can change the company-wide two-factor requirement.')
        with transaction.atomic():
            settings_obj = serializer.save()
            # The rule governs the current carry cycle. If rollover already ran,
            # target applied - 1; otherwise target the active year's carry rows (localdate().year - 1).
            # Older carry rows keep the expiry they were granted with, so an expired balance is never revived.
            applied = settings_obj.carry_over_applied_year
            target_year = (applied - 1) if applied is not None else (business_today().year - 1)
            cycle = LeaveBalance.objects.filter(
                is_carry_over=True, year=target_year,
            )
            for row in cycle.select_for_update():
                row.expires_at = carry_over_expiry_for(
                    row.year, settings_obj.carry_over_expiry_month, settings_obj.carry_over_expiry_day,
                )
                row.save(update_fields=['expires_at'])
        if mfa_changed:
            from apps.users.services import mfa as mfa_service
            mfa_service.audit(
                self.request.user, 'mfa_required_changed',
                f'{self.request.user.username} set the company-wide MFA requirement to {new_mfa}',
            )
        self.invalidate_related_cache()

    def perform_create(self, serializer):
        serializer.save()
        self.invalidate_related_cache()

    def perform_destroy(self, instance):
        super().perform_destroy(instance)
        self.invalidate_related_cache()


class LeaveRequestViewSet(HbprBlockedMixin, SuperuserPermissionMixin, HRReadOnlyMixin, TeamLeaderFilterMixin, BulkActionMixin, viewsets.ModelViewSet):
    """ViewSet for LeaveRequest model."""
    allow_staff_global_view = False
    staff_global_view_actions = {'approve', 'reject', 'bulk_approve', 'bulk_reject', 'bulk_delete', 'team_logs', 'team_pending'}
    # Honors ?page_size= (up to 10000) so calendar workspace queries can fetch
    # the full dataset instead of being capped at the global 50-row page.
    pagination_class = LargeResultsPagination
    queryset = LeaveRequest.objects.all().select_related('user', 'approved_by').prefetch_related('user__profile__team_memberships__team')
    serializer_class = LeaveRequestSerializer
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ['user__username', 'reason']
    filterset_class = LeaveRequestFilter

    def filter_queryset(self, queryset):
        # Decision lookups must not expose whether an inaccessible note matched
        # caller-supplied search or filter parameters before authorization.
        if self.action in {'approve', 'reject'}:
            return queryset
        params = self.request.query_params
        visibility = self._leave_visibility()
        if visibility is not None and self.request.method in permissions.SAFE_METHODS:
            # Owner ruling: a colleague never learns that a request was refused or withdrawn.
            queryset = queryset.exclude(~Q(user_id__in=visibility[0]), status__in=('rejected', 'cancelled'))
        if (params.get('request_type') or params.get('search')) and self._leave_visibility() is not None:
            # Neither the type filter nor the search may reveal a masked value.
            visible, paired_only = self._leave_visibility()
            if queryset.exclude(user_id__in=visible - paired_only).exists():
                self.search_fields = ['user__username']
            if params.get('request_type'):
                queryset = queryset.filter(user_id__in=visible)
        return super().filter_queryset(queryset)

    def _leave_visibility(self):
        if not hasattr(self, '_visibility'):
            self._visibility = leave_visibility(self.request.user)
        return self._visibility

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['leave_visibility'] = self._leave_visibility()
        return context

    def get_serializer_class(self):
        if self.action == 'create':
            return LeaveRequestCreateSerializer
        return LeaveRequestSerializer

    def create(self, request, *args, **kwargs):
        """Create then return the full read serializer (includes days_requested)."""
        try:
            with idempotency_scope(request, 'leave') as scope:
                serializer = self.get_serializer(data=request.data)
                serializer.is_valid(raise_exception=True)
                self.perform_create(serializer)
                instance = LeaveRequest.objects.select_related(
                    'user', 'approved_by', 'balance'
                ).get(pk=serializer.instance.pk)
                output = LeaveRequestSerializer(instance, context=self.get_serializer_context())
                headers = self.get_success_headers(output.data)
                response = Response(output.data, status=status.HTTP_201_CREATED, headers=headers)
                if scope is not None:
                    scope.complete(response)
                return response
        except IdempotencyReplay as replay:
            return replay.response

    def perform_update(self, serializer):
        """Revalidate balances when leave requests change.

        Same order as create (audit 2026-11-17 M9): person lock, then the request row,
        then every check, all in the writing transaction. The row is re-read under the
        lock, so a concurrent approve or reject is seen and its days are released by
        the status they really have.
        """
        incoming = serializer.validated_data
        with transaction.atomic():
            stale = self.get_object()
            lock_person(stale.user_id)
            instance = LeaveRequest.objects.select_for_update().get(pk=stale.pk)
            serializer.instance = instance
            self._ensure_not_own_taken_leave(self.request.user, instance)
            target_user = incoming.get('user', instance.user)
            request_type = incoming.get('request_type', instance.request_type)
            start_date = incoming.get('start_date', instance.start_date)
            end_date = incoming.get('end_date', instance.end_date)

            is_half_day = incoming.get('is_half_day', instance.is_half_day)
            half_day_period = incoming.get('half_day_period', instance.half_day_period)

            self._ensure_no_overlap(
                target_user, start_date, end_date, exclude_request_id=instance.id,
                is_half_day=is_half_day, half_day_period=half_day_period,
            )
            # Take the rollover lock before releasing any existing reservation.
            if 'vacation' in (instance.request_type, request_type):
                ensure_year_end_rollover(for_write=True)
            self._ensure_year_open(instance.start_date, start_date)
            if instance.status == 'cancelled':
                # Its days were released; saving an edit would reserve them for a request that is not live.
                raise ValidationError('A cancelled request cannot be edited. Create a new request instead.')

            # Release the old reservation before validating the new dates, so the
            # check sees the balance the edit really has. If validation fails, the
            # release is rolled back with the rest of this transaction.
            if instance.request_type == 'vacation':
                self._release_balance(instance)

            if request_type == 'vacation':
                self._validate_vacation_request(target_user, start_date, end_date, is_half_day)

            update_kwargs = {}
            if instance.status in ('approved', 'rejected'):
                # An edit of a decided request resubmits it (as overtime does). Staying rejected would
                # leave its freshly reserved days pending forever (found by test_balance_reconciliation).
                # A resubmission restarts the SLA clock; the old deadline is not the TL's fault.
                update_kwargs = {
                    'status': 'pending', 'approved_by': None, 'approved_at': None,
                    'rejection_reason': '', 'submitted_at': timezone.now(),
                }

            updated_obj = serializer.save(**update_kwargs)

            if updated_obj.request_type == 'vacation':
                self._deduct_balance(updated_obj)
            elif updated_obj.balance_id or updated_obj.carry_balance_id:
                self._clear_balance_links(updated_obj)

    @staticmethod
    def _may_record_in_closed_year(actor, request_type):
        """Owner ruling 2026-12-30: an administrator may still record sick leave after rollover."""
        return request_type == 'sick' and (actor.is_staff or actor.is_superuser)

    def _ensure_year_open(self, *dates):
        """Closed years are frozen: no request may be created or moved into one."""
        settings_obj = GlobalSettings.objects.get_or_create(pk=1)[0]
        for day in dates:
            if day and is_closed_year(day.year, settings_obj):
                raise ValidationError(
                    f'Year {day.year} is closed: its leave cannot be created or moved. '
                    'Only an administrator can record sick leave for it.'
                )

    def _clear_balance_links(self, request_obj):
        request_obj.balance = None
        request_obj.carry_balance = None
        request_obj.carry_days = Decimal('0')
        request_obj.save(update_fields=['balance', 'carry_balance', 'carry_days'])

        # Invalidate cache for the affected user
        self.invalidate_related_cache()

    def get_queryset(self):
        # Detail actions (approve, reject) need full queryset access for permission checks
        # TLs are assigned to users via italian_tl/albanian_tl FKs, not workspace membership
        # Permission check ensures authority, so workspace filter should not block access
        if self.action in {'approve', 'reject'}:
            queryset = self.queryset
        # Bulk actions need to access team members' records for TLs
        elif self.action in {'bulk_approve', 'bulk_reject', 'bulk_delete'}:
            queryset = self.queryset
        else:
            user = self.request.user
            if self.request.query_params.get('workspace_ids'):
                # If workspace_ids provided (e.g. from calendar), use mixin logic to show others.
                queryset = super().get_queryset()
            elif user.is_superuser or user.is_staff or (
                hasattr(user, 'profile') and user.profile.is_hr
            ):
                queryset = super().get_queryset()
            else:
                # Personal dashboard's default list must be self-only, even
                # for TLs — team-wide views go through the dedicated
                # team_logs/team_pending actions, which already scope
                # explicitly. Without this, TeamLeaderFilterMixin's default
                # get_queryset() (via super()) returns every managed team
                # member's rows too, leaking them into what's supposed to be
                # a personal-only view (matches overtime/standby's
                # PersonalOnlyFilterMixin behavior for their main list).
                queryset = self.queryset.filter(user=user)

        return queryset.prefetch_related(self._current_balances_prefetch())

    def _current_balances_prefetch(self, *, all_types=False):
        """Spendable balances of each row's user, read by the serializer in one query."""
        balances = LeaveBalance.objects.filter(spendable_balances_q(business_today().year))
        if not all_types:
            balances = balances.filter(leave_type='vacation')
        return Prefetch(
            'user__leave_balances',
            queryset=balances.only(
                'id', 'user_id', 'year', 'leave_type', 'is_carry_over',
                'total_days', 'used_days', 'pending_days', 'expires_at',
                'accrual_start_date'
            ),
            to_attr='prefetched_leave_balances'
        )

    @action(detail=False, methods=['get'])
    def team_logs(self, request):
        """Get team leave requests for TL/HR/staff viewers only."""
        user = request.user

        if not (user.is_staff or user.is_superuser or (has_team_leader_role(user))):
            return Response({'error': 'Only team leaders can access this endpoint.'}, status=status.HTTP_403_FORBIDDEN)

        # workspace_ids is optional for team_logs; when omitted, all team members' entries are returned
        # Get base queryset
        queryset = (
            LeaveRequest.objects.all()
            .select_related('user', 'approved_by', 'balance')
            .prefetch_related('user__profile__team_memberships__team', self._current_balances_prefetch())
        )

        queryset = self._filter_team_leader_queryset(queryset, user)

        # Apply filters
        status_filter = request.query_params.get('status')
        request_type = request.query_params.get('request_type')
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        if request_type:
            queryset = queryset.filter(request_type=request_type)

        # Handle pagination
        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)

        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'])
    def team_pending(self, request):
        """
        Get pending leave requests for TL's team members.
        Only accessible by team leaders and above.
        """
        from core.utils.admin_logs import parse_iso_date

        user = request.user

        # workspace_ids is optional for team_pending; when omitted, all team members' pending requests are returned
        # Get base queryset
        queryset = LeaveRequest.objects.all().select_related('user', 'approved_by').filter(status='pending')

        try:
            queryset = self._filter_team_leader_queryset(queryset, user)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        # Apply additional filters from query params
        date_from = request.query_params.get('date_from')
        date_to = request.query_params.get('date_to')
        request_type = request.query_params.get('request_type')
        if date_from:
            queryset = queryset.filter(start_date__gte=parse_iso_date(date_from, 'date_from'))
        if date_to:
            queryset = queryset.filter(end_date__lte=parse_iso_date(date_to, 'date_to'))
        if request_type:
            queryset = queryset.filter(request_type=request_type)

        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'])
    def team_pending_months(self, request):
        """
        Return months that contain pending leave requests for the TL's team.
        Used by the approval dashboard to jump to months with pending items.
        Groups by the leave start_date month.
        Returns: [{ "month": "2026-01-01", "count": 5 }, ...] sorted ascending.
        """
        user = request.user
        if not (user.is_staff or user.is_superuser or (has_team_leader_role(user))):
            return Response(
                {'error': 'Only team leaders can access this endpoint.'},
                status=status.HTTP_403_FORBIDDEN
            )

        queryset = LeaveRequest.objects.filter(status='pending')
        try:
            queryset = self._filter_team_leader_queryset(queryset, user)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        months = (
            queryset
            .annotate(month=TruncMonth('start_date'))
            .values('month')
            .annotate(count=Count('id'))
            .order_by('month')
        )
        return Response([
            {'month': m['month'].isoformat(), 'count': m['count']}
            for m in months
        ])

    @action(detail=False, methods=['post'])
    def preview_split(self, request):
        """Counted days and the carry-over / current-year split for a prospective request.

        Uses the same rule as validation and deduction, so the preview cannot disagree.
        """
        try:
            start = parse_date(str(request.data.get('start_date', '')))
            end = parse_date(str(request.data.get('end_date', '')))
        except ValueError:  # well-formed but impossible date, e.g. 2026-02-30
            start = end = None
        if not start or not end or end < start:
            raise ValidationError({'end_date': 'Provide a start_date and an end_date on or after it.'})
        plan = plan_vacation_split(request.user.id, start, end, bool(request.data.get('is_half_day')))
        return Response({
            'days_counted': plain_days(plan['counted']),
            'carry_days': float(plan['carry_days']),
            'current_days': float(plan['current_days']),
            'carry_expires_at': plan['carry_expires_at'],
        })

    def perform_create(self, serializer):
        from plugins.audit_log.signals import log_action

        target_user, impersonated = resolve_target_user(
            self.request.user, self.request.data.get('user')
        )
        request_type = serializer.validated_data.get('request_type', 'vacation')
        start_date = serializer.validated_data.get('start_date')
        end_date = serializer.validated_data.get('end_date')

        is_half_day = serializer.validated_data.get('is_half_day', False)
        with transaction.atomic():
            # Lock first, then validate and write (audit M6): two concurrent requests for the same
            # person can no longer both pass the overlap and balance checks.
            lock_person(target_user.pk)
            self._ensure_no_overlap(
                target_user, start_date, end_date,
                is_half_day=is_half_day, half_day_period=serializer.validated_data.get('half_day_period'),
            )
            # Even an existing balance must serialize with the year-end snapshot.
            # Recheck closure after acquiring the lock and hold it through reservation.
            if request_type == 'vacation':
                ensure_year_end_rollover(for_write=True)
            if not self._may_record_in_closed_year(self.request.user, request_type):
                self._ensure_year_open(start_date)
            if request_type == 'vacation':
                self._validate_vacation_request(target_user, start_date, end_date, is_half_day)
            obj = serializer.save(user=target_user)
            if request_type == 'vacation':
                self._deduct_balance(obj)

        if impersonated:
            log_action(
                self.request.user,
                'create_for_user',
                description=f'Created leave request for user_id={target_user.pk}',
                obj=obj,
            )
        self.invalidate_related_cache()

    @staticmethod
    def _can_view_admin_requests(user):
        return user.is_superuser or user.is_staff or has_hr_role(user)

    @staticmethod
    def _admin_request_querysets(params):
        """Return the matching requests, plus the scope before status filtering for the chips."""
        # Admin lists intentionally use company scope after the staff/HR guard.
        queryset = LeaveRequest.objects.all()
        if params.get('user'):
            queryset = queryset.filter(user_id=parse_int_param(params['user'], 'user'))
        if params.get('request_type'):
            queryset = queryset.filter(request_type=params['request_type'])
        if params.get('italian_tl'):
            queryset = queryset.filter(user__profile__italian_tl_id=parse_int_param(params['italian_tl'], 'italian_tl'))
        if params.get('albanian_tl'):
            queryset = queryset.filter(user__profile__albanian_tl_id=parse_int_param(params['albanian_tl'], 'albanian_tl'))
        date_from = optional_iso_date(params, 'date_from')
        date_to = optional_iso_date(params, 'date_to')
        overlap = params.get('date_overlap', '').lower() == 'true'
        if date_from:
            queryset = queryset.filter(**{('end_date__gte' if overlap else 'start_date__gte'): date_from})
        if date_to:
            queryset = queryset.filter(**{('start_date__lte' if overlap else 'end_date__lte'): date_to})
        if overlap and date_from and date_to and date_from > date_to:
            queryset = queryset.none()
        for term in search_terms(params.get('search')):
            queryset = queryset.filter(
                Q(user__username__icontains=term)
                | Q(user__first_name__icontains=term)
                | Q(user__last_name__icontains=term)
                | Q(reason__icontains=term)
            )
        window = (date_from, date_to) if overlap and (date_from or date_to) else None
        filtered = queryset.filter(status=params['status']) if params.get('status') else queryset
        return queryset, filtered, window

    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def admin_requests(self, request):
        """One server-filtered request page, with status counts before the status filter."""
        if not self._can_view_admin_requests(request.user):
            return Response(
                {'error': 'Only staff admins or HR can access this endpoint.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        if request.query_params.get('report') == 'true':
            from apps.reports.filters import UnifiedReportFilter

            report = UnifiedReportFilter(request.query_params, user=request.user)
            if not report.is_valid():
                raise ValidationError(report.errors)
            base = queryset = report.get_filtered_querysets()['leave']
            window = report.leave_window()
        else:
            base, queryset, window = self._admin_request_querysets(request.query_params)
        counts = base.aggregate(
            total=Count('id'),
            pending=Count('id', filter=Q(status='pending')),
            approved=Count('id', filter=Q(status='approved')),
            rejected=Count('id', filter=Q(status='rejected')),
            vacation=Count('id', filter=Q(request_type='vacation')),
            sick=Count('id', filter=Q(request_type='sick')),
            recovery_holiday=Count('id', filter=Q(request_type='recovery_holiday')),
        )
        queryset = queryset.select_related('user', 'approved_by', 'balance').prefetch_related(
            'user__profile__team_memberships__team', self._current_balances_prefetch(all_types=True),
        ).order_by('-created_at', '-id')
        page = self.paginate_queryset(queryset)
        vacation_rows = [row for row in page if row.request_type == 'vacation' and (window or row.days_counted is None)]
        holidays = global_holiday_dates(
            min(row.start_date for row in vacation_rows), max(row.end_date for row in vacation_rows),
        ) if vacation_rows else set()
        context = self.get_serializer_context()
        context['leave_holidays'] = holidays
        results = self.get_serializer(page, many=True, context=context).data
        if window:
            for result, row in zip(results, page, strict=True):
                result['days_in_window'] = _admin_leave_days_in_window({
                    'request_type': row.request_type,
                    'start_date': row.start_date,
                    'end_date': row.end_date,
                    'is_half_day': row.is_half_day,
                    'days_counted': row.days_counted,
                }, *window, holidays)
        response = self.get_paginated_response(results)
        response.data['status_counts'] = counts
        return response

    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def admin_user_summaries(self, request):
        """Paginate matching employees and summarize all matching requests for those on the page."""
        if not self._can_view_admin_requests(request.user):
            return Response(
                {'error': 'Only staff admins or HR can access this endpoint.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        _, queryset, window = self._admin_request_querysets(request.query_params)
        count_fields = {
            f'{value}_count': Count('id', filter=Q(**{field: value}))
            for field, choices in (
                ('status', LeaveRequest.STATUS_CHOICES), ('request_type', LeaveRequest.REQUEST_TYPE_CHOICES),
            )
            for value, _ in choices
        }
        grouped = queryset.values('user_id').annotate(
            request_count=Count('id'), latest_request=Max('created_at'), **count_fields,
        ).order_by('-pending_count', '-latest_request', 'user_id')
        page = self.paginate_queryset(grouped)
        summaries = {row['user_id']: row for row in page}
        if summaries:
            self._populate_admin_user_summaries(summaries, queryset.filter(user_id__in=summaries), window)
        return self.get_paginated_response(page)

    @staticmethod
    def _populate_admin_user_summaries(summaries, queryset, window):
        balances = LeaveBalance.objects.filter(
            spendable_balances_q(business_today().year), leave_type='vacation',
        )
        users = get_user_model().objects.filter(pk__in=summaries).select_related('profile').prefetch_related(
            'profile__team_memberships__team', Prefetch('leave_balances', queryset=balances, to_attr='vacation_balances'),
        )
        decisions = ('approved', 'pending')
        day_totals = {
            f'{decision}_{kind}_days': 0
            for decision in decisions
            for kind, _ in LeaveRequest.REQUEST_TYPE_CHOICES
        }
        for user in users:
            profile = getattr(user, 'profile', None)
            team = profile.get_primary_team() if profile else None
            summary = summaries[user.pk]
            del summary['latest_request']
            summary.update(
                user_name=user.username,
                user_full_name=user.get_full_name() or user.username,
                user_code=profile.code if profile else None,
                team_id=team.pk if team else None,
                team_name=team.name if team else None,
                vacation_available_balance=float(sum(b.get_effective_available_days() for b in user.vacation_balances)),
                **day_totals,
            )
            if window:
                summary['days_in_window'] = 0

        days_queryset = queryset.filter(status__in=decisions)
        vacation = days_queryset.filter(request_type='vacation')
        if not window:
            vacation = vacation.filter(days_counted__isnull=True)
        bounds = vacation.aggregate(first=Min('start_date'), last=Max('end_date'))
        holidays = global_holiday_dates(bounds['first'], bounds['last'])
        rows = days_queryset.order_by().values(
            'user_id', 'status', 'request_type', 'start_date', 'end_date', 'days_counted', 'is_half_day',
        )
        for row in rows.iterator():
            summary = summaries[row['user_id']]
            field = f"{row['status']}_{row['request_type']}_days"
            if field in day_totals:
                summary[field] += counted_days(row, holidays)
            if window:
                summary['days_in_window'] += _admin_leave_days_in_window(row, *window, holidays)

    @staticmethod
    def _is_own_taken_leave(user, obj):
        """Approved leave that has started is a record: its owner cannot change or delete it (ruling 2026-12-29)."""
        return (
            obj.user_id == user.id and not (user.is_staff or user.is_superuser)
            and obj.status == 'approved' and obj.start_date <= business_today()
        )

    def _ensure_not_own_taken_leave(self, user, obj):
        if self._is_own_taken_leave(user, obj):
            raise PermissionDenied('Approved leave that has started cannot be changed. Ask your leader.')

    def check_object_permissions(self, request, obj):
        super().check_object_permissions(request, obj)
        if self.action == 'destroy' and self._is_own_taken_leave(request.user, obj):
            raise PermissionDenied('Approved leave that has started cannot be deleted. Ask your leader to remove it.')

    def _can_delete(self, user, obj):
        return super()._can_delete(user, obj) and not self._is_own_taken_leave(user, obj)

    def perform_destroy(self, instance):
        with transaction.atomic():
            lock_person(instance.user_id)
            # Release what the request holds now: an approval may have landed since it was read.
            locked = LeaveRequest.objects.select_for_update().filter(pk=instance.pk).first()
            if locked is None:
                return
            if self._is_own_taken_leave(self.request.user, locked):
                raise PermissionDenied('Approved leave that has started cannot be deleted. Ask your leader to remove it.')
            if locked.request_type == 'vacation' and (locked.balance_id or locked.carry_balance_id):
                ensure_year_end_rollover(for_write=True)
                self._release_balance(locked, detach=False)
            super().perform_destroy(locked)
        self.invalidate_related_cache()

    def _deduct_balance(self, request_obj):
        """Reserve a vacation request's days: carry-over first, then the current year.

        The split is by date (see plan_vacation_split): carry covers weekdays up to
        its expiry, the rest comes from the current year. Both parts are reserved as
        pending and recorded on the request, so later moves stay exact.
        """
        reserve_vacation_days(request_obj)

    @action(detail=False, methods=['get'], search_fields=['user__username'])
    def pm_requests(self, request):
        """Leave requests of the Line Managers paired with this Project Manager today.

        Owner ruling R5 (spec §3.6): a PM sees and decides only their own Line
        Managers' leave. Everyone else, staff included, uses the existing lists.
        Pairing is read live, so a new or moved pairing shows on the next read.
        Filters: ``status``, ``request_type``, ``year`` (requests overlapping it).
        """
        from apps.permissions.services.role_service import has_role
        from apps.users.services.pm_scope import pm_line_manager_ids

        user = request.user
        if not has_role(user, 'project_manager'):
            return Response(
                {'error': 'Only Project Managers can access this endpoint.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        queryset = LeaveRequest.objects.filter(
            user_id__in=pm_line_manager_ids(user),
        ).select_related('user', 'approved_by').prefetch_related('user__profile__team_memberships__team')
        year = request.query_params.get('year')
        if year:
            try:
                year = int(year)
            except ValueError:
                raise ValidationError({'year': 'Enter a whole year.'})
            queryset = queryset.filter(start_date__year__lte=year, end_date__year__gte=year)
        queryset = self.filter_queryset(queryset).order_by('-created_at', '-id').prefetch_related(
            self._current_balances_prefetch()
        )
        page = self.paginate_queryset(queryset)
        context = {**self.get_serializer_context(), 'pm_redact_leave_notes': True, 'pm_notes_today': business_today()}
        return self.get_paginated_response(self.get_serializer(page, many=True, context=context).data)

    def _mark_pm_only(self, user, request_obj):
        """Flag a decision whose only authority is the Project Manager branch:
        such a decision applies to a pending request only (PR3 Task 2)."""
        from apps.permissions.services.permission_service import permission_service

        request_obj._pending_only = not permission_service.can_approve(user, request_obj, include_pm=False)

    def _prepare_bulk_decisions(self, actor, queryset):
        from apps.users.services.pm_scope import pm_line_manager_ids

        # Lock everyone before the first request or rollover lock, including in
        # bulk approve, which otherwise takes the same locks in reverse order.
        owners = set(queryset.values_list('user_id', flat=True))
        if self.action == 'bulk_delete':
            for user_id in sorted(owners):
                lock_person(user_id)
            return
        candidates = owners & pm_line_manager_ids(actor)
        for user_id in sorted(owners | ({actor.pk} if candidates else set())):
            lock_person(user_id)
        if candidates:
            candidates &= pm_line_manager_ids(actor)
        actor._bulk_pm_line_manager_ids = candidates

    def _decision_response(self, request_obj):
        context = self.get_serializer_context()
        if getattr(request_obj, '_pending_only', False):
            context.update(pm_redact_leave_notes=True, pm_notes_today=business_today())
        else:
            # Decided on other role authority: that role's response is unchanged.
            context['leave_visibility'] = None
        return Response(self.get_serializer(request_obj, context=context).data)

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def approve(self, request, pk=None):
        request_obj = self.get_object()
        if not self._can_approve(request.user, request_obj):
            return Response({'error': 'No permission'}, status=status.HTTP_403_FORBIDDEN)

        self._mark_pm_only(request.user, request_obj)
        if request_obj._pending_only:
            from core.utils.row_lock import lock_person

            for user_id in sorted({request.user.pk, request_obj.user_id}):
                lock_person(user_id)
            if not self._can_approve(request.user, request_obj):
                return Response({'error': 'No permission'}, status=status.HTTP_403_FORBIDDEN)
        self.perform_approve(request_obj, request.user, expected_status=self._expected_status(request))

        return self._decision_response(request_obj)

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def reject(self, request, pk=None):
        request_obj = self.get_object()
        if not self._can_approve(request.user, request_obj):
            return Response({'error': 'No permission'}, status=status.HTTP_403_FORBIDDEN)

        rejection_reason = request.data.get('rejection_reason', '')
        self._mark_pm_only(request.user, request_obj)
        if request_obj._pending_only:
            from core.utils.row_lock import lock_person

            for user_id in sorted({request.user.pk, request_obj.user_id}):
                lock_person(user_id)
            if not self._can_approve(request.user, request_obj):
                return Response({'error': 'No permission'}, status=status.HTTP_403_FORBIDDEN)
        self.perform_reject(
            request_obj, request.user, rejection_reason, expected_status=self._expected_status(request),
        )

        return self._decision_response(request_obj)

    @staticmethod
    def _expected_status(request):
        if 'expected_status' not in request.data:
            return None
        expected = request.data['expected_status']
        if not isinstance(expected, str) or expected not in dict(LeaveRequest.STATUS_CHOICES):
            raise ValidationError({'expected_status': 'Enter a valid leave request status.'})
        return expected

    def perform_approve(self, obj, user, *, expected_status=None):
        """Hook to perform the actual approval. Override for custom balance logic."""
        with transaction.atomic():
            # Person lock first, as on create: a re-approval claims days and dates again.
            lock_person(obj.user_id)
            locked = LeaveRequest.objects.select_for_update().get(pk=obj.pk)
            old_status = locked.status
            if getattr(obj, '_pending_only', False) and old_status != 'pending':
                raise AlreadyDecided()
            if expected_status is not None and old_status != expected_status:
                raise LeaveStatusConflict()
            if old_status == 'approved':
                # Already decided: a second approval must not rewrite who approved it or when.
                obj.refresh_from_db()
                return
            if old_status == 'rejected':
                # A rejected request released its dates and days; taking them back is a
                # new claim, so it faces the same rules as creating the request (H3).
                if locked.request_type == 'vacation':
                    ensure_year_end_rollover(for_write=True)
                if is_closed_year(locked.start_date.year) and not self._may_record_in_closed_year(
                    user, locked.request_type,
                ):
                    raise ValidationError(
                        f'Year {locked.start_date.year} is closed: a rejected request cannot be re-approved.'
                    )
                self._ensure_no_overlap(
                    locked.user, locked.start_date, locked.end_date, exclude_request_id=locked.pk,
                    is_half_day=locked.is_half_day, half_day_period=locked.half_day_period,
                )
                if locked.request_type == 'vacation':
                    self._validate_vacation_request(
                        locked.user, locked.start_date, locked.end_date, locked.is_half_day,
                    )
                    # A closed year keeps its stored rows: see move_request_days.
                    if not is_closed_year(locked.start_date.year):
                        rebind_vacation_split(locked)
            locked.status = 'approved'
            locked._skip_notifications = getattr(obj, '_skip_notifications', False)
            locked.approved_by = user
            locked.approved_at = timezone.now()
            locked.rejection_reason = ''
            locked.save(update_fields=['status', 'approved_by', 'approved_at', 'rejection_reason'])
            move_request_days(locked, old_status, 'approved')

        obj.refresh_from_db()
        self.invalidate_related_cache()

    def perform_reject(self, obj, user, reason, *, expected_status=None):
        """Hook to perform the actual rejection. Override for custom balance logic."""
        with transaction.atomic():
            locked = LeaveRequest.objects.select_for_update().get(pk=obj.pk)
            old_status = locked.status
            if getattr(obj, '_pending_only', False) and old_status != 'pending':
                raise AlreadyDecided()
            if expected_status is not None and old_status != expected_status:
                raise LeaveStatusConflict()
            self._ensure_not_own_taken_leave(user, locked)
            if locked.request_type == 'vacation' and old_status in ('pending', 'approved'):
                ensure_year_end_rollover(for_write=True)
            locked.status = 'rejected'
            locked._skip_notifications = getattr(obj, '_skip_notifications', False)
            locked.approved_by = user
            locked.approved_at = timezone.now()
            locked.rejection_reason = reason
            locked.save(update_fields=['status', 'approved_by', 'approved_at', 'rejection_reason'])
            move_request_days(locked, old_status, 'rejected')

        obj.refresh_from_db()
        self.invalidate_related_cache()

    def _validate_vacation_request(self, user, start_date, end_date, is_half_day=False):
        if not start_date or not end_date:
            raise ValidationError('Vacation requests require start and end dates.')
        if end_date < start_date:
            raise ValidationError('End date must be after start date.')

        # Must match LeaveRequest.days_requested (holiday-aware business days).
        days_requested = count_leave_days(start_date, end_date, is_half_day=is_half_day)
        if days_requested <= 0:
            raise ValidationError('Vacation requests must include at least one weekday.')

        year = start_date.year
        existing = LeaveBalance.objects.filter(
            user=user, leave_type='vacation', is_carry_over=False, year=year,
        ).first()
        if existing is not None:
            current_available = existing.get_effective_available_days()
        elif year > business_today().year:
            # Don't persist a future-year LeaveBalance row until validation passes.
            settings_obj = GlobalSettings.objects.filter(pk=1).first()
            default_days = (
                settings_obj.default_yearly_leave_days
                if settings_obj is not None
                else Decimal(str(GlobalSettings._meta.get_field('default_yearly_leave_days').default))
            )
            profile = getattr(user, 'profile', None)
            hire_date = (
                getattr(profile, 'hire_date', None)
                or (user.date_joined.date() if getattr(user, 'date_joined', None) else business_today())
            )
            projected = LeaveBalance(
                user=user,
                leave_type='vacation',
                is_carry_over=False,
                year=year,
                total_days=default_days,
                accrual_start_date=hire_date,
            )
            current_available = projected.get_effective_available_days()
        else:
            existing = ensure_current_year_balance(user, year)
            current_available = existing.get_effective_available_days()

        # Same split rule as deduction: carry covers weekdays up to its expiry.
        plan = plan_vacation_split(user.id, start_date, end_date, is_half_day)
        if plan['current_days'] > current_available:
            carry_part = ''
            if plan['carry_days'] > 0:
                carry_part = (
                    f"{float(plan['carry_days'])}d from carry-over "
                    f"(valid to {plan['carry_expires_at']}), "
                )
            raise ValidationError(
                f"Insufficient leave balance. Requested {plain_days(days_requested)}d: {carry_part}"
                f"{float(plan['current_days'])}d from the {year} balance, "
                f"which has {float(current_available)}d available."
            )

        if existing is None:
            ensure_current_year_balance(user, year)

    def _ensure_no_overlap(
        self, user, start_date, end_date, exclude_request_id=None, is_half_day=False, half_day_period=None
    ):
        if not user or not start_date or not end_date:
            return

        conflicts = LeaveRequest.objects.filter(
            user=user,
            status__in=['pending', 'approved'],
            start_date__lte=end_date,
            end_date__gte=start_date,
        )
        if exclude_request_id:
            conflicts = conflicts.exclude(id=exclude_request_id)

        existing = list(conflicts[:2])
        if not existing:
            return
        # The one allowed overlap: a morning half and an afternoon half of the same day.
        if (
            is_half_day and len(existing) == 1 and existing[0].is_half_day
            and existing[0].start_date == start_date
            and existing[0].half_day_period != half_day_period
        ):
            return
        if existing:
            raise ValidationError('Overlapping leave request already exists for the selected dates.')

    def _ensure_current_year_balance(self, user, year):
        """Compat wrapper — prefer module-level ensure_current_year_balance."""
        return ensure_current_year_balance(user, year)

    def _release_balance(self, request_obj, detach=True):
        """Undo a request's reservation (pending) or usage (approved) on both balances.

        Rows are locked inside move_request_days, so concurrent edits can't lose updates.
        """
        move_request_days(request_obj, request_obj.status, 'cancelled')
        if detach:
            request_obj.balance = None
            request_obj.carry_balance = None
            request_obj.carry_days = Decimal('0')
            request_obj.save(update_fields=['balance', 'carry_balance', 'carry_days'])
