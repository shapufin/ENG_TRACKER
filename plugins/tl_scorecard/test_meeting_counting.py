"""A meeting counts as held only once somebody was given its report (owner ruling, 2026-12-29)."""
from datetime import date

from core.utils.clock_testing import pin_clock
from plugins.tl_scorecard import meeting_release
from plugins.tl_scorecard.models import Meeting
from plugins.tl_scorecard.services import meeting_compliance_metrics, onboarding_metrics
from plugins.tl_scorecard.test_squad_release import ReleaseBase

MONTH = date(2026, 12, 1)


class HeldCountingTests(ReleaseBase):
    def _figures(self):
        return meeting_compliance_metrics(self.lm, [self.employee.pk], MONTH)

    def test_a_started_meeting_counts_for_nothing(self):
        self._start()
        self._write('Migration')
        figures = self._figures()
        self.assertEqual(
            (figures['one_on_one_compliant'], figures['team_meetings_held'],
             figures['team_meeting_notes_within_24h']), (0, 0, 0))

    def test_a_shared_one_on_one_counts(self):
        one = self._start().data
        self._call(self.lm, 'patch', f"{self.LIVE}{one['id']}/", {'revision': 0, 'sections': {'workload': ['Calls']}})
        self._call(self.lm, 'post', f"{self.LIVE}{one['id']}/share/", {'revision': 1})
        self.assertEqual(self._figures()['one_on_one_compliant'], 1)

    def test_a_report_released_by_time_counts_and_is_on_time(self):
        self._write('Migration')
        self.addCleanup(pin_clock(date(2026, 12, 17)))
        meeting_release.release_due()
        figures = self._figures()
        self.assertEqual((figures['team_meetings_held'], figures['team_meeting_notes_within_24h']), (1, 1))

    def test_a_record_typed_in_the_old_form_still_counts(self):
        Meeting.objects.create(
            organizer=self.lm, recorded_by=self.lm, counterparty=self.employee, meeting_type='one_on_one',
            occurred_on=date(2026, 12, 10), onboarding_discussed=True)
        self.assertEqual(self._figures()['one_on_one_compliant'], 1)
        self.assertIn('onboarding_done', onboarding_metrics(self.lm, MONTH))
