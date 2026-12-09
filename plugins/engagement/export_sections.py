"""Engagement rows for a TL scorecard summary export.

Registered with ``core.utils.export_sections`` in ``EngagementPlugin.ready()``, so
the TL scorecard gets these rows without importing this plugin. The figures are
the ones the TL scorecard does not show: score, approval rate, timeliness,
responsiveness, consistency, breaches and the decision-context counts.
"""
from django.db.models import Q

from .models import TLApprovalMetric
from .services import aggregate_rows, ensure_current_month_snapshots
from .viewsets import TLEngagementMetricsViewSet


def _row(metric, value, kind):
    # Status '—' is the TL scorecard's no-target marker, written out here so this
    # plugin does not import tl_scorecard.
    return {'area': 'Engagement', 'metric': metric, 'value': value, 'kind': kind,
            'target': None, 'status': '—'}


def leader_summary_rows(leader, month, scope):
    ensure_current_month_snapshots({leader.id})
    qs = TLApprovalMetric.objects.select_related('leader', 'team').filter(
        Q(team_size__gt=0) | Q(active_submitters__gt=0), leader=leader, leader__is_active=True,
    )
    if scope == 'year':
        qs = qs.filter(month__year=month.year)
    else:
        qs = qs.filter(month=month.replace(day=1))
    summary = aggregate_rows(TLEngagementMetricsViewSet()._ensure_fresh(list(qs)))
    if summary is None:
        return []
    return [
        _row('Engagement score (0-100)', summary['engagement_score'], 'num'),
        _row('Approval rate', summary['approval_rate_pct'], 'pct'),
        _row('Decisions judged', summary['judgeable'], 'count'),
        _row('Decisions on time', summary['on_time'], 'count'),
        _row('Decided on time', summary['on_time_pct'], 'pct'),
        _row('Breaches', summary['breaches'], 'count'),
        _row('Pending past deadline', summary['pending_past_deadline'], 'count'),
        _row('Average decision time (hours)', summary['avg_tta_hours'], 'num'),
        _row('Responsiveness score', summary['score_responsiveness'], 'num'),
        _row('Consistency score', summary['score_consistency'], 'num'),
        _row('Resubmissions', summary['resubmission_count'], 'count'),
        _row('Decisions during own leave', summary['decisions_during_leave'], 'count'),
        _row('Decisions on public holidays', summary['decisions_on_holidays'], 'count'),
    ]
