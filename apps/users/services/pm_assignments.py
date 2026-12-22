"""Writes of Project Manager ↔ Line Manager pairings (spec 2026-11-23 §3.4).

Every write funnels through here, inside a transaction with the Line Manager's
rows locked, and is audited (``pm_assignment_changed``). Pairings are dated:
``effective_to`` is the LAST day in effect, so openness is read only through
``in_effect_q`` / ``unfinished_q``, never ``effective_to__isnull``.
"""

from __future__ import annotations

from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q

from apps.permissions.services.role_service import users_with_role_q
from apps.users.models import PmLineManagerAssignment
from core.utils.timezone_local import business_today

User = get_user_model()

AUDIT_OPERATION = 'pm_assignment_changed'
AUDIT_MODEL = 'pm_line_manager_assignment'


def unfinished_q(on_date: date | None = None) -> Q:
    """Pairings not over on ``on_date``: open, or ending on or after it."""
    return Q(effective_to__isnull=True) | Q(effective_to__gte=on_date or business_today())


def in_effect_q(on_date: date | None = None) -> Q:
    """Pairings covering ``on_date``: started on or before it and not over."""
    on_date = on_date or business_today()
    return Q(effective_from__lte=on_date) & unfinished_q(on_date)


def _holds_active_role(user_id: int, role_code: str) -> bool:
    # A query, not the profile's role_codes cache: callers may hold a stale user.
    return User.objects.filter(users_with_role_q(role_code), pk=user_id, is_active=True).exists()


def pm_assignment_error(project_manager_id: int, line_manager_id: int) -> str | None:
    """Why this pairing cannot start, or None. Reads only, writes nothing."""
    if project_manager_id == line_manager_id:
        return 'A Line Manager cannot be their own Project Manager.'
    if not _holds_active_role(project_manager_id, 'project_manager'):
        return 'The chosen person is not an active user with the Project Manager role.'
    if not _holds_active_role(line_manager_id, 'albanian_tl'):
        return 'The paired person is not an active user with the Line Manager role.'
    reverse = PmLineManagerAssignment.objects.filter(
        unfinished_q(), project_manager_id=line_manager_id, line_manager_id=project_manager_id
    )
    if reverse.exists():
        return 'Two people cannot be each other\'s Project Manager.'
    return None


def pm_date_error(day: date) -> str | None:
    """Why a pairing may not start or end on ``day``, or None (owner ruling M2).

    A pairing decides who may approve a Line Manager's leave on each day, so its
    dates never move into a month past its cutoff or into a closed year: that
    would rewrite who covered days that are already settled.
    """
    from apps.users.services.approval_periods import is_work_date_open, is_year_closed

    if is_year_closed(day.year):
        return f'{day.year} is closed: a pairing date cannot fall in a closed year.'
    if not is_work_date_open(day):
        return f'{day:%B %Y} is closed: a pairing date cannot fall in a closed month.'
    return None


def _refuse_closed(day: date) -> None:
    problem = pm_date_error(day)
    if problem:
        raise ValidationError(problem)


def _audit(row, action: str, old: dict | None, new: dict, actor, request) -> None:
    from core.services.lifecycle import record_lifecycle_event

    record_lifecycle_event(
        request, row, AUDIT_MODEL, action, AUDIT_OPERATION, old=old, new=new,
        extra={'line_manager_id': row.line_manager_id, 'project_manager_id': row.project_manager_id},
        actor=actor,
    )


def _end(row, effective_to: date, actor, request) -> None:
    row.effective_to = effective_to
    row.ended_by = actor
    row.save(update_fields=['effective_to', 'ended_by', 'updated_at'])
    _audit(row, 'UPDATE', {'effective_to': None}, {'effective_to': effective_to.isoformat()}, actor, request)


@transaction.atomic
def assign_pm(*, line_manager, project_manager, effective_from: date, actor, request=None):
    """Pair ``line_manager`` with ``project_manager`` from ``effective_from``.

    An open pairing with another PM ends the day before; the new pairing must
    start after it began. A pairing never overlaps an ended range.
    """
    if not isinstance(effective_from, date):
        raise ValidationError('effective_from must be a date.')
    from core.utils.row_lock import lock_person

    for user_id in sorted({line_manager.pk, project_manager.pk}):
        lock_person(user_id)
    problem = pm_assignment_error(project_manager.pk, line_manager.pk)
    if problem:
        raise ValidationError(problem)
    _refuse_closed(effective_from)

    rows = list(
        PmLineManagerAssignment.objects.select_for_update().filter(line_manager=line_manager)
    )
    open_row = next((row for row in rows if row.effective_to is None), None)
    for row in rows:
        if row is not open_row and row.effective_to >= effective_from:
            raise ValidationError('The new pairing overlaps an earlier pairing of this Line Manager.')
    if open_row is not None:
        if open_row.project_manager_id == project_manager.pk:
            raise ValidationError('This Line Manager is already paired with that Project Manager.')
        if open_row.effective_from >= effective_from:
            raise ValidationError('The new pairing must start after the current one started.')
        _refuse_closed(effective_from - timedelta(days=1))
        _end(open_row, effective_from - timedelta(days=1), actor, request)

    row = PmLineManagerAssignment.objects.create(
        project_manager=project_manager,
        line_manager=line_manager,
        effective_from=effective_from,
        assigned_by=actor,
        replaces=open_row,
        replacement_history_known=True,
    )
    _audit(
        row, 'CREATE', None,
        {'project_manager_id': project_manager.pk, 'effective_from': effective_from.isoformat()},
        actor, request,
    )
    return row


@transaction.atomic
def end_pm_assignment(assignment, *, effective_to: date, actor, request=None):
    """Close a pairing on ``effective_to`` (its last day); the row stays as history."""
    from core.utils.row_lock import lock_person

    lock_person(assignment.line_manager_id)
    row = PmLineManagerAssignment.objects.select_for_update().get(pk=assignment.pk)
    if row.effective_to is not None:
        raise ValidationError('This pairing has already ended.')
    if not isinstance(effective_to, date) or effective_to < row.effective_from:
        raise ValidationError('A pairing cannot end before it starts.')
    _refuse_closed(effective_to)
    _end(row, effective_to, actor, request)
    return row


@transaction.atomic
def cancel_pm_assignment(assignment, *, actor, request=None) -> None:
    """Remove a pairing entered by mistake, only before its first day.

    Owner ruling M1 (2026-11-24): a PM may decide leave from a pairing's first
    day, so only a pairing that starts after today can go (audited); one that
    started today or earlier is history and can only be ended.
    If ``assign_pm`` ended an earlier pairing the day before this one started,
    that pairing is reopened, so a cancelled replacement leaves the Line Manager
    exactly as before (whole-change review I1).
    """
    from core.utils.row_lock import lock_person

    lock_person(assignment.line_manager_id)
    row = PmLineManagerAssignment.objects.select_for_update().get(pk=assignment.pk)
    if row.effective_from <= business_today():
        raise ValidationError('This pairing has already started; end it instead.')
    if row.replacement_assignments.exists():
        raise ValidationError('Cancel the later replacement before cancelling this pairing.')
    if not row.replacement_history_known and PmLineManagerAssignment.objects.filter(
        line_manager_id=row.line_manager_id, effective_to=row.effective_from - timedelta(days=1),
    ).exclude(pk=row.pk).exists():
        raise ValidationError('This older pairing has ambiguous replacement history; review it before cancelling.')
    superseded = None
    reopen_skip_reason = None
    if row.replaces_id is not None:
        superseded = PmLineManagerAssignment.objects.select_for_update().get(pk=row.replaces_id)
        if (superseded.line_manager_id != row.line_manager_id
                or superseded.effective_to != row.effective_from - timedelta(days=1)):
            raise ValidationError('The replaced pairing has changed and cannot be restored automatically.')
        if PmLineManagerAssignment.objects.filter(
            line_manager_id=row.line_manager_id, effective_from__gt=superseded.effective_to,
        ).exclude(pk=row.pk).exists():
            reopen_skip_reason = 'A later pairing prevents restoring the replaced pairing.'
            superseded = None
        else:
            _refuse_closed(superseded.effective_to)
            problem = pm_assignment_error(superseded.project_manager_id, superseded.line_manager_id)
            if problem:
                reopen_skip_reason = problem
                superseded = None
    new_values = {'cancelled': True}
    if reopen_skip_reason:
        new_values.update({'reopened': False, 'reason': reopen_skip_reason})
    _audit(
        row, 'DELETE',
        {'project_manager_id': row.project_manager_id, 'effective_from': row.effective_from.isoformat()},
        new_values, actor, request,
    )
    row.delete()
    if superseded is not None:
        old_end = superseded.effective_to.isoformat()
        superseded.effective_to = None
        superseded.ended_by = None
        superseded.save(update_fields=['effective_to', 'ended_by', 'updated_at'])
        _audit(superseded, 'UPDATE', {'effective_to': old_end}, {'effective_to': None, 'reopened': True}, actor, request)


def pm_revocation_refusal(user, data) -> dict | None:
    """Error payload when an admin update would revoke ``project_manager`` or
    ``albanian_tl`` while an open PM pairing depends on it, else None.

    A ``roles`` array wins over the legacy ``is_albanian_tl_role`` flag, as in
    ``update_user``; a role absent from the request is not touched.
    """
    from apps.permissions.services.role_service import find_blocked_pm_revocations

    if 'roles' in data:
        requested = set(data['roles'] or [])
        new_state = {
            'project_manager': 'project_manager' in requested,
            'albanian_tl': 'albanian_tl' in requested,
        }
    elif 'is_albanian_tl_role' in data:
        new_state = {'albanian_tl': bool(data['is_albanian_tl_role'])}
    else:
        return None
    blocked = find_blocked_pm_revocations(user, new_state)
    if not blocked:
        return None
    summary = '; '.join(
        f"{b['role']}: {b['assignment_count']} open Project Manager pairing(s) depend on this role"
        for b in blocked
    )
    return {
        'error': 'Cannot revoke role while an open Project Manager pairing depends on it: ' + summary,
        'blocked_revocations': blocked,
    }
