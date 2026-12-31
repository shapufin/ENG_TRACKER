"""Rules of the live template meetings (``template_version`` 1 and up).

The viewset parses and answers; everything that decides or writes is here. The caller is
always the Line Manager, or the Manager with direct reports, who holds the meeting (``viewsets_live.py``).
"""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.leave_management.models import LeaveRequest
from apps.overtime.models import Client
from apps.permissions.services.role_service import has_role
from apps.users.models import TeamMembership
from apps.users.services.approval_periods import is_year_closed
from apps.users.services.hbpr_scope import hbpr_user_ids_for
from apps.users.services.pm_scope import current_pm_id, is_pm
from apps.users.services.team_leaders import albanian_tl_user_ids
from core.utils.row_lock import lock_person
from core.utils.timezone_local import business_today, business_tz

from . import meeting_release
from .meeting_access import give_squad_minutes, pm_note_error
from .meeting_actions import carry, meetings_listing, put_back, unreviewed
from .meeting_deadline import minutes_due_at
from .meeting_minutes import as_text, build_minutes, for_reader, own_audience
from .meeting_plans import squad_member_ids
from .meeting_template import clean_sections, newest, section_keys
from .meeting_types import EMPLOYEE, SQUAD, definition_of
from .models import (
    MEETING_HELD,
    Meeting,
    MeetingActionItem,
    MeetingAttendee,
    MeetingConfidential,
    MeetingPlan,
    OneOnOnePlan,
    ScorecardMonthSnapshot,
    TeamMeetingDetail,
)
from .names import display_name
from .scope import scoreable_member_ids
from .serializers_live import DETAIL_SERIALIZERS

User = get_user_model()
TEMPLATE_VERSION = 1


def closed_year_error(day) -> str | None:
    return f'{day.year} is closed, so its meetings are read-only.' if is_year_closed(day.year) else None


def refuse_closed_year(day) -> None:
    error = closed_year_error(day)
    if error:
        raise ValidationError({'detail': error})


# A meeting that was held but not entered in the app can still be entered this long.
PAST_ENTRY_DAYS = 7


def past_entry_error(day) -> str | None:
    if day < business_today() - timedelta(days=PAST_ENTRY_DAYS):
        return f'A past meeting can be entered up to {PAST_ENTRY_DAYS} days after it was held.'
    return None


def squad_members(leader, team=None):
    """The people of ``leader``'s squad today (``squad_member_ids``). ``team`` is only given for an
    old per-team meeting, which keeps to the members of that team."""
    members = User.objects.filter(pk__in=squad_member_ids({leader.pk})[leader.pk])
    if team is not None:
        members = members.filter(profile__in=TeamMembership.objects.filter(
            team=team, is_deleted=False, team__is_active=True, team__is_deleted=False,
        ).values('user_profile_id'))
    return members.order_by('first_name', 'last_name', 'username')


def squad_readers(meeting):
    """The squad members who may read the shared minutes: the same people as ``own_squad_meetings`` in
    ``meeting_access.py``, seen from the meeting. Without a team that is who was listed as a member
    and still reports to the leader, so a new report does not see earlier meetings."""
    members = squad_members(meeting.organizer, meeting.team)
    if meeting.team_id is None:
        members = members.filter(pk__in=meeting.attendees.filter(role='member').values('user_id'))
    return members


def current_partner_ids(leader) -> dict:
    """The Line Manager's HBPR and Project Manager today, by attendee role."""
    return {
        'hrbp': next(iter(hbpr_user_ids_for(leader, leader.id)), None),
        'project_manager': current_pm_id(leader),
    }


def guests(meeting) -> list:
    """Who may be added to a squad meeting today: the HBPR, the Project Manager, and a direct
    report who is not listed yet."""
    if not definition_of(meeting.meeting_type).has_attendance:
        return []
    partners = {role: pk for role, pk in current_partner_ids(meeting.organizer).items() if pk}
    names = {user.pk: display_name(user) for user in User.objects.filter(pk__in=partners.values())}
    listed = meeting.attendees.values('user_id')
    return [{'user': pk, 'name': names[pk], 'role': role} for role, pk in partners.items() if pk in names] + [
        {'user': user.pk, 'name': display_name(user), 'role': 'member'}
        for user in squad_members(meeting.organizer, meeting.team).exclude(pk__in=listed)]


def _is_line_manager(user) -> bool:
    return user.id in albanian_tl_user_ids(among={user.id}, include_linked=True)


def _is_manager_with_reports(user, meeting_type) -> bool:
    """Holds the Manager role (a link alone is not enough) and leads somebody active this meeting can
    be held with: any direct report for the squad, one they score for a 1-on-1. Never a Project Manager."""
    if not has_role(user, 'italian_tl') or is_pm(user):
        return False
    if definition_of(meeting_type).held_with == SQUAD:
        return squad_members(user).exists()
    return User.objects.filter(pk__in=scoreable_member_ids(user), is_active=True).exists()


def _header(leader, employee, team, members) -> dict:
    """The names as they are now. They stay as written when somebody moves or leaves."""
    manager, line_manager = (employee or leader).profile.italian_tl, leader
    if not _is_line_manager(leader):
        manager, line_manager = leader, employee.profile.albanian_tl if employee else None
    partners = current_partner_ids(leader)
    names = {user.pk: display_name(user) for user in User.objects.filter(pk__in=[i for i in partners.values() if i])}
    clients = Client.objects.filter(assigned_users__user__in=[employee] if employee else members)
    return {
        'employee': display_name(employee),
        'team': team.name if team else None,
        'clients': sorted(set(clients.values_list('name', flat=True))),
        'manager': display_name(manager),
        'line_manager': display_name(line_manager),
        'hbpr': names.get(partners['hrbp']),
        'project_manager': names.get(partners['project_manager']),
    }


def _planned_frequency(leader, employee) -> str:
    if employee:
        plans = OneOnOnePlan.objects.filter(leader=leader, employee=employee)
    else:
        plans = MeetingPlan.objects.filter(leader=leader, meeting_type='team_meeting')
    return plans.values_list('cadence', flat=True).first() or ''


def _check_target(leader, meeting_type, employee, team) -> None:
    _TARGET_CHECKS[definition_of(meeting_type).held_with](leader, employee, team)


def _check_employee(leader, employee, team) -> None:
    if team is not None:
        raise ValidationError({'team': 'A 1-on-1 has no team.'})
    if employee is None or not employee.is_active or employee.id not in scoreable_member_ids(leader):
        raise ValidationError({'counterparty': 'You can only hold 1-on-1s with your own active team members.'})


def _check_squad(leader, employee, team) -> None:
    if employee is not None:
        raise ValidationError({'counterparty': 'A squad meeting has no single counterpart.'})
    if team is not None:
        raise ValidationError({'team': 'A squad meeting is with all your direct reports, not with one team.'})
    if not squad_members(leader).exists():
        raise ValidationError({'meeting_type': 'You have no direct report to hold a squad meeting with.'})


_TARGET_CHECKS = {EMPLOYEE: _check_employee, SQUAD: _check_squad}


def _existing(draft):
    """The template meeting already held with the same people on the same day."""
    return Meeting.objects.filter(
        organizer=draft.organizer, meeting_type=draft.meeting_type, counterparty=draft.counterparty,
        team=draft.team, occurred_on=draft.occurred_on, template_version__gte=1,
    ).first()


def _planned_topic(meeting) -> dict:
    """The topic that the last squad meeting before this one planned as the next, the old
    per-team meetings of this leader included."""
    last = TeamMeetingDetail.objects.filter(
        meeting__organizer=meeting.organizer, meeting__meeting_type='team_meeting',
        meeting__template_version__gte=1, meeting__occurred_on__lt=meeting.occurred_on,
    ).order_by('-meeting__occurred_on', '-meeting_id').first()
    if last is None:
        return {}
    title = ': '.join(part for part in (last.next_presenter, last.next_topic) if part)
    limit = TeamMeetingDetail._meta.get_field('topic_title').max_length
    return {'topic_title': title[:limit]}


def _create(draft, members) -> None:
    # Nobody is told that a meeting started: there is nothing to read yet.
    draft._skip_notifications = True
    draft.save()
    definition = definition_of(draft.meeting_type)
    planned = _planned_topic(draft) if definition.detail_model is TeamMeetingDetail else {}
    definition.detail_model.objects.create(meeting=draft, **planned)
    carry(draft)
    if not definition.has_attendance:
        return
    # Only "Leave", never which kind (owner ruling Q3).
    away = set(LeaveRequest.objects.filter(
        user__in=members, status='approved', is_half_day=False,
        start_date__lte=draft.occurred_on, end_date__gte=draft.occurred_on,
    ).values_list('user_id', flat=True))
    rows = [
        MeetingAttendee(
            meeting=draft, user=user, role='member', attended=False if user.pk in away else None,
            absence_reason='leave' if user.pk in away else '')
        for user in members
    ]
    # The HBPR and Project Manager are listed as guests, attendance not recorded.
    listed = {row.user_id for row in rows}
    for role, partner_id in current_partner_ids(draft.organizer).items():
        if partner_id and partner_id not in listed:
            rows.append(MeetingAttendee(meeting=draft, user_id=partner_id, role=role))
            listed.add(partner_id)
    MeetingAttendee.objects.bulk_create(rows)


@transaction.atomic
def start(leader, *, meeting_type, employee=None, team=None, started_at=None, frequency='') -> tuple:
    """``(meeting, created)``. Starting twice on one day opens the meeting already started."""
    if not (_is_line_manager(leader) or _is_manager_with_reports(leader, meeting_type)):
        raise PermissionDenied('Only a Line Manager, or a Manager with direct reports, can start this meeting.')
    lock_person(leader.pk)  # a task added meanwhile must be asked about
    now = timezone.now()
    started_at = started_at or now
    if started_at > now:
        raise ValidationError({'started_at': 'A meeting cannot start in the future.'})
    _check_target(leader, meeting_type, employee, team)
    occurred_on = started_at.astimezone(business_tz()).date()
    refuse_closed_year(occurred_on)
    too_old = past_entry_error(occurred_on)
    if too_old:
        raise ValidationError({'started_at': too_old})
    draft = Meeting(
        meeting_type=meeting_type, organizer=leader, recorded_by=leader, counterparty=employee, team=team,
        occurred_on=occurred_on, template_version=TEMPLATE_VERSION, started_at=started_at)
    existing = _existing(draft)
    if existing:
        return existing, False
    members = list(squad_members(leader)) if definition_of(meeting_type).has_attendance else []
    draft.minutes_due_at = minutes_due_at(started_at)
    draft.followup_version = 1
    if meeting_type == 'team_meeting':
        # Entered after its deadline: one more working day to write it. The KPI keeps the first.
        draft.release_due_at = (
            draft.minutes_due_at if draft.minutes_due_at > now else minutes_due_at(now))
    draft.frequency = frequency or _planned_frequency(leader, employee)
    draft.header = _header(leader, employee, team, members)
    # The rotating topic left the squad form (owner ruling 2026-12-31): a new meeting has no box for it.
    draft.sections = {key: [] for key in section_keys(meeting_type) if not key.startswith('topic_')}
    draft.template_text = newest(meeting_type)
    try:
        with transaction.atomic():
            _create(draft, members)
    except IntegrityError:
        # Another request saved the same meeting after we looked.
        existing = _existing(draft)
        if existing is None:
            raise
        return existing, False
    return draft, True


def _save_details(meeting, changes) -> None:
    row = getattr(meeting, definition_of(meeting.meeting_type).detail_relation)
    serializer_class = DETAIL_SERIALIZERS[meeting.meeting_type]
    unknown = sorted(str(key) for key in set(changes) - set(serializer_class.Meta.fields))
    if unknown:
        raise ValidationError({'details': {key: 'This meeting has no such field.' for key in unknown}})
    serializer = serializer_class(row, data=changes, partial=True)
    if not serializer.is_valid():
        raise ValidationError({'details': serializer.errors})
    serializer.save()


def _new_attendee_role(meeting, user_id):
    """The role in which ``user_id`` may be added today, or None."""
    for role, partner_id in current_partner_ids(meeting.organizer).items():
        if user_id == partner_id:
            return role
    if (definition_of(meeting.meeting_type).has_attendance
            and squad_members(meeting.organizer, meeting.team).filter(pk=user_id).exists()):
        return 'member'
    return None


def _save_attendance(meeting, changes) -> None:
    listed = {row.user_id: row for row in meeting.attendees.all()}
    for change in changes:
        row = listed.get(change['user'])
        if row is None:
            role = _new_attendee_role(meeting, change['user'])
            if role is None:
                raise ValidationError({'attendance': (
                    'Only a current squad member, your HBPR or your Project Manager can be listed.')})
            row = MeetingAttendee(meeting=meeting, user_id=change['user'], role=role)
        row.attended = change.get('attended', row.attended)
        if row.attended is False:
            row.absence_reason = change.get('absence_reason', row.absence_reason)
        elif change.get('absence_reason'):
            raise ValidationError({'attendance': 'Only an absent person has a reason.'})
        else:
            row.absence_reason = ''
        row.save()


def _check_pm_note(meeting, note) -> None:
    if not definition_of(meeting.meeting_type).has_pm_note:
        raise ValidationError({'pm_note': 'Only a squad meeting has a note for the Project Manager.'})
    if note and note != meeting.pm_note:
        error = pm_note_error(meeting.organizer, meeting.occurred_on)
        if error:
            raise ValidationError({'pm_note': error})


def update(meeting, changes) -> None:
    """Save the changed fields of a meeting whose row the caller has locked."""
    if 'sections' in changes:
        meeting.sections = {**(meeting.sections or {}), **clean_sections(meeting.meeting_type, changes['sections'])}
    if 'pm_note' in changes:
        _check_pm_note(meeting, changes['pm_note'])
        meeting.pm_note = changes['pm_note']
    if 'onboarding_discussed' in changes:
        if changes['onboarding_discussed'] and not definition_of(meeting.meeting_type).has_onboarding:
            raise ValidationError(
                {'onboarding_discussed': 'Only a 1-on-1 meeting can be an onboarding meeting.'})
        meeting.onboarding_discussed = changes['onboarding_discussed']
    meeting.frequency = changes.get('frequency', meeting.frequency)
    if 'details' in changes:
        _save_details(meeting, changes['details'])
    if 'attendance' in changes:
        _save_attendance(meeting, changes['attendance'])
    meeting.revision += 1
    meeting.save(update_fields=[
        'sections', 'pm_note', 'onboarding_discussed', 'frequency', 'revision', 'updated_at'])


def share(meeting, project_manager=None, at=None) -> None:
    """Give the readers the minutes as they are now. No text comes from the client.

    ``project_manager`` is who reads squad minutes with the squad, when one is paired."""
    frozen = meeting_release.locked(meeting, at)
    if frozen:
        # The released copy, never one built again from tasks and names that have moved on.
        minutes = meeting.release_minutes if meeting.finalised_at else None
        if not minutes:
            raise ValidationError({'detail': f'{meeting_release.LOCKED} It was not complete, so it was not released.'})
    else:
        if unreviewed(meeting).exists():
            raise ValidationError({'detail': 'Review every carried task before sharing.'})
        minutes = build_minutes(meeting)
    if not any(section['bullets'] for section in minutes['sections']) and not minutes['action_items']:
        raise ValidationError({'detail': 'There is nothing to share yet. Write a point or add a task.'})
    now = timezone.now()
    meeting.published_minutes = minutes
    meeting.shared_summary = as_text(for_reader(minutes, own_audience(meeting)))
    meeting.partner_summary = as_text(for_reader(minutes, 'partner'))
    meeting.shared_at = now
    meeting.first_shared_at = meeting.first_shared_at or now  # the deadline counts the first share
    meeting.summary_open_to_participants = True
    meeting.save(update_fields=[
        'published_minutes', 'shared_summary', 'partner_summary', 'shared_at', 'first_shared_at', 'summary_open_to_participants',
        'updated_at'])
    meeting_release.refresh(meeting, at)
    if definition_of(meeting.meeting_type).held_with == SQUAD and not meeting_release.enrolled(meeting):
        give_squad_minutes(meeting, project_manager)


def final_months(leader_id):
    """The months whose scorecard is final. A meeting may still be entered there, but never deleted."""
    return ScorecardMonthSnapshot.objects.filter(leader=leader_id)


def start_options(leader) -> dict:
    """What the start dialog must know: whether there is a squad and the final months."""
    return {
        'has_squad_members': squad_members(leader).exists(),
        'final_months': list(final_months(leader.id).order_by('month').values_list('month', flat=True)),
    }


def discard_error(meeting) -> str | None:
    """Why this meeting, old or template, can no longer be deleted; None when it can."""
    if meeting.shared_at or meeting.finalised_at:
        return 'This meeting was shared, so it can no longer be deleted.'
    month = meeting.occurred_on.replace(day=1)
    if final_months(meeting.organizer_id).filter(month=month).exists():
        return f'The scorecard of {month:%B %Y} is final, so its meetings can no longer be deleted.'
    return closed_year_error(meeting.occurred_on)


def same_target(meeting):
    """The template meetings of this Line Manager that may list an item of this one, itself included:
    with the same person, or for a squad meeting all of them, old per-team ones too."""
    return Meeting.objects.filter(
        organizer=meeting.organizer_id, meeting_type=meeting.meeting_type, counterparty=meeting.counterparty_id,
        template_version__gte=1)


def _keepers(meeting, item):
    """The other meetings that list ``item`` when one of them was shared, so it must stay; else None."""
    others = meetings_listing(item).exclude(pk=meeting.pk)
    return others if others.filter(MEETING_HELD).exists() else None


def discard_preview(meeting) -> dict:
    """What ``discard`` would do now, by the text of the items."""
    preview = {'reason': discard_error(meeting), 'deleted': [], 'kept': [], 'reopened': []}
    opened = MeetingActionItem.objects.filter(
        Q(closed_in__isnull=True) | Q(closed_in=meeting), opened_in=meeting).select_related('opened_in')
    for item in opened:
        preview['deleted' if _keepers(meeting, item) is None else 'kept'].append(item.text)
    # An item opened here and closed here is in the lists above.
    preview['reopened'] = [item.text for item in meeting.items_closed.all() if item.opened_in_id != meeting.pk]
    return preview


def discard(meeting) -> None:
    """Delete a meeting and what only it brought, but no item that a shared meeting lists.

    The caller has locked ``same_target(meeting)``, so none of them is shared meanwhile.
    """
    items = MeetingActionItem.objects.select_for_update()
    for item in items.filter(closed_in=meeting):
        put_back(item)
    # After the loop above, an item still closed in a meeting was closed in another one.
    for item in items.filter(opened_in=meeting, closed_in__isnull=True):
        others = _keepers(meeting, item)
        if others is None:
            item.delete()
        elif item.employee_id or item.for_squad:
            # Without a first meeting it would also appear in the meetings before this one.
            item.opened_in = others.order_by('occurred_on').first()
            item.revision += 1
            item.save()
    meeting.delete()


def confidential_block(meeting) -> MeetingConfidential:
    """The stored block, or an unsaved empty one: looking creates nothing."""
    if not definition_of(meeting.meeting_type).has_private_notes:
        raise ValidationError({'detail': 'Only a 1-on-1 has confidential notes.'})
    return MeetingConfidential.objects.filter(meeting=meeting).first() or MeetingConfidential(meeting=meeting)


def update_confidential(block, changes) -> None:
    # The meeting itself is not touched: its answers must not say that this block exists.
    for field, value in changes.items():
        setattr(block, field, value)
    block.revision += 1
    block.save()
