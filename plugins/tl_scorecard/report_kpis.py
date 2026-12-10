"""Authorized report data and presentation shared by the XLSX and PDF exports."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import TYPE_CHECKING

from .services import PROMOTION_TARGET_PCT

if TYPE_CHECKING:
    from plugins.engagement.report_provider import TeamEngagementReport


@dataclass(frozen=True)
class ScorecardReport:
    period_label: str
    summary: dict | None
    governance: dict = field(default_factory=dict)
    trend: list[dict] = field(default_factory=list)
    epr: dict | None = None
    hbpr_evidence: list[dict] = field(default_factory=list)
    leader_name: str = ''
    generated_by: str = ''
    include_restricted: bool = True
    is_year: bool = False
    incomplete_evidence: bool = False
    observed_on: date | None = None
    engagement: TeamEngagementReport | None = None
    engagement_unavailable: str = ''

    def summary_rows(self) -> list[dict]:
        if self.summary is None:
            return []
        return kpi_rows(self.summary, include_restricted=self.include_restricted, is_year=self.is_year)

    @property
    def summary_note(self):
        if self.summary is None:
            return 'No eligible reporting months.'
        if self.incomplete_evidence:
            return 'Some annual metrics are unavailable because frozen months lack the required evidence.'
        return ''

    @property
    def observation_note(self):
        if self.is_year and self.observed_on is not None:
            return f'Idle, PIP, absence and escalation counts observed on {self.observed_on:%d %b %Y}.'
        return ''

    @property
    def engagement_rows(self):
        totals = self.engagement.totals if self.engagement is not None else None
        if totals is None:
            return ()
        return (
            ('Requests decided', totals.decided, 'count'),
            ('Requests approved', totals.approved, 'count'),
            ('Decisions eligible for SLA', totals.judgeable, 'count'),
            ('Decisions within SLA', totals.on_time, 'count'),
            ('Decisions within SLA (%)', totals.on_time_pct, 'pct'),
        )

    @property
    def engagement_note(self):
        status = self.engagement.status if self.engagement is not None else self.engagement_unavailable
        return {
            'absent': 'Engagement provider is missing.',
            'disabled': 'Engagement plugin is disabled.',
            'denied': 'Engagement totals are restricted for this report.',
            'failed': 'Engagement totals could not be loaded.',
            'no_data': 'No eligible Engagement data for this period.',
        }.get(status, '')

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


def kpi_rows(scorecard, *, include_restricted=True, is_year=False) -> list[dict]:
    """Area | Metric | Value | Target | Status rows, in display order.

    ``kind`` tells the builders how to format ``value`` and ``target``:
    ``pct`` (a percentage already multiplied by 100), ``count`` or ``num``.
    Rows without a target carry ``target=None`` and status ``—``.
    ``include_restricted=False`` drops the Leave, Overtime and Onboarding rows for a
    viewer those surfaces are denied to (HBPR-only).
    """
    leave = scorecard.get('leave', {})
    overtime = scorecard.get('overtime', {})
    meetings = scorecard.get('meetings', {})
    promotion = scorecard.get('promotion', {})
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
    pending_label = 'Pending leave at month-end'
    if is_year:
        cutoff = date.fromisoformat(scorecard['month']).strftime('%b %Y')
        pending_label = (f'Pending leave at {cutoff} close' if scorecard.get('frozen')
                         else f'Open leave submitted through {cutoff}')

    rows = [
        row('Leave', 'Leave decided within 2 business days', leave.get('pct_within_2_days'), 'pct'),
        row('Leave', pending_label, leave.get('pending_at_month_end'), 'count'),
        row('Overtime', 'OT approval turnaround (days)', overtime.get('avg_turnaround_days'), 'num'),
        row('Overtime', 'OT decided within 2 working days', overtime.get('pct_within_sla'),
            'pct', targets.get('ot_within_sla_pct', TARGETS['ot_within_sla_pct'])),
        row('Meetings', '1:1 compliance', meetings.get('one_on_one_compliance_pct'), 'pct',
            targets['one_on_one_pct']),
        row('Meetings', 'Onboarding 1-on-1s within 14 days', onboarding_pct, 'pct',
            TARGETS['onboarding_pct'] if onboarding_pct is not None else None),
        row('Meetings', 'Manager syncs', meetings.get('tl_sync_count'), 'count'),
        row('Meetings', 'Team meetings with HRBP', meetings.get('team_meetings_with_hrbp'), 'count'),
        row('Reviews', f'Management reviews (YTD, pro-rata of {targets["reviews_per_year"]}/year)',
            reviews, 'count', reviews_goal),
        row('Governance', 'Open idle flags', scorecard['idle']['open_count'], 'count'),
        row('Governance', 'Absences unaddressed over 5 days', breached, 'count',
            TARGETS['absences_breached']),
        row('Governance', 'PIPs pending HR approval', pip_pending, 'count',
            TARGETS['pip_pending'], target_nonzero=WATCH),
        row('Promotion', 'Promotion ratio (calendar year)' if is_year else 'Promotion ratio',
            promotion.get('promoted_pct'), 'pct',
            targets['promotion_pct']),
        row('Risk', 'Escalation risks', escalations, 'count', TARGETS['escalations']),
    ]
    if include_restricted:
        return rows
    return [
        r for r in rows
        if r['area'] not in ('Leave', 'Overtime')
        and r['metric'] != 'Onboarding 1-on-1s within 14 days'
    ]


def format_value(value, kind) -> str:
    """Display text for a KPI value (PDF). ``None`` is a dash, never zero."""
    if value is None:
        return NO_DATA
    if kind == 'pct':
        return f'{value}%'
    if kind == 'num':
        return f'{value:g}'
    return str(value)
