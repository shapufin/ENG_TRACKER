"""Recurring squad meetings and Manager meetings of a Line Manager.

Same rules as the 1-on-1 plans (``one_on_one.py``): a plan only computes the next due slot,
a held meeting is logged by the leader, and a skip needs a reason and is never a held meeting,
so it changes no KPI or target. The schedule maths is shared (``core.utils.cadence``).
"""
from datetime import timedelta

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Max

from apps.leave_management.models import LeaveRequest
from apps.leave_management.models.core import global_holiday_dates
from apps.users.services.hbpr_assignments import active_assignment_for_tl, unfinished_q
from apps.users.services.leader_ownership import leader_user_ids
from apps.users.services.pm_scope import pm_user_ids
from apps.users.services.team_leaders import albanian_tl_user_ids, italian_tl_user_ids, managed_member_ids_bulk
from core.utils.cadence import next_due_slot, schedule_errors
from core.utils.timezone_local import business_today

from .models import MEETING_COUNTS, MEETING_HELD, HbprGovernanceEvidence, Meeting, MeetingPlan, MeetingPlanSkip
from .names import display_name
from .one_on_one import LOOKAHEAD_DAYS, MAX_SKIP_ALL, Slot, StaleSlot, _expand, cadence_label, past_closed_years


def _key(row):
    # A leader has one squad plan, whatever team an old meeting or skip names.
    return (row.leader_id, row.meeting_type, None if row.meeting_type == 'team_meeting' else row.counterparty_id)


def usable(plans) -> list:
    """Plans that can still be held: those of a Line Manager, with direct reports or an active Manager."""
    plans = list(plans)
    leaders = {p.leader_id for p in plans}
    line_managers = albanian_tl_user_ids(among=leaders, include_linked=True)
    plans_of_lms = [p for p in plans if p.leader_id in line_managers]
    squads = squad_member_ids({p.leader_id for p in plans})
    managers = italian_tl_user_ids(among={p.counterparty_id for p in plans if p.counterparty_id})
    return [
        p for p in plans_of_lms
        if (squads[p.leader_id] if p.meeting_type == 'team_meeting'
            else p.counterparty_id in managers and p.counterparty.is_active)
    ]


def squad_member_ids(leader_ids) -> dict:
    """``{leader_id: ids}``: who a leader's squad meeting is held with today, in a fixed number of
    queries. Their active direct reports, never the leader or a Project Manager. Teams play no part."""
    led = managed_member_ids_bulk(set(leader_ids), active_only=True)
    pms = pm_user_ids(among=set().union(*led.values()))
    return {leader_id: ids - pms - {leader_id} for leader_id, ids in led.items()}


def check_manager(leader, counterparty) -> None:
    """A Manager meeting is held with an active Manager other than the leader."""
    if (
        counterparty is None or counterparty.id == leader.id or not counterparty.is_active
        or counterparty.id not in italian_tl_user_ids(among={counterparty.id})
    ):
        raise ValidationError({'counterparty': 'Choose an active Manager.'})


def keep_closing_schedule(leader) -> None:
    """An assignment with an end date still to come follows the squad plan until then: the
    year-end pack reads the stored copy afterwards. Without a plan, no unfinished assignment
    keeps a schedule, so ``sync_squad_schedules`` cannot bring a removed one back."""
    plan = MeetingPlan.objects.filter(leader=leader, meeting_type='team_meeting').first()
    assignments = leader.hbpr_assignments.filter(unfinished_q())
    if plan:
        assignments = assignments.filter(effective_to__isnull=False)
    assignments.update(**{
        field: getattr(plan, field, None)
        for field in ('cadence', 'cadence_day_of_week', 'cadence_nth_week')
    })


@transaction.atomic
def set_plan(leader, *, meeting_type, team=None, counterparty=None, cadence, day_of_week, nth_week, effective_from=None,
             require_reports=True):
    """Create or replace a Line Manager's plan for their squad or for one Manager."""
    if leader.id not in albanian_tl_user_ids(among={leader.id}, include_linked=True):
        raise ValidationError({'non_field_errors': 'Only a Line Manager can plan these meetings.'})
    if meeting_type == 'team_meeting':
        if team is not None:
            raise ValidationError({'team': 'A squad meeting is with all your direct reports, not with one team.'})
        if require_reports and not squad_member_ids({leader.id})[leader.id]:
            raise ValidationError({'meeting_type': 'You have no direct report to hold a squad meeting with.'})
        target = {}
    elif meeting_type == 'tl_sync':
        check_manager(leader, counterparty)
        target = {'counterparty': counterparty}
    else:
        raise ValidationError({'meeting_type': 'Choose a squad meeting or a Manager meeting.'})
    errors = schedule_errors(cadence, day_of_week, nth_week)
    if errors:
        raise ValidationError(errors)
    schedule = {'cadence': cadence, 'cadence_day_of_week': day_of_week, 'cadence_nth_week': nth_week}
    start = effective_from or business_today()
    changes = {**schedule, 'effective_from': start}
    created = changes
    if meeting_type == 'team_meeting' and effective_from is None:
        # A squad plan keeps the day it started on; a new one starts with the HBPR pairing,
        # so a meeting never held is due and then overdue (owner ruling 2026-12-26).
        assignment = active_assignment_for_tl(leader.id)
        changes = schedule
        created = {**schedule, 'effective_from': assignment.effective_from if assignment else start}
    plan, _ = MeetingPlan.objects.update_or_create(
        leader=leader, meeting_type=meeting_type, **target, defaults=changes, create_defaults=created,
    )
    if meeting_type == 'team_meeting':
        keep_closing_schedule(leader)
    return plan


def squad_history(leader_ids) -> tuple:
    """``({leader_id: last held}, {leader_id: last handled slot})`` of the squad meeting.

    Held is a shared squad meeting or an old held cadence entry. A cancelled old entry or a
    skip handles a slot without being held. A meeting that is only started counts as neither.
    """
    held, handled = {}, {}

    def remember(target, rows):
        for leader_id, latest in rows:
            target[leader_id] = max(target.get(leader_id, latest), latest)

    remember(held, Meeting.objects.filter(
        MEETING_HELD, meeting_type='team_meeting', organizer_id__in=leader_ids,
    ).order_by().values_list('organizer_id').annotate(latest=Max('occurred_on')))
    old = HbprGovernanceEvidence.objects.filter(
        kind='cadence_meeting', assignment__albanian_tl_id__in=leader_ids,
    ).order_by().values_list('assignment__albanian_tl_id')
    remember(held, old.filter(status='held').annotate(latest=Max('occurred_on')))
    remember(handled, old.filter(status='cancelled').annotate(latest=Max('occurred_on')))
    remember(handled, MeetingPlanSkip.objects.filter(
        meeting_type='team_meeting', leader_id__in=leader_ids,
    ).order_by().values_list('leader_id').annotate(latest=Max('slot_date')))
    remember(handled, held.items())
    return held, handled


def _anchors(plans, handled=None) -> dict:
    """``{_key(plan): day}``: the latest slot each plan has handled. A squad plan counts nothing
    before it starts. ``handled`` is the second half of ``squad_history``, if already read."""
    leader_ids = {p.leader_id for p in plans}
    last = {(leader_id, 'team_meeting', None): day for leader_id, day in (
        squad_history(leader_ids)[1] if handled is None else handled).items()}

    def remember(rows):
        for leader_id, counterparty_id, latest in rows:
            key = (leader_id, 'tl_sync', counterparty_id)
            last[key] = max(last.get(key, latest), latest)

    counterparts = {p.counterparty_id for p in plans if p.counterparty_id}
    remember(Meeting.objects.filter(
        MEETING_COUNTS, meeting_type='tl_sync', counterparty_id__in=counterparts, organizer_id__in=leader_ids,
    ).order_by().values_list('organizer_id', 'counterparty_id').annotate(latest=Max('occurred_on')))
    remember(MeetingPlanSkip.objects.filter(meeting_type='tl_sync', leader_id__in=leader_ids).order_by().values_list(
        'leader_id', 'counterparty_id').annotate(latest=Max('slot_date')))

    for plan in plans:
        if plan.meeting_type == 'team_meeting' and last.get(_key(plan), plan.effective_from) < plan.effective_from:
            del last[_key(plan)]
    for plan in plans:
        last[_key(plan)] = past_closed_years(plan, last.get(_key(plan)))
    return last


def _slot_after(plan, last, blocked, **kwargs):
    return next_due_slot(
        plan.cadence, plan.cadence_day_of_week, plan.cadence_nth_week, plan.effective_from,
        last, blocked=blocked, **kwargs,
    )


def _calendar(leader_ids, start, end) -> tuple:
    """``(holidays, {leader_id: days away})`` between two days, in two queries."""
    holidays = global_holiday_dates(start, end)
    leave = {}
    for leader_id, first, final in LeaveRequest.objects.filter(
        user_id__in=leader_ids, status='approved', is_half_day=False,
        start_date__lte=end, end_date__gte=start,
    ).values_list('user_id', 'start_date', 'end_date'):
        leave.setdefault(leader_id, []).append((first, final))
    return holidays, {leader_id: _expand(leave.get(leader_id, []), start, end) for leader_id in leader_ids}


def next_slots(plans, *, today=None, handled=None) -> dict:
    """``{plan.id: Slot}`` in a fixed number of queries.

    The slot after the latest held meeting or skip, moved past public holidays and the
    leader's own approved whole-day leave. For the squad see ``squad_history``.
    """
    plans = list(plans)
    if not plans:
        return {}
    today = today or business_today()
    last = _anchors(plans, handled)
    firsts = [_slot_after(plan, last.get(_key(plan)), set())[0] for plan in plans]
    holidays, away = _calendar(
        {p.leader_id for p in plans}, min(firsts), max(firsts) + timedelta(days=LOOKAHEAD_DAYS))

    slots = {}
    for plan in plans:
        due, moved_from = _slot_after(
            plan, last.get(_key(plan)), holidays | away[plan.leader_id], max_days=LOOKAHEAD_DAYS)
        slots[plan.id] = Slot(
            due_on=due,
            status='overdue' if due < today else 'due' if due == today else 'upcoming',
            moved_from=moved_from,
            moved_reason=None if moved_from is None else 'holiday' if moved_from in holidays else 'leave',
        )
    return slots


@transaction.atomic
def _skip(plan, *, reason, today, expected, limit) -> list:
    """Skip up to ``limit`` due slots, oldest first, with one lock and one calendar load."""
    reason = (reason or '').strip()
    if not reason:
        raise ValidationError({'reason': 'A reason is required to skip a meeting.'})
    today = today or business_today()
    # The row lock queues two requests, so the second sees what the first skipped.
    plan = MeetingPlan.objects.select_for_update().get(pk=plan.pk)
    if not usable([plan]):
        raise ValidationError({'slot': 'This plan is paused: you have no direct report, or its Manager is no longer active.'})
    last = _anchors([plan]).get(_key(plan))
    first = _slot_after(plan, last, set())[0]
    holidays, away = _calendar({plan.leader_id}, first, max(first, today) + timedelta(days=LOOKAHEAD_DAYS))
    blocked = holidays | away[plan.leader_id]

    skips = []
    while len(skips) < limit:
        due = _slot_after(plan, last, blocked, max_days=LOOKAHEAD_DAYS)[0]
        if not skips and expected and due != expected:
            raise StaleSlot('This meeting is no longer the one due. Check the date and try again.')
        if due > today:
            break
        skips.append(MeetingPlanSkip.objects.create(
            leader_id=plan.leader_id, meeting_type=plan.meeting_type,
            counterparty_id=plan.counterparty_id, slot_date=due, reason=reason,
        ))
        last = due
    if not skips:
        raise ValidationError({'slot': 'The next meeting is not due yet, so it cannot be skipped.'})
    return skips


def skip_slot(plan, *, reason, today=None, expected=None) -> MeetingPlanSkip:
    """Record that the slot now due or overdue will not be held, and why.
    ``expected`` is the date the caller saw: another slot raises ``StaleSlot``."""
    return _skip(plan, reason=reason, today=today, expected=expected, limit=1)[0]


def skip_all_due(plan, *, reason, today=None, expected=None) -> list:
    """Skip every slot that is due or overdue with one reason, one record per slot, or none."""
    return _skip(plan, reason=reason, today=today, expected=expected, limit=MAX_SKIP_ALL)


def plan_payloads(leader, *, today=None) -> list:
    """The leader's plans with their next slot; a plan whose target is gone has none."""
    plans = list(MeetingPlan.objects.filter(leader=leader).select_related('counterparty'))
    active = {p.id for p in usable(plans)}
    slots = next_slots([p for p in plans if p.id in active], today=today)
    rows = []
    for plan in plans:
        slot = slots.get(plan.id)
        rows.append({
            'id': plan.id,
            'meeting_type': plan.meeting_type,
            'team': plan.team_id,  # always null: a squad plan has no team
            'counterparty': plan.counterparty_id,
            'with_name': (display_name(plan.counterparty) if plan.meeting_type == 'tl_sync'
                          else 'All direct reports'),
            'cadence': plan.cadence,
            'cadence_day_of_week': plan.cadence_day_of_week,
            'cadence_nth_week': plan.cadence_nth_week,
            'cadence_display': cadence_label(plan),
            'next_due_on': slot.due_on if slot else None,
            'status': slot.status if slot else 'inactive',
            'moved_from': slot.moved_from if slot else None,
            'moved_reason': slot.moved_reason if slot else None,
        })
    return rows


def process_meeting_plan_reminders(today=None) -> int:
    """Tell each leader how many Manager meetings are due (once a week). Returns leaders told.

    The squad meeting has its own due and overdue alerts (``reminders.py``)."""
    try:
        from . import notification_types as types
    except ImportError:  # pragma: no cover - notifications plugin not installed
        return 0

    today = today or business_today()
    plans = MeetingPlan.objects.filter(
        meeting_type='tl_sync', leader__is_active=True, leader_id__in=leader_user_ids(),
    ).select_related('counterparty')
    due = {}
    plans = usable(plans)
    leader_of = {p.id: p.leader_id for p in plans}
    for plan_id, slot in next_slots(plans, today=today).items():
        if slot.status in ('due', 'overdue'):
            due[leader_of[plan_id]] = due.get(leader_of[plan_id], 0) + 1
    for leader_id, count in due.items():
        types.PlannedMeetingDue().dispatch({'leader_id': leader_id, 'count': count, 'today': today})
    return len(due)


def process_meeting_plan_reminders_tick() -> None:
    """Scheduler entry (hourly), next to the 1-on-1 reminders."""
    process_meeting_plan_reminders()
