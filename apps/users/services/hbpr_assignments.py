"""Transactional lifecycle for HBPR ↔ Line Manager assignments.

All writes funnel through this service so the one-open-assignment rule and
overlap rejection are enforced with row locks, not serializer-only checks.
"""

from __future__ import annotations

from datetime import date, timedelta

from dateutil.relativedelta import relativedelta
from django.apps import apps
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Exists, OuterRef, Q

from apps.permissions.services.role_service import has_role
from apps.users.models.hbpr import CADENCE_CHOICES, HbprAlbanianTlAssignment
from core.utils.timezone_local import business_today

User = get_user_model()

CADENCES = {code for code, _label in CADENCE_CHOICES}

# Ended assignments are audit history, but evidence-free history does not need
# to live forever: rows whose last day in effect is older than this window are
# deleted. Evidence-bearing rows are never touched — their FK is PROTECT.
ARCHIVE_RETENTION_MONTHS = 6


class AssignmentError(Exception):
    """Raised when an assignment write violates a domain rule."""


def _validate_participants(hbpr, albanian_tl):
    if not hbpr or not has_role(hbpr, "hbpr"):
        raise AssignmentError("hbpr must hold the hbpr role.")
    if not albanian_tl or not has_role(albanian_tl, "albanian_tl"):
        raise AssignmentError("albanian_tl must hold the albanian_tl role.")


def _validate_cadence(cadence):
    if cadence is not None and cadence not in CADENCES:
        raise AssignmentError(f"cadence must be one of {sorted(CADENCES)}.")


def _validate_dates(effective_from, effective_to=None):
    if not isinstance(effective_from, date):
        raise AssignmentError("effective_from must be a date.")
    if effective_to is not None:
        if not isinstance(effective_to, date):
            raise AssignmentError("effective_to must be a date.")
        if effective_to < effective_from:
            raise AssignmentError("effective_to cannot precede effective_from.")


def within_dates(day, first, last) -> bool:
    """Whether ``day`` falls within an assignment's dates; ``last`` is None while it is open."""
    return first <= day and (last is None or day <= last)


def within_dates_q(first, last, field='occurred_on') -> Q:
    """``within_dates`` as a query on ``field``."""
    query = Q(**{f'{field}__gte': first})
    return query if last is None else query & Q(**{f'{field}__lte': last})


def _squad_cadence():
    """The plugin module that owns the meeting schedule, or None when the plugin is removed."""
    if not apps.is_installed("plugins.tl_scorecard"):
        return None
    from plugins.tl_scorecard import squad_cadence

    return squad_cadence


@transaction.atomic
def create_assignment(
    *,
    hbpr,
    albanian_tl,
    effective_from,
    cadence=None,
    cadence_day_of_week=None,
    cadence_nth_week=None,
    assigned_by=None,
) -> HbprAlbanianTlAssignment:
    """Create an assignment; rejects when the Line Manager already has any range
    (open or historical) that the new one would overlap."""
    _validate_participants(hbpr, albanian_tl)
    _validate_cadence(cadence)
    _validate_dates(effective_from)
    squad = _squad_cadence()
    if squad:
        squad.check_schedule(cadence, cadence_day_of_week, cadence_nth_week)

    rows = list(
        HbprAlbanianTlAssignment.objects.select_for_update().filter(
            albanian_tl=albanian_tl
        )
    )
    for row in rows:
        row_end = row.effective_to
        if row_end is None or row_end >= effective_from:
            if row_end is None:
                raise AssignmentError(
                    "An open assignment already exists for this Line "
                    "Manager. End or reassign it first."
                )
            raise AssignmentError(
                "The new assignment overlaps an existing historical range."
            )

    assignment = HbprAlbanianTlAssignment.objects.create(
        hbpr=hbpr,
        albanian_tl=albanian_tl,
        effective_from=effective_from,
        assigned_by=assigned_by,
    )
    assignment.full_clean()
    # Only the first schedule: an existing squad plan wins.
    if squad and cadence and not squad.has_schedule(albanian_tl.pk):
        squad.set_schedule(
            albanian_tl.pk, cadence=cadence, day_of_week=cadence_day_of_week,
            nth_week=cadence_nth_week, effective_from=effective_from)
    return assignment


@transaction.atomic
def update_assignment(
    *,
    assignment: HbprAlbanianTlAssignment,
    effective_from: date | None = None,
    actor=None,
) -> HbprAlbanianTlAssignment:
    """Safely change the start date of an active assignment.

    The meeting schedule is the Line Manager's squad plan and is not changed here.
    """
    assignment = HbprAlbanianTlAssignment.objects.select_for_update().get(
        pk=assignment.pk
    )
    update_fields = ["updated_at"]

    old_start = assignment.effective_from
    squad = _squad_cadence()
    if effective_from is not None and effective_from != old_start:
        _validate_dates(effective_from, assignment.effective_to)

        # Check 1: does new effective_from overlap past closed assignments for this TL?
        historical = (
            HbprAlbanianTlAssignment.objects.select_for_update()
            .filter(albanian_tl=assignment.albanian_tl)
            .exclude(pk=assignment.pk)
        )
        for row in historical:
            row_end = row.effective_to
            if row_end is None or row_end >= effective_from:
                raise AssignmentError(
                    "The updated start date overlaps an existing assignment."
                )

        # Check 2: does new effective_from violate any already recorded meeting?
        if squad:
            earliest = squad.first_recorded_day(assignment)
            if earliest and effective_from > earliest:
                raise AssignmentError(
                    f"Cannot set start date after already recorded meeting on {earliest}."
                )
            squad.move_start(assignment.albanian_tl_id, old_start, effective_from)

        assignment.effective_from = effective_from
        update_fields.append("effective_from")

    assignment.full_clean()
    assignment.save(update_fields=list(set(update_fields)))
    return assignment


@transaction.atomic
def reassign_assignment(
    *,
    albanian_tl,
    new_hbpr,
    effective_from,
    cadence=None,
    cadence_day_of_week=None,
    cadence_nth_week=None,
    actor=None,
) -> HbprAlbanianTlAssignment:
    """Close the open assignment and create a replacement in one transaction."""
    _validate_participants(new_hbpr, albanian_tl)
    _validate_cadence(cadence)
    _validate_dates(effective_from)
    squad = _squad_cadence()
    if squad:
        squad.check_schedule(cadence, cadence_day_of_week, cadence_nth_week)

    open_row = (
        HbprAlbanianTlAssignment.objects.select_for_update()
        .filter(albanian_tl=albanian_tl, effective_to__isnull=True)
        .first()
    )
    if open_row is None:
        raise AssignmentError("No open assignment to reassign.")
    if open_row.effective_from >= effective_from:
        raise AssignmentError(
            "The replacement must start after the current assignment."
        )

    _close(open_row, effective_from - timedelta(days=1), actor)

    replacement = HbprAlbanianTlAssignment.objects.create(
        hbpr=new_hbpr,
        albanian_tl=albanian_tl,
        effective_from=effective_from,
        assigned_by=actor,
    )
    replacement.full_clean()
    # Only the first schedule: an existing squad plan wins.
    if squad and cadence and not squad.has_schedule(albanian_tl.pk):
        squad.set_schedule(
            albanian_tl.pk, cadence=cadence, day_of_week=cadence_day_of_week,
            nth_week=cadence_nth_week, effective_from=effective_from)
    return replacement


@transaction.atomic
def end_assignment(
    *, assignment: HbprAlbanianTlAssignment, effective_to: date, actor=None
) -> HbprAlbanianTlAssignment:
    """Close an assignment on a date, retaining the row as history."""
    _validate_dates(assignment.effective_from, effective_to)
    assignment = HbprAlbanianTlAssignment.objects.select_for_update().get(
        pk=assignment.pk
    )
    if assignment.effective_to is not None:
        raise AssignmentError("Assignment is already ended.")
    _close(assignment, effective_to, actor)
    return assignment


def _close(assignment, effective_to, actor) -> None:
    """End ``assignment`` and keep on it the schedule it ended with: the year-end pack reads that."""
    squad = _squad_cadence()
    if squad:
        # An entry stays with the pairing it was recorded for, so the end cannot pass it by.
        later = assignment.governance_evidence.filter(occurred_on__gt=effective_to).order_by(
            "occurred_on").values_list("occurred_on", flat=True).first()
        if later:
            raise AssignmentError(
                f"Cannot end the assignment on {effective_to}: an entry is recorded on {later}."
            )
    assignment.effective_to = effective_to
    assignment.ended_by = actor
    if squad:
        squad.copy_schedule(assignment)
    assignment.save(update_fields=[
        "effective_to", "ended_by", "cadence", "cadence_day_of_week", "cadence_nth_week", "updated_at"])


def purge_ended_assignments(*, on_date: date | None = None) -> int:
    """Delete ended assignments whose last day in effect is older than the
    retention window, returning the deleted count.

    Only rows without history are eligible: ``HbprGovernanceEvidence`` holds a
    PROTECT FK to the assignment, so evidence-bearing history must survive, and so
    does an assignment within whose dates a squad meeting was shared.
    There is no scheduler in this deployment — callers are the staff-only
    admin list (lazy sweep on read) and the ``purge_hbpr_archive`` command
    wired into ``docker/entrypoint.sh``.
    """
    cutoff = (on_date or today()) - relativedelta(months=ARCHIVE_RETENTION_MONTHS)
    qs = HbprAlbanianTlAssignment.objects.filter(
        effective_to__isnull=False, effective_to__lt=cutoff
    )
    if apps.is_installed("plugins.tl_scorecard"):
        from plugins.tl_scorecard.models import MEETING_HELD, Meeting

        qs = qs.filter(governance_evidence__isnull=True).exclude(Exists(Meeting.objects.filter(
            within_dates_q(OuterRef("effective_from"), OuterRef("effective_to")),
            MEETING_HELD, meeting_type="team_meeting", organizer=OuterRef("albanian_tl"),
        )))
    deleted, _ = qs.delete()
    return deleted


def unfinished_q(on_date: date | None = None) -> Q:
    """Assignments not yet over on ``on_date``: no end date, or an end date that
    has not passed. ``effective_to`` is the LAST day in effect, so an assignment
    ending in the future still counts (it may not have started yet)."""
    return Q(effective_to__isnull=True) | Q(effective_to__gte=on_date or today())


def in_effect_q(on_date: date | None = None) -> Q:
    """Assignments covering ``on_date``: started on or before it and not over."""
    on_date = on_date or today()
    return Q(effective_from__lte=on_date) & unfinished_q(on_date)


def active_assignment_for_tl(albanian_tl_id, *, on_date: date | None = None):
    """The assignment in effect for one Line Manager on ``on_date`` (default today), or None."""
    return (
        HbprAlbanianTlAssignment.objects.filter(
            in_effect_q(on_date), albanian_tl_id=albanian_tl_id
        )
        .select_related("hbpr", "albanian_tl")
        .order_by("-effective_from", "-id")
        .first()
    )


def active_hbpr_ids(*, on_date: date | None = None) -> dict:
    """``{albanian_tl_id: hbpr_id or None}`` for every assignment in effect, in one query: the one
    ``active_assignment_for_tl`` would pick, None when its HBPR's account is inactive."""
    hbprs = {}
    for tl_id, hbpr_id, active in (
        HbprAlbanianTlAssignment.objects.filter(in_effect_q(on_date))
        .order_by("-effective_from", "-id")
        .values_list("albanian_tl_id", "hbpr_id", "hbpr__is_active")
    ):
        hbprs.setdefault(tl_id, hbpr_id if active else None)
    return hbprs


def active_assignments_for_hbpr(hbpr, *, on_date: date | None = None):
    """Assignments in effect for one HBPR on ``on_date`` (default today), newest first."""
    return (
        HbprAlbanianTlAssignment.objects.filter(in_effect_q(on_date), hbpr=hbpr)
        .select_related("hbpr", "albanian_tl")
        .order_by("-effective_from", "-id")
    )


def today() -> date:
    return business_today()


def hbpr_revocation_refusal(user, data) -> dict | None:
    """Error payload when an update would revoke ``hbpr``/``albanian_tl`` while an
    open assignment depends on it, else ``None``.

    ``data`` is the admin update payload: a ``roles`` array wins over the legacy
    ``is_albanian_tl_role`` flag, exactly as ``update_user`` applies them. A role
    absent from the request is "not touched" and never checked.
    """
    from apps.permissions.services.role_service import find_blocked_hbpr_revocations

    if getattr(user, 'profile', None) is None:
        return None
    if 'roles' in data:
        requested = set(data['roles'] or [])
        new_state = {'hbpr': 'hbpr' in requested, 'albanian_tl': 'albanian_tl' in requested}
    elif 'is_albanian_tl_role' in data:
        new_state = {'albanian_tl': bool(data['is_albanian_tl_role'])}
    else:
        return None
    blocked = find_blocked_hbpr_revocations(user, new_state)
    if not blocked:
        return None
    summary = '; '.join(
        f"{b['role']}: {b['assignment_count']} open HBPR↔Line Manager assignment(s) depend on this role"
        for b in blocked
    )
    return {
        'error': (
            'Cannot revoke role while an open HBPR↔Line Manager assignment depends on it: '
            + summary
        ),
        # Canonical key: getBlockedRevocations reads `blocked_revocations`, so
        # the edit form opens the same dialog the bulk path does.
        'blocked_revocations': blocked,
    }
