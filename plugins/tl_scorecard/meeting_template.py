"""The sections of a template meeting: which exist, their wording and what may be stored."""
from rest_framework import serializers
from rest_framework.exceptions import ValidationError

MAX_BULLETS = 12
MAX_BULLET_LENGTH = 500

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
    """What the live page shows around the fields. ``guide`` is None for a squad meeting."""
    return {
        'sections': [
            {'key': key, 'heading': heading, 'hint': HINTS[meeting_type][key]}
            for key, heading in SECTIONS[meeting_type].items()
        ],
        'guide': QUESTION_GUIDE if meeting_type == 'one_on_one' else None,
    }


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
