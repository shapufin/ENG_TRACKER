"""Readiness against the effective Standard (plan section 3).

Callers pass already-authorized user IDs. Decisions use exact fractions; only
serialized percentages are rounded, half up, to two decimals.
"""
from collections import Counter, defaultdict
from decimal import ROUND_HALF_UP, Decimal
from fractions import Fraction

from django.db.models import Count, Prefetch, Q
from django.utils import timezone

from apps.users.models import Tech, TechLevel, UserTech
from core.utils.timezone_local import business_tz
from plugins.skills.models import SkillStandard, SkillStandardRevision, UserSkill

from .rating_evidence import rating_evidence

READINESS_THRESHOLD = Fraction(80, 100)
STALE_AFTER_DAYS = 180


def _pct(value):
    if value is None:
        return None
    exact = Decimal(value.numerator * 100) / Decimal(value.denominator)
    return float(exact.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))


def _age(moment, today, present):
    if not present:
        return None, 'missing'
    if moment is None:
        return None, 'unknown'
    days = (today - timezone.localtime(moment, business_tz()).date()).days
    return days, 'stale' if days >= STALE_AFTER_DAYS else 'fresh'


def _effective_revisions(level_ids, today):
    # Pick the latest ID per grade first, so superseded requirement rows are never loaded.
    latest = {}
    for level_id, revision_id in SkillStandardRevision.objects.filter(
        tech_level_id__in=level_ids, effective_from__lte=today,
    ).order_by('-effective_from', '-id').values_list('tech_level_id', 'pk'):
        latest.setdefault(level_id, revision_id)
    return {
        revision.tech_level_id: revision
        for revision in SkillStandardRevision.objects.filter(pk__in=latest.values()).prefetch_related(
            Prefetch('requirements', queryset=SkillStandard.objects.select_related('skill').order_by(
                'skill__name', 'skill_id',
            )),
        )
    }


def _current_evidence(user_ids, revisions, as_of, today):
    """``{(user_id, skill_id): cell}`` for every rating a requirement can use."""
    skill_ids = {row.skill_id for revision in revisions.values() for row in revision.requirements.all()}
    ratings = list(UserSkill.objects.filter(user_id__in=user_ids, skill_id__in=skill_ids))
    evidence = rating_evidence(ratings, as_of)
    cells = {}
    for rating in ratings:
        entry = evidence[rating.pk]
        cells[rating.user_id, rating.skill_id] = {
            'level': rating.level,
            'verified': entry['verified'],
            'rating_age': _age(entry['rated_at'], today, 1 <= rating.level <= 5),
            'verification_age': _age(entry['confirmed_at'], today, entry['verified'] > 0),
        }
    return cells


_NO_RATING = {
    'level': None, 'verified': 0,
    'rating_age': (None, 'missing'), 'verification_age': (None, 'missing'),
}


def _evaluate(revision, user_id, cells):
    requirements = list(revision.requirements.all()) if revision else []
    size = len(requirements)
    rows, blockers = [], []
    own_sum = verified_sum = Fraction(0)
    counts = Counter()
    critical_fresh = True
    for requirement in requirements:
        cell = cells.get((user_id, requirement.skill_id), _NO_RATING)
        invalid = cell['level'] is not None and not 1 <= cell['level'] <= 5
        level = None if invalid else cell['level']
        own, verified = level or 0, cell['verified']
        required = requirement.required_level
        own_sum += min(Fraction(1), Fraction(own, required))
        verified_sum += min(Fraction(1), Fraction(verified, required))
        counts['rated'] += bool(own)
        counts['verified'] += bool(verified)
        counts['invalid'] += invalid
        for kind, key in (('rating', 'rating_age'), ('verification', 'verification_age')):
            counts[f'{kind}_stale'] += cell[key][1] == 'stale'
            counts[f'{kind}_unknown'] += cell[key][1] == 'unknown'
        reason = None
        if requirement.is_critical:
            if verified < required:
                reason = 'unrated' if not own else 'unverified' if not verified else 'below_requirement'
                blockers.append({'skill_id': requirement.skill_id, 'reason': reason})
            critical_fresh &= cell['verification_age'][1] == 'fresh'
        rows.append({
            'skill_id': requirement.skill_id,
            'skill_name': requirement.skill.name,
            'required_level': required,
            'is_critical': requirement.is_critical,
            'current_level': level,
            'verified_level': verified or None,
            'invalid': invalid,
            'unmet': verified < required,
            'rating_age_days': cell['rating_age'][0],
            'rating_age_state': cell['rating_age'][1],
            'verification_age_days': cell['verification_age'][0],
            'verification_age_state': cell['verification_age'][1],
            'blocker_reason': reason,
        })

    ratio = (lambda value: value / size) if size else (lambda value: None)
    own_ratio, verified_ratio = ratio(own_sum), ratio(verified_sum)
    ready = None
    if size:
        ready = verified_ratio >= READINESS_THRESHOLD and not blockers
    return {
        'revision_id': revision.pk if revision else None,
        'effective_from': revision.effective_from if revision else None,
        'state': 'no_standard' if not size else 'no_ratings' if not counts['rated'] else 'evaluated',
        'ready': ready,
        'required_count': size,
        'rated_count': counts['rated'],
        'verified_count': counts['verified'],
        'unrated_count': size - counts['rated'],
        'unverified_rated_count': counts['rated'] - counts['verified'],
        'invalid_count': counts['invalid'],
        'self_readiness_pct': _pct(own_ratio),
        'verified_readiness_pct': _pct(verified_ratio),
        'calibration_gap_pp': _pct(own_ratio - verified_ratio) if size else None,
        'rating_coverage_pct': _pct(Fraction(counts['rated'], size)) if size else None,
        'verified_coverage_pct': _pct(Fraction(counts['verified'], size)) if size else None,
        'rating_stale_count': counts['rating_stale'],
        'rating_unknown_age_count': counts['rating_unknown'],
        'verification_stale_count': counts['verification_stale'],
        'verification_unknown_age_count': counts['verification_unknown'],
        'blockers': blockers,
        'requirements': rows,
    }, bool(ready and critical_fresh)


def _grade(level):
    return {'id': level.pk, 'name': level.name, 'rank': level.rank} if level else None


def person_readiness(user_id, assignments, as_of):
    """Return the business date and a card per Field with the held and next grades."""
    today = timezone.localtime(as_of, business_tz()).date()
    next_levels = {}
    grades = defaultdict(list)
    for level in TechLevel.objects.filter(
        tech_id__in=[row.tech_id for row in assignments], is_active=True,
    ).order_by('rank', 'pk'):
        grades[level.tech_id].append(level)
    for row in assignments:
        if row.level:
            next_levels[row.pk] = next(
                (level for level in grades[row.tech_id] if level.rank > row.level.rank), None,
            )
    wanted = [row.level for row in assignments if row.level] + [lvl for lvl in next_levels.values() if lvl]
    revisions = _effective_revisions([level.pk for level in wanted], today)
    cells = _current_evidence([user_id], revisions, as_of, today)

    def card_grade(level):
        if level is None:
            return None
        return {**_grade(level), 'evaluation': _evaluate(revisions.get(level.pk), user_id, cells)[0]}

    cards = []
    for row in assignments:
        held, upcoming = card_grade(row.level), card_grade(next_levels.get(row.pk))
        held_ready = held['evaluation']['ready'] if held else None
        cards.append({
            'field': {'id': row.tech.pk, 'name': row.tech.name, 'code': row.tech.code},
            'held_grade': held,
            'next_grade': upcoming,
            'below_held_standard': None if held_ready is None else not held_ready,
            'next_grade_ready': upcoming['evaluation']['ready'] if upcoming else None,
        })
    return today, cards


def team_fields(cohort_ids):
    """Active Fields with at least one in-scope assignment (pickers are active-only)."""
    in_cohort = Q(assignments__user_profile__user_id__in=cohort_ids)
    return Tech.objects.filter(is_active=True).annotate(
        assigned_count=Count('assignments', filter=in_cohort),
    ).filter(assigned_count__gt=0).order_by('name', 'pk')


def _team_target(level, revision, assignments, cells):
    requirements = list(revision.requirements.all()) if revision else []
    eligible = [row for row in assignments if row.level and row.level.rank < level.rank]
    totals = Counter()
    ready = 0
    if requirements:
        for row in eligible:
            evaluation, bench_ready = _evaluate(revision, row.user_profile.user_id, cells)
            ready += bench_ready
            for key in (
                'rated_count', 'verified_count', 'rating_stale_count', 'rating_unknown_age_count',
                'verification_stale_count', 'verification_unknown_age_count',
            ):
                totals[key] += evaluation[key]
    cell_count = len(eligible) * len(requirements)
    state = 'ok'
    if not requirements:
        state = 'no_standard'
    elif not assignments:
        state = 'no_field_assignments'
    elif not eligible:
        state = 'no_one_below'
    return {
        'level_id': level.pk,
        'name': level.name,
        'rank': level.rank,
        'state': state,
        'revision_id': revision.pk if revision else None,
        'effective_from': revision.effective_from if revision else None,
        'required_count': len(requirements),
        'held_count': sum(row.level_id == level.pk for row in assignments),
        'eligible_count': len(eligible),
        'eligible_cell_count': cell_count,
        'rated_cell_count': totals['rated_count'],
        'verified_cell_count': totals['verified_count'],
        'rating_coverage_pct': _pct(Fraction(totals['rated_count'], cell_count)) if cell_count else None,
        'verified_coverage_pct': _pct(Fraction(totals['verified_count'], cell_count)) if cell_count else None,
        'rating_stale_count': totals['rating_stale_count'],
        'rating_unknown_age_count': totals['rating_unknown_age_count'],
        'verification_stale_count': totals['verification_stale_count'],
        'verification_unknown_age_count': totals['verification_unknown_age_count'],
        'bench_ready_count': ready,
        'bench_denominator': len(eligible) if requirements else 0,
        'bench_pct': _pct(Fraction(ready, len(eligible))) if requirements and eligible else None,
    }


def team_readiness(cohort_ids, field, as_of):
    """Nameless aggregates for one Field over an authorized cohort."""
    today = timezone.localtime(as_of, business_tz()).date()
    assignments = list(UserTech.objects.filter(
        tech=field, user_profile__user_id__in=cohort_ids,
    ).select_related('level', 'user_profile'))
    held = Counter(row.level_id for row in assignments)
    levels = list(TechLevel.objects.filter(
        Q(is_active=True) | Q(pk__in=[pk for pk in held if pk]), tech=field,
    ).order_by('rank', 'pk'))
    targets = [level for level in levels if level.is_active]
    revisions = _effective_revisions([level.pk for level in targets], today)
    cells = _current_evidence([row.user_profile.user_id for row in assignments], revisions, as_of, today)
    return {
        'as_of_date': today,
        'field': {'id': field.pk, 'name': field.name, 'code': field.code},
        'cohort_count': len(cohort_ids),
        'field_assigned_count': len(assignments),
        'not_assigned_count': len(cohort_ids) - len(assignments),
        'unassigned_grade_count': held[None],
        'grade_distribution': [
            {**_grade(level), 'is_active': level.is_active, 'held_count': held[level.pk]}
            for level in levels
        ],
        'levels': [
            _team_target(level, revisions.get(level.pk), assignments, cells) for level in targets
        ],
    }
