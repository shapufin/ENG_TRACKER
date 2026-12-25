"""The wording of a template meeting and what may be stored in its sections.

The keys, their number and their order are fixed in ``meeting_types.py``, with the original
words. An admin may publish others (``MeetingTemplateText``).
"""
from django.db import IntegrityError, transaction
from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from .meeting_types import definition_of
from .models import MeetingTemplateText

MAX_BULLETS = 12
MAX_BULLET_LENGTH = 500
MAX_HEADING_LENGTH = 80
MAX_HINT_LENGTH = 200
MAX_QUESTIONS = 8
MAX_QUESTION_LENGTH = 300


def template_texts(meeting_type) -> dict:
    """The original wording around the fields. ``guide`` is None for a squad meeting."""
    definition = definition_of(meeting_type)
    return {
        'sections': [
            {'key': key, 'heading': heading, 'hint': definition.hints[key]}
            for key, heading in definition.sections.items()
        ],
        'guide': definition.guide,
    }


def texts_in_use(meeting_type, row) -> dict:
    """The words of ``row``, or the original ones without it. A section that is newer than the
    row has its original words, so old wording still works; the row itself never changes."""
    original = template_texts(meeting_type)
    if row is None:
        return original
    published = {section['key']: section for section in row.texts['sections']}
    return {**row.texts, 'sections': [published.get(section['key'], section) for section in original['sections']]}


def texts_of(meeting) -> dict:
    """The wording and the sections this meeting was started with, whatever came since."""
    texts = texts_in_use(meeting.meeting_type, meeting.template_text)
    if not meeting.sections:
        return texts
    return {**texts, 'sections': [section for section in texts['sections'] if section['key'] in meeting.sections]}


def newest(meeting_type):
    return MeetingTemplateText.objects.filter(meeting_type=meeting_type).order_by('-version').first()


def _one_line(value, max_length, *, required=False) -> str:
    # A line break in a heading would look like a second heading in the minutes.
    text = ' '.join(value.split()) if isinstance(value, str) else value
    return serializers.CharField(allow_blank=not required, max_length=max_length).run_validation(text)


def clean_texts(meeting_type, sections, guide) -> dict:
    """Published wording, tidied and in the fixed order. Every key must be there, and no other."""
    keys, groups = section_keys(meeting_type), definition_of(meeting_type).guide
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
    if groups is None:
        if guide is not None:
            raise ValidationError({'guide': 'Only a 1-on-1 has a question guide.'})
        return texts
    if (not isinstance(guide, dict) or set(guide) != set(groups)
            or any(not isinstance(questions, list) for questions in guide.values())):
        raise ValidationError({'guide': 'Send the questions of every month, of odd months and of even months.'})
    texts['guide'] = {}
    for group in groups:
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
    return tuple(definition_of(meeting_type).sections)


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
    unknown = sorted(str(key) for key in set(data) - set(section_keys(meeting_type)))
    if unknown:
        raise ValidationError({'sections': f"Unknown section: {', '.join(unknown)}."})
    cleaned = {}
    for key, value in data.items():
        try:
            cleaned[key] = _clean_bullets(value)
        except ValidationError as exc:
            raise ValidationError({'sections': {key: exc.detail}}) from exc
    return cleaned
