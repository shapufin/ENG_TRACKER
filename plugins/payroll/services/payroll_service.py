"""
Payroll service — bridges the pure calculator with database models.

This module handles:
- Resolving wages, rule sets, work calendars, and overtime/standby entries.
- Building ``PayrollCalculationInput`` from database data.
- Persisting ``PayrollCalculationResult`` as ``PayrollLine`` rows.
- Run-level operations: generate draft, recalculate, finalize.
"""
from __future__ import annotations

import logging
from datetime import date, time, timedelta
from decimal import Decimal
from typing import Optional

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.overtime.models import OvertimeLog
from apps.standby.models import StandbyLog
from apps.users.services.approval_periods import (
    auto_finalize_approval_periods,
    work_date_cutoff,
)
from core.utils.timezone_local import business_today, business_tz

from ..models import (
    PayrollConfiguration,
    PayrollLine,
    PayrollRunEntry,
    PayrollRuleSet,
    PayrollRun,
    PayrollWorkCalendar,
    WageAssignment,
)
from .overtime_bands import OvertimeBandRules
from .calculator import (
    ContributionRateInput,
    OvertimeCategoryInput,
    OvertimeEntryInput,
    PayrollCalculationInput,
    StandbyEntryInput,
    TaxBracketInput,
    calculate_payroll,
    clock_text,
)

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Rule set resolution
# ---------------------------------------------------------------------------

def _build_tax_bracket_inputs(rule_set: PayrollRuleSet) -> list[TaxBracketInput]:
    brackets = rule_set.tax_brackets.all().order_by('order', 'lower_bound')
    return [
        TaxBracketInput(
            lower_bound=b.lower_bound,
            upper_bound=b.upper_bound,
            rate=b.rate,
            fixed_amount=b.fixed_amount,
        )
        for b in brackets
    ]


def _build_contribution_rate_inputs(rule_set: PayrollRuleSet) -> list[ContributionRateInput]:
    rates = rule_set.contribution_rates.all()
    return [
        ContributionRateInput(
            contribution_type=r.contribution_type,
            side=r.side,
            rate=r.rate,
            cap=r.cap,
            floor=r.floor,
        )
        for r in rates
    ]


def _build_overtime_category_inputs(rule_set: PayrollRuleSet) -> list[OvertimeCategoryInput]:
    cats = rule_set.overtime_categories.all().order_by('order', 'code')
    return [
        OvertimeCategoryInput(
            code=c.code,
            multiplier=c.multiplier,
            night_start_hour=c.night_start_hour,
            night_end_hour=c.night_end_hour,
            applies_weekend=c.applies_weekend,
            applies_holiday=c.applies_holiday,
        )
        for c in cats
    ]


def _build_overtime_band_rules(rule_set: PayrollRuleSet) -> Optional[OvertimeBandRules]:
    if rule_set.overtime_pricing != 'banded':
        return None
    return OvertimeBandRules(
        ot_premium=rule_set.ot_premium,
        weekend_holiday_premium=rule_set.weekend_holiday_premium,
        evening_premium=rule_set.evening_premium,
        night_premium=rule_set.night_premium,
        evening_start_hour=rule_set.evening_start_hour,
        night_start_hour=rule_set.night_start_hour,
        night_end_hour=rule_set.night_end_hour,
    )


# ---------------------------------------------------------------------------
# Work calendar resolution
# ---------------------------------------------------------------------------

def _get_month_range(year: int, month: int) -> tuple[date, date]:
    start = date(year, month, 1)
    if month == 12:
        end = date(year, 12, 31)
    else:
        end = date(year, month + 1, 1) - timedelta(days=1)
    return start, end


def _resolve_work_calendar(config: PayrollConfiguration, year: int) -> Optional[PayrollWorkCalendar]:
    return PayrollWorkCalendar.objects.filter(
        country=config.country, year=year, is_active=True,
    ).first()


def ensure_calendar_covers_holidays(config: PayrollConfiguration, year: int, month: int) -> None:
    """Refuse a draft that would price a public holiday as a normal day (audit M4).

    Payroll reads holidays only from the work calendar. If HR has a global holiday in
    the month that the active calendar does not mark (no calendar for the year, or the
    holiday was never synced), the weekday fallback would freeze a wrong number.
    """
    from apps.leave_management.models.core import global_holiday_dates

    start, end = _get_month_range(year, month)
    holidays = global_holiday_dates(start, end)
    if not holidays:
        return
    calendar = _resolve_work_calendar(config, year)
    if calendar is None:
        raise ValidationError(
            f'No active work calendar for {year}, but public holidays exist in {year}-{month:02d}. '
            f'Create or seed the {year} work calendar first.'
        )
    marked = set(calendar.workdays.filter(date__in=holidays, is_holiday=True).values_list('date', flat=True))
    missing = sorted(holidays - marked)
    if missing:
        raise ValidationError(
            f'The {year} work calendar does not mark these public holidays: '
            f'{", ".join(d.isoformat() for d in missing)}. Sync the calendar first.'
        )


def _get_month_workdays(config: PayrollConfiguration, year: int, month: int) -> dict:
    """Return working-days info for the month.

    Returns dict with:
    - working_days: int
    - standard_hours: Decimal
    - holiday_dates: set[date]
    """
    start, end = _get_month_range(year, month)
    calendar = _resolve_work_calendar(config, year)

    holiday_dates: set[date] = set()
    working_days = 0
    standard_hours = Decimal('0')

    if calendar:
        workdays = calendar.workdays.filter(date__gte=start, date__lte=end)
        for wd in workdays:
            if wd.is_holiday:
                holiday_dates.add(wd.date)
            if wd.is_working_day:
                working_days += 1
                standard_hours += wd.standard_hours
    else:
        # Fallback: count weekdays (Mon–Fri) in the month
        current = start
        while current <= end:
            if current.weekday() < 5:
                working_days += 1
                standard_hours += config.default_workday_hours
            current += timedelta(days=1)

    # Compute monthly standard hours based on strategy
    if config.monthly_hours_strategy == 'fixed_174':
        standard_hours = Decimal('174')
    elif config.monthly_hours_strategy == 'calendar_days':
        standard_hours = Decimal(end.day * 8)
    # else: workdays_x8 — already computed above

    return {
        'working_days': working_days,
        'standard_hours': standard_hours,
        'holiday_dates': holiday_dates,
    }


# ---------------------------------------------------------------------------
# Overtime and standby resolution
# ---------------------------------------------------------------------------

def _finalized_periods_before(period: date) -> set[date]:
    """Return requested periods whose PayrollRun is already finalized."""
    return {
        date(run.year, run.month, 1)
        for run in PayrollRun.objects.filter(
            status='finalized',
            year__lte=period.year,
        ).only('year', 'month')
        if date(run.year, run.month, 1) < period
    }


def _source_queryset(model, source_kind: str, user, period: date, only_approved: bool):
    """Select normal entries and unresolved entries from finalized targets."""
    finalized_periods = _finalized_periods_before(period)
    filters = Q(requested_processing_period=period)
    if finalized_periods:
        filters |= Q(requested_processing_period__in=finalized_periods)
    qs = model.objects.filter(user=user, is_deleted=False).filter(filters)
    if only_approved:
        qs = qs.filter(status='approved')
    else:
        qs = qs.exclude(status='rejected')

    finalized_ids = PayrollRunEntry.objects.filter(
        source_kind=source_kind,
        status='finalized',
    ).values('source_id')
    return qs.exclude(id__in=finalized_ids).order_by('date', 'id')


def _get_overtime_entries(user, period: date, only_approved: bool) -> list[OvertimeEntryInput]:
    qs = _source_queryset(OvertimeLog, 'overtime', user, period, only_approved)
    return [
        OvertimeEntryInput(
            date=ot.date,
            hours=ot.hours,
            start_time=ot.start_time,
            end_time=ot.end_time,
            source_id=ot.id,
            requested_period=ot.requested_processing_period or ot.date.replace(day=1),
            source_status=ot.status,
        )
        for ot in qs
    ]


def _get_standby_entries(user, period: date, only_approved: bool) -> list[StandbyEntryInput]:
    qs = _source_queryset(StandbyLog, 'standby', user, period, only_approved)
    return [
        StandbyEntryInput(
            date=sb.date,
            hours=sb.hours,
            source_id=sb.id,
            requested_period=sb.requested_processing_period or sb.date.replace(day=1),
            source_status=sb.status,
        )
        for sb in qs
    ]


def _get_source_holidays(config: PayrollConfiguration, entries, *, by_hour: bool = True) -> set[date]:
    """Load the holidays that touch the source entries.

    An overtime shift past midnight also works the next day, so that day counts
    even when nobody has an entry dated on it (24 into 25 December). It may sit in
    the next year's calendar (31 December into 1 January).

    ``by_hour`` is False for category pricing, which rates a whole entry by its start
    day, so a missing next-day holiday cannot change an amount and must not block a run.
    """
    after_midnight = {
        entry.date + timedelta(days=1) for entry in entries
        if isinstance(entry, OvertimeEntryInput) and _runs_past_midnight(entry.start_time, entry.end_time)
    }
    dates = {entry.date for entry in entries} | after_midnight
    holidays: set[date] = set()
    for year in {item.year for item in dates}:
        calendar = _resolve_work_calendar(config, year)
        if not calendar:
            continue
        workdays = calendar.workdays.filter(date__in=dates, is_holiday=True)
        holidays.update(workday.date for workday in workdays)
    if by_hour:
        _refuse_unmarked_holidays(after_midnight, holidays)
    return holidays


def _runs_past_midnight(start, end) -> bool:
    """Whether a shift works any minute of the next day; ending at 00:00 does not."""
    return start is not None and end is not None and time(0) < end <= start


def _refuse_unmarked_holidays(days: set[date], marked: set[date]) -> None:
    """Same rule as ``ensure_calendar_covers_holidays``, for days outside the run's month."""
    from apps.leave_management.models.core import global_holiday_dates

    if not days:
        return
    missing = sorted((global_holiday_dates(min(days), max(days)) & days) - marked)
    if missing:
        raise ValidationError(
            f'Overtime runs past midnight into public holidays that the work calendar does not mark: '
            f'{", ".join(day.isoformat() for day in missing)}. Create or sync that year\'s calendar first.'
        )


# ---------------------------------------------------------------------------
# Calendar inputs: what a line was priced on, so a later holiday is noticed
# ---------------------------------------------------------------------------

def _marked_holidays(config: PayrollConfiguration, dates) -> set[date]:
    """The ``dates`` the work calendar of their year marks as holidays."""
    marked: set[date] = set()
    for year in {day.year for day in dates}:
        calendar = _resolve_work_calendar(config, year)
        if calendar:
            marked.update(calendar.workdays.filter(date__in=dates, is_holiday=True).values_list('date', flat=True))
    return marked


def _trace_with_calendar(trace: dict, config: PayrollConfiguration, inp: PayrollCalculationInput) -> dict:
    dates = {entry.date for entry in (*inp.overtime_entries, *inp.standby_entries)}
    dates |= {
        entry.date + timedelta(days=1) for entry in inp.overtime_entries
        if _runs_past_midnight(entry.start_time, entry.end_time)
    }
    return {**trace, 'settings': _calculation_settings(config), 'calendar': {
        'dates': sorted(day.isoformat() for day in dates),
        'holidays': sorted(day.isoformat() for day in _marked_holidays(config, dates)),
    }}


def _ensure_calendar_unchanged(run: PayrollRun, config: PayrollConfiguration, lines) -> None:
    """Refuse to finalize a draft whose working days or holidays changed after it was priced."""
    ensure_calendar_covers_holidays(config, run.year, run.month)
    month = _get_month_workdays(config, run.year, run.month)
    recorded = [(line.calculation_trace or {}).get('calendar') or {} for line in lines]
    dates = {date.fromisoformat(day) for item in recorded for day in item.get('dates', ())}
    holidays = {day.isoformat() for day in _marked_holidays(config, dates)}
    for line, item in zip(lines, recorded):
        # Drafts generated before the calendar was recorded have no ``dates``.
        holidays_changed = item and set(item['holidays']) != holidays.intersection(item['dates'])
        if (
            holidays_changed
            or line.monthly_working_days != month['working_days']
            or line.monthly_standard_hours != month['standard_hours']
        ):
            raise ValidationError(
                'The work calendar changed since this draft was generated. '
                'Regenerate the payroll run before finalizing.'
            )


# ---------------------------------------------------------------------------
# Configuration snapshot
# ---------------------------------------------------------------------------

def _snapshot_config(config: PayrollConfiguration) -> dict:
    return {
        'currency': config.currency,
        'country': config.country,
        'rounding_mode': config.rounding_mode,
        'rounding_precision': config.rounding_precision,
        'weekday_standby_hourly_rate': str(config.weekday_standby_hourly_rate),
        'weekend_standby_hourly_rate': str(config.weekend_standby_hourly_rate),
        'monthly_hours_strategy': config.monthly_hours_strategy,
        'default_workday_hours': str(config.default_workday_hours),
        'only_approved_entries': config.only_approved_entries,
        'require_tl_closed_before_finalize': config.require_tl_closed_before_finalize,
        'overtime_is_taxable': config.overtime_is_taxable,
        'standby_is_taxable': config.standby_is_taxable,
        'overtime_is_contribution_bearing': config.overtime_is_contribution_bearing,
        'standby_is_contribution_bearing': config.standby_is_contribution_bearing,
        'missing_timestamp_fallback_category': config.missing_timestamp_fallback_category,
        'rules_source_label': config.rules_source_label,
        'rules_validation_status': config.rules_validation_status,
        'organization_name': config.organization_name,
        'payslip_footer': config.payslip_footer,
    }


# Snapshot keys that are not calculation inputs: the finalize gate flag and
# payslip branding may change after a draft was generated without staling it.
_NON_CALCULATION_SNAPSHOT_KEYS = frozenset({
    'require_tl_closed_before_finalize', 'organization_name', 'payslip_footer',
})


def _calculation_settings(config: PayrollConfiguration) -> dict:
    return {
        key: value for key, value in _snapshot_config(config).items()
        if key not in _NON_CALCULATION_SNAPSHOT_KEYS
    }


def _ensure_draft_inputs_current(run: PayrollRun, config: PayrollConfiguration) -> None:
    """Refuse to finalize a draft whose wage, calculation config or work calendar
    changed after it was generated (finalizing would freeze outdated numbers)."""
    stale_message = (
        'Wage or payroll configuration changed since this draft was generated. '
        'Regenerate the payroll run before finalizing.'
    )
    snapshot = run.configuration_snapshot or {}
    current = _calculation_settings(config)
    for key, value in current.items():
        if key in snapshot and snapshot[key] != value:
            raise ValidationError(stale_message)
    # One query for every line's applicable wage (same window as
    # ``WageAssignment.resolve_for_month``), not one query per line.
    month_start, month_end = _get_month_range(run.year, run.month)
    lines = list(run.lines.only(
        'user_id', 'wage_assignment_id', 'gross_monthly_wage',
        'monthly_working_days', 'monthly_standard_hours', 'calculation_trace',
    ))
    applicable: dict[int, list] = {}
    for wage in WageAssignment.objects.filter(
        user_id__in=[line.user_id for line in lines],
        is_active=True,
        effective_from__lte=month_end,
    ).filter(Q(effective_to__isnull=True) | Q(effective_to__gte=month_start)):
        applicable.setdefault(wage.user_id, []).append(wage)
    for line in lines:
        wages = applicable.get(line.user_id, [])
        if len(wages) != 1:
            raise ValidationError(stale_message)
        wage = wages[0]
        if wage.pk != line.wage_assignment_id or wage.gross_monthly_wage != line.gross_monthly_wage:
            raise ValidationError(stale_message)
    for line in lines:
        priced_on = (line.calculation_trace or {}).get('settings', {})
        if any(current.get(key, value) != value for key, value in priced_on.items()):
            raise ValidationError(stale_message)
    _ensure_calendar_unchanged(run, config, lines)


# ---------------------------------------------------------------------------
# Build calculation input
# ---------------------------------------------------------------------------

def build_calculation_input(
    user, year: int, month: int,
    config: Optional[PayrollConfiguration] = None,
    rule_set: Optional[PayrollRuleSet] = None,
    wage: Optional[WageAssignment] = None,
) -> PayrollCalculationInput:
    """Build a ``PayrollCalculationInput`` from database data for one user/month."""
    if config is None:
        config = PayrollConfiguration.get_singleton()

    start, end = _get_month_range(year, month)

    # Resolve rule set
    if rule_set is None:
        rule_set = PayrollRuleSet.resolve_for_date(start, config.default_tax_profile)
    if rule_set is None:
        raise ValidationError(
            f'No active payroll rule set effective on {start}. '
            f'Create one in Payroll Settings before generating runs.'
        )

    # Resolve wage (use provided instance to avoid duplicate queries)
    if wage is None:
        wage = WageAssignment.resolve_for_month(user, year, month)

    # Work calendar
    cal_info = _get_month_workdays(config, year, month)

    # Overtime and standby are selected by requested/resolved processing period,
    # not by work-date month. Work dates remain available to classify each entry.
    processing_period = date(year, month, 1)
    overtime_entries = _get_overtime_entries(user, processing_period, config.only_approved_entries)
    standby_entries = _get_standby_entries(user, processing_period, config.only_approved_entries)
    source_entries = [*overtime_entries, *standby_entries]
    holiday_dates = _get_source_holidays(
        config, source_entries, by_hour=rule_set.overtime_pricing == 'banded',
    )

    # Rule set inputs
    tax_brackets = _build_tax_bracket_inputs(rule_set)
    contribution_rates = _build_contribution_rate_inputs(rule_set)
    overtime_categories = _build_overtime_category_inputs(rule_set)

    return PayrollCalculationInput(
        user_id=user.id,
        user_display=user.get_full_name() or user.username,
        year=year,
        month=month,
        gross_monthly_wage=wage.gross_monthly_wage,
        monthly_working_days=cal_info['working_days'],
        monthly_standard_hours=cal_info['standard_hours'],
        overtime_entries=overtime_entries,
        standby_entries=standby_entries,
        weekday_standby_rate=config.weekday_standby_hourly_rate,
        weekend_standby_rate=config.weekend_standby_hourly_rate,
        tax_brackets=tax_brackets,
        contribution_rates=contribution_rates,
        overtime_categories=overtime_categories,
        rounding_mode=config.rounding_mode,
        rounding_precision=config.rounding_precision,
        missing_timestamp_fallback_category=config.missing_timestamp_fallback_category,
        holiday_dates=holiday_dates,
        overtime_is_taxable=config.overtime_is_taxable,
        standby_is_taxable=config.standby_is_taxable,
        overtime_is_contribution_bearing=config.overtime_is_contribution_bearing,
        standby_is_contribution_bearing=config.standby_is_contribution_bearing,
        rule_set_code=rule_set.code,
        rule_set_version=rule_set.version,
        overtime_band_rules=_build_overtime_band_rules(rule_set),
    )


# ---------------------------------------------------------------------------
# Run operations
# ---------------------------------------------------------------------------

def _create_run_entries(run: PayrollRun, line: PayrollLine, result) -> None:
    """Persist draft source-entry inclusion snapshots for one line."""
    resolved_period = date(run.year, run.month, 1)
    entries = []
    for detail in result.entry_details:
        requested_period = date.fromisoformat(detail['requested_period'])
        source_kind = detail['source_kind']
        amount = Decimal(detail['amount'])
        entries.append(PayrollRunEntry(
            run=run,
            line=line,
            source_kind=source_kind,
            source_id=detail['source_id'],
            user_id=line.user_id,
            work_date=date.fromisoformat(detail['work_date']),
            requested_period=requested_period,
            resolved_period=resolved_period,
            hours=Decimal(detail['hours']),
            overtime_amount=amount if source_kind == 'overtime' else Decimal('0'),
            standby_amount=amount if source_kind == 'standby' else Decimal('0'),
            source_status=detail.get('source_status', 'approved'),
            resolution_reason=(
                'target_finalized' if requested_period < resolved_period else 'normal'
            ),
            status='draft',
        ))
    PayrollRunEntry.objects.bulk_create(entries)


def payroll_exclusion_reasons(user_ids, periods) -> dict:
    """``{(user_id, year, month): reason}`` for people payroll never pays that month.

    The one answer to "is this person a payroll subject?" outside run generation
    (year-close readiness, audit 2026-11-17 H2). Same rules as
    ``partition_payable_users`` plus the automatic run's active-user filter
    (``_payable_wage_users``): superuser, Manager, deactivated, no wage for the month.
    Pairs that ARE payroll subjects are absent from the result.
    """
    from django.contrib.auth import get_user_model
    from apps.users.services.team_leaders import italian_tl_user_ids

    users = {u.id: u for u in get_user_model().objects.filter(id__in=set(user_ids))}
    managers = italian_tl_user_ids()
    reasons = {}
    for user_id, year, month in set(periods):
        user = users.get(user_id)
        if user is None:
            continue
        if user.is_superuser:
            reasons[(user_id, year, month)] = 'superuser'
        elif user_id in managers:
            reasons[(user_id, year, month)] = 'Manager'
        elif not user.is_active:
            reasons[(user_id, year, month)] = 'deactivated'
        else:
            try:
                WageAssignment.resolve_for_month(user, year, month)
            except ValidationError:
                reasons[(user_id, year, month)] = 'no wage for the month'
    return reasons


def partition_payable_users(users, year: int, month: int):
    """Split users into (payable, skipped) for a payroll month.

    Superusers and Managers are never payroll subjects. A user
    whose wage does not cover the month (or overlaps) is skipped with the
    model's own message, instead of aborting the whole run.
    """
    from apps.users.services.team_leaders import italian_tl_user_ids
    it_tl_ids = italian_tl_user_ids()
    payable, skipped = [], []
    for user in users:
        if user.is_superuser or user.id in it_tl_ids:
            continue
        try:
            WageAssignment.resolve_for_month(user, year, month)
        except ValidationError as exc:
            skipped.append({'user_id': user.id, 'username': user.username, 'reason': exc.messages[0]})
            continue
        payable.append(user)
    return payable, skipped


def generate_draft_run(run: PayrollRun, users, replace_user_ids=None) -> list[PayrollLine]:
    """Generate (or regenerate) draft payroll lines for ``users``.

    ``replace_user_ids=None`` replaces every draft line and entry of the run.
    A set of user ids replaces only those users' draft lines and entries, so a
    scoped regenerate leaves other users' lines untouched. Totals are always
    recomputed from the lines that remain. Raises unless the run is a draft, or when the
    work calendar does not cover the month's public holidays.
    """
    config = PayrollConfiguration.get_singleton()
    ensure_calendar_covers_holidays(config, run.year, run.month)

    with transaction.atomic():
        locked_run = PayrollRun.objects.select_for_update().select_related('rule_set').get(pk=run.pk)
        if locked_run.status != 'draft':
            raise ValidationError(
                f'Only draft runs can be regenerated. Current status: {locked_run.status}.'
            )
        rule_set = locked_run.rule_set

        # Clear existing draft source snapshots and lines together.
        drafts = locked_run.source_entries.filter(status='draft')
        existing_lines = locked_run.lines.all()
        if replace_user_ids is not None:
            drafts = drafts.filter(user_id__in=replace_user_ids)
            existing_lines = existing_lines.filter(user_id__in=replace_user_ids)
        drafts.delete()
        existing_lines.delete()

        lines: list[PayrollLine] = []
        for user in users:
            # Resolve wage once — passed to build_calculation_input to
            # avoid a duplicate query, and reused for the FK reference.
            wage = WageAssignment.resolve_for_month(user, locked_run.year, locked_run.month)
            inp = build_calculation_input(
                user, locked_run.year, locked_run.month, config, rule_set, wage=wage,
            )
            result = calculate_payroll(inp)

            # PERF-09: deliberately one create per user, not bulk_create.
            # PayrollLine.save() is the finalized-run immutability guard and
            # bulk_create would bypass it. See test_generate_finalize_budget.py.
            line = PayrollLine.objects.create(
                user=user,
                run=locked_run,
                wage_assignment=wage,
                # The exact input, not the whole-lek display value: the stale-draft
                # check compares this against WageAssignment (see _ensure_draft_inputs_current).
                gross_monthly_wage=wage.gross_monthly_wage,
                monthly_working_days=result.monthly_working_days,
                monthly_standard_hours=result.monthly_standard_hours,
                overtime_hours=result.overtime_hours,
                overtime_amount=result.overtime_amount,
                standby_hours=result.standby_hours,
                standby_amount=result.standby_amount,
                total_gross=result.total_gross,
                taxable_base=result.taxable_base,
                contribution_base=result.contribution_base,
                employee_social=result.employee_social,
                employee_health=result.employee_health,
                income_tax=result.income_tax,
                total_employee_deductions=result.total_employee_deductions,
                net_pay=result.net_pay,
                employer_social=result.employer_social,
                employer_health=result.employer_health,
                total_employer_cost=result.total_employer_cost,
                overtime_breakdown={
                    'categories': [
                        {'code': b.code, 'hours': str(b.hours),
                         'multiplier': str(b.multiplier), 'amount': str(b.amount)}
                        for b in result.overtime_breakdown
                    ],
                },
                carryover_breakdown=result.carryover_breakdown,
                calculation_trace=_trace_with_calendar(result.calculation_trace, config, inp),
                warnings=result.warnings,
                rule_set_version=result.rule_set_version,
            )
            _create_run_entries(locked_run, line, result)
            lines.append(line)

        # Update run totals
        _update_run_totals(locked_run)
        if replace_user_ids is None or not locked_run.configuration_snapshot:
            # A partial regenerate leaves other lines on the old inputs, so it
            # must not relabel the whole run with the new configuration.
            locked_run.configuration_snapshot = _snapshot_config(config)
        locked_run.save()
        run.totals = locked_run.totals
        run.configuration_snapshot = locked_run.configuration_snapshot

    return lines


def aggregate_line_totals(lines) -> dict:
    """Totals JSON for a queryset of payroll lines (a whole run, or a scoped subset)."""
    from django.db.models import Count, Sum
    agg = lines.aggregate(
        line_count=Count('pk'),
        total_gross=Sum('total_gross'),
        total_deductions=Sum('total_employee_deductions'),
        total_net=Sum('net_pay'),
        total_employer_cost=Sum('total_employer_cost'),
        total_overtime=Sum('overtime_amount'),
        total_standby=Sum('standby_amount'),
    )
    return {
        'total_gross': str(agg['total_gross'] or Decimal('0')),
        'total_deductions': str(agg['total_deductions'] or Decimal('0')),
        'total_net': str(agg['total_net'] or Decimal('0')),
        'total_employer_cost': str(agg['total_employer_cost'] or Decimal('0')),
        'total_overtime': str(agg['total_overtime'] or Decimal('0')),
        'total_standby': str(agg['total_standby'] or Decimal('0')),
        'line_count': agg['line_count'],
    }


def _update_run_totals(run: PayrollRun):
    """Aggregate line totals into the run's totals JSON field."""
    run.totals = aggregate_line_totals(run.lines.all())


def _closure_label(user: dict) -> str:
    """``username`` plus the people HR should chase to close that user's month."""
    owners = [
        f'{label}: {user[key]}'
        for key, label in (('line_manager', 'Line Manager'), ('manager', 'Manager'))
        if user.get(key)
    ]
    return f"{user['username']} ({', '.join(owners)})" if owners else user['username']


def get_period_closure_status(run: PayrollRun) -> dict:
    """Return TL approval-period closure readiness for every payroll line user.

    Base-wage-only employees still need their approval period closed before a
    run can be finalized; they may submit late OT/standby after the cutoff.
    """
    from apps.users.models import ApprovalPeriodCloseMember

    period = date(run.year, run.month, 1)
    entries = list(run.source_entries.select_related('user').all())
    users = {
        line.user_id: line.user
        for line in run.lines.select_related(
            'user__profile__albanian_tl', 'user__profile__italian_tl',
        )
    }
    closed_user_ids = set(
        ApprovalPeriodCloseMember.objects.filter(
            user_id__in=users,
            close__boundary__period=period,
        ).values_list('user_id', flat=True)
    )
    unclosed_users = []
    lm_groups = {}
    for user_id, user in sorted(users.items(), key=lambda item: item[1].username):
        profile = getattr(user, 'profile', None)
        line_manager = getattr(profile, 'albanian_tl', None)
        manager = getattr(profile, 'italian_tl', None)
        is_closed = user_id in closed_user_ids
        if not is_closed:
            unclosed_users.append({
                'id': user.id,
                'username': user.username,
                'full_name': user.get_full_name(),
                'line_manager': line_manager.username if line_manager else None,
                'manager': manager.username if manager else None,
            })

        lm_key = line_manager.id if line_manager else None
        if lm_key not in lm_groups:
            lm_groups[lm_key] = {
                'id': line_manager.id if line_manager else None,
                'username': line_manager.username if line_manager else None,
                'full_name': (line_manager.get_full_name() or line_manager.username) if line_manager else 'Unassigned',
                'total_members': 0,
                'closed_members': 0,
                'unclosed_users': [],
            }
        group = lm_groups[lm_key]
        group['total_members'] += 1
        if is_closed:
            group['closed_members'] += 1
        else:
            group['unclosed_users'].append({
                'id': user.id,
                'username': user.username,
                'full_name': user.get_full_name(),
                'line_manager': line_manager.username if line_manager else None,
                'manager': manager.username if manager else None,
            })

    line_managers = []
    for lm_key, data in lm_groups.items():
        is_all_closed = (data['total_members'] > 0 and data['closed_members'] == data['total_members'])
        line_managers.append({
            'id': data['id'],
            'username': data['username'] or 'unassigned',
            'full_name': data['full_name'],
            'total_members': data['total_members'],
            'closed_members': data['closed_members'],
            'all_closed': is_all_closed,
            'unclosed_users': data['unclosed_users'],
        })
    line_managers.sort(key=lambda item: (item['all_closed'], (item['full_name'] or '').lower()))

    sources = {}
    for kind, model in (('overtime', OvertimeLog), ('standby', StandbyLog)):
        ids = [entry.source_id for entry in entries if entry.source_kind == kind]
        for source in model.objects.select_related('approval_period_close__boundary').filter(pk__in=ids):
            sources[(kind, source.pk)] = source

    entries_without_source_closure = []
    for entry in entries:
        source = sources.get((entry.source_kind, entry.source_id))
        close = getattr(source, 'approval_period_close', None)
        # A carried-over entry is closed under its work-date period, not the run's period.
        if close is None or close.boundary.period != source.date.replace(day=1):
            entries_without_source_closure.append({
                'source_kind': entry.source_kind,
                'source_id': entry.source_id,
                'user_id': entry.user_id,
            })

    cutoff = work_date_cutoff(period)
    return {
        'all_closed': not unclosed_users,
        'period': period,
        'cutoff_date': cutoff.isoformat(),
        'cutoff_passed': timezone.now().astimezone(business_tz()) >= cutoff,
        'total_users': len(users),
        'closed_users': len(users) - len(unclosed_users),
        'unclosed_users': unclosed_users,
        'line_managers': line_managers,
        'entries_without_source_closure': entries_without_source_closure,
    }


def _finalize_run_entries(locked_run: PayrollRun) -> None:
    """Validate and freeze source-entry inclusion snapshots."""
    from apps.overtime.models import OvertimeLog
    from apps.standby.models import StandbyLog

    entries = list(
        locked_run.source_entries.select_for_update().filter(status='draft')
    )
    if not entries:
        return

    # The times each overtime entry was priced at. Drafts generated before they were recorded have none.
    priced_times = {
        detail['source_id']: (detail['start_time'], detail['end_time'])
        for trace in locked_run.lines.values_list('calculation_trace', flat=True)
        for detail in (trace or {}).get('entry_details', ())
        if detail['source_kind'] == 'overtime' and 'start_time' in detail
    }

    finalized_at = timezone.now()
    for entry in entries:
        source_model = OvertimeLog if entry.source_kind == 'overtime' else StandbyLog
        source = source_model.objects.select_for_update().get(pk=entry.source_id)
        if source.is_deleted:
            raise ValidationError(
                f'{entry.source_kind.title()} entry {entry.source_id} was deleted after this draft was '
                'generated. Regenerate the payroll run before finalizing.'
            )
        if source.status != 'approved':
            raise ValidationError(
                f'{entry.source_kind.title()} entry {entry.source_id} is not approved.'
            )
        times_changed = (
            entry.source_kind == 'overtime' and entry.source_id in priced_times
            and priced_times[entry.source_id] != (clock_text(source.start_time), clock_text(source.end_time))
        )
        if source.hours != entry.hours or source.date != entry.work_date or times_changed:
            raise ValidationError(
                f'{entry.source_kind.title()} entry {entry.source_id} changed after this draft was '
                'generated. Regenerate the payroll run before finalizing.'
            )
        source.resolved_settlement_period = entry.resolved_period
        source.save(update_fields=['resolved_settlement_period', 'updated_at'])
        entry.status = 'finalized'
        entry.finalized_at = finalized_at
        entry.source_status = source.status
        entry.save(update_fields=['status', 'finalized_at', 'source_status'])


def finalize_run(run: PayrollRun, user) -> PayrollRun:
    """Finalize a draft payroll run. Makes all lines and source snapshots immutable."""
    if run.status != 'draft':
        raise ValidationError(f'Only draft runs can be finalized. Current status: {run.status}.')
    if run.lines.count() == 0:
        raise ValidationError('Cannot finalize a run with no payroll lines.')

    with transaction.atomic():
        # Lock the run row to prevent concurrent finalization
        locked_run = PayrollRun.objects.select_for_update().get(pk=run.pk)
        if locked_run.status != 'draft':
            raise ValidationError('Run was finalized by another process.')

        config = PayrollConfiguration.get_singleton()
        _ensure_draft_inputs_current(locked_run, config)
        if config.require_tl_closed_before_finalize:
            # From the month's cutoff the system closes whoever no TL closed, so an
            # absent TL can never block payroll. Before it, the TLs must close.
            auto_finalize_approval_periods(
                date(locked_run.year, locked_run.month, 1),
                user_ids=locked_run.lines.values_list('user_id', flat=True),
            )
            closure_status = get_period_closure_status(locked_run)
            if not closure_status['all_closed']:
                usernames = ', '.join(
                    _closure_label(user) for user in closure_status['unclosed_users']
                )
                raise ValidationError(
                    f"Cannot finalize payroll run {locked_run.period_label}: "
                    f'TL approval-period closure is missing for users: {usernames}.'
                )

        _update_run_totals(locked_run)
        _finalize_run_entries(locked_run)
        locked_run.status = 'finalized'
        locked_run.finalized_by = user
        locked_run.finalized_at = timezone.now()
        locked_run.save()
        return locked_run


def cancel_run(run: PayrollRun, user) -> PayrollRun:
    """Cancel a draft payroll run."""
    with transaction.atomic():
        locked_run = PayrollRun.objects.select_for_update().get(pk=run.pk)
        if locked_run.status != 'draft':
            raise ValidationError(
                f'Only draft runs can be cancelled. Current status: {locked_run.status}.'
            )
        # A cancelled run is a tombstone. Its draft rows would otherwise keep blocking
        # deletion of the source entries and users they reference (PROTECT) and keep
        # feeding stale settlement labels into exports.
        locked_run.source_entries.filter(status='draft').delete()
        locked_run.lines.all().delete()
        locked_run.totals = {}
        locked_run.status = 'cancelled'
        locked_run.save(update_fields=['status', 'totals', 'updated_at'])
        return locked_run


def purge_cancelled_run_leftovers() -> dict:
    """Clean runs cancelled before ``cancel_run`` removed its own rows.

    Idempotent. Only draft rows of cancelled runs are touched; a finalized run
    can never be cancelled, so nothing frozen is reachable here.
    """
    with transaction.atomic():
        entries, _ = PayrollRunEntry.objects.filter(run__status='cancelled', status='draft').delete()
        lines, _ = PayrollLine.objects.filter(run__status='cancelled').delete()
        PayrollRun.objects.filter(status='cancelled').exclude(totals={}).update(totals={})
    return {'entries': entries, 'lines': lines}


def regenerate_single_line(run: PayrollRun, user) -> PayrollLine:
    """Regenerate a single user's payroll line within a draft run.

    Deletes the existing line for this user (if any), recalculates,
    and creates a new line. Updates run totals.
    """
    config = PayrollConfiguration.get_singleton()
    ensure_calendar_covers_holidays(config, run.year, run.month)

    with transaction.atomic():
        locked_run = PayrollRun.objects.select_for_update().select_related('rule_set').get(pk=run.pk)
        if locked_run.status != 'draft':
            raise ValidationError(
                f'Only draft runs can be regenerated. Current status: {locked_run.status}.'
            )
        rule_set = locked_run.rule_set

        # Delete existing draft source snapshots and line for this user.
        locked_run.source_entries.filter(user=user, status='draft').delete()
        locked_run.lines.filter(user=user).delete()

        # Resolve wage once — passed to build_calculation_input to avoid
        # a duplicate query, and reused for the FK reference.
        wage = WageAssignment.resolve_for_month(user, locked_run.year, locked_run.month)
        inp = build_calculation_input(
            user, locked_run.year, locked_run.month, config, rule_set, wage=wage,
        )
        result = calculate_payroll(inp)

        line = PayrollLine.objects.create(
            user=user,
            run=locked_run,
            wage_assignment=wage,
            # The exact input, not the whole-lek display value (see generate_draft_run).
            gross_monthly_wage=wage.gross_monthly_wage,
            monthly_working_days=result.monthly_working_days,
            monthly_standard_hours=result.monthly_standard_hours,
            overtime_hours=result.overtime_hours,
            overtime_amount=result.overtime_amount,
            standby_hours=result.standby_hours,
            standby_amount=result.standby_amount,
            total_gross=result.total_gross,
            taxable_base=result.taxable_base,
            contribution_base=result.contribution_base,
            employee_social=result.employee_social,
            employee_health=result.employee_health,
            income_tax=result.income_tax,
            total_employee_deductions=result.total_employee_deductions,
            net_pay=result.net_pay,
            employer_social=result.employer_social,
            employer_health=result.employer_health,
            total_employer_cost=result.total_employer_cost,
            overtime_breakdown={
                'categories': [
                    {'code': b.code, 'hours': str(b.hours),
                     'multiplier': str(b.multiplier), 'amount': str(b.amount)}
                    for b in result.overtime_breakdown
                ],
            },
            carryover_breakdown=result.carryover_breakdown,
            calculation_trace=_trace_with_calendar(result.calculation_trace, config, inp),
            warnings=result.warnings,
            rule_set_version=result.rule_set_version,
        )
        _create_run_entries(locked_run, line, result)

        # Update run totals
        _update_run_totals(locked_run)
        locked_run.save()
        run.totals = locked_run.totals

    return line


# ---------------------------------------------------------------------------
# Automatic lifecycle
# ---------------------------------------------------------------------------
# Draft at the last working day of the month; finalized as soon as every run user
# is closed, or at the cutoff when the system closes whoever is left. Manual
# create/regenerate/finalize stay as the staff/superuser emergency path.
def _payable_wage_users() -> list:
    from django.contrib.auth import get_user_model

    wage_user_ids = set(
        WageAssignment.objects.filter(is_active=True).values_list('user_id', flat=True)
    )
    return list(get_user_model().objects.filter(id__in=wage_user_ids, is_active=True))


def create_automatic_draft_run(year: int, month: int) -> Optional[PayrollRun]:
    """Create and fill the draft run of a month, or ``None`` when nothing is due.

    Skipped when ANY run already exists for the month, a cancelled one included:
    a cancel is an admin decision the scheduler must not undo every hour. Also
    skipped without a rule set or without payable users.
    """
    from django.db import IntegrityError

    config = PayrollConfiguration.get_singleton()
    rule_set = PayrollRuleSet.resolve_for_date(date(year, month, 1), config.default_tax_profile)
    if rule_set is None:
        logger.warning('Automatic payroll draft %s-%02d skipped: no active rule set.', year, month)
        return None
    if PayrollRun.objects.filter(year=year, month=month).exists():
        return None
    users, _skipped = partition_payable_users(_payable_wage_users(), year, month)
    if not users:
        return None
    try:
        with transaction.atomic():
            run = PayrollRun.objects.create(
                year=year, month=month, status='draft', rule_set=rule_set,
                notes='Created automatically on the last working day of the month.',
                created_by=None,
            )
            generate_draft_run(run, users)
    except IntegrityError:
        return None  # another worker created it first
    except ValidationError as exc:
        # The calendar does not cover the holidays this month touches; nothing is created and
        # the next tick retries once HR fixes it. After the cutoff it no longer retries, so
        # HR must hear about it now, not find an empty month later.
        reason = '; '.join(exc.messages)
        logger.error('Automatic payroll draft %s-%02d skipped: %s', year, month, reason)
        _notify_draft_refused(year, month, reason)
        return None
    return run


def auto_finalize_run(run: PayrollRun, reason: str) -> bool:
    """Refresh the draft from today's approved entries, then finalize it as the system.

    ``reason`` is ``'early'`` (every run user closed) or ``'cutoff'``. Returns
    False and logs when the run cannot be finalized, so the scheduler never dies.
    """
    try:
        # Refresh only the people already in the draft: its user set was decided when it
        # was created (or by an administrator), the cutoff must not widen or reset it.
        in_draft = set(run.lines.values_list('user_id', flat=True))
        users, _skipped = partition_payable_users(
            [user for user in _payable_wage_users() if user.pk in in_draft], run.year, run.month,
        )
        from django.contrib.auth import get_user_model

        dropped = in_draft - {user.pk for user in users}
        if dropped:
            # A refresh that rebuilt only the others would delete these people's lines.
            names = ', '.join(sorted(
                user.get_full_name() or user.username
                for user in get_user_model().objects.filter(pk__in=dropped)
            ))
            raise ValidationError(
                f'These people in the draft can no longer be paid from it: {names}. '
                'Check their wage and account, then regenerate the run.'
            )
        if users:
            generate_draft_run(run, users)
        run = finalize_run(run, None)
    except Exception as exc:
        logger.exception('Automatic finalize of payroll run %s (%s) failed.', run.pk, reason)
        _notify_hr(run, 'failed', reason=reason, error=str(exc))
        return False
    _notify_hr(run, 'finalized', reason=reason)
    return True


def _notify_draft_refused(year: int, month: int, error: str) -> None:
    """Tell HR and administrators, once a day, that no draft could be created. Never raises."""
    try:
        from plugins.notifications.types.hr_period import HrPayrollDraftRefusedNotification
    except ImportError:
        return
    try:
        HrPayrollDraftRefusedNotification().dispatch({
            'period': date(year, month, 1), 'error': error, 'today': business_today(),
        })
    except Exception:
        logger.warning('Could not notify about the refused draft of %s-%02d.', year, month, exc_info=True)


def _notify_hr(run: PayrollRun, outcome: str, **context) -> None:
    """Tell HR (and administrators on a failure) what the automation did. Never raises."""
    try:
        from plugins.notifications.types.hr_period import (
            HrPayrollAutoFinalizedNotification,
            HrPayrollAutoFinalizeFailedNotification,
        )
    except ImportError:
        return
    notification = (
        HrPayrollAutoFinalizedNotification if outcome == 'finalized'
        else HrPayrollAutoFinalizeFailedNotification
    )
    try:
        notification().dispatch({'run': run, **context})
    except Exception:
        logger.warning('Could not notify about the automatic %s of run %s.', outcome, run.pk, exc_info=True)


def _notify_unclosed_leaders(run: PayrollRun, closure_status: dict, cutoff_day: date) -> None:
    """Urgent reminder to whoever must still close: the Line Manager, else the Manager."""
    from django.contrib.auth import get_user_model

    try:
        from plugins.notifications.types.tl_urgent import TlPeriodClosureUrgentNotification
    except ImportError:
        return
    usernames = {
        user['line_manager'] or user['manager']
        for user in closure_status['unclosed_users']
        if user['line_manager'] or user['manager']
    }
    if not usernames:
        return
    leaders = list(get_user_model().objects.filter(username__in=usernames, is_active=True))
    try:
        TlPeriodClosureUrgentNotification().dispatch({
            'period': date(run.year, run.month, 1),
            'cutoff_day': cutoff_day,
            'leaders': leaders,
        })
    except Exception:
        logger.warning('Could not send urgent closure notices for run %s.', run.pk, exc_info=True)


def advance_payroll_period(year: int, month: int, now=None) -> str:
    """Move one month's payroll forward as far as the clock and the closes allow.

    Idempotent and safe to call from the scheduler or a close signal. Returns
    what happened: ``'waiting'``, ``'drafted'``, ``'urgent'``, ``'finalized'``
    or ``'failed'`` (the last two only when a run was finalized or tried).
    """
    from core.utils.working_days import month_cutoff_date, month_end_working_day

    now = now or timezone.now()
    today = now.astimezone(business_tz()).date()
    if today < month_end_working_day(year, month):
        return 'waiting'

    period = date(year, month, 1)
    cutoff_passed = now.astimezone(business_tz()) >= work_date_cutoff(period)
    run = PayrollRun.objects.filter(year=year, month=month).exclude(status='cancelled').first()
    if run is None:
        # No retroactive payroll: once the cutoff passed, a missing run is for an admin.
        if cutoff_passed or PayrollRun.objects.filter(year=year, month=month).exists():
            return 'waiting'
        run = create_automatic_draft_run(year, month)
        if run is None:
            return 'waiting'
    if run.status != 'draft':
        return 'waiting'

    if cutoff_passed:
        auto_finalize_approval_periods(period, now=now, user_ids=run.lines.values_list('user_id', flat=True))
        return 'finalized' if auto_finalize_run(run, 'cutoff') else 'failed'
    closure_status = get_period_closure_status(run)
    if closure_status['all_closed'] and closure_status['total_users']:
        return 'finalized' if auto_finalize_run(run, 'early') else 'failed'
    _notify_unclosed_leaders(run, closure_status, month_cutoff_date(year, month))
    return 'urgent'


def payroll_lifecycle_tick(now=None) -> None:
    """Scheduler job (hourly, idempotent): the company-wide cutoff sweep, then the lifecycle
    of the previous and the current month. One failing month never blocks the other."""
    now = now or timezone.now()
    today = now.astimezone(business_tz()).date()
    auto_finalize_approval_periods(today.replace(day=1) - timedelta(days=1), now=now)
    previous = today.replace(day=1) - timedelta(days=1)
    for year, month in ((previous.year, previous.month), (today.year, today.month)):
        try:
            advance_payroll_period(year, month, now=now)
        except Exception:
            logger.exception('Payroll lifecycle failed for %s-%02d.', year, month)
