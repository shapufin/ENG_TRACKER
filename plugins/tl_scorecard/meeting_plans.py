"""Recurring squad meetings and Manager meetings of a Line Manager.

Same rules as the 1-on-1 plans (``one_on_one.py``): a plan only computes the next due slot,
a held meeting is logged by the leader, and a skip needs a reason and is never a held meeting,
so it changes no KPI or target. The schedule maths is shared (``core.utils.cadence``).
"""
from datetime import timedelta

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Max, Q

from apps.leave_management.models import LeaveRequest
from apps.leave_management.models.core import global_holiday_dates
from apps.users.models import TeamMembership
from apps.users.services.leader_ownership import leader_user_ids
from apps.users.services.team_leaders import albanian_tl_user_ids, italian_tl_user_ids
from core.utils.cadence import next_due_slot, schedule_errors
from core.utils.timezone_local import business_today

from .models import Meeting, MeetingPlan, MeetingPlanSkip
from .one_on_one import LOOKAHEAD_DAYS, MAX_SKIP_ALL, Slot, _expand, cadence_label


def _key(row):
    return (row.leader_id, row.meeting_type, row.team_id or row.counterparty_id)


def _leader_teams(leader_ids) -> set:
    """``{(leader_id, team_id)}`` for the active teams the leaders belong to or lead."""
    pairs = set(
        TeamMembership.objects.filter(
            user_profile__user_id__in=leader_ids, is_deleted=False,
            team__is_active=True, team__is_deleted=False,
        ).values_list('user_profile__user_id', 'team_id')
    )
    from apps.users.models import Team

    return pairs | set(
        Team.objects.filter(team_leader_id__in=leader_ids, is_active=True, is_deleted=False)
        .values_list('team_leader_id', 'id')
    )


def usable(plans) -> list:
    """Plans that can still be held: an active team of the leader, or an active Manager."""
    plans = list(plans)
    teams = _leader_teams({p.leader_id for p in plans})
    managers = italian_tl_user_ids(among={p.counterparty_id for p in plans if p.counterparty_id})
    return [
        p for p in plans
        if ((p.leader_id, p.team_id) in teams if p.meeting_type == 'team_meeting'
            else p.counterparty_id in managers and p.counterparty.is_active)
    ]


def check_own_team(leader, team) -> None:
    """A squad meeting is held for an active team the leader belongs to or leads."""
    if team is None or (leader.id, team.id) not in _leader_teams({leader.id}):
        raise ValidationError({'team': 'Choose one of your own active teams.'})


def check_manager(leader, counterparty) -> None:
    """A Manager meeting is held with an active Manager other than the leader."""
    if (
        counterparty is None or counterparty.id == leader.id or not counterparty.is_active
        or counterparty.id not in italian_tl_user_ids(among={counterparty.id})
    ):
        raise ValidationError({'counterparty': 'Choose an active Manager.'})


def set_plan(leader, *, meeting_type, team=None, counterparty=None, cadence, day_of_week, nth_week, effective_from=None):
    """Create or replace a Line Manager's plan for one squad or one Manager."""
    if leader.id not in albanian_tl_user_ids(among={leader.id}, include_linked=True):
        raise ValidationError({'non_field_errors': 'Only a Line Manager can plan these meetings.'})
    if meeting_type == 'team_meeting':
        check_own_team(leader, team)
        target = {'team': team}
    elif meeting_type == 'tl_sync':
        check_manager(leader, counterparty)
        target = {'counterparty': counterparty}
    else:
        raise ValidationError({'meeting_type': 'Choose a squad meeting or a Manager meeting.'})
    errors = schedule_errors(cadence, day_of_week, nth_week)
    if errors:
        raise ValidationError(errors)
    plan, _ = MeetingPlan.objects.update_or_create(
        leader=leader, meeting_type=meeting_type, **target,
        defaults={
            'cadence': cadence, 'cadence_day_of_week': day_of_week, 'cadence_nth_week': nth_week,
            'effective_from': effective_from or business_today(),
        },
    )
    return plan


def next_slots(plans, *, today=None) -> dict:
    """``{plan.id: Slot}`` in a fixed number of queries.

    The slot after the latest held meeting or skip, moved past public holidays and the
    leader's own approved whole-day leave.
    """
    plans = list(plans)
    if not plans:
        return {}
    today = today or business_today()
    leader_ids = {p.leader_id for p in plans}
    last = {}

    def remember(rows):
        for leader_id, kind, team_id, counterparty_id, latest in rows:
            key = (leader_id, kind, team_id if kind == 'team_meeting' else counterparty_id)
            last[key] = max(last.get(key, latest), latest)

    held = Q(meeting_type='team_meeting', team_id__in={p.team_id for p in plans if p.team_id}) | Q(
        meeting_type='tl_sync', counterparty_id__in={p.counterparty_id for p in plans if p.counterparty_id})
    # Grouped by both targets: a Manager meeting may also carry a team.
    remember(Meeting.objects.filter(held, organizer_id__in=leader_ids).order_by().values_list(
        'organizer_id', 'meeting_type', 'team_id', 'counterparty_id').annotate(latest=Max('occurred_on')))
    remember(MeetingPlanSkip.objects.filter(leader_id__in=leader_ids).order_by().values_list(
        'leader_id', 'meeting_type', 'team_id', 'counterparty_id').annotate(latest=Max('slot_date')))

    def slot_after(plan, blocked, **kwargs):
        return next_due_slot(
            plan.cadence, plan.cadence_day_of_week, plan.cadence_nth_week, plan.effective_from,
            last.get(_key(plan)), blocked=blocked, **kwargs,
        )

    firsts = {plan.id: slot_after(plan, set())[0] for plan in plans}
    window_start = min(firsts.values())
    window_end = max(firsts.values()) + timedelta(days=LOOKAHEAD_DAYS)
    holidays = global_holiday_dates(window_start, window_end)
    leave = {}
    for leader_id, first, final in LeaveRequest.objects.filter(
        user_id__in=leader_ids, status='approved', is_half_day=False,
        start_date__lte=window_end, end_date__gte=window_start,
    ).values_list('user_id', 'start_date', 'end_date'):
        leave.setdefault(leader_id, []).append((first, final))

    slots = {}
    for plan in plans:
        away = _expand(leave.get(plan.leader_id, []), window_start, window_end)
        due, moved_from = slot_after(plan, holidays | away, max_days=LOOKAHEAD_DAYS)
        slots[plan.id] = Slot(
            due_on=due,
            status='overdue' if due < today else 'due' if due == today else 'upcoming',
            moved_from=moved_from,
            moved_reason=None if moved_from is None else 'holiday' if moved_from in holidays else 'leave',
        )
    return slots


@transaction.atomic
def skip_slot(plan, *, reason, today=None) -> MeetingPlanSkip:
    """Record that the slot now due or overdue will not be held, and why."""
    reason = (reason or '').strip()
    if not reason:
        raise ValidationError({'reason': 'A reason is required to skip a meeting.'})
    today = today or business_today()
    # The row lock makes a double click skip one slot, not two.
    plan = MeetingPlan.objects.select_for_update().get(pk=plan.pk)
    if not usable([plan]):
        raise ValidationError({'slot': 'This plan is paused: its team is archived or its Manager is no longer active.'})
    slot = next_slots([plan], today=today)[plan.id]
    if slot.due_on > today:
        raise ValidationError({'slot': 'The next meeting is not due yet, so it cannot be skipped.'})
    return MeetingPlanSkip.objects.create(
        leader_id=plan.leader_id, meeting_type=plan.meeting_type, team_id=plan.team_id,
        counterparty_id=plan.counterparty_id, slot_date=slot.due_on, reason=reason,
    )


@transaction.atomic
def skip_all_due(plan, *, reason, today=None) -> list:
    """Skip every slot that is due or overdue with one reason, one record per slot, or none."""
    today = today or business_today()
    skips = [skip_slot(plan, reason=reason, today=today)]
    while len(skips) < MAX_SKIP_ALL and next_slots([plan], today=today)[plan.id].due_on <= today:
        skips.append(skip_slot(plan, reason=reason, today=today))
    return skips


def _name(user):
    return user.get_full_name() or user.username


def plan_payloads(leader, *, today=None) -> list:
    """The leader's plans with their next slot; a plan whose target is gone has none."""
    plans = list(MeetingPlan.objects.filter(leader=leader).select_related('team', 'counterparty'))
    active = {p.id for p in usable(plans)}
    slots = next_slots([p for p in plans if p.id in active], today=today)
    rows = []
    for plan in plans:
        slot = slots.get(plan.id)
        rows.append({
            'id': plan.id,
            'meeting_type': plan.meeting_type,
            'team': plan.team_id,
            'counterparty': plan.counterparty_id,
            'with_name': plan.team.name if plan.team_id else _name(plan.counterparty),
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
    """Tell each leader how many planned meetings are due (once a week). Returns leaders told."""
    try:
        from . import notification_types as types
    except ImportError:  # pragma: no cover - notifications plugin not installed
        return 0

    today = today or business_today()
    plans = MeetingPlan.objects.filter(
        leader__is_active=True, leader_id__in=leader_user_ids(),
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
