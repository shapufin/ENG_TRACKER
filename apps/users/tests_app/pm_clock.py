"""A fixed clock for PM pairing tests that use calendar dates.

Pairing writes refuse dates in a closed month (owner ruling M2, 2026-11-24),
so a test that pairs on 1 November 2026 must run on a day when November is
still open. Only ``timezone.now`` (the month-cutoff clock) is pinned:
``business_today`` stays real, because the scope readers use it too and a
second, partly patched clock would disagree with them.
"""
from datetime import datetime
from unittest import mock
from zoneinfo import ZoneInfo

FROZEN_NOW = datetime(2026, 11, 20, 10, 0, tzinfo=ZoneInfo('Europe/Tirane'))


class FrozenPmClockMixin:
    """Pin the clock for setUp and every test of the class (put it first in the bases)."""

    frozen_now = FROZEN_NOW

    @classmethod
    def setUpClass(cls):
        cls._clock_patcher = mock.patch('django.utils.timezone.now', return_value=cls.frozen_now)
        cls._clock_patcher.start()
        super().setUpClass()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        cls._clock_patcher.stop()
