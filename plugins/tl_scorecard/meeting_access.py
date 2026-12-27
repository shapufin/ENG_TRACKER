"""Who may read the minutes a Line Manager shared by hand (owner rulings, 2026-12-24).

Reading needs all of: an active share for this person in this role, minutes the employee
already has (``Meeting.shared_at``), the person still being the Project Manager of the Line
Manager who held the meeting, and the employee still being in that Line Manager's own team.
Squad minutes may be given the same way, once the squad has them. Only the Project Manager
is ever such a reader: a share row for the HBPR opens nothing (owner ruling, 2026-12-27).
Staff get no bypass here; they read meetings through ``MeetingViewSet``.
"""
from datetime import datetime, time

from django.db.models import Q

from apps.users.models import TeamMembership
from apps.users.services.pm_scope import current_pm_since, get_pm_scope, is_pm
from core.mixins.permissions import is_hbpr_only, is_hr_only
from core.utils.timezone_local import business_tz

from .meeting_minutes import own_audience
from .meeting_types import EMPLOYEE, MEETING_TYPES, SQUAD, definition_of
from .models import Meeting, MeetingAttendee, MeetingShare


def active_share_ids(user_id, role):
    """Subquery of the meeting ids shared with ``user_id`` as ``role`` and not stopped."""
    # A deleted reader leaves NULL behind, which an empty ``user_id`` must not match.
    return MeetingShare.objects.filter(
        reader_id=user_id, reader__isnull=False, role=role, stopped_at__isnull=True,
    ).values('meeting_id')


def pairing_starts_at(day):
    return datetime.combine(day, time.min, business_tz())


def pm_note_error(leader, occurred_on) -> str | None:
    """Why no Project Manager could read a note of ``leader``'s meeting of ``occurred_on``."""
    since = current_pm_since(leader)
    if since is None:
        return 'No Project Manager is paired with this Line Manager, so nobody could read this note.'
    if occurred_on < since:
        return 'The Project Manager was paired after this meeting, so they could not read this note.'
    return None


def pm_share_ids(scope):
    """``active_share_ids`` for a Project Manager, without the shares made before the pairing
    in effect today: a pairing that ended and started again reopens nothing."""
    made_in_pairing = Q(pk__in=[])
    for leader_id, first_day in scope.since.items():
        made_in_pairing |= Q(
            meeting__organizer_id=leader_id,
            shared_at__gte=pairing_starts_at(first_day))
    return active_share_ids(scope.pm_user_id, 'project_manager').filter(made_in_pairing)


def _shared_with(user, meeting_type):
    return Meeting.objects.filter(
        meeting_type=meeting_type, shared_at__isnull=False, pk__in=pm_share_ids(get_pm_scope(user)))


def covers_meeting(user, meeting, role) -> bool:
    """Whether ``user`` is the ``role`` of this meeting's Line Manager (and employee), so that
    a share would open it. Says nothing about whether it is shared."""
    definition = definition_of(meeting.meeting_type)
    if role != 'project_manager' or role not in definition.hand_share_roles:
        return False
    scope = get_pm_scope(user)
    return meeting.organizer_id in {
        SQUAD: scope.line_manager_ids,
        EMPLOYEE: scope.member_to_lm_ids.get(meeting.counterparty_id, []),
    }[definition.held_with]


def can_read_shared_meeting(user, meeting) -> bool:
    """Whether ``user`` may read ``meeting`` through a share, as Project Manager."""
    return (
        meeting.meeting_type in MEETING_TYPES
        and is_pm(user) and _shared_with(user, meeting.meeting_type).filter(pk=meeting.pk).exists()
        and covers_meeting(user, meeting, 'project_manager'))


def current_leader_ids(profile) -> list:
    """The Line Manager first: the next 1-on-1 on My Records takes the first plan it finds."""
    return [i for i in (profile.albanian_tl_id, profile.italian_tl_id) if i]


def own_one_on_ones(user):
    """The 1-on-1s held with ``user`` whose minutes they were given."""
    return Meeting.objects.filter(meeting_type='one_on_one', counterparty=user, shared_at__isnull=False)


def own_squad_meetings(user):
    """Shared squad meetings of the reader's CURRENT leaders in which the reader was listed as a
    member (old per-team meetings: for a team the reader is in). Team membership alone is
    calendar-only and must not open them, and a Project Manager reads only by hand share, meetings
    stored earlier included."""
    profile = getattr(user, 'profile', None)
    if profile is None or is_pm(user):
        return Meeting.objects.none()
    team_ids = TeamMembership.objects.filter(
        user_profile=profile, is_deleted=False, team__is_active=True, team__is_deleted=False,
    ).values('team_id')
    listed = MeetingAttendee.objects.filter(user=user, role='member').values('meeting_id')
    return Meeting.objects.filter(
        Q(team_id__in=team_ids) | Q(team__isnull=True, pk__in=listed),
        meeting_type='team_meeting', organizer_id__in=current_leader_ids(profile),
        shared_at__isnull=False, summary_open_to_participants=True)


def minutes_audience(user, meeting):
    """Which version of the shared minutes ``user`` may print, or None. The same rules as the pages:
    the live page of its author, My Records, and the shares by hand. Staff have no such page."""
    if not meeting.published_minutes:
        return None
    if meeting.organizer_id == user.pk:
        return own_audience(meeting)
    # My Records is closed for these two.
    if not (is_hr_only(user) or is_hbpr_only(user)) and (
            own_one_on_ones(user).filter(pk=meeting.pk).exists()
            or own_squad_meetings(user).filter(pk=meeting.pk).exists()):
        return own_audience(meeting)
    return 'partner' if can_read_shared_meeting(user, meeting) else None
