"""When the minutes of a meeting are due: 24 hours without weekends and public holidays (owner ruling Q4)."""
from datetime import datetime, time, timedelta

from core.utils.timezone_local import business_tz
from core.utils.working_days import next_working_day


def minutes_due_at(start: datetime) -> datetime:
    """The same clock time on the next working day. For a start on a day off the clock
    starts on the next working day, so the minutes are due when that day ends."""
    zone = business_tz()
    local = start.astimezone(zone)
    day = local.date()
    working_day = next_working_day(day)
    if working_day == day:
        due_day, clock = next_working_day(day + timedelta(days=1)), local.time()
    else:
        due_day, clock = working_day + timedelta(days=1), time(0)
    # From date and time, never by adding 24 hours: the clock may change in between.
    return datetime.combine(due_day, clock, tzinfo=zone)
