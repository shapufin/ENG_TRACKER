"""The sections of a template meeting: which exist, their wording and what may be stored.

The keys, their number and their order are fixed here. An admin may publish other words
(``MeetingTemplateText``); the ones below are the original, used until then.
"""
from django.db import IntegrityError, transaction
from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from .models import MeetingTemplateText

MAX_BULLETS = 12
MAX_BULLET_LENGTH = 500
MAX_HEADING_LENGTH = 80
MAX_HINT_LENGTH = 200
MAX_QUESTIONS = 8
MAX_QUESTION_LENGTH = 300

# The headings are the owner's wording. A squad meeting shows one topic, but both keep
# their own text, so switching the topic type loses nothing.
SECTIONS = {
    'one_on_one': {
        'workload': 'Workload, Standby & EPR Evidence',
        'blockers': 'Blockers, Friction & Support',
        'growth': 'Two-Way Feedback & Growth',
    },
    'team_meeting': {
        'priorities': 'Priorities & Allocations',
        'standby': 'Standby, Blockers & Backup',
        'topic_knowledge': 'Rotating Topic',
        'topic_improvement': 'Rotating Topic',
    },
}

# Help for the Line Manager while writing. The words of the owner's two Word files, with the
# names used on screen (item 52). Hints and questions never enter the minutes.
HINTS = {
    'one_on_one': {
        'workload': (
            'Daily BAU vs. out-of-hours calls; 1 task completed autonomously this month as EPR evidence (4 min)'),
        'blockers': (
            'Client/Manager blockers, compliance with overtime compensation/rest rules, '
            'items Line Manager needs to escalate (4 min)'),
        'growth': (
            '1 strength + 1 improvement area from Line Manager/Manager; employee feedback for Line Manager; '
            'training/certification/goal progress (4 min)'),
    },
    'team_meeting': {
        'priorities': (
            'Company/PM updates; which clients are entering critical phases (migrations/upgrades) '
            'or showing IDLE risk? (5 min)'),
        'standby': (
            'Who had heavy standby/overtime call load and needs backup? '
            'What client/Manager blockers require Line Manager escalation? (10 min)'),
        'topic_knowledge': '1 team member shares 1 incident, script, or lesson learned. (10 min)',
        'topic_improvement': '1 process/runbook to improve + quick team pulse (1\u20135 in chat). (10 min)',
    },
}
# Every month the core questions, plus those of the odd or even month of the meeting date.
QUESTION_GUIDE = {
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
}


def template_texts(meeting_type) -> dict:
    """The original wording around the fields. ``guide`` is None for a squad meeting."""
    return {
        'sections': [
            {'key': key, 'heading': heading, 'hint': HINTS[meeting_type][key]}
            for key, heading in SECTIONS[meeting_type].items()
        ],
        'guide': QUESTION_GUIDE if meeting_type == 'one_on_one' else None,
    }


def texts_of(meeting) -> dict:
    """The wording this meeting was started with, whatever was published since."""
    return meeting.template_text.texts if meeting.template_text_id else template_texts(meeting.meeting_type)


def newest(meeting_type):
    return MeetingTemplateText.objects.filter(meeting_type=meeting_type).order_by('-version').first()


def _one_line(value, max_length, *, required=False) -> str:
    # A line break in a heading would look like a second heading in the minutes.
    text = ' '.join(value.split()) if isinstance(value, str) else value
    return serializers.CharField(allow_blank=not required, max_length=max_length).run_validation(text)


def clean_texts(meeting_type, sections, guide) -> dict:
    """Published wording, tidied and in the fixed order. Every key must be there, and no other."""
    keys = section_keys(meeting_type)
    if (not isinstance(sections, list) or any(not isinstance(row, dict) for row in sections)
            or sorted(str(row.get('key')) for row in sections) != sorted(keys)
            or any(set(row) != {'key', 'heading', 'hint'} for row in sections)):
        raise ValidationError({'sections': 'Send every section of this template once, with its heading and hint.'})
    rows = {}
    for row in sections:
        try:
            rows[row['key']] = {
                'key': row['key'], 'heading': _one_line(row['heading'], MAX_HEADING_LENGTH, required=True),
                'hint': _one_line(row['hint'], MAX_HINT_LENGTH)}
        except ValidationError as exc:
            raise ValidationError({'sections': {row['key']: exc.detail}}) from exc
    texts = {'sections': [rows[key] for key in keys], 'guide': None}
    if meeting_type != 'one_on_one':
        if guide is not None:
            raise ValidationError({'guide': 'Only a one-on-one has a question guide.'})
        return texts
    if (not isinstance(guide, dict) or set(guide) != set(QUESTION_GUIDE)
            or any(not isinstance(questions, list) for questions in guide.values())):
        raise ValidationError({'guide': 'Send the questions of every month, of odd months and of even months.'})
    texts['guide'] = {}
    for group in QUESTION_GUIDE:
        try:
            questions = [_one_line(question, MAX_QUESTION_LENGTH) for question in guide[group]]
        except ValidationError as exc:
            raise ValidationError({'guide': {group: exc.detail}}) from exc
        texts['guide'][group] = [question for question in questions if question]
        if len(texts['guide'][group]) > MAX_QUESTIONS:
            raise ValidationError({'guide': {group: f'Use at most {MAX_QUESTIONS} questions.'}})
    return texts


def publish(meeting_type, version, texts, user):
    """The new row, or None when ``version`` is no longer the newest one (0 = the original wording)."""
    last = newest(meeting_type)
    if version != (last.version if last else 0):
        return None
    try:
        with transaction.atomic():
            return MeetingTemplateText.objects.create(
                meeting_type=meeting_type, version=version + 1, texts=texts, published_by=user)
    except IntegrityError:  # published by somebody else after we looked
        return None


def section_keys(meeting_type) -> tuple:
    return tuple(SECTIONS[meeting_type])


def _clean_bullets(value) -> list:
    if not isinstance(value, list):
        raise ValidationError('Send a list of short texts.')
    # The field also refuses characters the database cannot store.
    field = serializers.CharField(allow_blank=True, max_length=MAX_BULLET_LENGTH)
    bullets = []
    for bullet in value:
        if not isinstance(bullet, str):
            raise ValidationError('Every bullet must be text.')
        bullets.append(field.run_validation(bullet))
    bullets = [bullet for bullet in bullets if bullet]
    if len(bullets) > MAX_BULLETS:
        raise ValidationError(f'Use at most {MAX_BULLETS} bullets.')
    return bullets


def clean_sections(meeting_type, data) -> dict:
    """The sections in ``data``, trimmed and without empty bullets. Only the keys that were sent."""
    if not isinstance(data, dict):
        raise ValidationError({'sections': 'Send the sections by name.'})
    unknown = sorted(str(key) for key in set(data) - set(SECTIONS[meeting_type]))
    if unknown:
        raise ValidationError({'sections': f"Unknown section: {', '.join(unknown)}."})
    cleaned = {}
    for key, value in data.items():
        try:
            cleaned[key] = _clean_bullets(value)
        except ValidationError as exc:
            raise ValidationError({'sections': {key: exc.detail}}) from exc
    return cleaned
