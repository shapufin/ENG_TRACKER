"""Guard manual corrections made outside the request lifecycle."""

from decimal import Decimal

from django.db.models import Q
from rest_framework.exceptions import ValidationError

from core.utils.row_lock import lock_person
from ..models import LeaveBalance, LeaveRequest


def locked_balance(original, new_user=None):
    for user_id in sorted({original.user_id, new_user.pk if new_user else original.user_id}):
        lock_person(user_id)
    current = LeaveBalance.objects.select_for_update().filter(pk=original.pk).first()
    if not current or current.user_id != original.user_id:
        raise ValidationError('Balance changed. Reload and try again.')
    return current


def balance_conflict(balance, changes=None):
    """None means delete. Call under the person and balance locks for writes."""
    requests = LeaveRequest.objects.filter(
        Q(balance=balance) | Q(carry_balance=balance),
        is_deleted=False, status__in=['pending', 'approved'],
    )
    if changes is None or any(
        key in changes and changes[key] != getattr(balance, key)
        for key in ('user', 'year', 'leave_type', 'is_carry_over')
    ):
        if requests.exists():
            return 'This balance is linked to pending or approved requests.'
        return None

    for key, status in (('pending_days', 'pending'), ('used_days', 'approved')):
        if key not in changes or changes[key] >= getattr(balance, key):
            continue
        reserved = sum(
            row.carry_days if row.carry_balance_id == balance.pk
            else Decimal(str(row.days_requested)) - row.carry_days
            for row in requests.filter(status=status)
        )
        if changes[key] < reserved:
            return f'{key} cannot be lower than the {reserved} days held by {status} requests.'
    return None
