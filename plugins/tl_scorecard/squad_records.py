"""Squad meetings and skipped slots as a viewer may read them: the history, the year-end
pack and the report export. No access rule of its own: who reads a meeting is
``MeetingViewSet``'s rule, and a skipped slot follows it.
"""
from types import SimpleNamespace

from django.db.models import Q

from apps.users.services.hbpr_assignments import within_dates_q
from core.mixins.permissions import is_staff_user

from . import meeting_release
from .models import MEETING_HELD, Meeting, MeetingPlanSkip
from .names import display_name
from .viewsets.records import MeetingViewSet


def viewing_as(view_class, user):
    """``view_class`` prepared to scope its queryset for ``user``, without the request's filters."""
    view = view_class()
    view.action = 'list'
    view.request = SimpleNamespace(user=user, method='GET', query_params={})
    return view


def squad_meetings(user):
    """Shared squad meetings ``user`` may read."""
    return viewing_as(MeetingViewSet, user).get_queryset().filter(
        MEETING_HELD, meeting_type='team_meeting')


def squad_skips(user):
    skips = MeetingPlanSkip.objects.filter(meeting_type='team_meeting')
    if is_staff_user(user):
        return skips
    return viewing_as(MeetingViewSet, user).limit_to_viewer(skips, Q(leader=user), leader_field='leader')


def _within(field, windows):
    query = Q(pk__in=[])
    for first, last in windows:
        query |= within_dates_q(first, last, field)
    return query


def _entry(source, pk, day, name, summary='', reason=''):
    return {
        'id': pk, 'source': source, 'occurred_on': day.isoformat(), 'shared_summary': summary,
        'action_items': '', 'reference_url': '', 'recorded_by_name': name, 'cancel_reason': reason,
    }


def _summary_for(viewer, meeting) -> str:
    """The released report for a partner of a report released by time; else the stored text."""
    if meeting.release_due_at and viewer.pk != meeting.organizer_id and not is_staff_user(viewer):
        return meeting.final_summary
    return meeting.shared_summary


def pack_entries(leader_id, viewer, windows=None) -> tuple:
    """``(held, skipped)`` of one leader within ``windows`` of ``(first, last)`` days.

    Every meeting counts; its summary is filled only for a viewer who may read it. The
    reason of a skip is the leader's alone.
    """
    meeting_release.release_due([leader_id])
    meetings = Meeting.objects.filter(
        MEETING_HELD, meeting_type='team_meeting', organizer_id=leader_id,
    ).select_related('organizer')
    skips = MeetingPlanSkip.objects.filter(
        meeting_type='team_meeting', leader_id=leader_id).select_related('leader')
    if windows is not None:
        meetings = meetings.filter(_within('occurred_on', windows))
        skips = skips.filter(_within('slot_date', windows))
    readable = set(squad_meetings(viewer).filter(organizer_id=leader_id).values_list('pk', flat=True))
    held = [
        _entry('meeting', m.pk, m.occurred_on, display_name(m.organizer),
               summary=_summary_for(viewer, m) if m.pk in readable else '')
        for m in meetings.order_by('occurred_on', 'pk')
    ]
    skipped = [
        _entry('skipped', s.pk, s.slot_date, display_name(s.leader),
               reason=s.reason if viewer.pk == leader_id else '')
        for s in skips.order_by('slot_date', 'pk')
    ]
    return held, skipped
