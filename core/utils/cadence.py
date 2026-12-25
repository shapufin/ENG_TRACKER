"""One definition of a recurring meeting schedule (weekly, biweekly, monthly).

Shared by the HBPR assignment cadence and the Line Manager's 1-on-1 plans, so the two
can never disagree about "next due". Pure functions: no database access.
"""
from __future__ import annotations

import calendar
from datetime import date, timedelta

# A blocked run longer than this never loops forever.
MAX_PUSHES = 6


def get_nth_weekday_of_month(year: int, month: int, nth: int, weekday: int) -> date:
    """Nth weekday of a month: nth 1..4 or -1 (last); weekday 0=Monday ... 6=Sunday."""
    if nth == -1:
        last_day = calendar.monthrange(year, month)[1]
        cur = date(year, month, last_day)
        offset = (cur.weekday() - weekday) % 7
        return cur - timedelta(days=offset)

    first_day = date(year, month, 1)
    offset = (weekday - first_day.weekday()) % 7
    target = first_day + timedelta(days=offset) + timedelta(weeks=nth - 1)
    if target.month != month:
        # The month has no 5th occurrence: fall back to the last one.
        return target - timedelta(weeks=1)
    return target


def _shift_month(year: int, month: int, by: int) -> tuple[int, int]:
    index = year * 12 + month - 1 + by
    return index // 12, index % 12 + 1


def raw_next_due(cadence, day_of_week, nth_week, effective_from, last_meeting_on) -> date:
    """Next slot after the last meeting (or the start date), ignoring holidays.

    With a planned weekday, a meeting held early or late counts for the planned slot
    nearest to it (monthly: the slot of its month), so the schedule returns to its weekday
    instead of drifting.
    """
    anchor = last_meeting_on or effective_from

    if cadence in ('weekly', 'biweekly'):
        step = 7 if cadence == 'weekly' else 14
        if day_of_week is not None:
            if last_meeting_on is None:
                offset = (day_of_week - effective_from.weekday()) % 7
                return effective_from + timedelta(days=offset)
            to_nearest = (day_of_week - last_meeting_on.weekday() + 3) % 7 - 3
            return last_meeting_on + timedelta(days=to_nearest + step)
        return anchor + timedelta(days=step)

    # Monthly
    if nth_week is not None and day_of_week is not None:
        if last_meeting_on is None:
            candidate = get_nth_weekday_of_month(
                effective_from.year, effective_from.month, nth_week, day_of_week
            )
            if candidate >= effective_from:
                return candidate
            year = effective_from.year + (1 if effective_from.month == 12 else 0)
            month = 1 if effective_from.month == 12 else effective_from.month + 1
            return get_nth_weekday_of_month(year, month, nth_week, day_of_week)
        # A meeting counts for its own month, however late, so the next month is never skipped.
        # Only one held a few days across a month change counts for the slot on the other side.
        counts_for = last_meeting_on
        for by in (-1, 1):
            slot = get_nth_weekday_of_month(
                *_shift_month(last_meeting_on.year, last_meeting_on.month, by), nth_week, day_of_week)
            if abs((slot - last_meeting_on).days) <= 3:
                counts_for = slot
        return get_nth_weekday_of_month(*_shift_month(counts_for.year, counts_for.month, 1), nth_week, day_of_week)

    year, month = anchor.year, anchor.month
    if month == 12:
        year, month = year + 1, 1
    else:
        month += 1
    day = anchor.day
    if day == calendar.monthrange(anchor.year, anchor.month)[1]:
        # The anchor sits on a month end that may have been clamped (31 Jan -> 28 Feb):
        # return to the plan's day instead of drifting to the 28th for good.
        day = max(day, effective_from.day)
    return date(year, month, min(day, calendar.monthrange(year, month)[1]))


def next_due_slot(cadence, day_of_week, nth_week, effective_from, last_meeting_on, *, blocked, max_days=None):
    """``(due, moved_from)``: the next slot, moved past every date in ``blocked``.

    ``blocked`` is a set of dates (public holidays, and for 1-on-1s the employee's leave).
    ``moved_from`` is the first blocked date hit, ``None`` when nothing moved.

    By default a blocked run is followed for at most ``MAX_PUSHES`` steps, which is enough for
    holidays. Pass ``max_days`` (a date horizon) for blocks that can last weeks, such as leave:
    the search then continues until a free date or until that many days past the first slot.
    """
    if not cadence:
        return None, None
    due = raw_next_due(cadence, day_of_week, nth_week, effective_from, last_meeting_on)
    first = due
    moved_from = None
    pushes = 0
    while due in blocked:
        if max_days is None and pushes >= MAX_PUSHES:
            break
        if max_days is not None and (due - first).days > max_days:
            break
        moved_from = moved_from or due
        due = raw_next_due(cadence, day_of_week, nth_week, effective_from, due)
        pushes += 1
    return due, moved_from


NTH_WEEK_VALUES = (1, 2, 3, 4, -1)


def schedule_errors(cadence, day_of_week, nth_week) -> dict[str, str]:
    """Field errors for a schedule triple; empty when valid. ``cadence`` is required."""
    errors: dict[str, str] = {}
    if cadence not in ('weekly', 'biweekly', 'monthly'):
        errors['cadence'] = 'Choose weekly, biweekly or monthly.'
        return errors
    if day_of_week is not None and day_of_week not in range(7):
        errors['cadence_day_of_week'] = 'Must be between 0 (Monday) and 6 (Sunday).'
    if nth_week is not None:
        if cadence != 'monthly':
            errors['cadence_nth_week'] = 'Only valid for a monthly cadence.'
        elif nth_week not in NTH_WEEK_VALUES:
            errors['cadence_nth_week'] = 'Must be 1, 2, 3, 4 or -1 (last).'
        elif day_of_week is None:
            errors['cadence_day_of_week'] = 'Required when choosing a week of the month.'
    return errors
