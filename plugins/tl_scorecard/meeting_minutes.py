"""The minutes of a template meeting: what is stored at a share and who reads which version.

The confidential block, ``notes``, ``pm_note`` and the onboarding flag never enter the
minutes, so nothing here may read them. ``build_minutes`` is the partner version (it holds
the escalation flag); give a reader only ``for_reader(...)`` or what is made of it:
``as_text`` and ``shared_view``.
"""
from datetime import date

from .meeting_actions import items_for
from .meeting_template import texts_of
from .meeting_types import EMPLOYEE, SQUAD, definition_of
from .models import FREQUENCY_CHOICES, MeetingActionItem, MeetingActionReview, MeetingAttendee
from .names import display_name

# The employee of a 1-on-1 reads only its tasks (owner ruling 2026-12-29). `EMPLOYEE` stays the
# author's copy of it.
TASKS = 'tasks'
# Squad colleagues learn that someone was away, never why; the author and the HBPR still do.
MEMBERS = 'members'
AUDIENCES = (EMPLOYEE, SQUAD, 'partner', TASKS, MEMBERS)
# A whitelist: something added to the stored copy later reaches a reader only by a decision here.
_READER_KEYS = (
    'version', 'meeting_type', 'date', 'frequency', 'header', 'detail', 'attendance', 'sections', 'action_items',
    'revision')
_ITEM_KEYS = ('text', 'owner', 'due_date', 'status')
# `user`, the identifier stored beside the name, is for the server only.
_ATTENDANCE_KEYS = ('name', 'role', 'attended', 'absence_reason')


def _sections(meeting, detail) -> list:
    """A list with its headings, so the stored copy keeps the order and the wording it was shared with."""
    stored = meeting.sections or {}
    chosen = f"topic_{detail.get('topic_type')}"
    return [
        {'key': key, 'heading': section['heading'], 'bullets': list(stored.get(key) or [])}
        for section in texts_of(meeting)['sections']
        if not (key := section['key']).startswith('topic_') or key == chosen]


def _action_items(meeting) -> list:
    """The tasks as this meeting left them. For a carried one that is its review, not the task today."""
    reviews = {row.item_key: row for row in meeting.action_reviews.exclude(outcome='pending')}
    listed = list(items_for(meeting))
    # Closed since, by dropping it: an earlier meeting must not hand it out as done.
    dropped = set(MeetingActionReview.objects.filter(
        item_key__in=[item.pk for item in listed if item.status == 'closed'], outcome='dropped',
    ).values_list('item_key', flat=True))
    items = []
    for item in listed:
        row = reviews.get(item.pk)
        status = 'dropped' if item.pk in dropped else item.status
        if row:
            status = {'done': 'closed', 'still_open': row.status, 'dropped': 'dropped'}[row.outcome]
        items.append({
            'text': item.text, 'owner': display_name(item.owner),
            'due_date': item.due_date.isoformat() if item.due_date else None,
            'status': status, 'escalate': item.escalate,
            **({'reason': row.reason} if row and row.reason else {}),
        })
    return items


def build_minutes(meeting) -> dict:
    """Plain JSON with everything the minutes show. Holds the escalation flag."""
    definition = definition_of(meeting.meeting_type)
    row = getattr(meeting, definition.detail_relation, None)
    detail = {field.name: getattr(row, field.name) for field in definition.details} if row else {}
    return {
        'version': meeting.template_version,
        'meeting_type': meeting.meeting_type,
        'date': meeting.occurred_on.isoformat(),
        'frequency': meeting.frequency,
        'header': meeting.header or {},
        'detail': detail,
        'attendance': [
            {
                'user': attendee.user_id, 'name': display_name(attendee.user), 'role': attendee.role, 'attended': attendee.attended,
                'absence_reason': attendee.absence_reason,
            }
            for attendee in meeting.attendees.select_related('user').order_by('id')
        ],
        'sections': _sections(meeting, detail),
        'action_items': _action_items(meeting),
        'revision': meeting.revision,
    }


def _attendance(minutes) -> list:
    return [{key: row[key] for key in _ATTENDANCE_KEYS if key in row} for row in minutes.get('attendance', [])]


def without_retired(minutes) -> dict:
    """A copy to compare with another: without the typed fields that have left ``meeting_types.py``
    since it was shared, and without the attendee identifiers, which not every stored copy has."""
    names = {field.name for field in definition_of(minutes['meeting_type']).details}
    detail = {key: value for key, value in minutes.get('detail', {}).items() if key in names}
    return {**minutes, 'detail': detail, 'attendance': _attendance(minutes)}


def for_reader(minutes, audience) -> dict:
    """The version ``audience`` may read. Only a partner (the PM) sees what is escalated and
    the typed fields that are not ``public`` in ``meeting_types.py``, such as the allocation."""
    if audience not in AUDIENCES:
        raise ValueError(f'Unknown audience: {audience!r}')
    if audience == TASKS:
        return {
            'tasks_only': True, 'meeting_type': minutes['meeting_type'], 'date': minutes['date'], 'frequency': '',
            'header': {key: value for key, value in minutes.get('header', {}).items() if key == 'employee'},
            'detail': {}, 'attendance': [], 'sections': [],
            'action_items': [
                {key: item[key] for key in _ITEM_KEYS if key in item} for item in minutes.get('action_items', [])
                if item['status'] != 'dropped'],
        }
    item_keys = (*_ITEM_KEYS, 'escalate') if audience == 'partner' else _ITEM_KEYS
    version = {key: minutes[key] for key in _READER_KEYS if key in minutes}
    version['attendance'] = _attendance(minutes)
    if audience == MEMBERS:
        for row in version['attendance']:
            row.pop('absence_reason', None)
    version['action_items'] = [
        {key: item[key] for key in item_keys if key in item} for item in minutes.get('action_items', [])]
    readable = {
        field.name for field in definition_of(minutes['meeting_type']).details if field.public or audience == 'partner'}
    version['detail'] = {key: value for key, value in minutes.get('detail', {}).items() if key in readable}
    return version


def _facts(minutes) -> list:
    """The typed fields that were filled in, as (label, value) in words."""
    pairs = [
        (field.label, field.text(minutes['detail'][field.name]))
        for field in definition_of(minutes['meeting_type']).details
        if minutes['detail'].get(field.name) not in (None, '')]
    return [(label, value) for label, value in pairs if value]


def _role(row):
    # The stored code is `hrbp`; the word on screen is HBPR (item 52).
    return {'hrbp': 'HBPR', 'project_manager': 'Project Manager', 'observer': 'Observer'}.get(row['role'])


def _presence(row):
    if row['attended'] is None:
        return None
    if row['attended']:
        return 'present'
    reason = dict(MeetingAttendee.ABSENCE_REASON_CHOICES).get(row.get('absence_reason'))
    return 'absent' + (f' ({reason})' if reason else '')


def _sentence(words):
    return words and words[0].upper() + words[1:]


def _attendance_line(row) -> str:
    role, presence = _role(row), _presence(row)
    return f"- {row['name']}" + (f' ({role})' if role else '') + (f': {presence}' if presence else '')


def _item_status(item):
    return {**dict(MeetingActionItem.STATUS_CHOICES), 'dropped': 'Dropped'}.get(item['status'])


def _item_line(item) -> str:
    due = item['due_date'] and f"due {date.fromisoformat(item['due_date']):%d/%m/%Y}"
    parts = [item['text'], item['owner'], due,
             _item_status(item),
             'for PM' if item.get('escalate') else None]
    return '- ' + ' | '.join(part for part in parts if part)


def as_text(minutes) -> str:
    """Headings and lines. My Records, the PM, the HBPR and the year archive read only this text, so
    it also holds the pulse and load. Give it a ``for_reader`` version: it prints what it gets."""
    if minutes.get('tasks_only'):
        return _blocks_text([
            (heading, [_item_line(item) for item in items])
            for heading, items in zip(('Done', 'Next action points'), split_tasks(minutes['action_items']))])
    blocks = [
        ('Summary', [f'{label}: {value}' for label, value in _facts(minutes)]),
        ('Attendance', [_attendance_line(row) for row in minutes['attendance']]),
    ]
    blocks += [
        (section['heading'], [f'- {bullet}' for bullet in section['bullets']]) for section in minutes['sections']]
    blocks.append(('Action items', [_item_line(item) for item in minutes['action_items']]))
    return _blocks_text(blocks)


def split_tasks(items) -> tuple:
    """(done, still to do), for the stored status codes and for their words."""
    done = ('closed', 'Closed')
    return ([i for i in items if i['status'] in done], [i for i in items if i['status'] not in done])


def _blocks_text(blocks) -> str:
    return '\n\n'.join('\n'.join([heading, *lines]) for heading, lines in blocks if lines)


def live_facts(meeting) -> list:
    """The typed fields as they are now, in words. For the author's own screens only."""
    definition = definition_of(meeting.meeting_type)
    row = getattr(meeting, definition.detail_relation, None)
    if row is None:
        return []
    detail = {field.name: getattr(row, field.name) for field in definition.details}
    return [{'label': label, 'value': value}
            for label, value in _facts({'meeting_type': meeting.meeting_type, 'detail': detail})]


def _frequency(minutes):
    # A copy shared before this was kept does not know it; the meeting's live value may have changed since.
    if 'frequency' not in minutes:
        return 'Not recorded'
    return dict(FREQUENCY_CHOICES).get(minutes['frequency'], '')


def _holder(meeting) -> dict:
    """The leader who held it and nobody else, under the title the stored header gave them."""
    name = display_name(meeting.organizer)
    stored = (meeting.published_minutes or {}).get('header', {})
    held_as_manager = stored.get('manager') == name and stored.get('line_manager') != name
    return {'manager' if held_as_manager else 'line_manager': name}


def copy_for(meeting, audience):
    """The stored copy ``audience`` reads. A partner of a squad report released by time gets the
    released one, and nothing before the deadline."""
    if audience == 'partner' and meeting.release_due_at:
        return meeting.release_minutes if meeting.finalised_at else None
    return meeting.published_minutes


def shared_view(meeting, audience, reasons=False):
    """The shared minutes in words, for a page, a copy or a PDF; None for an old or unshared meeting.

    Every door that shows minutes answers with this, so the browser needs no labels of its own and
    never builds minutes from the live text. ``audience`` as in ``for_reader``. ``reasons`` adds why a
    task is unfinished, which only the Project Manager's pages ask for.
    """
    stored_copy = copy_for(meeting, audience)
    if not stored_copy:
        return None
    minutes = for_reader(stored_copy, audience)
    return {
        'meeting_type': minutes['meeting_type'],
        'date': minutes['date'],
        'frequency': _frequency(minutes),
        'header': {**minutes['header'], **_holder(meeting)} if minutes.get('tasks_only') else minutes['header'],
        'summary': [{'label': label, 'value': value} for label, value in _facts(minutes)],
        'attendance': [
            {'name': row['name'], 'role': _role(row), 'status': _sentence(_presence(row))}
            for row in minutes['attendance']],
        'sections': [section for section in minutes['sections'] if section['bullets']],
        'action_items': [
            {**item, 'status': _item_status(item),
             **({'reason': stored['reason']} if reasons and stored.get('reason') else {})}
            for item, stored in zip(minutes['action_items'], stored_copy.get('action_items', []))],
        **({'tasks_only': True} if minutes.get('tasks_only') else {}),
    }


def shared_text(meeting, stored, audience) -> str:
    """The text a reader gets for ``stored``, one of the two text columns. A template meeting's is made
    again from its stored copy, so a field retired since the share is not in it. Nothing is written."""
    if not stored:
        return stored
    stored_copy = copy_for(meeting, audience)
    if stored_copy:
        return as_text(for_reader(stored_copy, audience))
    return '' if audience == 'partner' and meeting.release_due_at else stored


def own_audience(meeting) -> str:
    """The version for the people the meeting was held with. Its author reads, copies and prints it too."""
    return definition_of(meeting.meeting_type).held_with


def member_audience(meeting) -> str:
    """The version for the people the meeting was held with, on their own pages."""
    held_with = own_audience(meeting)
    return TASKS if held_with == EMPLOYEE else MEMBERS
