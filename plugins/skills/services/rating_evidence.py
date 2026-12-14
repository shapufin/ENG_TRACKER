"""Explicit reviewer confirmations and the evidence they leave on a rating."""
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import APIException, PermissionDenied

from plugins.skills.models import SkillRatingConfirmation, SkillRatingHistory, UserSkill

from .team_query import can_edit_user_skill, visible_user_ids


class RatingChanged(APIException):
    status_code = 409
    default_detail = 'The rating changed. Refresh and try again.'


@transaction.atomic
def confirm_rating(user_skill_id, actor, expected_level):
    rating = get_object_or_404(UserSkill.objects.select_for_update(), pk=user_skill_id)
    # Rechecked under the lock: the links may have moved since the request started.
    if (
        rating.user_id == actor.pk
        or rating.user_id not in visible_user_ids(actor)
        or not can_edit_user_skill(actor, rating)
    ):
        raise PermissionDenied('You cannot confirm this rating.')
    if rating.level != expected_level:
        raise RatingChanged()
    return SkillRatingConfirmation.objects.create(
        user_skill=rating, user_id=rating.user_id, skill_id=rating.skill_id,
        confirmed_by=actor, confirmed_level=rating.level,
    )


def rating_evidence(ratings, as_of):
    """Return ``{rating_id: evidence}`` for current ratings, in two queries.

    ``verified`` is the latest confirmed level, lowered by any later non-self
    level write and capped by the current rating; history can never raise it.
    """
    levels = {rating.pk: rating.level for rating in ratings}
    latest = {}
    for row in SkillRatingConfirmation.objects.filter(
        user_skill_id__in=levels, confirmed_at__lte=as_of,
    ).order_by(
        '-confirmed_at', '-id',
    ).values('user_skill_id', 'confirmed_level', 'confirmed_at'):
        latest.setdefault(row['user_skill_id'], row)

    evidence = {
        pk: {
            'verified': latest[pk]['confirmed_level'] if pk in latest else 0,
            'confirmed_at': latest[pk]['confirmed_at'] if pk in latest else None,
            'rated_at': None,
        }
        for pk in levels
    }
    for row in SkillRatingHistory.objects.filter(
        user_skill_id__in=levels, changed_at__lte=as_of, new_level__gte=1, new_level__lte=5,
    ).order_by('changed_at', 'id').values('user_skill_id', 'new_level', 'source', 'changed_at'):
        entry = evidence[row['user_skill_id']]
        if row['new_level'] == levels[row['user_skill_id']]:
            entry['rated_at'] = row['changed_at']
        if (
            entry['confirmed_at'] is not None
            and row['source'] != 'self'
            # A tie counts as later: it can only lower, and a new confirmation clears it.
            and row['changed_at'] >= entry['confirmed_at']
        ):
            entry['verified'] = min(entry['verified'], row['new_level'])
    for pk, entry in evidence.items():
        entry['verified'] = min(entry['verified'], levels[pk]) if 1 <= levels[pk] <= 5 else 0
    return evidence
