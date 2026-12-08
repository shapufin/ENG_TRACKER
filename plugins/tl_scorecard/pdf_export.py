"""TL scorecard summary as a PDF report.

Built only on `core.utils.pdf_report`. The numbers come from the same
`report_kpis.kpi_rows` the XLSX Summary uses, so the two files cannot disagree.
Wording follows docs/hbpr-and-scorecard.md: the HBPR free text is the
"Partnership log", never "evidence".
"""
import io
from datetime import date

from core.utils import pdf_report as pdf

from .report_kpis import NO_DATA, TARGETS, format_value, kpi_rows, reviews_target

TONE_FOR_STATUS = {'On track': 'success', 'Watch': 'warning', 'Off track': 'danger'}
EPR_STAGE_LABELS = {'goal_setting': 'Goal setting', 'mid_year': 'Mid-year', 'final_review': 'Final review'}


def _month_label(iso: str) -> str:
    return date.fromisoformat(iso).strftime('%b %Y')


def _dash(value):
    return NO_DATA if value is None else value


def _cover(story, scorecard, leader_name, period_label, rows, include_restricted=True):
    tiles = [
        (row['metric'], format_value(row['value'], row['kind']), TONE_FOR_STATUS.get(row['status'], 'muted'))
        for row in rows if row['target'] is not None
    ]
    pdf.cover_block(
        story,
        title=leader_name,
        subtitle=f"Scorecard for {period_label} · Team size {scorecard['team_size']}",
        kpis=tiles,
    )
    targets = scorecard.get('targets') or TARGETS
    # An HBPR-only export carries no overtime or onboarding rows, so it names neither target.
    restricted_phrase = (
        "overtime within 2 working days; onboarding 1-on-1s within 14 days; "
        if include_restricted else ""
    )
    pdf.paragraph(
        story,
        f"Targets: 1:1 compliance {targets['one_on_one_pct']:g}%; "
        f"{restricted_phrase}"
        f"management reviews {targets['reviews_per_year']} a year (pro-rata to the month); "
        f"promotion {targets['promotion_pct']:g}% a year; PIPs pending approval, absences over "
        '5 days and escalations 0. Green is on track, amber is watch, red is off track.',
    )
    pdf.section_title(story, 'Summary')
    summary_rows = [
        [row['area'], row['metric'], format_value(row['value'], row['kind']),
         format_value(row['target'], row['kind']) if row['target'] is not None else NO_DATA,
         row['status']]
        for row in rows
    ]
    pdf.data_table(
        story, ['Area', 'Metric', 'Value', 'Target', 'Status'], summary_rows,
        col_widths=[28, 80, 22, 25, 23], numeric_cols=(2, 3),
    )


def _meetings_section(story, trend, include_restricted=True):
    months = [_month_label(point['month']) for point in trend]
    pdf.section_title(story, 'Meetings & reviews')
    pdf.bar_chart(
        story, categories=months,
        title='Monthly Meeting Cadence',
        series={
            'Team meetings held': [p['meetings'].get('team_meetings_held', 0) for p in trend],
            'Manager syncs': [p['meetings']['tl_sync_count'] for p in trend],
            'Team meetings with HRBP': [p['meetings']['team_meetings_with_hrbp'] for p in trend],
        },
        integer_y=True, show_values=True,
    )
    one_on_one = [p['meetings']['one_on_one_compliance_pct'] for p in trend]
    compliance_series = {'1:1 compliance': one_on_one}
    has_onboarding = False
    if include_restricted:
        onb_series = [p['meetings'].get('onboarding_pct') for p in trend]
        if any(v is not None for v in onb_series):
            compliance_series['Onboarding 1-on-1s'] = onb_series
            has_onboarding = True
    if any(any(v is not None for v in s) for s in compliance_series.values()):
        compliance_title = (
            '1:1 & Onboarding Compliance (%)' if has_onboarding else '1:1 Compliance (%)'
        )
        pdf.line_chart(
            story, categories=months, series=compliance_series,
            title=compliance_title,
            y_max=100, y_suffix='%', fill_area=True, show_values=True,
            thresholds=[(100, 'Target 100%', 'success'), (80, 'Watch 80%', 'warning')],
        )
    pdf.line_chart(
        story, categories=months,
        title='Management Reviews (YTD) vs Pro-rata Target',
        series={
            'Management reviews (YTD)': [p['review_deliveries_ytd'] for p in trend],
            'Pro-rata target': [reviews_target(p['month'], p.get('targets')) for p in trend],
        },
        integer_y=True, fill_area=True, show_values=True,
    )
    headers = [
        'Month', 'Team meetings', 'Manager syncs', 'With HRBP', 'Reviews (YTD)', '1:1 compliance',
    ]
    if include_restricted:
        headers.append('Onboarding 1-on-1s')
    table_rows = []
    for p in trend:
        row = [
            _month_label(p['month']),
            p['meetings'].get('team_meetings_held', 0),
            p['meetings']['tl_sync_count'],
            p['meetings']['team_meetings_with_hrbp'],
            p['review_deliveries_ytd'],
            _dash(None if p['meetings']['one_on_one_compliance_pct'] is None
                  else f"{p['meetings']['one_on_one_compliance_pct']}%"),
        ]
        if include_restricted:
            onb = p['meetings'].get('onboarding_pct')
            row.append(_dash(None if onb is None else f"{onb}%"))
        table_rows.append(row)
    numeric_cols = (1, 2, 3, 4, 5, 6) if include_restricted else (1, 2, 3, 4, 5)
    pdf.data_table(
        story,
        headers,
        table_rows,
        numeric_cols=numeric_cols,
    )


def _epr_section(story, scorecard, epr):
    year = date.fromisoformat(scorecard['month']).year
    stages = epr['stages']
    pdf.section_title(story, f'EPR progress {year}')
    pdf.bar_chart(
        story, horizontal=True, y_max=100, y_suffix='%',
        title=f'EPR On-Time Completion ({year})',
        categories=[EPR_STAGE_LABELS[stage] for stage in stages],
        series={'On time': [stages[stage]['pct_on_time'] for stage in stages]},
        show_values=True,
        thresholds=[(100, 'Target 100%', 'success')],
    )
    pdf.data_table(
        story, ['Stage', 'Due date', 'Completed on time', 'Team size', 'On time'],
        [
            [
                EPR_STAGE_LABELS[stage], stages[stage]['due_date'],
                stages[stage]['completed_on_time'], stages[stage]['team_size'],
                _dash(None if stages[stage]['pct_on_time'] is None
                      else f"{stages[stage]['pct_on_time']}%"),
            ]
            for stage in stages
        ],
        numeric_cols=(2, 3, 4),
    )


def _risks_section(story, scorecard):
    pdf.section_title(story, 'Team risks & seniority')
    risks = [
        ('Open idle flags', scorecard['idle']['open_count']),
        ('Open absences', scorecard['absences']['open_count']),
        ('Absences over 5 days', scorecard['absences']['breached_5_day_sla']),
        ('PIPs pending HR approval', scorecard['pip']['pending_approval_count']),
        ('Escalation risks', scorecard['escalation_count']),
    ]
    pdf.bar_chart(
        story, horizontal=True,
        title='Current Team Risk Counts (Target: 0 breaches / escalations)',
        categories=[label for label, _count in risks],
        series={'Count': [count for _label, count in risks]},
        integer_y=True, show_values=True,
        bar_colors=['accent', 'accent', 'danger', 'warning', 'danger'],
    )
    seniority = scorecard['seniority']
    pdf.donut_chart(
        story,
        title='Seniority Mix',
        parts={
            'Junior': seniority['junior'], 'Mid': seniority['mid'],
            'Senior': seniority['senior'], 'Not set': seniority['unset'],
        },
        colors_map={
            'Junior': '#2a78d6', 'Mid': '#1baf7a',
            'Senior': '#eb6834', 'Not set': '#94A3B8',
        },
    )


def _stage_with_hbpr(row, stage):
    """Completion date, plus whether the HBPR attended Mid-year / Final Review."""
    done_on = row.get(f'{stage}_on')
    if not done_on:
        return 'Done' if row.get(f'{stage}_done') else 'Pending'
    return f"{done_on}{' (HBPR)' if row.get('hbpr_' + stage) else ''}"


def _governance_section(story, governance):
    pdf.section_title(story, 'Governance records')
    tables = [
        ('Open PIPs', ['Employee', 'Status', 'Start date', 'HR approved', 'Shared notes'],
         [[r['employee'], r['status'], r['start_date'], 'Yes' if r['approved'] else 'No',
           r['shared_notes'] or NO_DATA]
          for r in governance['open_pips']]),
        ('Open absences', ['Employee', 'Absence date', 'Reason'],
         [[r['employee'], r['absence_date'], r['reason'] or NO_DATA]
          for r in governance['open_absences']]),
        ('Pending promotion nominations', ['Employee', 'Nominated on'],
         [[r['employee'], r['nominated_on']] for r in governance['pending_promotions']]),
        ('EPR cycles', ['Employee', 'Goal setting', 'Mid-year', 'Final review', 'Goals'],
         [[r['employee'],
           r.get('goal_setting_on') or ('Done' if r['goal_setting_done'] else 'Pending'),
           _stage_with_hbpr(r, 'mid_year'),
           _stage_with_hbpr(r, 'final_review'),
           '; '.join(r.get('goal_titles') or []) or NO_DATA]
          for r in governance['epr_cycles']]),
        ('EPR stage evidence',
         ['Employee', 'Stage', 'Completed on', 'Recorded by', 'HBPR present', 'Summary'],
         [[r['employee'], r['stage'], r['completed_on'] or NO_DATA, r['recorded_by'] or NO_DATA,
           'Yes' if r['hbpr_present'] else 'No', r['summary'] or NO_DATA]
          for r in governance.get('epr_stage_evidence', [])]),
    ]
    for title, headers, rows in tables:
        pdf.sub_section(story, title)
        pdf.data_table(story, headers, rows or [['None open'] + [''] * (len(headers) - 1)])


def _partnership_section(story, hbpr_evidence):
    pdf.section_title(story, 'Partnership log')
    pdf.data_table(
        story, ['Kind', 'Date', 'Status', 'Shared summary / reason', 'Action items'],
        [[row['kind_display'], row['occurred_on'],
          'Cancelled' if row.get('status') == 'cancelled' else 'Held',
          (row.get('cancel_reason') if row.get('status') == 'cancelled' else row['shared_summary'])
          or NO_DATA,
          row['action_items'] or NO_DATA] for row in hbpr_evidence],
        col_widths=[30, 20, 20, 56, 52],
    )


def build_scorecard_pdf(scorecard, trend, governance, epr, period_label, leader_name,
                        generated_by, hbpr_evidence=None, include_restricted=True, extra_rows=()) -> bytes:
    """The TL scorecard PDF. `trend` and `scorecard` are already one-on-one masked
    for the viewer; `epr` is `services.epr_metrics` for the same team and year.
    `extra_rows` are Summary rows another plugin contributed."""
    buffer = io.BytesIO()
    doc, story, _styles = pdf.new_report(
        buffer,
        title='TL Scorecard Report',
        subtitle=leader_name,
        generated_by=generated_by,
        period_label=period_label,
    )
    rows = kpi_rows(scorecard, include_restricted=include_restricted, extra_rows=extra_rows)
    _cover(story, scorecard, leader_name, period_label, rows, include_restricted=include_restricted)
    _meetings_section(story, trend, include_restricted=include_restricted)
    _epr_section(story, scorecard, epr)
    _risks_section(story, scorecard)
    _governance_section(story, governance)
    if hbpr_evidence:
        _partnership_section(story, hbpr_evidence)
    doc.build(story)
    return buffer.getvalue()
