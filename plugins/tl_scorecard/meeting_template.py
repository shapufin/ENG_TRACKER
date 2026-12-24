"""The sections of a template meeting: which exist, their headings and what may be stored."""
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
