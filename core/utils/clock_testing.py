"""Test helpers: pin the business calendar day (see ``timezone_local.business_today``)."""
from datetime import datetime, time, timezone as dt_timezone
from unittest import mock

from django.utils import timezone

from core.utils import timezone_local


def freeze_business_today(day):
    """Patch the clock so ``business_today()`` returns ``day`` (noon, business zone).

    Returns a started patcher; callers stop it (``addCleanup(p.stop)``).
    """
    fake = mock.MagicMock(wraps=datetime)
    fake.now.side_effect = lambda tz=None: datetime.combine(day, time(12), tzinfo=tz)
    patcher = mock.patch.object(timezone_local, 'datetime', fake)
    patcher.start()
    return patcher


def pin_clock(day):
    """Pin the whole app clock to ``day``; returns the function that unpins it.

    ``business_today()`` reads ``day`` and ``timezone.now()`` reads 11:00 UTC that day
    (midday in Europe/Tirane), still ticking. A test whose outcome depends on "today"
    (closed year, month cutoff, year rollover, past/future validation, rolling window)
    pins in ``setUp`` with ``self.addCleanup(pin_clock(day))`` so it keeps passing as
    the calendar moves (#423, review 2026-12-15 F-9-02).
    """
    business = freeze_business_today(day)
    real_now = timezone.now
    started = real_now()
    anchor = datetime.combine(day, time(11), tzinfo=dt_timezone.utc)
    now = mock.patch('django.utils.timezone.now', side_effect=lambda: anchor + (real_now() - started))
    now.start()

    def stop():
        now.stop()
        business.stop()

    return stop
