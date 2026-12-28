"""A leader-link change ends what belonged to that pair (audit R2).

The old leader's recurring 1-on-1 plan and the hand shares of their 1-on-1s with that person
stop. Skips and meetings are leader-authored history and stay with their author
(docs/workflow-invariants.md item 69). Without this, a plan and a share would stay hidden and
come back if the employee later returned to that leader.
"""
from django.db import transaction
from django.utils import timezone

from apps.users.services.team_leaders import managed_member_ids_bulk
from apps.users.services.user_creation import leader_link_changed

from .models import MeetingShare, OneOnOnePlan

DISPATCH_UID = 'tl_scorecard.leader_moves.end_one_on_one_plan'
LINKS = ('albanian_tl', 'italian_tl')


def end_plan_on_leader_move(sender, employee_id, field, old_id, new_id, **kwargs):
    if field not in LINKS or not old_id:
        return
    # The signal comes before the profile is saved, and both links can change in one save.
    transaction.on_commit(lambda: _end_pair(employee_id, old_id))


def _end_pair(employee_id, old_id):
    """Unless the saved profile still links them, end what ``old_id`` had with this person."""
    if employee_id in managed_member_ids_bulk({old_id})[old_id]:
        return
    OneOnOnePlan.objects.filter(leader_id=old_id, employee_id=employee_id).delete()
    MeetingShare.objects.filter(
        meeting__meeting_type='one_on_one', meeting__organizer_id=old_id,
        meeting__counterparty_id=employee_id, stopped_at__isnull=True,
    ).update(stopped_at=timezone.now())


def connect():
    leader_link_changed.connect(end_plan_on_leader_move, dispatch_uid=DISPATCH_UID, weak=False)


def disconnect():
    leader_link_changed.disconnect(dispatch_uid=DISPATCH_UID)
