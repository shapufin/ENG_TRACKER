"""When a team's approved overtime was worked, for the Project Manager. Hours only.

Uses the band hours, calendar and Sunday/holiday rule that payroll prices with, but
never reads or returns a rate, wage or amount.
"""
from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.core.exceptions import ValidationError

from apps.overtime.models import OvertimeLog
from apps.users.services.pm_hours import team_month_q

from .models import PayrollConfiguration, PayrollRuleSet
from .services.calculator import OvertimeEntryInput, _is_weekend
from .services.overtime_bands import slice_overtime_entry
from .services.payroll_service import (
    _build_overtime_band_rules, _get_source_holidays, _resolve_work_calendar, _runs_past_midnight,
)

BANDS = ('day', 'evening', 'night', 'weekend_holiday', 'untimed')


def _band_of(code: str) -> str:
    return 'weekend_holiday' if code.startswith('wh_') else code.removeprefix('ot_')


def _unavailable(reason: str) -> dict:
    return {'available': False, 'reason': reason, 'total': None, 'members': []}


def build_overtime_bands(line_manager_id: int, member_ids, start, end) -> dict:
    config = PayrollConfiguration.get_singleton()
    # Same selection as a payroll draft for this month.
    rule_set = PayrollRuleSet.resolve_for_date(start, config.default_tax_profile)
    rules = _build_overtime_band_rules(rule_set) if rule_set else None
    if rules is None:
        return _unavailable('This month has no evening and night overtime rules.')

    rows = list(
        OvertimeLog.objects.filter(team_month_q(line_manager_id, member_ids, start, end), status='approved')
        .values_list('user_id', 'date', 'hours', 'start_time', 'end_time')
    )
    entries = [
        OvertimeEntryInput(date=day, hours=hours, start_time=start_time, end_time=end_time)
        for _, day, hours, start_time, end_time in rows
    ]
    years = {start.year} | {entry.date.year for entry in entries} | {
        # A New Year's Eve shift needs the next year's calendar too.
        (entry.date + timedelta(days=1)).year for entry in entries
        if _runs_past_midnight(entry.start_time, entry.end_time)
    }
    if any(_resolve_work_calendar(config, year) is None for year in years):
        return _unavailable('The work calendar for this period is missing.')
    try:
        holidays = _get_source_holidays(config, entries)
    except ValidationError:  # payroll refuses this month for the same reason
        return _unavailable('The work calendar does not mark every public holiday of this period.')

    def special(day):
        return _is_weekend(day) or day in holidays

    members = defaultdict(lambda: dict.fromkeys(BANDS, Decimal('0')))
    for user_id, day, hours, start_time, end_time in rows:
        if start_time is None or end_time is None:
            # Payroll prices these in the day band with a warning; here the time is simply unknown.
            members[user_id]['untimed'] += hours
            continue
        slices, _ = slice_overtime_entry(
            hours, start_time, end_time, special(day), rules,
            next_day_weekend_or_holiday=special(day + timedelta(days=1)),
        )
        for piece in slices:
            members[user_id][_band_of(piece.code)] += piece.hours

    def rounded(bands):
        return {band: round(float(value), 2) for band, value in bands.items()}

    total = {band: sum((bands[band] for bands in members.values()), Decimal('0')) for band in BANDS}
    return {
        'available': True,
        'reason': None,
        'total': rounded(total),
        'members': [{'user_id': user_id, **rounded(bands)} for user_id, bands in sorted(members.items())],
    }
