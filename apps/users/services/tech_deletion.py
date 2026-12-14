"""Signed previews for destructive Tech and TechLevel catalog changes."""

import hashlib
import json

from django.apps import apps
from django.core import signing
from rest_framework.generics import get_object_or_404

from apps.users.models import Tech, TechLevel, UserTech

_CONFIRM_SALT = 'users.tech-catalog.deletion-impact.v1'
_CONFIRM_MAX_AGE = 900


def locked_catalog_target(model, pk):
    """Keep lock order consistent with grade publication and assignment writes."""
    if model is Tech:
        return get_object_or_404(Tech.objects.select_for_update(), pk=pk)

    snapshot = get_object_or_404(TechLevel, pk=pk)
    get_object_or_404(Tech.objects.select_for_update(), pk=snapshot.tech_id)
    target = get_object_or_404(TechLevel.objects.select_for_update(), pk=pk, tech_id=snapshot.tech_id)
    return target


def _locked_values(queryset, *fields):
    return list(queryset.select_for_update().order_by('pk').values_list(*fields))


def _standard_revisions(level_ids):
    if not apps.is_installed('plugins.skills'):
        return []
    model = apps.get_model('skills', 'SkillStandardRevision')
    return list(model.objects.filter(tech_level_id__in=level_ids).order_by('pk').values_list('pk', flat=True))


def deletion_impact(target):
    """Return public counts and a fingerprint of the exact affected rows."""
    preview = {
        'id': target.pk, 'name': target.name, 'code': target.code, 'is_active': target.is_active,
    }
    if isinstance(target, Tech):
        kind = 'tech'
        levels = [pk for (pk,) in _locked_values(target.levels.all(), 'pk')]
        assignments = _locked_values(target.assignments.all(), 'pk', 'user_profile_id', 'level_id')
        categories = getattr(target, 'skill_categories', None)
        category_ids = (
            list(categories.order_by('pk').values_list('pk', flat=True))
            if categories is not None else []
        )
        revisions = _standard_revisions(levels)
        preview.update(
            level_count=len(levels),
            assignments_removed_count=len(assignments),
            graded_assignments_count=sum(level_id is not None for _, _, level_id in assignments),
            protected_categories_count=len(category_ids),
            protected_revisions_count=len(revisions),
            can_delete=not (category_ids or revisions),
        )
        affected = (levels, assignments, category_ids, revisions)
    else:
        kind = 'level'
        assignments = _locked_values(UserTech.objects.filter(level=target), 'pk', 'user_profile_id', 'tech_id')
        revisions = _standard_revisions([target.pk])
        preview.update(
            tech_id=target.tech_id,
            assignments_retained_count=len(assignments),
            grades_cleared_count=len(assignments),
            protected_revisions_count=len(revisions),
            can_delete=not revisions,
        )
        affected = (assignments, revisions)

    digest = hashlib.sha256(json.dumps([preview, affected], sort_keys=True).encode()).hexdigest()
    payload = [kind, target.pk, digest]
    preview['confirm_token'] = signing.dumps(payload, salt=_CONFIRM_SALT)
    return preview, payload


def matches_confirmation(token, payload):
    if not token:
        return False
    try:
        return signing.loads(token, salt=_CONFIRM_SALT, max_age=_CONFIRM_MAX_AGE) == payload
    except signing.BadSignature:
        return False

