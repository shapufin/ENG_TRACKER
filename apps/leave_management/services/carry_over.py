"""Year-end vacation carry-over (plan v2).

Rules implemented here:
- At rollover, a closed year's unused vacation becomes a carry row for that
  year. Pending days count as reserved, so they are never carried twice.
- A carry row expires on the settings date (default 31 Mar of the next year),
  and carry days are only usable for weekdays up to and including that date.
- Years are closed once the rollover has run. Closed-year days that are
  released later (rejected, cancelled, or cancelled after approval) flow back
  into that year's carry row, so the carry always equals the unused balance.
"""

import calendar
from datetime import date
from decimal import Decimal

from django.db import transaction
from django.db.models import Q

from apps.leave_management.models.core import (
    GlobalSettings,
    LeaveBalance,
    count_leave_days,
)
from core.utils.timezone_local import business_today

ZERO = Decimal('0')


def spendable_balances_q(year: int) -> Q:
    """The rows a person can spend in ``year``: its own allowance plus the carry stored on the year before.

    The one definition of "balance left"; an expired carry row counts as 0
    through ``LeaveBalance.get_effective_available_days``.
    """
    return Q(year=year, is_carry_over=False) | Q(year=year - 1, is_carry_over=True)


def carry_over_expiry_for(closed_year: int, month: int, day: int) -> date:
    """Expiry date of carry from ``closed_year``: ``day`` of ``month`` in the next year.

    A day that does not exist in that month (e.g. 31 Feb, or 29 Feb in a
    non-leap year) clamps to the last day of the month.
    """
    year = closed_year + 1
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(day, last_day))


def _settings():
    obj, _ = GlobalSettings.objects.get_or_create(pk=1)
    return obj


def is_closed_year(year: int, settings_obj=None) -> bool:
    """A year is closed once the rollover for the following year has been applied."""
    settings_obj = settings_obj or _settings()
    applied = settings_obj.carry_over_applied_year
    return applied is not None and year <= applied - 1


def _entitled_at_year_end(balance: LeaveBalance) -> Decimal:
    return Decimal(balance.get_yearly_entitlement())


def apply_year_end_carry_over(today=None, *, for_write=False) -> dict:
    """Roll over the year before ``today.year``, once per year. Safe to call often.

    Locks the settings row so two first reads of a new year cannot both roll
    over. The marker is set in the same transaction, so a crash leaves the year
    un-applied and the next call retries it.
    """
    today = today or business_today()
    counts = {'created': 0, 'skipped': 0}
    # Balance creation during a vacation request retains the lock until its transaction
    # commits. A read can skip locking once the marker is current.
    applied = _settings().carry_over_applied_year
    if not for_write and applied is not None and applied >= today.year:
        return counts
    # A concurrent worker may finish between the fast path and acquiring the lock.
    with transaction.atomic():
        settings_obj = GlobalSettings.objects.select_for_update().get(pk=1)
        applied = settings_obj.carry_over_applied_year
        if applied is not None and applied >= today.year:
            return counts
        closed_year = today.year - 1
        if settings_obj.carry_over_enabled:
            closed_balances = list(
                LeaveBalance.objects.filter(
                    leave_type='vacation', is_carry_over=False, year=closed_year,
                ).order_by('user_id')
            )
            has_carry = set(
                LeaveBalance.objects.filter(
                    leave_type='vacation', is_carry_over=True, year=closed_year,
                ).values_list('user_id', flat=True)
            )
            expires_at = carry_over_expiry_for(
                closed_year, settings_obj.carry_over_expiry_month, settings_obj.carry_over_expiry_day,
            )
            new_rows = []
            for closed in closed_balances:
                if closed.user_id in has_carry:
                    counts['created'] += 1
                    continue
                leftover = (
                    _entitled_at_year_end(closed)
                    - Decimal(closed.used_days) - Decimal(closed.pending_days)
                )
                if leftover <= ZERO:
                    counts['skipped'] += 1
                    continue
                counts['created'] += 1
                new_rows.append(LeaveBalance(
                    user_id=closed.user_id, leave_type='vacation', year=closed_year,
                    is_carry_over=True, total_days=leftover, expires_at=expires_at,
                ))
            LeaveBalance.objects.bulk_create(new_rows)
        settings_obj.carry_over_applied_year = today.year
        settings_obj.save(update_fields=['carry_over_applied_year'])
    return counts


def ensure_year_end_rollover(*, for_write=False):
    """Called before any leave read or write so the first read of a year rolls it over."""
    apply_year_end_carry_over(business_today(), for_write=for_write)


def restore_closed_year_days(user_id: int, year: int, days: Decimal, settings_obj=None):
    """Return days released from a closed year to that year's carry row."""
    if days <= ZERO:
        return
    settings_obj = settings_obj or _settings()
    carry = LeaveBalance.objects.select_for_update().filter(
        user_id=user_id, leave_type='vacation', is_carry_over=True, year=year,
    ).first()
    if carry is None:
        if not settings_obj.carry_over_enabled:
            return
        LeaveBalance.objects.create(
            user_id=user_id,
            leave_type='vacation',
            year=year,
            is_carry_over=True,
            total_days=days,
            expires_at=carry_over_expiry_for(
                year, settings_obj.carry_over_expiry_month, settings_obj.carry_over_expiry_day,
            ),
        )
        return
    carry.total_days = Decimal(carry.total_days) + days
    carry.save(update_fields=['total_days'])


def find_carry_balance(user_id: int, start_date):
    """The carry row a request starting on ``start_date`` may draw from, if any."""
    return LeaveBalance.objects.filter(
        user_id=user_id, leave_type='vacation', is_carry_over=True,
        year=start_date.year - 1, expires_at__gte=start_date,
    ).first()


def plan_vacation_split(user_id: int, start_date, end_date, is_half_day: bool = False) -> dict:
    """Split a vacation request into carry-over days and current-year days.

    Carry is used first, but only for weekdays up to and including its expiry,
    and never more than is still available. Everything else comes from the
    current year. This is the single rule used by validation, deduction and the
    preview endpoint.
    """
    counted = count_leave_days(start_date, end_date, is_half_day=is_half_day)
    carry = find_carry_balance(user_id, start_date)
    carry_days = ZERO
    if carry is not None and counted > 0:
        eligible_to = min(end_date, carry.expires_at)
        eligible = count_leave_days(start_date, eligible_to, is_half_day=is_half_day)
        carry_days = min(Decimal(carry.get_effective_available_days()), Decimal(eligible))
    return {
        'counted': counted,
        'carry_balance': carry if carry_days > ZERO else None,
        'carry_available': Decimal(carry.get_effective_available_days()) if carry else ZERO,
        'carry_expires_at': carry.expires_at if carry else None,
        'carry_days': carry_days,
        'current_days': Decimal(counted) - carry_days,
    }


def rebind_vacation_split(request_obj):
    """Point a request that holds nothing at the rows it would draw from today.

    Rejecting released its days, so the stored carry/current split may since have
    been spent by another request. Call before moving it back to approved, inside
    a transaction.
    """
    carry_lock = find_carry_balance(request_obj.user_id, request_obj.start_date)
    if carry_lock is not None:
        LeaveBalance.objects.select_for_update().filter(pk=carry_lock.pk).first()
    plan = plan_vacation_split(
        request_obj.user_id, request_obj.start_date, request_obj.end_date, request_obj.is_half_day
    )
    carry_days = min(plan['carry_days'], Decimal(request_obj.days_counted or 0))
    request_obj.carry_balance = plan['carry_balance'] if carry_days > ZERO else None
    request_obj.carry_days = carry_days
    request_obj.balance = LeaveBalance.objects.filter(
        user_id=request_obj.user_id, leave_type='vacation', is_carry_over=False,
        year=request_obj.start_date.year,
    ).first()
    request_obj.save(update_fields=['carry_balance', 'carry_days', 'balance'])


def reserve_vacation_days(request_obj):
    """Reserve a vacation request's days as pending: carry-over first, then the current year.

    Records both parts on the request so later moves stay exact. Shared by request
    creation and the holiday recount.
    """
    with transaction.atomic():
        # Lock the carry row before planning, so the availability the plan reads is
        # the committed value after any concurrent request has finished with it.
        carry_lock = find_carry_balance(request_obj.user_id, request_obj.start_date)
        if carry_lock is not None:
            LeaveBalance.objects.select_for_update().filter(pk=carry_lock.pk).first()
        plan = plan_vacation_split(
            request_obj.user_id, request_obj.start_date, request_obj.end_date, request_obj.is_half_day
        )
        carry_days = plan['carry_days']
        carry_row = None
        if carry_days > 0:
            carry_row = LeaveBalance.objects.select_for_update().get(pk=plan['carry_balance'].pk)
            carry_row.pending_days += carry_days
            carry_row.save(update_fields=['pending_days'])

        current = LeaveBalance.objects.filter(
            user_id=request_obj.user_id, leave_type='vacation', is_carry_over=False,
            year=request_obj.start_date.year,
        ).select_for_update().first()
        if current and plan['current_days'] > 0:
            current.pending_days += plan['current_days']
            current.save(update_fields=['pending_days'])

        request_obj.carry_balance = carry_row
        request_obj.carry_days = carry_days
        request_obj.balance = current
        request_obj.save(update_fields=['carry_balance', 'carry_days', 'balance'])


# (old status, new status) -> which counters move on each part of a request.
# 'reserve' = pending, 'use' = used. A missing pair moves nothing.
_TRANSITIONS = {
    ('pending', 'approved'): ('reserve', 'use'),
    ('rejected', 'approved'): (None, 'use'),
    ('pending', 'rejected'): ('reserve', None),
    ('pending', 'cancelled'): ('reserve', None),
    ('approved', 'rejected'): ('use', None),
    ('approved', 'cancelled'): ('use', None),
}


def _move_part(row: LeaveBalance, days: Decimal, old_status: str, new_status: str, settings_obj):
    removed, added = _TRANSITIONS.get((old_status, new_status), (None, None))
    if added == 'use' and removed is None and row.is_carry_over is False and is_closed_year(row.year, settings_obj):
        # Those days left the carry when the request was rejected; charging them
        # again here would count them twice.
        raise ValueError(f'Closed year {row.year}: a rejected request cannot be re-approved.')
    if removed == 'reserve':
        row.pending_days = max(ZERO, Decimal(row.pending_days) - days)
    elif removed == 'use':
        row.used_days = max(ZERO, Decimal(row.used_days) - days)
    if added == 'reserve':
        row.pending_days = Decimal(row.pending_days) + days
    elif added == 'use':
        row.used_days = Decimal(row.used_days) + days
    row.save(update_fields=['pending_days', 'used_days'])
    released = removed is not None and added is None
    if released and row.is_carry_over is False and is_closed_year(row.year, settings_obj):
        restore_closed_year_days(row.user_id, row.year, days, settings_obj)


def move_request_days(request_obj, old_status: str, new_status: str):
    """Move a request's counted days on every balance it touches.

    Both parts (carry-over and current year) move together, so approve, reject,
    cancel and edit always move the amount that was reserved at creation.
    Only vacation has a balance; no other type ever moves one.
    Rows are locked in pk order to avoid deadlocks between two requests.
    """
    if request_obj.request_type != 'vacation' or (old_status, new_status) not in _TRANSITIONS:
        return
    settings_obj = _settings()
    carry_days = Decimal(request_obj.carry_days or 0)
    counted = Decimal(request_obj.days_counted or 0)
    parts = []
    if request_obj.carry_balance_id and carry_days > ZERO:
        parts.append((request_obj.carry_balance_id, carry_days))
    if request_obj.balance_id and counted - carry_days > ZERO:
        parts.append((request_obj.balance_id, counted - carry_days))
    for balance_id, days in sorted(parts):
        row = LeaveBalance.objects.select_for_update().get(pk=balance_id)
        _move_part(row, days, old_status, new_status, settings_obj)
