"""The minutes of a template meeting: what is stored at a share and who reads which version.

The confidential block, ``notes``, ``pm_note`` and the onboarding flag never enter the
minutes, so nothing here may read them. ``build_minutes`` is the partner version (it holds
the escalation flag); give a reader only ``for_reader(...)``.
"""
from .meeting_actions import items_for
from .meeting_template import SECTIONS
from .models import MeetingActionItem, MeetingAttendee, OneOnOneDetail, TeamMeetingDetail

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


def _name(user):
    return (user.get_full_name() or user.username) if user else None


def _sections(meeting, detail) -> list:
    """A list with its headings, so the stored copy keeps the order and the wording it was shared with."""
    stored = meeting.sections or {}
    headings = SECTIONS[meeting.meeting_type]
    keys = list(headings)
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
                'name': _name(attendee.user), 'role': attendee.role, 'attended': attendee.attended,
                'absence_reason': attendee.absence_reason,
            }
            for attendee in meeting.attendees.select_related('user').order_by('id')
        ],
        'sections': _sections(meeting, detail),
        'action_items': [
            {
                'text': item.text, 'owner': _name(item.owner),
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


def _detail_lines(minutes) -> list:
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
    return [f'{label}: {value}' for label, value in pairs if value not in (None, '')]


def _attendance_line(row) -> str:
    # The stored code is `hrbp`; the word on screen is HBPR (item 52).
    role = {'hrbp': 'HBPR', 'project_manager': 'Project Manager', 'observer': 'Observer'}.get(row['role'])
    line = f"- {row['name']}" + (f' ({role})' if role else '')
    if row['attended'] is None:
        return line
    if row['attended']:
        return f'{line}: present'
    reason = dict(MeetingAttendee.ABSENCE_REASON_CHOICES).get(row['absence_reason'])
    return f'{line}: absent' + (f' ({reason})' if reason else '')


def _item_line(item) -> str:
    parts = [item['text'], item['owner'], f"due {item['due_date']}" if item['due_date'] else None,
             dict(MeetingActionItem.STATUS_CHOICES).get(item['status']),
             'for PM/HBPR' if item.get('escalate') else None]
    return '- ' + ' | '.join(part for part in parts if part)


def as_text(minutes) -> str:
    """Headings and lines. My Records, the PM, the HBPR and the year archive read only this text, so
    it also holds the pulse and load. Give it a ``for_reader`` version: it prints what it gets."""
    blocks = [
        ('Summary', _detail_lines(minutes)),
        ('Attendance', [_attendance_line(row) for row in minutes['attendance']]),
    ]
    blocks += [
        (section['heading'], [f'- {bullet}' for bullet in section['bullets']]) for section in minutes['sections']]
    blocks.append(('Action items', [_item_line(item) for item in minutes['action_items']]))
    return '\n\n'.join('\n'.join([heading, *lines]) for heading, lines in blocks if lines)
