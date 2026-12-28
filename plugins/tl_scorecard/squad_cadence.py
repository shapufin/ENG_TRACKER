"""The squad meeting is the meeting held with the HBPR (owner ruling 2026-12-27).

``MeetingPlan`` is its only schedule. Every screen, count and reminder reads the state
here, so none can disagree. Held = a shared squad meeting, or an old held cadence entry.
"""
from dataclasses import dataclass
from datetime import date

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError

from apps.users.services.hbpr_assignments import within_dates, within_dates_q
from core.utils.cadence import schedule_errors
from core.utils.timezone_local import business_today

from .meeting_plans import next_slots, set_plan, squad_history, squad_member_ids
from .models import HbprGovernanceEvidence, Meeting, MeetingPlan
from .one_on_one import cadence_label


@dataclass(frozen=True)
class SquadState:
    cadence: str | None = None
    cadence_day_of_week: int | None = None
    cadence_nth_week: int | None = None
    cadence_display: str = 'Not set'
    last_held_on: date | None = None
    next_due_on: date | None = None
    moved_from: date | None = None
    # cadence_not_set, paused, not_started, on_track, due or overdue
    status: str = 'cadence_not_set'

    @property
    def cadence_missing(self) -> bool:
        return self.cadence is None


def states(leader_ids, *, today=None) -> dict:
    """``{leader_id: SquadState}`` in a fixed number of queries."""
    leader_ids = set(leader_ids)
    today = today or business_today()
    plans = {p.leader_id: p for p in MeetingPlan.objects.filter(
        leader_id__in=leader_ids, meeting_type='team_meeting')}
    held, handled = squad_history(leader_ids)
    squads = squad_member_ids(leader_ids) if plans else {}
    slots = next_slots([p for p in plans.values() if squads[p.leader_id]], today=today, handled=handled)

    result = {}
    for leader_id in leader_ids:
        plan = plans.get(leader_id)
        if plan is None:
            result[leader_id] = SquadState(last_held_on=held.get(leader_id))
            continue
        slot = slots.get(plan.id)
        if slot is None:
            status = 'paused'
        elif slot.status != 'upcoming':
            status = slot.status
        else:
            # Only what was handled since the plan started counts.
            begun = leader_id in handled and handled[leader_id] >= plan.effective_from
            status = 'on_track' if begun else 'not_started'
        result[leader_id] = SquadState(
            cadence=plan.cadence, cadence_day_of_week=plan.cadence_day_of_week,
            cadence_nth_week=plan.cadence_nth_week, cadence_display=cadence_label(plan),
            last_held_on=held.get(leader_id), next_due_on=slot.due_on if slot else None,
            moved_from=slot.moved_from if slot else None, status=status,
        )
    return result


def held_by_assignment(assignments) -> dict:
    """``{assignment_id: date}``: the latest meeting held within each assignment's dates."""
    assignments = list(assignments)
    latest = {}

    def remember(assignment_id, day):
        latest[assignment_id] = max(latest.get(assignment_id, day), day)

    by_id = {a.id: a for a in assignments}
    for assignment_id, day in HbprGovernanceEvidence.objects.filter(
            assignment__in=assignments, kind='cadence_meeting', status='held',
    ).values_list('assignment_id', 'occurred_on'):
        assignment = by_id[assignment_id]
        if within_dates(day, assignment.effective_from, assignment.effective_to):
            remember(assignment_id, day)
    meetings = {}
    for organizer_id, day in Meeting.objects.filter(
            meeting_type='team_meeting', shared_at__isnull=False,
            organizer_id__in={a.albanian_tl_id for a in assignments},
    ).values_list('organizer_id', 'occurred_on'):
        meetings.setdefault(organizer_id, []).append(day)
    for assignment in assignments:
        for day in meetings.get(assignment.albanian_tl_id, []):
            if within_dates(day, assignment.effective_from, assignment.effective_to):
                remember(assignment.id, day)
    return latest


def check_schedule(cadence, day_of_week, nth_week) -> None:
    """A schedule typed with an assignment; no cadence means no weekday either."""
    if cadence is None:
        if day_of_week is not None or nth_week is not None:
            raise ValidationError({'cadence': 'Set a cadence before choosing a weekday or week.'})
        return
    errors = schedule_errors(cadence, day_of_week, nth_week)
    if errors:
        raise ValidationError(errors)


def _plan(leader_id):
    return MeetingPlan.objects.filter(leader_id=leader_id, meeting_type='team_meeting')


def has_schedule(leader_id) -> bool:
    return _plan(leader_id).exists()


def set_schedule(leader_id, *, cadence, day_of_week, nth_week, effective_from=None) -> MeetingPlan:
    """Create or change the squad plan from the HBPR side. Without ``effective_from`` a plan keeps the day it
    started on. It needs no direct report: the plan is paused until
    there is one.
    """
    check_schedule(cadence, day_of_week, nth_week)
    return set_plan(
        get_user_model().objects.get(pk=leader_id), meeting_type='team_meeting', cadence=cadence,
        day_of_week=day_of_week, nth_week=nth_week, effective_from=effective_from, require_reports=False)


def copy_schedule(assignment) -> None:
    """Put the squad plan's schedule on an assignment that is being ended, or none without a
    plan. Not saved."""
    plan = _plan(assignment.albanian_tl_id).first()
    assignment.cadence = plan.cadence if plan else None
    assignment.cadence_day_of_week = plan.cadence_day_of_week if plan else None
    assignment.cadence_nth_week = plan.cadence_nth_week if plan else None


def first_recorded_day(assignment) -> date | None:
    """The earliest old entry of ``assignment``, or shared squad meeting within its dates."""
    days = [
        assignment.governance_evidence.order_by('occurred_on').values_list('occurred_on', flat=True).first(),
        Meeting.objects.filter(
            within_dates_q(assignment.effective_from, assignment.effective_to),
            meeting_type='team_meeting', shared_at__isnull=False, organizer_id=assignment.albanian_tl_id,
        ).order_by('occurred_on').values_list('occurred_on', flat=True).first(),
    ]
    return min((day for day in days if day), default=None)


def move_start(leader_id, old_start, new_start) -> None:
    """A corrected pairing start moves the plan that started with it, while nothing was held."""
    if leader_id not in squad_history({leader_id})[0]:
        _plan(leader_id).filter(effective_from=old_start).update(effective_from=new_start)
