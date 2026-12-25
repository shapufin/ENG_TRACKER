"""The minutes of a template meeting: what is stored at a share and who reads which version.

The confidential block, ``notes``, ``pm_note`` and the onboarding flag never enter the
minutes, so nothing here may read them. ``build_minutes`` is the partner version (it holds
the escalation flag); give a reader only ``for_reader(...)`` or what is made of it:
``as_text`` and ``shared_view``.
"""
from datetime import date

from .meeting_actions import items_for
from .meeting_template import section_keys, texts_of
from .models import MeetingActionItem, MeetingAttendee, OneOnOneDetail, TeamMeetingDetail
from .names import display_name

AUDIENCES = ('employee', 'squad', 'partner')
_DETAILS = {
    'one_on_one': ('one_on_one_detail', (
        'allocation_status', 'pulse_workload', 'pulse_autonomy', 'pulse_motivation', 'standby_load', 'call_count')),
    'team_meeting': ('team_detail', (
        'topic_type', 'topic_title', 'team_pulse', 'next_topic_type', 'next_presenter', 'next_topic')),
}
# A whitelist: something added to the stored copy later reaches a reader only by a decision here.
_READER_KEYS = (
    'version', 'meeting_type', 'date', 'header', 'detail', 'attendance', 'sections', 'action_items', 'revision')
_ITEM_KEYS = ('text', 'owner', 'due_date', 'status')


def _sections(meeting, detail) -> list:
    """A list with its headings, so the stored copy keeps the order and the wording it was shared with."""
    stored = meeting.sections or {}
    headings = {section['key']: section['heading'] for section in texts_of(meeting)['sections']}
    keys = section_keys(meeting.meeting_type)
    if meeting.meeting_type == 'team_meeting':
        chosen = f"topic_{detail.get('topic_type')}"
        keys = [key for key in keys if not key.startswith('topic_') or key == chosen]
    return [{'key': key, 'heading': headings[key], 'bullets': list(stored.get(key) or [])} for key in keys]


def build_minutes(meeting) -> dict:
    """Plain JSON with everything the minutes show. Holds the escalation flag."""
    relation, fields = _DETAILS[meeting.meeting_type]
    row = getattr(meeting, relation, None)
    detail = {field: getattr(row, field) for field in fields} if row else {}
    return {
        'version': meeting.template_version,
        'meeting_type': meeting.meeting_type,
        'date': meeting.occurred_on.isoformat(),
        'header': meeting.header or {},
        'detail': detail,
        'attendance': [
            {
                'name': display_name(attendee.user), 'role': attendee.role, 'attended': attendee.attended,
                'absence_reason': attendee.absence_reason,
            }
            for attendee in meeting.attendees.select_related('user').order_by('id')
        ],
        'sections': _sections(meeting, detail),
        'action_items': [
            {
                'text': item.text, 'owner': display_name(item.owner),
                'due_date': item.due_date.isoformat() if item.due_date else None,
                'status': item.status, 'escalate': item.escalate,
            }
            for item in items_for(meeting)
        ],
        'revision': meeting.revision,
    }


def for_reader(minutes, audience) -> dict:
    """The version ``audience`` may read. Only a partner (PM or HBPR) sees what is escalated and
    the allocation: an employee never reads "IDLE risk" about themselves (owner ruling Q5)."""
    if audience not in AUDIENCES:
        raise ValueError(f'Unknown audience: {audience!r}')
    item_keys = (*_ITEM_KEYS, 'escalate') if audience == 'partner' else _ITEM_KEYS
    version = {key: minutes[key] for key in _READER_KEYS if key in minutes}
    version['action_items'] = [
        {key: item[key] for key in item_keys if key in item} for item in minutes.get('action_items', [])]
    if audience != 'partner':
        version['detail'] = {
            key: value for key, value in minutes.get('detail', {}).items() if key != 'allocation_status'}
    return version


def _pulse(value):
    return f'{value}/5' if value else None


def _facts(minutes) -> list:
    """The typed fields that were filled in, as (label, value) in words."""
    detail = minutes['detail']
    if minutes['meeting_type'] == 'team_meeting':
        topics = dict(TeamMeetingDetail.TOPIC_CHOICES)
        pairs = [
            ('Team pulse', _pulse(detail.get('team_pulse'))),
            ('Topic type', topics.get(detail.get('topic_type'))),
            ('Topic', detail.get('topic_title')),
            ('Next topic type', topics.get(detail.get('next_topic_type'))),
            ('Next presenter', detail.get('next_presenter')),
            ('Next topic', detail.get('next_topic')),
        ]
    else:
        workload = _pulse(detail.get('pulse_workload'))
        pairs = [
            ('Allocation', dict(OneOnOneDetail.ALLOCATION_CHOICES).get(detail.get('allocation_status'))),
            # The one scale where a high number is bad (owner ruling Q4), so the text says it.
            ('Workload pulse', workload and f'{workload} (5 = too much)'),
            ('Autonomy pulse', _pulse(detail.get('pulse_autonomy'))),
            ('Motivation pulse', _pulse(detail.get('pulse_motivation'))),
            ('Standby and overtime load', dict(OneOnOneDetail.LOAD_CHOICES).get(detail.get('standby_load'))),
            ('Approximate number of calls', detail.get('call_count')),
        ]
    return [(label, str(value)) for label, value in pairs if value not in (None, '')]


def _role(row):
    # The stored code is `hrbp`; the word on screen is HBPR (item 52).
    return {'hrbp': 'HBPR', 'project_manager': 'Project Manager', 'observer': 'Observer'}.get(row['role'])


def _presence(row):
    if row['attended'] is None:
        return None
    if row['attended']:
        return 'present'
    reason = dict(MeetingAttendee.ABSENCE_REASON_CHOICES).get(row['absence_reason'])
    return 'absent' + (f' ({reason})' if reason else '')


def _sentence(words):
    return words and words[0].upper() + words[1:]


def _attendance_line(row) -> str:
    role, presence = _role(row), _presence(row)
    return f"- {row['name']}" + (f' ({role})' if role else '') + (f': {presence}' if presence else '')


def _item_status(item):
    return dict(MeetingActionItem.STATUS_CHOICES).get(item['status'])


def _item_line(item) -> str:
    due = item['due_date'] and f"due {date.fromisoformat(item['due_date']):%d/%m/%Y}"
    parts = [item['text'], item['owner'], due,
             _item_status(item),
             'for PM/HBPR' if item.get('escalate') else None]
    return '- ' + ' | '.join(part for part in parts if part)


def as_text(minutes) -> str:
    """Headings and lines. My Records, the PM, the HBPR and the year archive read only this text, so
    it also holds the pulse and load. Give it a ``for_reader`` version: it prints what it gets."""
    blocks = [
        ('Summary', [f'{label}: {value}' for label, value in _facts(minutes)]),
        ('Attendance', [_attendance_line(row) for row in minutes['attendance']]),
    ]
    blocks += [
        (section['heading'], [f'- {bullet}' for bullet in section['bullets']]) for section in minutes['sections']]
    blocks.append(('Action items', [_item_line(item) for item in minutes['action_items']]))
    return '\n\n'.join('\n'.join([heading, *lines]) for heading, lines in blocks if lines)


def shared_view(meeting, audience):
    """The shared minutes in words, for a page, a copy or a PDF; None for an old or unshared meeting.

    Every door that shows minutes answers with this, so the browser needs no labels of its own and
    never builds minutes from the live text. ``audience`` as in ``for_reader``.
    """
    if not meeting.published_minutes:
        return None
    minutes = for_reader(meeting.published_minutes, audience)
    return {
        'meeting_type': minutes['meeting_type'],
        'date': minutes['date'],
        'header': minutes['header'],
        'summary': [{'label': label, 'value': value} for label, value in _facts(minutes)],
        'attendance': [
            {'name': row['name'], 'role': _role(row), 'status': _sentence(_presence(row))}
            for row in minutes['attendance']],
        'sections': [section for section in minutes['sections'] if section['bullets']],
        'action_items': [{**item, 'status': _item_status(item)} for item in minutes['action_items']],
    }


def own_audience(meeting) -> str:
    """The version for the people the meeting was held with. Its author reads, copies and prints it too."""
    return 'employee' if meeting.meeting_type == 'one_on_one' else 'squad'
