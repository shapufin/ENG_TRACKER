"""Who may read the minutes a Line Manager shared by hand (owner rulings, 2026-12-24).

Reading needs all of: an active share for this person in this role, minutes the employee
already has (``Meeting.shared_at``), the person still being the Project Manager or HBPR of
the Line Manager who held the meeting, and the employee still being in that Line Manager's
own team. The Project Manager may be given squad minutes the same way, once the squad has them;
the HBPR reads those without a share. Staff get no bypass here; they read meetings through ``MeetingViewSet``.
"""
from django.db.models import Q

from apps.users.models import TeamMembership
from apps.users.services.hbpr_scope import get_hbpr_scope
from apps.users.services.pm_scope import get_pm_scope, is_pm
from apps.users.services.team_leaders import managed_member_ids_bulk
from core.mixins.permissions import is_hbpr_only, is_hr_only

from .meeting_minutes import own_audience
from .meeting_types import EMPLOYEE, MEETING_TYPES, SQUAD, definition_of
from .models import Meeting, MeetingShare


def active_share_ids(user_id, role):
    """Subquery of the meeting ids shared with ``user_id`` as ``role`` and not stopped."""
    # A deleted reader leaves NULL behind, which an empty ``user_id`` must not match.
    return MeetingShare.objects.filter(
        reader_id=user_id, reader__isnull=False, role=role, stopped_at__isnull=True,
    ).values('meeting_id')


def _shared_with(user, role, meeting_type='one_on_one'):
    return Meeting.objects.filter(
        meeting_type=meeting_type, shared_at__isnull=False, pk__in=active_share_ids(user.pk, role))


def _hbpr_pairs(user):
    """Line Manager and employee pairs ``user`` covers as HBPR right now."""
    scope = get_hbpr_scope(user)
    if scope is None:
        return Q(pk__in=[])
    # Per Line Manager, not ``scope.member_ids``: that set mixes the teams of all of them.
    pairs = Q(pk__in=[])
    for leader_id, member_ids in managed_member_ids_bulk(scope.tl_ids, active_only=True).items():
        pairs |= Q(organizer_id=leader_id, counterparty_id__in=member_ids)
    return pairs


def hbpr_shared_one_on_ones(user):
    """The 1-on-1s ``user`` may read as HBPR right now."""
    return _shared_with(user, 'hbpr').filter(_hbpr_pairs(user))


def covers_meeting(user, meeting, role) -> bool:
    """Whether ``user`` is the ``role`` of this meeting's Line Manager (and employee), so that
    a share would open it. Says nothing about whether it is shared."""
    definition = definition_of(meeting.meeting_type)
    if role not in definition.hand_share_roles:
        return False
    if role == 'project_manager':
        scope = get_pm_scope(user)
        return meeting.organizer_id in {
            SQUAD: scope.line_manager_ids,
            EMPLOYEE: scope.member_to_lm_ids.get(meeting.counterparty_id, []),
        }[definition.held_with]
    return Meeting.objects.filter(_hbpr_pairs(user), pk=meeting.pk).exists()


def can_read_shared_meeting(user, meeting) -> bool:
    """Whether ``user`` may read ``meeting`` through a share, as Project Manager or as HBPR."""
    if (meeting.meeting_type in MEETING_TYPES
            and is_pm(user) and _shared_with(user, 'project_manager', meeting.meeting_type).filter(pk=meeting.pk).exists()
            and covers_meeting(user, meeting, 'project_manager')):
        return True
    return hbpr_shared_one_on_ones(user).filter(pk=meeting.pk).exists()


def current_leader_ids(profile) -> list:
    """The Line Manager first: the next 1-on-1 on My Records takes the first plan it finds."""
    return [i for i in (profile.albanian_tl_id, profile.italian_tl_id) if i]


def own_one_on_ones(user):
    """The 1-on-1s held with ``user`` whose minutes they were given."""
    return Meeting.objects.filter(meeting_type='one_on_one', counterparty=user, shared_at__isnull=False)


def own_squad_meetings(user):
    """Shared squad meetings held by the reader's CURRENT leaders for a team the reader is in.
    Team membership alone is calendar-only and must not open them, and a Project Manager who is in
    the squad reads them only by hand share, meetings stored earlier included."""
    profile = getattr(user, 'profile', None)
    if profile is None or is_pm(user):
        return Meeting.objects.none()
    team_ids = TeamMembership.objects.filter(
        user_profile=profile, is_deleted=False, team__is_active=True, team__is_deleted=False,
    ).values('team_id')
    return Meeting.objects.filter(
        meeting_type='team_meeting', organizer_id__in=current_leader_ids(profile), team_id__in=team_ids,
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
