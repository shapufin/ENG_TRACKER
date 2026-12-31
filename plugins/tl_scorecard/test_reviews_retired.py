"""The monthly Ops/GM management review is a KPI up to December 2026 and not after (2026-12-31)."""
from datetime import date

from django.test import TestCase

from .report_kpis import kpi_rows
from .services import build_scorecard
from .testing import make_user


class ReviewsRetiredTests(TestCase):
    def _score(self, month):
        score = build_scorecard(make_user(f'lm_{month:%Y%m}'), month)
        return score, [row['area'] for row in kpi_rows(score)]

    def test_2026_keeps_the_target_and_the_row(self):
        score, areas = self._score(date(2026, 12, 1))
        self.assertEqual(score['targets']['reviews_per_year'], 12)
        self.assertIn('Reviews', areas)

    def test_from_2027_there_is_no_target_and_no_row(self):
        score, areas = self._score(date(2027, 1, 1))
        self.assertEqual(score['targets']['reviews_per_year'], 0)
        self.assertNotIn('Reviews', areas)
