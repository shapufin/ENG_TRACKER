"""Rules of the action items of template meetings.

An item is one row however many meetings list it, and belongs to the Line Manager who
wrote it. The caller locks the rows and checks the revision (``viewsets_live.py``).
"""
from django.utils import timezone
from django.db.models import Count, Q
from rest_framework.exceptions import ValidationError

from core.utils.timezone_local import business_today

from .meeting_types import SQUAD, definition_of
from .models import MEETING_HELD, Meeting, MeetingActionItem, MeetingActionReview


def _is_squad(meeting_type) -> bool:
    return definition_of(meeting_type).held_with == SQUAD


def covers(meeting, employee_id, for_squad, team_id) -> bool:
    """Whether an item belongs to the person or squad of ``meeting``. A squad meeting (no team)
    takes every squad item of its leader; an old per-team meeting only its team's. Squad items are
    found by ``for_squad``: an empty employee may be a person who was erased."""
    if _is_squad(meeting.meeting_type):
        return for_squad and meeting.team_id in (None, team_id)
    return meeting.counterparty_id is not None and employee_id == meeting.counterparty_id


def _opened_by(day):
    return Q(opened_in__isnull=True) | Q(opened_in__occurred_on__lte=day)


def unfinished_counts(leader, day) -> dict:
    """How many unfinished items a new meeting of this leader on ``day`` would list: per employee,
    and for the squad. The same items as ``items_for``."""
    rows = MeetingActionItem.objects.filter(_opened_by(day), leader=leader).exclude(status='closed')
    people = rows.filter(employee__isnull=False).values('employee_id').annotate(count=Count('pk')).order_by()
    return {
        'people': {str(row['employee_id']): row['count'] for row in people},
        'squad': rows.filter(for_squad=True).count(),
    }


def items_for(meeting):
    """What was open for the same employee or squad on this date, plus what this meeting closed.

    An item closed after this date stays listed: sharing these minutes again must not drop it.
    """
    if _is_squad(meeting.meeting_type):
        target = {'for_squad': True, **({'team_id': meeting.team_id} if meeting.team_id else {})}
    elif meeting.counterparty_id is None:
        return MeetingActionItem.objects.none()
    else:
        target = {'employee_id': meeting.counterparty_id}
    day = meeting.occurred_on
    return MeetingActionItem.objects.filter(
        _opened_by(day),
        ~Q(status='closed') | Q(closed_in=meeting) | Q(closed_in__occurred_on__gt=day)
        | Q(closed_in__isnull=True, closed_on__gte=day),
        leader_id=meeting.organizer_id, **target,
    ).select_related('owner', 'opened_in')


def carry(meeting) -> None:
    """Fix, at the start, the tasks this meeting has to check: those still open before it."""
    MeetingActionReview.objects.bulk_create(
        [_review_row(meeting, item) for item in items_for(meeting).exclude(status='closed')])


def _review_row(meeting, item) -> MeetingActionReview:
    return MeetingActionReview(
        meeting=meeting, item=item, item_key=item.pk, text=item.text, status=item.status,
        item_revision=item.revision)


def unreviewed(meeting):
    """The carried tasks still to be checked. A deleted task needs no answer."""
    return meeting.action_reviews.filter(outcome='pending', item__in=items_for(meeting).values('pk'))


def review(meeting, row, item, outcome, reason) -> None:
    """Keep what ``meeting`` found about a carried task and move the task with it.

    A task decided since then, by a later meeting or outside this one, is left as it is."""
    superseded = (
        item.status == 'closed' and item.closed_in_id != meeting.pk
    ) or item.reviews.filter(meeting__occurred_on__gt=meeting.occurred_on).exclude(outcome='pending').exists()
    if not superseded:
        closes = outcome != 'still_open'
        if closes and item.status != 'closed':
            item.status, item.closed_in, item.closed_on = 'closed', meeting, business_today()
        elif not closes and item.status == 'closed':
            item.status, item.closed_in, item.closed_on = row.status, None, None
    _save(item)  # every decision moves the revision, so a second tab cannot write over it unseen
    row.outcome, row.reason, row.item_revision = outcome, reason, item.revision
    row.save()


def meetings_listing(item):
    """The template meetings that list this open item: the one it was added in and every later one."""
    if item.opened_in is None:
        return Meeting.objects.none()
    target = (Q(team__isnull=True) | Q(team_id=item.team_id) if item.for_squad
              else Q(counterparty_id=item.employee_id, team__isnull=True))
    return Meeting.objects.filter(
        target, organizer_id=item.leader_id, meeting_type=item.opened_in.meeting_type,
        template_version__gte=1, occurred_on__gte=item.opened_in.occurred_on)


def _check_owner(item, owner_id) -> None:
    from .meeting_live import squad_members  # that module needs the minutes, which need this one

    if owner_id in (None, item.leader_id, item.employee_id):
        return
    if item.for_squad and squad_members(item.leader).filter(pk=owner_id).exists():
        return
    raise ValidationError({'owner': 'Choose yourself, the employee or a current squad member.'})


def _refuse_closed_with_the_year(item) -> None:
    """An item closed in a meeting of a closed year is part of that year; an open one is not."""
    from .meeting_live import refuse_closed_year

    if item.closed_in_id:
        refuse_closed_year(item.closed_in.occurred_on)


def _apply(item, changes) -> None:
    if 'owner' in changes:
        owner_id = changes.pop('owner')
        if owner_id != item.owner_id:
            _check_owner(item, owner_id)
            item.owner_id = owner_id
    for field, value in changes.items():
        setattr(item, field, value)


def create(meeting, changes) -> MeetingActionItem:
    """A new item for the employee or squad of ``meeting``, first listed there."""
    item = MeetingActionItem(leader=meeting.organizer, opened_in=meeting)
    if _is_squad(meeting.meeting_type):
        item.for_squad, item.team = True, meeting.team
    elif meeting.counterparty_id is None:
        raise ValidationError({'meeting': 'The employee of this meeting is gone.'})
    else:
        item.employee = meeting.counterparty
    _apply(item, changes)
    item.save()
    _ask_later(item)
    return item


def _ask_later(item) -> None:
    """An open task is checked by every later meeting that can still be edited, also one that was
    started before the task was added or while it was closed."""
    if item.status == 'closed' or item.opened_in is None:
        return
    later = meetings_listing(item).filter(
        Q(release_due_at__gt=timezone.now()) | (Q(release_due_at__isnull=True) & ~MEETING_HELD),
        occurred_on__gt=item.opened_in.occurred_on, followup_version__gte=1,
    ).exclude(action_reviews__item_key=item.pk)
    MeetingActionReview.objects.bulk_create([_review_row(meeting, item) for meeting in later])


def _save(item) -> None:
    item.revision += 1
    item.save()
    _ask_later(item)


def update(item, changes) -> None:
    _refuse_closed_with_the_year(item)
    if item.status == 'closed' and 'status' in changes:
        raise ValidationError({'status': 'Reopen this item first.'})
    _apply(item, changes)
    _save(item)


def close(item, meeting) -> None:
    """``meeting`` is None when no meeting with this person or squad can be named any more."""
    if item.status == 'closed':
        raise ValidationError({'detail': 'This item is already closed.'})
    if meeting is not None and not items_for(meeting).filter(pk=item.pk).exists():
        raise ValidationError({'meeting': 'This meeting does not list this item.'})
    item.status, item.closed_in, item.closed_on = 'closed', meeting, business_today()
    _save(item)


def put_back(item) -> None:
    """Open again, without the checks of ``reopen``: a discard takes the closing meeting away."""
    item.status, item.closed_in, item.closed_on = 'open', None, None
    _save(item)


def reopen(item) -> None:
    if item.status != 'closed':
        raise ValidationError({'detail': 'This item is not closed.'})
    _refuse_closed_with_the_year(item)
    put_back(item)


def delete_error(item) -> str | None:
    """Why this item can only be closed, not deleted; None while nobody but its author has read it."""
    from .meeting_live import closed_year_error

    if item.status == 'closed':
        return 'This item is closed, so it can no longer be deleted.'
    if item.opened_in is None or (item.employee_id is None and not item.for_squad):
        return 'The meeting, person or squad of this item no longer exists. Close the item instead.'
    if meetings_listing(item).filter(MEETING_HELD).exists():
        return 'A meeting that lists this item was shared. Close the item instead.'
    return closed_year_error(item.opened_in.occurred_on)
