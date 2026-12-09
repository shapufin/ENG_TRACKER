"""Print kinds for the payroll run and the individual payslip.

Figures come from the helpers the Excel export uses, as exact strings, so the
PDF and ``generate_payroll_excel`` cannot disagree. The browser only formats.
"""
from decimal import Decimal
from types import SimpleNamespace

from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError

from apps.reports.export_registry import ExportKindSpec, register_export_kind
from core.mixins.permissions import is_hbpr_only

from .models import PayrollLine, PayrollRun
from .services.export_service import (
    RUN_PDF_CHUNK_SIZE,
    _dec,
    _format_bracket,
    _money,
    _overtime_block_rows,
    _overtime_rows,
    _pct,
    _run_summary_metrics,
    _standby_rows,
    _trace_amount_rate_base,
    payslip_pdf_title,
    run_branding,
    run_pdf_chunk_count,
    run_pdf_title,
)
from .viewsets import PayrollRunViewSet, _allowed_payroll_user_ids, scoped_lines

CURRENCY = 'ALL'


class RunNotFinalized(APIException):
    status_code = 409
    default_detail = 'Payroll exports are available only for finalized runs.'
    default_code = 'run_not_finalized'


class _RunParams(serializers.Serializer):
    run_id = serializers.IntegerField(min_value=1)
    chunk = serializers.IntegerField(min_value=0, required=False)


class _PayslipParams(serializers.Serializer):
    run_id = serializers.IntegerField(min_value=1)
    line_id = serializers.IntegerField(min_value=1)


def _validate(serializer_class, params):
    serializer = serializer_class(data=params)
    serializer.is_valid(raise_exception=True)
    return dict(serializer.validated_data)


def _full_name(user) -> str:
    return f'{user.first_name} {user.last_name}'.strip() or user.username


def _check_export_access(user):
    view = PayrollRunViewSet()
    view.request = SimpleNamespace(user=user)
    view.check_plugin_permission(view.plugin_name, 'export')
    if is_hbpr_only(user):
        raise PermissionDenied()


def _get_run(user, run_id):
    """The finalized run ``user`` may reach; the same 404 and 409 the run endpoints give.

    ``user`` is ``None`` for a system render, which only ever prints a finalized run.
    """
    run = PayrollRun.objects.select_related('rule_set', 'finalized_by').filter(pk=run_id).first()
    if run is None or (user is not None and not scoped_lines(user, run).exists()):
        raise NotFound('Payroll run not found.')
    if run.status != 'finalized':
        raise RunNotFinalized()
    return run


def _chunk_index(run, params) -> tuple[int, int]:
    """``(chunk, chunk_count)``. A run over one chunk is never printed as a silent first part."""
    count = run_pdf_chunk_count(run)
    chunk = params.get('chunk')
    if chunk is None and count > 1:
        raise ValidationError({'chunk': f'This run prints in {count} parts; request each part by number.'})
    chunk = chunk or 0
    if chunk >= count:
        raise ValidationError({'chunk': 'This part does not exist for the run.'})
    return chunk, count


def _check_run(user, params):
    _check_export_access(user)
    # A whole-run PDF covers every team's lines at once (`_ensure_unrestricted`).
    if _allowed_payroll_user_ids(user) is not None:
        raise PermissionDenied('This whole-run action is limited to unrestricted payroll access.')
    _chunk_index(_get_run(user, params['run_id']), params)
    return True


def _check_payslip(user, params):
    _check_export_access(user)
    run = _get_run(user, params['run_id'])
    if not scoped_lines(user, run).filter(pk=params['line_id']).exists():
        raise NotFound('Payroll line not found in this run.')
    return True


def _period_label(params) -> str:
    year, month = PayrollRun.objects.values_list('year', 'month').get(pk=params['run_id'])
    return f'{year}-{month:02d}'


def _header(user, run):
    org, footer = run_branding(run)
    rule_set = run.rule_set
    official = rule_set.validation_status == 'official'
    return {
        'generated_at': timezone.now().isoformat(),
        'viewer': _full_name(user) if user else None,
        'generated_by': None if user else 'year close',
        'run_id': run.pk,
        'organization': org,
        'footer': footer,
        'currency': CURRENCY,
        'period_label': run.period_label,
        'rule_set': {
            'name': rule_set.name, 'version': rule_set.version, 'validation_status': rule_set.validation_status,
        },
        'warning': None if official else (
            f"Calculated using a '{rule_set.validation_status}' rule set ({rule_set.name} v{rule_set.version}); "
            'verify against official figures before relying on this document.'
        ),
    }


def _leader_name(user) -> str:
    leader = getattr(getattr(user, 'profile', None), 'albanian_tl', None)
    return _full_name(leader) if leader else 'No Line Manager'


def _earnings(line):
    total_gross = line.total_gross

    def share(amount):
        return f'{_pct(amount, total_gross):.1f}'

    rows = [{
        'label': 'Base monthly wage', 'hours': None, 'rate': None,
        'amount': _money(line.gross_monthly_wage), 'share': share(line.gross_monthly_wage), 'emphasis': None,
    }]
    for ot in _overtime_rows(line):
        rows.append({
            'label': f"Overtime: {ot['label']}", 'hours': f"{ot['hours']:.2f}",
            'rate': f"{ot['multiplier_pct']:.0f}%", 'amount': _money(ot['amount']),
            'share': f"{ot['pct_of_gross']:.1f}", 'emphasis': None,
        })
    if line.overtime_amount:
        rows.append({
            'label': 'Total overtime', 'hours': f'{line.overtime_hours:.2f}', 'rate': None,
            'amount': _money(line.overtime_amount), 'share': share(line.overtime_amount), 'emphasis': 'subtotal',
        })
    for sb in _standby_rows(line):
        rows.append({
            'label': sb['label'], 'hours': f"{sb['hours']:.2f}", 'rate': f"{_money(sb['rate'])} / h",
            'amount': _money(sb['amount']), 'share': f"{sb['pct_of_gross']:.1f}", 'emphasis': None,
        })
    rows.append({
        'label': 'Total gross', 'hours': None, 'rate': None,
        'amount': _money(total_gross), 'share': '100.0' if total_gross else '0.0', 'emphasis': 'total',
    })
    return rows


def _contribution_rows(trace, items, total_label, total_amount, total_rate):
    rows = []
    for label, key in items:
        base, rate, amount = _trace_amount_rate_base(trace, key)
        rows.append({
            'label': label, 'base': _money(base), 'rate': f'{rate * 100:.1f}%',
            'amount': _money(amount), 'emphasis': None,
        })
    rows.append({
        'label': total_label, 'base': None, 'rate': total_rate, 'amount': _money(total_amount),
        'emphasis': 'total',
    })
    return rows


def _payslip_data(line):
    user = line.user
    profile = getattr(user, 'profile', None)
    trace = line.calculation_trace or {}
    total_gross = line.total_gross
    tax_info = trace.get('income_tax') or {}
    tax_base = _dec(tax_info.get('tax_base'))
    deductions = _contribution_rows(
        trace,
        (('Social security', 'employee_social'), ('Health insurance', 'employee_health')),
        'Total employee deductions', line.total_employee_deductions,
        f'{_pct(line.total_employee_deductions, total_gross):.1f}% of gross',
    )
    deductions.insert(-1, {
        'label': 'Income tax', 'base': _money(tax_base),
        'rate': f'{_pct(line.income_tax, tax_base) if tax_base else 0:.1f}% eff.',
        'amount': _money(line.income_tax), 'emphasis': None,
    })
    employer = _contribution_rows(
        trace,
        (('Employer social security', 'employer_social'), ('Employer health insurance', 'employer_health')),
        'Total employer cost', line.total_employer_cost,
        f'{_pct(line.total_employer_cost - total_gross, total_gross):.1f}% overhead',
    )
    carried = (line.carryover_breakdown or {}).get('carried_over', [])
    return {
        'line_id': line.pk,
        'employee': {
            'name': _full_name(user),
            'username': user.username,
            'code': (profile.code if profile is not None else None) or '',
            'line_manager': _leader_name(user),
            'employment_type': profile.get_employment_type_display() if profile is not None else '',
        },
        'earnings': _earnings(line),
        'deductions': deductions,
        'tax_brackets': '; '.join(_format_bracket(b) for b in tax_info.get('brackets') or []),
        'employer': employer,
        'overtime_entries': [
            {
                'date': block['date'].isoformat(), 'window': block['window'],
                'entries': block['entries'], 'hours': f"{block['hours']:.2f}",
            }
            for block in _overtime_block_rows(line.source_entries.filter(source_kind='overtime'))
        ],
        'carryover': [
            {
                'period': f"{item.get('from_period', '')} to {item.get('resolved_period', '')}"
                          + (f" ({item['resolution_reason']})" if item.get('resolution_reason', 'normal') != 'normal' else ''),
                'overtime_hours': str(item.get('overtime_hours', '0')),
                'overtime_amount': _money(_dec(item.get('overtime_amount'))),
                'standby_hours': str(item.get('standby_hours', '0')),
                'standby_amount': _money(_dec(item.get('standby_amount'))),
            }
            for item in carried
        ],
        'net_pay': _money(line.net_pay),
        'net_pct': f'{_pct(line.net_pay, total_gross):.1f}',
        'warnings': [str(w) for w in line.warnings or []],
    }


def _payslip_payload(user, params):
    run = _get_run(user, params['run_id'])
    lines = scoped_lines(user, run) if user else run.lines.select_related('user', 'user__profile')
    line = lines.select_related('user__profile__albanian_tl').filter(pk=params['line_id']).first()
    if line is None:
        raise NotFound('Payroll line not found in this run.')
    return {**_header(user, run), 'payslip': _payslip_data(line)}


def _team_rows(lines):
    teams: dict[str, dict] = {}
    for line in lines:
        row = teams.setdefault(_leader_name(line.user), {
            'people': 0, 'gross': Decimal('0'), 'overtime': Decimal('0'), 'standby': Decimal('0'),
            'deductions': Decimal('0'), 'net': Decimal('0'),
        })
        row['people'] += 1
        row['gross'] += line.total_gross
        row['overtime'] += line.overtime_amount
        row['standby'] += line.standby_amount
        row['deductions'] += line.total_employee_deductions
        row['net'] += line.net_pay
    return teams


def _cover(run, lines):
    metrics = _run_summary_metrics(run, lines)
    by_label = {label: value for label, value, _kind in metrics}
    base = sum((line.gross_monthly_wage for line in lines), Decimal('0'))
    overtime = sum((line.overtime_amount for line in lines), Decimal('0'))
    standby = sum((line.standby_amount for line in lines), Decimal('0'))
    deductions = sum((line.total_employee_deductions for line in lines), Decimal('0'))
    gross = sum((line.total_gross for line in lines), Decimal('0'))
    teams = _team_rows(lines)
    format_kind = {'amount': _money, 'count': lambda v: str(int(v)), 'pct': lambda v: f'{v:.2f}'}
    return {
        'kpis': {
            'headcount': int(by_label['Employee Count']),
            'total_gross': _money(by_label['Total Gross']),
            'total_net': _money(by_label['Total Net Pay']),
            'total_employer_cost': _money(by_label['Total Employer Cost']),
        },
        'metrics': [{'label': label, 'value': format_kind[kind](value), 'kind': kind} for label, value, kind in metrics],
        'composition': [
            {'label': label, 'amount': _money(amount), 'share': f'{_pct(amount, gross):.1f}'}
            for label, amount in (('Base wage', base), ('Overtime', overtime), ('Standby', standby))
        ],
        'deductions_share': {'amount': _money(deductions), 'share': f'{_pct(deductions, gross):.1f}'},
        'teams': [
            {'team': name, 'people': row['people'], **{key: _money(row[key]) for key in (
                'gross', 'overtime', 'standby', 'deductions', 'net')}}
            for name, row in sorted(teams.items())
        ],
        'team_total': {
            'people': len(lines),
            **{key: _money(sum((row[key] for row in teams.values()), Decimal('0'))) for key in (
                'gross', 'overtime', 'standby', 'deductions', 'net')},
        },
    }


def _run_payload(user, params):
    run = _get_run(user, params['run_id'])
    chunk, chunk_count = _chunk_index(run, params)
    start = chunk * RUN_PDF_CHUNK_SIZE
    queryset = run.lines.select_related(
        'user', 'user__profile', 'user__profile__albanian_tl'
    ).order_by('user__username')
    # Only the cover needs every line; later parts slice their own page of the run.
    lines = list(queryset) if chunk == 0 else list(queryset[start:start + RUN_PDF_CHUNK_SIZE])
    page = lines[:RUN_PDF_CHUNK_SIZE] if chunk == 0 else lines
    return {
        **_header(user, run),
        'status': run.status,
        'finalized_at': run.finalized_at.isoformat() if run.finalized_at else None,
        'finalized_by': _full_name(run.finalized_by) if run.finalized_by else None,
        'chunk_index': chunk,
        'chunk_count': chunk_count,
        'cover': _cover(run, lines) if chunk == 0 else None,
        'payslips': [_payslip_data(line) for line in page],
    }


def register():
    register_export_kind(ExportKindSpec(
        kind='payroll.run', route='payroll-run', plugin='payroll',
        check_permission=_check_run, validate_params=lambda params: _validate(_RunParams, params),
        build_payload=_run_payload,
        filename=lambda user, params: f'payroll_{_period_label(params)}.pdf',
        title=lambda params: run_pdf_title(_period_label(params)),
        expected_marker=lambda params: _period_label(params),
        system_allowed=True,
    ))
    register_export_kind(ExportKindSpec(
        kind='payroll.payslip', route='payslip', plugin='payroll',
        check_permission=_check_payslip, validate_params=lambda params: _validate(_PayslipParams, params),
        build_payload=_payslip_payload,
        filename=lambda user, params: (
            f"payslip_{PayrollLine.objects.values_list('user__username', flat=True).get(pk=params['line_id'])}"
            f'_{_period_label(params)}.pdf'
        ),
        title=lambda params: payslip_pdf_title(_period_label(params)),
        expected_marker=lambda params: _period_label(params),
        system_allowed=True,
    ))
