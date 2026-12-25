"""Rules of the action items of template meetings.

An item is one row however many meetings list it, and belongs to the Line Manager who
wrote it. The caller locks the rows and checks the revision (``viewsets_live.py``).
"""
from django.db.models import Q
from rest_framework.exceptions import ValidationError

from core.utils.timezone_local import business_today

from .meeting_types import definition_of
from .models import Meeting, MeetingActionItem


def items_for(meeting):
    """What was open for the same employee or team on this date, plus what this meeting closed.

    An item closed after this date stays listed: sharing these minutes again must not drop it.
    """
    definition = definition_of(meeting.meeting_type)
    target_id = getattr(meeting, f'{definition.target_field}_id')
    if target_id is None:
        return MeetingActionItem.objects.none()
    day = meeting.occurred_on
    return MeetingActionItem.objects.filter(
        Q(opened_in__isnull=True) | Q(opened_in__occurred_on__lte=day),
        ~Q(status='closed') | Q(closed_in=meeting) | Q(closed_in__occurred_on__gt=day)
        | Q(closed_in__isnull=True, closed_on__gte=day),
        leader_id=meeting.organizer_id, **{f'{definition.item_field}_id': target_id},
    ).select_related('owner', 'opened_in')


def meetings_listing(item):
    """The template meetings that list this open item: the one it was added in and every later one."""
    if item.opened_in is None:
        return Meeting.objects.none()
    return Meeting.objects.filter(
        organizer_id=item.leader_id, meeting_type=item.opened_in.meeting_type, counterparty_id=item.employee_id,
        team_id=item.team_id, template_version__gte=1, occurred_on__gte=item.opened_in.occurred_on)


def _check_owner(item, owner_id) -> None:
    from .meeting_live import squad_members  # that module needs the minutes, which need this one

    if owner_id in (None, item.leader_id, item.employee_id):
        return
    if item.team_id and squad_members(item.leader, item.team).filter(pk=owner_id).exists():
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
    """A new item for the employee or team of ``meeting``, first listed there."""
    definition = definition_of(meeting.meeting_type)
    item = MeetingActionItem(
        leader=meeting.organizer, opened_in=meeting,
        **{definition.item_field: getattr(meeting, definition.target_field)})
    if item.employee_id is None and item.team_id is None:
        raise ValidationError({'meeting': 'The employee or squad of this meeting is gone.'})
    _apply(item, changes)
    item.save()
    return item


def _save(item) -> None:
    item.revision += 1
    item.save()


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
    if item.opened_in is None or (item.employee_id is None and item.team_id is None):
        return 'The meeting, person or squad of this item no longer exists. Close the item instead.'
    if meetings_listing(item).filter(shared_at__isnull=False).exists():
        return 'A meeting that lists this item was shared. Close the item instead.'
    return closed_year_error(item.opened_in.occurred_on)
