"""HBPR workspace aggregates, computed in a handful of grouped queries.

Everything is limited to the viewer's ``HbprScope`` with the same rule the record
viewsets use: the owning TL is one of the viewer's assigned Line Managers AND the
subject is in that assignment's population, so a record a TL wrote about someone
outside the assignment is never counted.

Two things are deliberately **not** surfaced here:

* Employee one-on-one meetings — an HBPR sees governance records, not the
  private employee 1-on-1, so there is no "behind on 1-on-1s" metric.
* Approval/decision counts (PIP awaiting approval, promotions to decide) — those
  are HR/staff decisions the HBPR does not make, so an attention card about them
  would imply an action the HBPR cannot take. The HBPR's attention surface is
  cadence and EPR governance evidence only.
"""
from datetime import timedelta

from django.contrib.auth import get_user_model

from apps.users.models.hbpr import HbprAlbanianTlAssignment
from apps.users.services.hbpr_assignments import cadence_status
from apps.users.services.hbpr_assignments import today as app_today
from core.mixins.permissions import is_staff_user

from .models import EPRStageRecord, HbprGovernanceEvidence, PIPRecord
from .names import display_name

User = get_user_model()

# An evidence row recorded within this window is "new governance activity".
RECENT_EVIDENCE_DAYS = 7
EPR_KINDS = ('epr_mid_year', 'epr_year_end')


def _person(user):
    return {'id': user.id, 'name': display_name(user)} if user else None


def parse_reporting_year(raw):
    """Validate an optional ``?year=`` (2000–2100); ``None``/empty = current year.

    Raises ``ValueError`` with a message the viewset turns into a 400 — shared by
    the HBPR overview and the Line Manager partnership so both reject the same inputs.
    """
    if raw in (None, ''):
        return None
    try:
        year = int(raw)
    except (TypeError, ValueError):
        raise ValueError('year must be an integer.')
    if year < 2000 or year > 2100:
        raise ValueError('year must be between 2000 and 2100.')
    return year


def _scoped(model, scope, owner_field, subject_field='employee'):
    # Owner only (ruling 2026-11-13): records about an employee who later moved stay visible
    # to the HBPR of the Line Manager who wrote them; same rule as ``limit_to_viewer``.
    return model.objects.filter(**{f'{owner_field}__in': scope.tl_ids})


def _people_queryset(scope):
    """Employees under the HBPR: everyone in scope who is not one of the TLs."""
    return (
        User.objects.filter(id__in=scope.member_ids - scope.tl_ids)
        .select_related('profile', 'profile__italian_tl', 'profile__albanian_tl')
    )


def _open_pip_status(scope):
    """employee id -> 'draft' (awaiting approval) or 'active'."""
    rows = _scoped(PIPRecord, scope, 'tl_id').filter(status__in=('draft', 'active')) \
        .values_list('employee_id', 'approved_at')
    result = {}
    for employee_id, approved_at in rows:
        if result.get(employee_id) != 'active':  # an active plan outranks a draft
            result[employee_id] = 'active' if approved_at else 'draft'
    return result


def people(scope, search='', limit=50, offset=0):
    qs = _people_queryset(scope)
    if search:
        from django.db.models import Q

        qs = qs.filter(
            Q(first_name__icontains=search) | Q(last_name__icontains=search)
            | Q(username__icontains=search)
        )
    qs = qs.order_by('first_name', 'last_name', 'username')
    total = qs.count()
    page = list(qs[offset:offset + limit])
    pip_status = _open_pip_status(scope)
    return {
        'count': total,
        'results': [
            {
                **_person(u),
                'italian_tl': _person(u.profile.italian_tl),
                'albanian_tl': _person(u.profile.albanian_tl),
                'open_pip': pip_status.get(u.id),
            }
            for u in page
        ],
    }


def _leader_members(assignments, scope):
    """Line Manager id -> set of in-scope member ids under that TL.

    Uses the same ``get_team_member_ids()`` sources the scope population uses
    (direct `italian_tl`/`albanian_tl` links only; shared teams are calendar-only, item 64), then
    intersects with the scope. Counting only the direct FK would report fewer
    members than the HBPR can actually see records for.

    Costs a few queries per *assignment*, never per member — so the overview's
    query count still does not grow with headcount.
    """
    members = {}
    for assignment in assignments:
        profile = getattr(assignment.albanian_tl, 'profile', None)
        members[assignment.albanian_tl_id] = (
            profile.get_team_member_ids() & scope.member_ids if profile is not None else set()
        )
    return members


def _epr_stage_rows(leader_members, year):
    """Line Manager id -> EPR stage evidence EXISTENCE rows for ``year`` (one query).

    Never selects ``summary`` or ``reference_url`` content: an HBPR verifies that
    a stage was recorded, by whom and whether a link exists, not what was written.
    """
    all_ids = set().union(*leader_members.values()) if leader_members else set()
    if not all_ids:
        return {}
    rows = (
        EPRStageRecord.objects.filter(cycle__year=year, cycle__user_id__in=all_ids)
        .select_related('cycle__user', 'recorded_by')
        .order_by('cycle__user__first_name', 'cycle__user__last_name', 'cycle__user__username', 'id')
    )
    by_leader = {tl_id: [] for tl_id in leader_members}
    for record in rows:
        entry = {
            'id': record.id,
            'employee_id': record.cycle.user_id,
            'employee_name': _person(record.cycle.user)['name'],
            'stage': record.stage,
            'recorded_on': record.created_at,
            'recorded_by_name': _person(record.recorded_by)['name'],
            'has_reference': bool(record.reference_url),
            'shared_with_employee': record.shared_with_employee,
            'hbpr_present': record.hbpr_present,
        }
        for tl_id, member_ids in leader_members.items():
            if record.cycle.user_id in member_ids:
                by_leader[tl_id].append(entry)
    return by_leader


def _evidence_rollup(assignment_ids, year):
    """Per-assignment evidence facts in one pass over the rows."""
    last_cadence, last_evidence, counts, epr, last_held = {}, {}, {}, {}, {}
    rows = HbprGovernanceEvidence.objects.filter(
        assignment_id__in=assignment_ids,
    ).values('assignment_id', 'kind', 'reporting_year', 'occurred_on', 'status')
    for row in rows:
        aid = row['assignment_id']
        counts[aid] = counts.get(aid, 0) + 1
        occurred_on = row['occurred_on']
        if last_evidence.get(aid) is None or occurred_on > last_evidence[aid]:
            last_evidence[aid] = occurred_on
        if row['kind'] == 'cadence_meeting':
            if last_cadence.get(aid) is None or occurred_on > last_cadence[aid]:
                last_cadence[aid] = occurred_on
            if row['status'] == 'held' and (
                last_held.get(aid) is None or occurred_on > last_held[aid]
            ):
                last_held[aid] = occurred_on
        elif row['kind'] in EPR_KINDS and row['reporting_year'] == year:
            epr.setdefault(aid, set()).add(row['kind'])
    # `last_cadence` is the latest slot handled (held or cancelled) and drives the next
    # due date; `last_held` is the latest meeting that really took place.
    return last_cadence, last_evidence, counts, epr, last_held


def overview(scope, *, reporting_year=None):
    today = app_today()
    year = reporting_year or today.year

    assignments = list(
        HbprAlbanianTlAssignment.objects.filter(id__in=scope.assignment_ids)
        .select_related('albanian_tl', 'albanian_tl__profile')
        .order_by('albanian_tl__first_name', 'albanian_tl__last_name', 'albanian_tl__username')
    )
    assignment_ids = [a.id for a in assignments]
    leader_members = _leader_members(assignments, scope)
    epr_stages = _epr_stage_rows(leader_members, year)
    last_cadence, last_evidence, counts, epr, last_held = _evidence_rollup(assignment_ids, year)

    leaders = []
    for assignment in assignments:
        last_meeting_on = last_cadence.get(assignment.id)
        leaders.append({
            **_person(assignment.albanian_tl),
            'assignment_id': assignment.id,
            'cadence': assignment.cadence,
            'cadence_display': assignment.cadence_display,
            'cadence_missing': not assignment.cadence,
            'cadence_day_of_week': assignment.cadence_day_of_week,
            'cadence_nth_week': assignment.cadence_nth_week,
            'team_size': len(leader_members.get(assignment.albanian_tl_id, ())),
            'last_meeting_on': last_held.get(assignment.id),
            'next_due_on': (
                assignment.next_due_on(last_meeting_on=last_meeting_on)
                if assignment.is_current and assignment.cadence else None
            ),
            'cadence_status': cadence_status(assignment, last_meeting_on=last_meeting_on, on_date=today),
            'epr_mid_year': 'epr_mid_year' in epr.get(assignment.id, ()),
            'epr_year_end': 'epr_year_end' in epr.get(assignment.id, ()),
            'epr_stages': epr_stages.get(assignment.albanian_tl_id, []),
            'evidence_count': counts.get(assignment.id, 0),
            'last_evidence_on': last_evidence.get(assignment.id),
        })

    recent_since = today - timedelta(days=RECENT_EVIDENCE_DAYS)
    recent_evidence = HbprGovernanceEvidence.objects.filter(
        assignment_id__in=assignment_ids, occurred_on__gte=recent_since,
    ).count()

    return {
        'reporting_year': year,
        'recent_evidence_days': RECENT_EVIDENCE_DAYS,
        'needs_attention': {
            'cadence_missing': sum(1 for r in leaders if r['cadence_missing']),
            'cadence_overdue': sum(1 for r in leaders if r['cadence_status'] == 'overdue'),
            'cadence_due': sum(1 for r in leaders if r['cadence_status'] == 'due'),
            'missing_mid_year_evidence': sum(1 for r in leaders if not r['epr_mid_year']),
            'missing_year_end_evidence': sum(1 for r in leaders if not r['epr_year_end']),
            'recent_evidence': recent_evidence,
        },
        'leaders': leaders,
    }


def cadence_banner(leader, viewer):
    """The scorecard's cadence prompt: one assignment query, or None without an open assignment.

    ``can_edit_cadence`` is the same decision ``partnership`` makes: the assigned
    Line Manager and staff only (an HBPR never edits).
    """
    from apps.users.services.hbpr_assignments import active_assignment_for_tl

    assignment = active_assignment_for_tl(leader.id, on_date=app_today())
    if assignment is None:
        return None
    return {
        'assignment_id': assignment.id,
        'cadence_missing': not assignment.cadence,
        'can_edit_cadence': is_staff_user(viewer) or viewer.id == assignment.albanian_tl_id,
    }


def partnership(leader, *, reporting_year=None, viewer=None):
    """One Line Manager's own HBPR partnership, or ``{'assignment': None}``.

    The Line Manager authors the evidence but cannot read the staff-only assignment API,
    so this is where they learn who their HBPR is and what the cadence/EPR state
    is. ``viewer`` only decides ``can_edit_cadence``. It shares ``_evidence_rollup``/``cadence_status`` with the HBPR overview,
    so the Line Manager's view and the HBPR's view can never disagree.
    """
    from apps.users.services.hbpr_assignments import active_assignment_for_tl

    today = app_today()
    year = reporting_year or today.year
    assignment = active_assignment_for_tl(leader.id, on_date=today)
    if assignment is None:
        return {'reporting_year': year, 'assignment': None}

    last_cadence, last_evidence, counts, epr, last_held = _evidence_rollup([assignment.id], year)
    last_meeting_on = last_cadence.get(assignment.id)
    next_slot = (
        assignment.next_due_slot(last_meeting_on=last_meeting_on)
        if assignment.is_current and assignment.cadence else (None, None)
    )
    return {
        'reporting_year': year,
        'assignment': {
            'id': assignment.id,
            'hbpr': _person(assignment.hbpr),
            'cadence': assignment.cadence,
            'cadence_display': assignment.cadence_display,
            'cadence_missing': not assignment.cadence,
            'cadence_day_of_week': assignment.cadence_day_of_week,
            'cadence_nth_week': assignment.cadence_nth_week,
            'can_edit_cadence': viewer is not None and (
                is_staff_user(viewer) or viewer.id == assignment.albanian_tl_id
            ),
            'effective_from': assignment.effective_from.isoformat(),
            'last_meeting_on': last_held.get(assignment.id),
            'next_due_on': next_slot[0],
            'next_due_moved_from': next_slot[1],
            'cadence_status': cadence_status(
                assignment, last_meeting_on=last_meeting_on, on_date=today
            ),
            'epr_mid_year': 'epr_mid_year' in epr.get(assignment.id, ()),
            'epr_year_end': 'epr_year_end' in epr.get(assignment.id, ()),
            'evidence_count': counts.get(assignment.id, 0),
            'last_evidence_on': last_evidence.get(assignment.id),
        },
    }
