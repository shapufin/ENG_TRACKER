"""The TL scorecard KPI rows and their status, shared by the XLSX Summary and the PDF cover.

Both report builders import from here so a number can never be green in one
file and amber in the other.
"""
from datetime import date

from .services import PROMOTION_TARGET_PCT

# Fallback targets, used only when a scorecard carries no `targets`. Live exports read the viewer's
# targets from the scorecard payload (services.SCORECARD_TARGETS_BY_ROLE):
# - ScorecardOverview.tsx: pending leave "Target: 0".
# - TeamGovernanceSection.tsx: 1:1 "Target: 100%", reviews "Target: ≥12/year",
#   promotion "Target: {promotion.target_pct}%/year" (3.0, services.PROMOTION_TARGET_PCT),
#   PIPs pending approval (warning tone when non-zero), absences breached SLA and
#   escalations (danger tone when non-zero), both "Target: 0".
TARGETS = {
    'one_on_one_pct': 100.0,
    'reviews_per_year': 12,
    'promotion_pct': PROMOTION_TARGET_PCT,
    'pip_pending': 0,
    'absences_breached': 0,
    'escalations': 0,
    'ot_within_sla_pct': 100.0,
    'onboarding_pct': 100.0,
}

ON_TRACK = 'On track'
WATCH = 'Watch'
OFF_TRACK = 'Off track'
NO_DATA = '—'

# A higher-is-better KPI is "Watch" from this share of its target upward.
WATCH_SHARE = 0.8


def status_for(value, target, nonzero='Off track'):
    """Status of one KPI against its target.

    ``target == 0`` means lower-is-better: 0 is on track and any breach is
    ``nonzero`` (the UI tone: a warning-level breach reads "Watch", a
    danger-level one "Off track"). Otherwise higher-is-better: at or above the
    target is on track, from ``WATCH_SHARE`` of it is watch, below is off track.
    A missing value is "—", never a status.
    """
    if value is None:
        return NO_DATA
    if target == 0:
        return ON_TRACK if value <= 0 else nonzero
    if value >= target:
        return ON_TRACK
    if value >= WATCH_SHARE * target:
        return WATCH
    return OFF_TRACK


def reviews_target(month: str | None, targets: dict | None = None) -> int:
    """Pro-rata review target up to ``month`` (ISO date): 12 a year is 1 a month,
    so by month M the target is M. Without a month, the full-year target.
    ``targets`` is the viewer's scorecard targets; the static set is the fallback."""
    per_year = (targets or TARGETS)['reviews_per_year']
    if not month:
        return per_year
    return per_year * date.fromisoformat(month).month // 12


def kpi_rows(scorecard, *, include_restricted=True, extra_rows=()) -> list[dict]:
    """Area | Metric | Value | Target | Status rows, in display order.

    ``kind`` tells the builders how to format ``value`` and ``target``:
    ``pct`` (a percentage already multiplied by 100), ``count`` or ``num``.
    Rows without a target carry ``target=None`` and status ``—``.
    ``include_restricted=False`` drops the Leave, Overtime and Onboarding rows for a
    viewer those surfaces are denied to (HBPR-only).
    ``extra_rows`` are rows another plugin contributed (see ``core.utils.export_sections``),
    appended after the TL scorecard's own rows.
    """
    leave = scorecard['leave']
    meetings = scorecard['meetings']
    promotion = scorecard['promotion']
    targets = scorecard.get('targets') or TARGETS
    reviews_goal = reviews_target(scorecard.get('month'), targets)
    pip_pending = scorecard['pip']['pending_approval_count']
    breached = scorecard['absences']['breached_5_day_sla']
    escalations = scorecard['escalation_count']
    reviews = scorecard['review_deliveries_ytd']

    def row(area, metric, value, kind, target=None, target_nonzero=None):
        if target is None:
            status = NO_DATA
        else:
            status = status_for(value, target, nonzero=target_nonzero or OFF_TRACK)
        return {
            'area': area, 'metric': metric, 'value': value, 'kind': kind,
            'target': target, 'status': status,
        }

    onboarding_pct = meetings.get('onboarding_pct')
    rows = [
        row('Leave', 'Leave decided within 2 business days', leave['pct_within_2_days'], 'pct'),
        row('Leave', 'Pending leave at month-end', leave['pending_at_month_end'], 'count'),
        row('Overtime', 'OT approval turnaround (days)', scorecard['overtime']['avg_turnaround_days'], 'num'),
        row('Overtime', 'OT decided within 2 working days', scorecard['overtime'].get('pct_within_sla'),
            'pct', targets.get('ot_within_sla_pct', TARGETS['ot_within_sla_pct'])),
        row('Meetings', '1-on-1 compliance', meetings['one_on_one_compliance_pct'], 'pct',
            targets['one_on_one_pct']),
        row('Meetings', 'Onboarding 1-on-1s within 14 days', onboarding_pct, 'pct',
            TARGETS['onboarding_pct'] if onboarding_pct is not None else None),
        row('Meetings', 'Manager meetings', meetings['tl_sync_count'], 'count'),
        row('Meetings', 'Squad meetings with HBPR', meetings['team_meetings_with_hrbp'], 'count'),
        # No target from the year the review stopped being a KPI, so no row.
        *([row('Reviews', f'Management reviews (YTD, pro-rata of {targets["reviews_per_year"]}/year)',
               reviews, 'count', reviews_goal)] if targets['reviews_per_year'] else []),
        row('Governance', 'Open idle flags', scorecard['idle']['open_count'], 'count'),
        row('Governance', 'Absences unaddressed over 5 days', breached, 'count',
            TARGETS['absences_breached']),
        row('Governance', 'PIPs pending HR approval', pip_pending, 'count',
            TARGETS['pip_pending'], target_nonzero=WATCH),
        row('Promotion', 'Promotion ratio', promotion['promoted_pct'], 'pct',
            targets['promotion_pct']),
        row('Risk', 'Escalation risks', escalations, 'count', TARGETS['escalations']),
    ]
    if not include_restricted:
        rows = [
            r for r in rows
            if r['area'] not in ('Leave', 'Overtime')
            and r['metric'] != 'Onboarding 1-on-1s within 14 days'
        ]
    return rows + list(extra_rows)


def _year_total(points, block: str, key: str):
    """Sum one count over the year's points; None when any point is masked."""
    values = [point[block][key] for point in points]
    return None if any(value is None for value in values) else sum(values)


def _share(part, whole):
    return round(part / whole * 100, 1) if whole else None


def year_summary(points: list[dict]) -> dict:
    """One scorecard for the full year: counts summed over the points (oldest
    first), percentages recomputed from those sums, point-in-time values
    (pending leave, YTD reviews, live governance) taken from the last point.
    ``month`` stays the last point's, so the year reads as a full-year target."""
    last = points[-1]
    leave_decided = _year_total(points, 'leave', 'decided_count')
    leave_within = _year_total(points, 'leave', 'within_2_days')
    ot_decided = _year_total(points, 'overtime', 'decided_count')
    ot_within = _year_total(points, 'overtime', 'within_sla')
    ot_days = None if ot_decided is None else sum(
        point['overtime']['avg_turnaround_days'] * point['overtime']['decided_count']
        for point in points if point['overtime']['decided_count']
    )
    one_on_one = _year_total(points, 'meetings', 'one_on_one_compliant')
    one_on_one_eligible = _year_total(points, 'meetings', 'one_on_one_eligible')
    onboarding_due = _year_total(points, 'meetings', 'onboarding_due')
    onboarding_done = _year_total(points, 'meetings', 'onboarding_done')
    return {
        **last,
        'leave': {
            **last['leave'],
            'decided_count': leave_decided,
            'within_2_days': leave_within,
            'pct_within_2_days': None if leave_decided is None else _share(leave_within, leave_decided),
        },
        'overtime': {
            **last['overtime'],
            'decided_count': ot_decided,
            'within_sla': ot_within,
            'pct_within_sla': None if ot_decided is None else _share(ot_within, ot_decided),
            'avg_turnaround_days': None if not ot_decided else round(ot_days / ot_decided, 1),
        },
        'meetings': {
            **last['meetings'],
            'one_on_one_compliant': one_on_one,
            'one_on_one_eligible': one_on_one_eligible,
            'one_on_one_compliance_pct': None if one_on_one is None else _share(one_on_one, one_on_one_eligible),
            'tl_sync_count': _year_total(points, 'meetings', 'tl_sync_count'),
            'team_meetings_held': _year_total(points, 'meetings', 'team_meetings_held'),
            'team_meetings_with_hrbp': _year_total(points, 'meetings', 'team_meetings_with_hrbp'),
            'team_meeting_notes_within_24h': _year_total(points, 'meetings', 'team_meeting_notes_within_24h'),
            'onboarding_due': onboarding_due,
            'onboarding_done': onboarding_done,
            'onboarding_pct': None if onboarding_due is None else _share(onboarding_done, onboarding_due),
        },
    }


def format_value(value, kind) -> str:
    """Display text for a KPI value (PDF). ``None`` is a dash, never zero."""
    if value is None:
        return NO_DATA
    if kind == 'pct':
        return f'{value}%'
    if kind == 'num':
        return f'{value:g}'
    return str(value)
