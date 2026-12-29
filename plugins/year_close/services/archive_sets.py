"""Scorecard, EPR, engagement and evidence sets of a closed year (company ZIP).

Read-only views over rows that already exist: nothing is copied into a table, so
the archive adds files, not database size. Guarded like payroll: a missing or
disabled plugin simply contributes nothing. Private leader notes are not
exported (the same rule as the scorecard evidence export); only text the
platform already shares with staff is written. Every cell goes through
``xlsx_safe_row`` so review text cannot become a formula.
"""
import json
from datetime import date
from io import BytesIO

from openpyxl import Workbook

from core.utils.csv_safe import xlsx_safe_row
from core.utils.metrics_freeze import freeze_at
from core.utils.sheet_titles import safe_sheet_title

from .readiness import plugin_available

CELL_LIMIT = 32000  # Excel refuses a cell above 32767 characters
CONTINUED = ', continued'


def scorecard_available() -> bool:
    return plugin_available('tl_scorecard', 'plugins.tl_scorecard.models')


def engagement_available() -> bool:
    return plugin_available('engagement', 'plugins.engagement.models')


def _name(user) -> str:
    if user is None:
        return ''
    return user.get_full_name() or user.username


def _workbook(sheets: dict[str, tuple[list[str], list[list]]]) -> bytes:
    workbook = Workbook()
    workbook.remove(workbook.active)
    for title, (header, rows) in sheets.items():
        sheet = workbook.create_sheet(safe_sheet_title(title))
        sheet.append(header)
        for row in rows:
            sheet.append(xlsx_safe_row(row))
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def _stamp(value) -> str:
    return value.isoformat(timespec='seconds') if value else ''


def epr_workbook(year: int) -> tuple[bytes | None, dict]:
    """Every EPR cycle of ``year`` with its goals and stage evidence."""
    if not scorecard_available():
        return None, {}
    from plugins.tl_scorecard.models import EPRCycle

    cycles = list(
        EPRCycle.objects.filter(year=year, is_deleted=False)
        .select_related('user').prefetch_related('goals', 'stage_records__recorded_by')
        .order_by('user__username')
    )
    cycle_rows, record_rows, goal_rows = [], [], []
    for cycle in cycles:
        who = _name(cycle.user)
        cycle_rows.append([
            who, cycle.user.username, cycle.year, _stamp(cycle.goal_setting_completed_at),
            _stamp(cycle.mid_year_completed_at), _stamp(cycle.final_review_completed_at),
            len(cycle.goals.all()),
        ])
        for goal in cycle.goals.all():
            goal_rows.append([who, goal.description])
        for record in sorted(cycle.stage_records.all(), key=lambda r: r.id):
            record_rows.append([
                who, record.get_stage_display(), _name(record.recorded_by),
                'Yes' if record.hbpr_present else 'No',
                'Yes' if record.shared_with_employee else 'No',
                record.reference_url, record.summary[:CELL_LIMIT],
            ])
    data = _workbook({
        'EPR cycles': (
            ['Employee', 'Username', 'Year', 'Goal setting done', 'Mid-year done',
             'Final review done', 'Goals'], cycle_rows),
        'Stage records': (
            ['Employee', 'Stage', 'Recorded by', 'HBPR present', 'Shared with employee',
             'Reference', 'Summary'], record_rows),
        'Goals': (['Employee', 'Goal'], goal_rows),
    })
    return data, {'epr_cycles': len(cycles), 'epr_stage_records': len(record_rows)}


def _snapshot_rows(year: int, leader_id=None) -> list[list]:
    from plugins.tl_scorecard.models import ScorecardMonthSnapshot

    rows = []
    queryset = ScorecardMonthSnapshot.objects.filter(month__year=year)
    if leader_id:
        queryset = queryset.filter(leader_id=leader_id)
    for snap in (queryset
                 .select_related('leader').order_by('leader__username', 'month')):
        rows.append([
            _name(snap.leader), snap.month.isoformat(), len(snap.member_ids or []),
            _stamp(snap.computed_at),
            json.dumps(snap.payload, sort_keys=True, default=str)[:CELL_LIMIT],
        ])
    return rows


def _engagement_rows(year: int, leader_id=None) -> list[list]:
    if not engagement_available():
        return []
    from plugins.engagement.models import TLApprovalMetric

    rows = []
    queryset = TLApprovalMetric.objects.filter(month__year=year)
    if leader_id:
        queryset = queryset.filter(leader_id=leader_id)
    for metric in (queryset
                   .select_related('leader').order_by('leader__username', 'month')):
        rows.append([
            _name(metric.leader), metric.team_name, metric.team_code, metric.month.isoformat(),
            metric.team_size, metric.engagement_score, metric.approval_rate_pct,
            metric.score_speed, metric.score_approval_rate, metric.score_responsiveness,
            metric.score_consistency, 'Yes' if metric.closure_on_time else 'No',
            metric.late_closure_penalty, _stamp(metric.computed_at),
        ])
    return rows


def _evidence_queryset(year: int):
    from django.db.models import Q

    from plugins.tl_scorecard.models import HbprGovernanceEvidence

    return (
        HbprGovernanceEvidence.objects.filter(is_deleted=False)
        .filter(Q(reporting_year=year) | Q(kind='cadence_meeting', occurred_on__year=year))
    )


def _evidence_rows(year: int, leader_id=None) -> list[list]:
    from plugins.tl_scorecard.serializers import HbprGovernanceEvidenceSerializer

    serializer = HbprGovernanceEvidenceSerializer()  # one instance: it caches attendees
    queryset = (
        _evidence_queryset(year)
        .select_related('assignment__albanian_tl', 'assignment__hbpr', 'recorded_by')
        .order_by('assignment__albanian_tl__username', 'occurred_on', 'id')
    )
    if leader_id:
        queryset = queryset.filter(assignment__albanian_tl_id=leader_id)
    rows = []
    for row in queryset:
        attended = ', '.join(e['name'] for e in serializer.get_attended_employees(row))
        rows.append([
            _name(row.assignment.albanian_tl), _name(row.assignment.hbpr), row.get_kind_display(),
            row.status, row.occurred_on.isoformat(), row.reporting_year or '',
            row.shared_summary[:CELL_LIMIT], row.action_items[:CELL_LIMIT], row.reference_url,
            _name(row.recorded_by), attended, row.cancel_reason,
        ])
    return rows


def _record_rows(year: int, leader_id=None) -> list[list]:
    """Leader-authored records of the year. Private notes are never written."""
    from plugins.tl_scorecard.models import Absence, IdleFlag, Meeting, PIPRecord, PromotionFlag

    rows = []
    def authored(queryset, author_field):
        return queryset.filter(**{author_field: leader_id}) if leader_id else queryset

    for obj in authored(IdleFlag.objects.filter(flagged_on__year=year, is_deleted=False),
                        'flagged_by_id').select_related('flagged_by', 'employee'):
        rows.append(['Idle flag', _name(obj.flagged_by), _name(obj.employee),
                     obj.flagged_on.isoformat(), obj.status, obj.productivity_task[:CELL_LIMIT], ''])
    for obj in authored(Absence.objects.filter(absence_date__year=year, is_deleted=False),
                        'flagged_by_id').select_related('flagged_by', 'employee'):
        rows.append(['Absence', _name(obj.flagged_by), _name(obj.employee),
                     obj.absence_date.isoformat(), '', obj.reason[:CELL_LIMIT], ''])
    for obj in authored(PIPRecord.objects.filter(start_date__year=year, is_deleted=False),
                        'tl_id').select_related('tl', 'employee'):
        rows.append(['PIP', _name(obj.tl), _name(obj.employee), obj.start_date.isoformat(),
                     obj.status, obj.shared_notes[:CELL_LIMIT], ''])
    for obj in authored(Meeting.objects.filter(occurred_on__year=year, is_deleted=False),
                        'organizer_id').select_related('organizer', 'counterparty', 'team'):
        kind = f'Meeting ({obj.get_meeting_type_display()})'
        # The purge deletes the original, so what one cell cannot hold goes on in the next row.
        text = obj.final_summary or obj.shared_summary  # the released report is the record
        for start in range(0, max(len(text), 1), CELL_LIMIT):
            rows.append([kind + (CONTINUED if start else ''), _name(obj.organizer),
                         _name(obj.counterparty), obj.occurred_on.isoformat(), '',
                         text[start:start + CELL_LIMIT], obj.team.name if obj.team else ''])
    for obj in authored(PromotionFlag.objects.filter(nominated_on__year=year, is_deleted=False),
                        'nominated_by_id').select_related('nominated_by', 'employee'):
        rows.append(['Promotion nomination', _name(obj.nominated_by), _name(obj.employee),
                     obj.nominated_on.isoformat(), obj.status, obj.decision_note[:CELL_LIMIT], ''])
    return rows


def _skip_rows(year: int, leader_id=None) -> list[list]:
    """Meetings the leader chose not to hold. Only whether a reason was given is written:
    no screen shows the text, and archive readers are a wider group than the leader."""
    from plugins.tl_scorecard.models import MeetingPlanSkip, OneOnOneSkip

    def of_year(model, *related):
        queryset = model.objects.filter(slot_date__year=year).select_related('leader', *related)
        return queryset.filter(leader_id=leader_id) if leader_id else queryset

    def row(kind, skip, with_name):
        return [kind, _name(skip.leader), with_name, skip.slot_date.isoformat(),
                'Yes' if skip.reason.strip() else 'No']

    rows = [row('1-on-1', skip, _name(skip.employee))
            for skip in of_year(OneOnOneSkip, 'employee')]
    rows += [row(skip.get_meeting_type_display(), skip,
                 skip.team.name if skip.team
                 else 'All direct reports' if skip.meeting_type == 'team_meeting' else _name(skip.counterparty))
             for skip in of_year(MeetingPlanSkip, 'team', 'counterparty')]
    return rows


def leaders_workbook(year: int, leader_id=None) -> tuple[bytes | None, dict]:
    """Per-leader history of ``year``: frozen months, engagement, evidence, records."""
    if not scorecard_available():
        return None, {}
    snapshots, engagement = _snapshot_rows(year, leader_id), _engagement_rows(year, leader_id)
    evidence, records = _evidence_rows(year, leader_id), _record_rows(year, leader_id)
    data = _workbook({
        'Scorecard months': (
            ['Leader', 'Month', 'Team size', 'Frozen at', 'Metrics (JSON)'], snapshots),
        'Engagement months': (
            ['Leader', 'Team', 'Team code', 'Month', 'Team size', 'Engagement score',
             'Approval rate %', 'Speed', 'Approval', 'Responsiveness', 'Consistency',
             'Closed on time', 'Late closure penalty', 'Computed at'], engagement),
        'Governance evidence': (
            ['Line Manager', 'HBPR', 'Kind', 'Status', 'Occurred on', 'Reporting year',
             'Summary', 'Action items', 'Reference', 'Recorded by', 'HBPR attended',
             'Cancel reason'], evidence),
        'Leader records': (
            ['Type', 'Author', 'Employee', 'Date', 'Status', 'Shared text', 'Team'], records),
        'Skipped meetings': (
            ['Type', 'Line Manager', 'With', 'Date', 'Reason given'], _skip_rows(year, leader_id)),
    })
    return data, {
        'scorecard_months': len(snapshots), 'engagement_months': len(engagement),
        'governance_evidence': len(evidence), 'leader_records': sum(not row[0].endswith(CONTINUED) for row in records),
    }


def december_snapshot_state(year: int) -> tuple[list[str], list[str]]:
    """``(blockers, warnings)`` for the final December scorecard snapshots of ``year``.

    A missing December snapshot blocks only for a leader the freeze job can still
    snapshot (``snapshot_rosters``), so ``manage.py freeze_scorecard_months`` really
    fixes it. A former leader (demoted, deactivated, empty team) can never get one and
    is a warning: their last frozen month stands (audit 2026-11-17 H3).
    """
    if not scorecard_available():
        return [], []
    from plugins.tl_scorecard.models import ScorecardMonthSnapshot
    from plugins.tl_scorecard.snapshots import snapshot_rosters

    december = date(year, 12, 1)
    leaders = set(
        ScorecardMonthSnapshot.objects.filter(month__year=year).values_list('leader_id', flat=True)
    )
    final = set(
        ScorecardMonthSnapshot.objects.filter(
            month=december, computed_at__gte=freeze_at(december),
        ).values_list('leader_id', flat=True)
    )
    missing = leaders - final
    if not missing:
        return [], []
    snapshottable = {leader.pk for leader in snapshot_rosters()}
    required, former = missing & snapshottable, missing - snapshottable
    blockers, warnings = [], []
    if required:
        blockers.append(
            f'{len(required)} leader(s) have no final December {year} scorecard snapshot; '
            f'run manage.py freeze_scorecard_months.'
        )
    if former:
        warnings.append(
            f'{len(former)} former leader(s) of {year} have no December snapshot (no longer '
            f'leading at the freeze); their last frozen month is the record.'
        )
    return blockers, warnings
