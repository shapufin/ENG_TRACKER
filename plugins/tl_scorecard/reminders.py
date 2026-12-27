"""Reminders for the squad meeting: the due day, and once it is overdue.

Due goes to the Line Manager; overdue to the Line Manager and today's HBPR. Run by the
hourly scheduler job ``process_cadence_reminders_tick`` and idempotent: each notification
carries a key per leader, due date and stage, so a re-run (or the next hour) never repeats
one. Reads only; the notifications plugin is optional.
"""
from apps.users.services.hbpr_assignments import active_assignment_for_tl
from core.utils.timezone_local import business_today

from . import squad_cadence
from .meeting_plans import usable
from .models import MeetingPlan


def process_cadence_reminders(today=None) -> int:
    """Notify for every squad plan whose next slot is due today or overdue.

    Returns how many leaders produced a reminder."""
    try:
        from . import notification_types as types
    except ImportError:  # pragma: no cover - notifications plugin not installed
        return 0

    today = today or business_today()
    plans = MeetingPlan.objects.filter(meeting_type='team_meeting', leader__is_active=True)
    leader_ids = {p.leader_id for p in usable(plans)}

    notified = 0
    for leader_id, state in squad_cadence.states(leader_ids, today=today).items():
        cls = {'due': types.HbprCadenceDue, 'overdue': types.HbprCadenceOverdue}.get(state.status)
        if cls is None:
            continue
        pairing = active_assignment_for_tl(leader_id, on_date=today)
        hbpr_id = pairing.hbpr_id if pairing and pairing.hbpr.is_active else None
        cls().dispatch({'leader_id': leader_id, 'hbpr_id': hbpr_id, 'due_on': state.next_due_on})
        notified += 1
    return notified


def process_cadence_reminders_tick() -> None:
    """Scheduler entry (hourly)."""
    process_cadence_reminders()
