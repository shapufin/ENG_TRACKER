from datetime import date, timedelta

from django.test import SimpleTestCase

from core.utils.cadence import next_due_slot, raw_next_due


class RawNextDueTests(SimpleTestCase):
    def test_weekly_first_slot_is_the_chosen_weekday_on_or_after_start(self):
        # 2026-11-16 is a Monday; Wednesday (2) is two days later.
        self.assertEqual(
            raw_next_due('weekly', 2, None, date(2026, 11, 16), None), date(2026, 11, 18)
        )

    def test_biweekly_steps_fourteen_days_from_the_last_slot(self):
        self.assertEqual(
            raw_next_due('biweekly', 0, None, date(2026, 11, 2), date(2026, 11, 2)),
            date(2026, 11, 16),
        )

    def test_monthly_without_a_pattern_clamps_to_month_end(self):
        self.assertEqual(
            raw_next_due('monthly', None, None, date(2026, 1, 1), date(2026, 1, 31)),
            date(2026, 2, 28),
        )

    def test_monthly_without_a_pattern_returns_to_the_start_day_after_a_short_month(self):
        # R4: 31 Jan -> 28 Feb must not become 28 Mar and 28 Apr; the plan day is the 31st.
        start = date(2026, 1, 31)
        feb = raw_next_due('monthly', None, None, start, date(2026, 1, 31))
        self.assertEqual(feb, date(2026, 2, 28))
        self.assertEqual(raw_next_due('monthly', None, None, start, feb), date(2026, 3, 31))

    def test_monthly_without_a_pattern_keeps_a_late_meeting_as_the_anchor(self):
        self.assertEqual(
            raw_next_due('monthly', None, None, date(2026, 11, 5), date(2026, 11, 20)), date(2026, 12, 20),
        )

    def test_monthly_nth_weekday_moves_to_the_next_month(self):
        # 2nd Tuesday of December 2026 is the 8th.
        self.assertEqual(
            raw_next_due('monthly', 1, 2, date(2026, 1, 1), date(2026, 11, 10)),
            date(2026, 12, 8),
        )


class HeldOffPlanTests(SimpleTestCase):
    """A meeting held early or late returns to the planned weekday (A2). 7 December 2026 is a Monday."""

    def _next(self, cadence, held, nth=None, weekday=0):
        return raw_next_due(cadence, weekday, nth, date(2026, 1, 1), held)

    def test_weekly(self):
        for held, due in ((7, 14), (8, 14), (10, 14), (4, 14), (11, 21)):
            self.assertEqual(self._next('weekly', date(2026, 12, held)), date(2026, 12, due), held)

    def test_biweekly(self):
        for held, due in ((7, 21), (8, 21), (4, 21), (11, 28)):
            self.assertEqual(self._next('biweekly', date(2026, 12, held)), date(2026, 12, due), held)

    def test_monthly(self):
        # Last Friday of January 2026 is the 30th, of February the 27th, of March the 27th.
        for held, due in (
            (date(2026, 2, 2), date(2026, 2, 27)), (date(2026, 1, 30), date(2026, 2, 27)),
            (date(2026, 2, 26), date(2026, 3, 27)), (date(2026, 1, 28), date(2026, 2, 27)),
        ):
            self.assertEqual(self._next('monthly', held, -1, 4), due, held)
        # First Monday, held at the end of the month before; and across the year.
        self.assertEqual(self._next('monthly', date(2026, 10, 30), 1), date(2026, 12, 7))
        self.assertEqual(self._next('monthly', date(2026, 12, 8), 1), date(2027, 1, 4))

    def test_a_monthly_meeting_never_skips_the_next_month(self):
        # First Monday: 7 December 2026 and 4 January 2027. The next one stays in the following month.
        for held, due in (
            (date(2026, 12, 4), date(2027, 1, 4)), (date(2026, 12, 7), date(2027, 1, 4)),
            (date(2026, 12, 22), date(2027, 1, 4)), (date(2026, 12, 31), date(2027, 1, 4)),
            (date(2026, 11, 24), date(2026, 12, 7)), (date(2026, 6, 30), date(2026, 7, 6)),
        ):
            self.assertEqual(self._next('monthly', held, 1), due, held)
        # Last Friday, held far too early: 25 December 2026 is that month's slot.
        self.assertEqual(self._next('monthly', date(2026, 12, 7), -1, 4), date(2027, 1, 29))

    def test_only_a_few_days_across_a_month_change_count_for_the_other_month(self):
        # First Saturday of January 2027 is the 2nd; last Friday of January 2026 is the 30th.
        for held, nth, weekday, due in (
            (date(2026, 12, 29), 1, 5, date(2027, 1, 2)), (date(2026, 12, 30), 1, 5, date(2027, 2, 6)),
            (date(2026, 2, 2), -1, 4, date(2026, 2, 27)), (date(2026, 2, 3), -1, 4, date(2026, 3, 27)),
        ):
            self.assertEqual(self._next('monthly', held, nth, weekday), due, held)

    def test_a_blocked_slot_after_a_late_monthly_meeting_moves_on_as_before(self):
        self.assertEqual(
            next_due_slot('monthly', 0, 1, date(2026, 1, 1), date(2026, 12, 22), blocked={date(2027, 1, 4)}),
            (date(2027, 2, 1), date(2027, 1, 4)))

    def test_the_result_is_always_after_the_held_date(self):
        for offset in range(400):
            held = date(2026, 1, 1) + timedelta(days=offset)
            for weekday in range(7):
                self.assertGreater(self._next('weekly', held, weekday=weekday), held)
                self.assertGreater(self._next('biweekly', held, weekday=weekday), held)
                for nth in (1, 2, 3, 4, -1):
                    self.assertGreater(self._next('monthly', held, nth, weekday), held)

    def test_a_blocked_slot_after_a_late_meeting_still_moves_on(self):
        self.assertEqual(
            next_due_slot('weekly', 0, None, date(2026, 1, 1), date(2026, 12, 8), blocked={date(2026, 12, 14)}),
            (date(2026, 12, 21), date(2026, 12, 14)))


class NextDueSlotTests(SimpleTestCase):
    def test_a_blocked_date_moves_to_the_following_slot(self):
        due, moved_from = next_due_slot(
            'weekly', 2, None, date(2026, 11, 16), None, blocked={date(2026, 11, 18)}
        )
        self.assertEqual((due, moved_from), (date(2026, 11, 25), date(2026, 11, 18)))

    def test_nothing_blocked_returns_the_raw_slot(self):
        self.assertEqual(
            next_due_slot('weekly', 2, None, date(2026, 11, 16), None, blocked=set()),
            (date(2026, 11, 18), None),
        )

    def test_no_cadence_has_no_slot(self):
        self.assertEqual(
            next_due_slot(None, None, None, date(2026, 11, 16), None, blocked=set()),
            (None, None),
        )
