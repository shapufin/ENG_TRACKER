"""Squad minutes are released and locked by time (owner ruling, 2026-12-29).

At the deadline the last complete saved report goes to the Project Manager and the HBPR
and can no longer be changed. The squad still gets only what the Line Manager shares.
Nothing depends on the hourly job: whoever reads first makes the release happen.
"""
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException

from apps.users.services.approval_periods import is_year_closed
from apps.users.services.pm_scope import get_pm_scope
from core.mixins.permissions import is_staff_user
from core.utils.row_lock import lock_person
from core.utils.timezone_local import business_tz

from .meeting_access import paired_reader
from .meeting_actions import items_for, meetings_listing, unreviewed
from .meeting_minutes import as_text, build_minutes, for_reader
from .models import Meeting, MeetingShare

LOCKED = 'The time to edit this report is over, so it is locked.'


class ReportLocked(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = LOCKED
    default_code = 'report_locked'


def enrolled(meeting) -> bool:
    return meeting.release_due_at is not None


def write_lock(user_id):
    """Take the leader's lock and say when. A write is judged by that moment from start to end,
    so a deadline that passes while it runs does not leave it half in the report."""
    lock_person(user_id)
    return timezone.now()


def locked(meeting, at=None) -> bool:
    return enrolled(meeting) and (at or timezone.now()) >= meeting.release_due_at


def as_released(meeting, viewer) -> None:
    """Show ``meeting`` to ``viewer`` as released: a partner reads that, not what the squad was given."""
    if meeting.finalised_at and viewer is not None and viewer.pk != meeting.organizer_id and not is_staff_user(viewer):
        meeting.published_minutes = meeting.release_minutes
        meeting.shared_summary, meeting.shared_at = meeting.final_summary, meeting.finalised_at


def refuse_locked(meeting, at=None) -> None:
    if locked(meeting, at):
        raise ReportLocked()


def ready(meeting) -> bool:
    """Whether something was written or checked, and no carried task is left unchecked."""
    if unreviewed(meeting).exists():
        return False
    return (
        any(str(bullet).strip() for section in build_minutes(meeting)['sections'] for bullet in section['bullets'])
        or meeting.items_opened.exists()
        # Only a task the report still lists, as for `unreviewed`.
        or meeting.action_reviews.filter(item__in=items_for(meeting)).exclude(outcome='pending').exists())


def refresh(meeting, at=None) -> None:
    """Keep what would be released in step with what was just saved. Call it with the meeting locked."""
    if not enrolled(meeting) or locked(meeting, at):
        return
    meeting.release_minutes = build_minutes(meeting) if ready(meeting) else None
    Meeting.objects.filter(pk=meeting.pk).update(release_minutes=meeting.release_minutes)


def listing_ids(item) -> list:
    """The meetings whose report shows ``item``."""
    return list(Meeting.objects.filter(
        Q(pk__in=meetings_listing(item).values('pk')) | Q(action_reviews__item_key=item.pk)
    ).values_list('pk', flat=True).distinct())


def _partner_at_deadline(meeting):
    """The Project Manager paired on the day of the deadline, entered by then and still paired."""
    reader = paired_reader(meeting)
    if reader is None:
        return None
    scope = get_pm_scope(reader)
    deadline = meeting.release_due_at
    leader = meeting.organizer_id
    in_time = (scope.since[leader] <= deadline.astimezone(business_tz()).date()
               and scope.entered_at[leader] <= deadline)
    return reader if in_time else None


@transaction.atomic
def release(pk) -> None:
    organizer = Meeting.objects.filter(pk=pk).values_list('organizer_id', flat=True).first()
    if organizer is None:
        return
    lock_person(organizer)  # their pairing stays as it is until this is saved
    meeting = Meeting.objects.select_for_update().filter(pk=pk).first()  # it may just have been discarded
    if meeting is None or meeting.release_processed_at or not locked(meeting):
        return
    if is_year_closed(meeting.occurred_on.year):
        return  # it stays due until the year is reopened
    meeting.release_processed_at = timezone.now()
    # A report left incomplete after an early share: the shared version is the last good one.
    final = meeting.release_minutes or (meeting.published_minutes if meeting.shared_at else None)
    if final:
        meeting.release_minutes = final
        meeting.finalised_at = meeting.release_due_at
        meeting.final_summary = as_text(for_reader(final, 'squad'))
        meeting.final_partner_summary = as_text(for_reader(final, 'partner'))
    meeting.save(update_fields=[
        'release_minutes', 'release_processed_at', 'finalised_at', 'final_summary',
        'final_partner_summary', 'updated_at'])
    reader = _partner_at_deadline(meeting) if final else None
    if reader:
        MeetingShare.objects.create(
            meeting=meeting, reader=reader, shared_by_id=organizer, role='project_manager',
            shared_at=meeting.release_due_at)


def release_due(leader_ids=None) -> int:
    """Release what is due, for these leaders or for all."""
    due = Meeting.objects.filter(release_due_at__lte=timezone.now(), release_processed_at__isnull=True)
    if leader_ids is not None:
        due = due.filter(organizer_id__in=list(leader_ids))
    pks = list(due.order_by('pk').values_list('pk', flat=True))
    for pk in pks:
        release(pk)
    return len(pks)
