"""What each type of live meeting is: the one place to look a type up.

A type that is not here has no live page. ``definition_of`` raises on it, so it can never be
handled as another type by an ``else``. Old rows (``template_version`` 0) do not need a definition.
"""
from collections.abc import Callable, Mapping
from dataclasses import dataclass

from .models import OneOnOneDetail, TeamMeetingDetail

EMPLOYEE, SQUAD = 'employee', 'squad'


@dataclass(frozen=True)
class DetailField:
    """A typed field that enters the minutes. Only the partner version (PM, HBPR) has it, unless
    ``public``: then the employee or the squad reads it too."""
    name: str
    label: str
    text: Callable = str  # the value in words; None leaves it out
    public: bool = False


@dataclass(frozen=True)
class MeetingType:
    """No defaults: a new type must answer every question."""
    code: str
    noun: str
    # Who it is held with. They read the minutes in this version (``meeting_minutes.AUDIENCES``).
    held_with: str
    # The link to them on ``Meeting``, and on ``MeetingActionItem``.
    target_field: str
    item_field: str
    # The headings, in order; a squad meeting shows one ``topic_*``, but both keep their own text.
    sections: Mapping[str, str]
    hints: Mapping[str, str]
    # Questions of every month, odd and even months; None = no question guide.
    guide: Mapping[str, list] | None
    detail_model: type
    detail_relation: str
    details: tuple[DetailField, ...]
    # Who may be given the minutes by hand.
    hand_share_roles: tuple[str, ...]
    has_attendance: bool
    has_private_notes: bool
    has_pm_note: bool
    has_onboarding: bool


def _pulse(value):
    return f'{value}/5'


def _workload(value):
    # The one scale where a high number is bad (owner ruling Q4), so the text says it.
    return f'{_pulse(value)} (5 = too much)'


def _choice(choices):
    return dict(choices).get


_TOPIC = _choice(TeamMeetingDetail.TOPIC_CHOICES)

# The words are those of the owner's two Word files, with the names used on screen (item 52).
# Hints and questions help the Line Manager while writing and never enter the minutes.
MEETING_TYPES = {definition.code: definition for definition in (
    MeetingType(
        code='one_on_one',
        noun='1-on-1',
        held_with=EMPLOYEE,
        target_field='counterparty',
        item_field='employee',
        sections={
            'workload': 'Workload, Standby & EPR Evidence',
            'blockers': 'Blockers, Friction & Support',
            'growth': 'Two-Way Feedback & Growth',
        },
        hints={
            'workload': (
                'Daily BAU vs. out-of-hours calls; 1 task completed autonomously this month as EPR evidence (4 min)'),
            'blockers': (
                'Client/Manager blockers, compliance with overtime compensation/rest rules, '
                'items Line Manager needs to escalate (4 min)'),
            'growth': (
                '1 strength + 1 improvement area from Line Manager/Manager; employee feedback for Line Manager; '
                'training/certification/goal progress (4 min)'),
        },
        guide={
            'core': [
                'How were standby and overtime this month \u2014 real emergencies or recurring unresolved issues?',
                'Is there any blocker with the client or Manager that I should step in to resolve?',
            ],
            'odd': [
                'Which technical task or incident did you handle autonomously this month that we should log for EPR?',
                'Are you still learning new technologies on this account, or has it turned into routine tickets?',
            ],
            'even': [
                'If you were in my shoes, what is the first thing you would change to stay 100% motivated '
                'over the next 12 months?',
                'How can I support you better as your Line Manager next month?',
            ],
        },
        detail_model=OneOnOneDetail,
        detail_relation='one_on_one_detail',
        details=(
            # An employee never reads "IDLE risk" about themselves (owner ruling Q5).
            DetailField('allocation_status', 'Allocation', _choice(OneOnOneDetail.ALLOCATION_CHOICES)),
            DetailField('pulse_workload', 'Workload pulse', _workload, public=True),
            DetailField('pulse_autonomy', 'Autonomy pulse', _pulse, public=True),
            DetailField('pulse_motivation', 'Motivation pulse', _pulse, public=True),
            DetailField(
                'standby_load', 'Standby and overtime load', _choice(OneOnOneDetail.LOAD_CHOICES), public=True),
            DetailField('call_count', 'Approximate number of calls', public=True),
        ),
        hand_share_roles=('project_manager', 'hbpr'),
        has_attendance=False,
        has_private_notes=True,
        has_pm_note=False,
        has_onboarding=True,
    ),
    MeetingType(
        code='team_meeting',
        noun='squad meeting',
        held_with=SQUAD,
        target_field='team',
        item_field='team',
        sections={
            'priorities': 'Priorities & Allocations',
            'standby': 'Standby, Blockers & Backup',
            'topic_knowledge': 'Rotating Topic',
            'topic_improvement': 'Rotating Topic',
        },
        hints={
            'priorities': (
                'Company/PM updates; which clients are entering critical phases (migrations/upgrades) '
                'or showing IDLE risk? (5 min)'),
            'standby': (
                'Who had heavy standby/overtime call load and needs backup? '
                'What client/Manager blockers require Line Manager escalation? (10 min)'),
            'topic_knowledge': '1 team member shares 1 incident, script, or lesson learned. (10 min)',
            'topic_improvement': '1 process/runbook to improve + quick team pulse (1\u20135 in chat). (10 min)',
        },
        guide=None,
        detail_model=TeamMeetingDetail,
        detail_relation='team_detail',
        details=(
            DetailField('team_pulse', 'Team pulse', _pulse, public=True),
            DetailField('topic_type', 'Topic type', _TOPIC, public=True),
            DetailField('topic_title', 'Topic', public=True),
            DetailField('next_topic_type', 'Next topic type', _TOPIC, public=True),
            DetailField('next_presenter', 'Next presenter', public=True),
            DetailField('next_topic', 'Next topic', public=True),
        ),
        hand_share_roles=('project_manager',),  # its HBPR reads the shared minutes anyway
        has_attendance=True,
        has_private_notes=False,
        has_pm_note=True,
        has_onboarding=False,
    ),
)}


def definition_of(meeting_type) -> MeetingType:
    try:
        return MEETING_TYPES[meeting_type]
    except KeyError:
        raise ValueError(f'No live meeting of type {meeting_type!r}.') from None
