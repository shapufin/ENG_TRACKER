"""The team trend reads its whole window at once, however many months it covers."""
from django.db import connection
from django.test.utils import CaptureQueriesContext

from .test_phase6_findings import Phase6Base
from .viewsets import TicketKPIDashboardViewSet


class TeamTrendQueryTests(Phase6Base):
    def _queries(self, months):
        with CaptureQueriesContext(connection) as captured:
            response = self.get(TicketKPIDashboardViewSet, 'team_trend', self.tl, {'months': months})
        self.assertEqual((response.status_code, len(response.data)), (200, months))
        return len(captured)

    def test_more_months_do_not_mean_more_queries(self):
        self._queries(1)  # warm the per-process permission caches
        self.assertEqual(self._queries(12), self._queries(1))
