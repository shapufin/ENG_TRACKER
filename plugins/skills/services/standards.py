"""Author immutable Standards while serializing changes to their catalog."""

from contextlib import contextmanager
from datetime import date, timedelta

from django.db import IntegrityError, OperationalError, connection, transaction
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import APIException, NotFound, ValidationError

from apps.users.models import Tech, TechLevel
from core.utils.timezone_local import business_today
from plugins.skills.models import Skill, SkillCategory, SkillStandard, SkillStandardRevision


class StandardsConflict(APIException):
    status_code = 409
    default_detail = 'The catalog changed. Refresh and try again.'


@contextmanager
def _catalog_transaction():
    try:
        with transaction.atomic():
            yield
    except OperationalError as exc:
        if connection.vendor == 'sqlite' and (
            'database is locked' in str(exc) or 'database table is locked' in str(exc)
        ):
            raise StandardsConflict() from exc
        raise


def select_effective_revision(tech_level_id, as_of=None):
    return SkillStandardRevision.objects.filter(
        tech_level_id=tech_level_id, effective_from__lte=as_of or business_today(),
    ).order_by('-effective_from', '-id').first()


def _locked_rows(model, ids):
    return {
        row.pk: row for row in model.objects.select_for_update().filter(pk__in=ids).order_by('pk')
    }


def _category_bindings(ids):
    return dict(SkillCategory.objects.filter(pk__in=ids).values_list('pk', 'tech_id'))


def _matches_bindings(categories, bindings):
    return {row.pk: row.tech_id for row in categories.values()} == bindings


def bind_category_to_tech(category_id, tech_id):
    for _ in range(2):
        with _catalog_transaction():
            bindings = _category_bindings([category_id])
            if category_id not in bindings:
                raise NotFound('Skill category not found.')
            techs = _locked_rows(Tech, [bindings[category_id], tech_id])
            categories = _locked_rows(SkillCategory, [category_id])
            if not _matches_bindings(categories, bindings):
                continue
            category = categories[category_id]
            tech = techs.get(tech_id)
            if tech_id is not None and tech is None:
                raise NotFound('Field not found.')
            if tech and not tech.is_active:
                raise ValidationError('Select an active Field.')
            if category.tech_id != tech_id:
                if SkillStandard.objects.filter(skill__category_id=category_id).exists():
                    raise StandardsConflict('This category contains skills in a published Standard.')
                category.tech = tech
                category.save(update_fields=['tech', 'updated_at'])
            return category, tech
    raise StandardsConflict()


def _validate_requirements(requirements):
    if not isinstance(requirements, list) or len(requirements) > 250:
        raise ValidationError({'requirements': 'Provide a list of up to 250 requirements.'})

    skill_ids = set()
    for row in requirements:
        if not isinstance(row, dict) or set(row) != {'skill_id', 'required_level', 'is_critical'}:
            raise ValidationError({'requirements': 'Each requirement needs a skill, level and critical flag.'})
        skill_id, level, critical = row['skill_id'], row['required_level'], row['is_critical']
        if (
            type(skill_id) is not int or not 1 <= skill_id <= 2**63 - 1
            or type(level) is not int or not 1 <= level <= 5
            or type(critical) is not bool
        ):
            raise ValidationError({'requirements': 'Use an integer skill ID, level 1 to 5 and a boolean critical flag.'})
        if skill_id in skill_ids:
            raise ValidationError({'requirements': 'Each skill can appear only once.'})
        skill_ids.add(skill_id)
    return skill_ids


def publish_standard_revision(tech_level_id, effective_from, requirements, actor):
    skill_ids = _validate_requirements(requirements)
    for _ in range(2):
        try:
            with _catalog_transaction():
                parent_id = get_object_or_404(TechLevel, pk=tech_level_id).tech_id
                skill_categories = dict(
                    Skill.objects.filter(pk__in=skill_ids).values_list('pk', 'category_id')
                )
                if skill_categories.keys() != skill_ids:
                    raise ValidationError({'requirements': 'An unknown skill was selected.'})
                bindings = _category_bindings(skill_categories.values())

                techs = _locked_rows(Tech, [parent_id])
                grade = get_object_or_404(TechLevel.objects.select_for_update(), pk=tech_level_id)
                if grade.tech_id != parent_id:
                    continue
                categories = _locked_rows(SkillCategory, bindings)
                skills = _locked_rows(Skill, skill_ids)
                if (
                    not _matches_bindings(categories, bindings)
                    or {pk: skill.category_id for pk, skill in skills.items()} != skill_categories
                ):
                    continue
                if not techs[parent_id].is_active or not grade.is_active:
                    raise ValidationError('Select an active Field and Grade.')
                if type(effective_from) is not date or effective_from < business_today() + timedelta(days=1):
                    raise ValidationError({'effective_from': 'Choose tomorrow or a later business date.'})
                latest = grade.standard_revisions.first()
                if latest and latest.effective_from >= effective_from:
                    raise StandardsConflict('The effective date must be after the latest published revision.')
                if not requirements and latest is None:
                    raise ValidationError({'requirements': 'An initial Standard must include a requirement.'})
                for skill in skills.values():
                    category = categories[skill.category_id]
                    if not skill.is_active or not category.is_active or category.tech_id != parent_id:
                        raise ValidationError({
                            'requirements': 'Select active skills from active categories bound to this Field.',
                        })

                revision = SkillStandardRevision.objects.create(
                    tech_level=grade, effective_from=effective_from, published_by=actor,
                )
                SkillStandard.objects.bulk_create([
                    SkillStandard(revision=revision, **row) for row in requirements
                ])
                return revision
        except IntegrityError as exc:
            raise StandardsConflict('The Standard changed during publication. Refresh and try again.') from exc
    raise StandardsConflict()


@contextmanager
def locked_skill_update(skill_id, target_category_id=None):
    """Lock the source and destination before a catalog writer saves a skill."""
    for _ in range(2):
        with _catalog_transaction():
            source_id = get_object_or_404(Skill, pk=skill_id).category_id
            category_ids = {source_id, target_category_id} if target_category_id else {source_id}
            bindings = _category_bindings(category_ids)
            if bindings.keys() != category_ids:
                raise NotFound('Skill category not found.')
            _locked_rows(Tech, bindings.values())
            categories = _locked_rows(SkillCategory, category_ids)
            skill = get_object_or_404(Skill.objects.select_for_update(), pk=skill_id)
            if skill.category_id != source_id or not _matches_bindings(categories, bindings):
                continue
            yield skill, categories.get(target_category_id or source_id)
            return
    raise StandardsConflict()


def skill_move_error(skill, new_category):
    if (
        skill.category_id != new_category.pk
        and skill.category.tech_id != new_category.tech_id
        and SkillStandard.objects.filter(skill_id=skill.pk).exists()
    ):
        return 'A skill in a published Standard must stay in a category bound to the same Field.'
    return None

