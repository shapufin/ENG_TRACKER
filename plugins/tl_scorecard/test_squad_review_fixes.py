"""Senior review findings on the squad meeting (2026-12-27). Today is Tuesday 15 December 2026."""
from datetime import date

from django.db.models import Q
from rest_framework.test import APIClient

from apps.users.models.hbpr import HbprAlbanianTlAssignment
from apps.users.services.hbpr_assignments import (
    AssignmentError,
    create_assignment,
    end_assignment,
    reassign_assignment,
    update_assignment,
)
from apps.users.services.user_creation import record_leader_link_change
from core.utils.clock_testing import pin_clock

from . import squad_cadence
from .models import MeetingPlan, MeetingShare, OneOnOnePlan, TeamMeetingDetail
from .test_meeting_visibility import API, MEETINGS
from .test_pairing_changes import PairingBase, at
from .test_squad_cadence import ADMIN_URL, PLANS_URL, _Base

LIVE = f'{API}live-meetings/'


class EndedPackCadenceTests(_Base):
    def _pack(self, assignment):
        response = self._api(self.lm).get(
            '/api/plugins/tl_scorecard/hbpr-evidence/year-end-pack/', {'assignment': assignment.pk, 'year': 2026})
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def _create(self):
        return create_assignment(
            hbpr=self.hbpr, albanian_tl=self.lm, effective_from=date(2026, 12, 1),
            cadence='weekly', cadence_day_of_week=1)

    def test_an_ended_assignment_keeps_the_schedule_it_was_ended_with(self):
        assignment = self._create()
        end_assignment(assignment=assignment, effective_to=date(2026, 12, 14))
        assignment.refresh_from_db()
        self.assertEqual((assignment.cadence, assignment.cadence_day_of_week, assignment.cadence_nth_week),
                         ('weekly', 1, None))
        MeetingPlan.objects.update(cadence='monthly')  # later changes are the next pairing's
        data = self._pack(assignment)
        self.assertEqual((data['assignment']['cadence'], data['cadence_expected']), ('weekly', 2))

    def test_a_reassigned_one_too(self):
        assignment = self._create()
        other = self._user('rf_hbpr', 'hbpr')
        reassign_assignment(albanian_tl=self.lm, new_hbpr=other, effective_from=date(2026, 12, 10))
        assignment.refresh_from_db()
        self.assertEqual((assignment.cadence, assignment.cadence_day_of_week), ('weekly', 1))

    def test_one_day_is_held_once_and_every_row_is_listed(self):
        assignment = self._assignment()
        self._plan()
        self._row(assignment, date(2026, 12, 7), shared_summary='old')
        self._squad(date(2026, 12, 7))
        data = self._pack(assignment)
        self.assertEqual((data['cadence_held'], len(data['meetings']), data['coverage_pct']), (1, 2, 33.3))


class ClosingScheduleTests(_Base):
    """An end date in the future: the pack's stored schedule follows the plan until the last day."""

    def _pack(self, assignment):
        response = self._api(self.lm).get(
            '/api/plugins/tl_scorecard/hbpr-evidence/year-end-pack/', {'assignment': assignment.pk, 'year': 2026})
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def _ending(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.lm, effective_from=date(2026, 12, 1),
            cadence='weekly', cadence_day_of_week=1)
        end_assignment(assignment=assignment, effective_to=date(2026, 12, 20))
        return assignment

    def _monthly(self):
        response = self._api(self.lm).post(PLANS_URL, {
            'meeting_type': 'team_meeting', 'cadence': 'monthly', 'cadence_day_of_week': 2,
            'cadence_nth_week': 1}, format='json')
        self.assertEqual(response.status_code, 200, response.data)

    def _remove(self):
        response = self._api(self.lm).delete(f'{PLANS_URL}{MeetingPlan.objects.get().pk}/')
        self.assertEqual(response.status_code, 204)

    def _stored(self, assignment):
        assignment.refresh_from_db()
        return assignment.cadence, assignment.cadence_day_of_week, assignment.cadence_nth_week

    def test_future_end_tracks_schedule_until_last_day(self):
        assignment = self._ending()
        self.addCleanup(pin_clock(date(2026, 12, 20)))  # the last day still counts
        self._monthly()
        self.assertEqual(self._stored(assignment), ('monthly', 2, 1))
        self.assertEqual(self._pack(assignment)['assignment']['cadence'], 'monthly')
        self.addCleanup(pin_clock(date(2026, 12, 21)))
        self.assertEqual(self._pack(assignment)['assignment']['cadence'], 'monthly')
        MeetingPlan.objects.all().delete()
        self._monthly()
        self._remove()
        self.assertEqual(self._stored(assignment), ('monthly', 2, 1))

    def test_removing_the_plan_clears_a_closing_assignment(self):
        assignment = self._ending()
        self._remove()
        self.assertEqual(self._stored(assignment), (None, None, None))
        self.addCleanup(pin_clock(date(2026, 12, 21)))
        self.assertTrue(self._pack(assignment)['assignment']['cadence_missing'])

    def test_ending_without_a_plan_keeps_no_old_schedule(self):
        assignment = self._assignment(cadence='weekly', cadence_day_of_week=1)
        end_assignment(assignment=assignment, effective_to=date(2026, 12, 14))
        self.assertEqual(self._stored(assignment), (None, None, None))


class EvidenceDatesTests(_Base):
    def test_backdated_end_cannot_count_later_entry(self):
        assignment = self._assignment()
        self._plan()
        self._row(assignment, date(2026, 12, 10))
        with self.assertRaisesMessage(AssignmentError, '2026-12-10'):
            end_assignment(assignment=assignment, effective_to=date(2026, 12, 9))
        with self.assertRaisesMessage(AssignmentError, '2026-12-10'):
            reassign_assignment(
                albanian_tl=self.lm, new_hbpr=self._user('rf_hbpr', 'hbpr'), effective_from=date(2026, 12, 10))
        assignment.refresh_from_db()
        self.assertIsNone(assignment.effective_to)
        self.assertEqual(HbprAlbanianTlAssignment.objects.count(), 1)
        end_assignment(assignment=assignment, effective_to=date(2026, 12, 10))  # the last day is inside

    def test_entries_outside_the_dates_are_not_counted(self):
        """Rows from before the end was checked."""
        assignment = self._assignment(effective_from=date(2026, 12, 2), effective_to=date(2026, 12, 9),
                                      cadence='weekly')
        for day in (1, 2, 9, 10):
            self._row(assignment, date(2026, 12, day))
            self._squad(date(2026, 12, day)) if day in (1, 10) else None
        self.assertEqual(squad_cadence.held_by_assignment([assignment]), {assignment.pk: date(2026, 12, 9)})
        data = self._api(self.lm).get(
            '/api/plugins/tl_scorecard/hbpr-evidence/year-end-pack/',
            {'assignment': assignment.pk, 'year': 2026}).data
        self.assertEqual(
            (data['cadence_held'], [r['occurred_on'] for r in data['meetings']]),
            (2, ['2026-12-02', '2026-12-09']))


class StartDateCorrectionTests(_Base):
    def _create(self):
        return create_assignment(
            hbpr=self.hbpr, albanian_tl=self.lm, effective_from=date(2026, 12, 1), cadence='weekly')

    def _move(self, assignment, day):
        update_assignment(assignment=assignment, effective_from=date(2026, 12, day))
        return MeetingPlan.objects.get().effective_from

    def test_the_plan_follows_the_corrected_start(self):
        self.assertEqual(self._move(self._create(), 8), date(2026, 12, 8))

    def test_a_plan_with_its_own_start_stays(self):
        assignment = self._create()
        MeetingPlan.objects.update(effective_from=date(2026, 11, 2))
        self.assertEqual(self._move(assignment, 8), date(2026, 11, 2))

    def test_a_plan_stays_once_a_meeting_was_held(self):
        assignment = self._create()
        self._squad(date(2026, 12, 9))
        self.assertEqual(self._move(assignment, 8), date(2026, 12, 1))

    def test_the_start_cannot_pass_a_shared_squad_meeting(self):
        assignment = self._create()
        self._squad(date(2026, 12, 3))
        self._squad(date(2026, 12, 4), shared=False)
        with self.assertRaisesMessage(AssignmentError, '2026-12-03'):
            self._move(assignment, 8)


class ReassignScheduleTests(_Base):
    def _reassign(self, **extra):
        assignment = self._assignment()
        other = self._user('rf_hbpr', 'hbpr')
        response = self._api(self.staff).post(f'{ADMIN_URL}{assignment.pk}/reassign/', {
            'new_hbpr': other.id, 'effective_from': '2026-12-10', **extra}, format='json')
        self.assertEqual(response.status_code, 200, response.data)

    def test_no_cadence_is_needed(self):
        self._reassign()
        self.assertFalse(MeetingPlan.objects.exists())

    def test_a_squad_plan_wins(self):
        self._plan(cadence='biweekly')
        self._reassign(cadence='monthly')
        self.assertEqual(MeetingPlan.objects.get().cadence, 'biweekly')

    def test_a_leader_without_a_plan_gets_one(self):
        self._reassign(cadence='monthly')
        plan = MeetingPlan.objects.get()
        self.assertEqual((plan.cadence, plan.effective_from), ('monthly', date(2026, 12, 10)))
        self.assertEqual(HbprAlbanianTlAssignment.objects.count(), 2)


class _Writer(PairingBase):
    def _api(self, user):
        api = APIClient()
        api.force_authenticate(user)
        return api


class PmNoteBeforeThePairingTests(_Writer):
    def setUp(self):
        super().setUp()
        self._pair(self._user('rf_pm2', 'project_manager'), 11)

    def test_a_live_meeting_refuses_a_note_dated_before_the_pairing(self):
        meeting = self._meeting(
            'team_meeting', team=None, pm_note='', template_version=1, sections={}, occurred_on='2026-12-09')
        TeamMeetingDetail.objects.create(meeting=meeting)
        api = self._api(self.lm)
        response = api.patch(f'{LIVE}{meeting.pk}/', {'revision': 0, 'pm_note': 'late'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertIn('paired after', str(response.data['pm_note']))

    def test_the_old_form_refuses_it_too(self):
        meeting = self._meeting(pm_note='', occurred_on='2026-12-09')
        response = self._api(self.lm).patch(f'{MEETINGS}{meeting.pk}/', {'pm_note': 'late'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertIn('paired after', str(response.data['pm_note']))
        fresh = self._meeting(pm_note='', occurred_on='2026-12-11')
        response = self._api(self.lm).patch(f'{MEETINGS}{fresh.pk}/', {'pm_note': 'ok'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)


class ShareAgainAfterANewPairingTests(_Writer):
    def test_sharing_again_replaces_the_share_of_the_earlier_pairing(self):
        meeting = self._meeting(template_version=1, sections={})
        old = self._share(meeting)
        self._pair(self._user('rf_pm2', 'project_manager'), 11)
        self._pair(self.pm, 13)
        response = self._api(self.lm).post(
            f'{MEETINGS}{meeting.pk}/share-with/',
            {'role': 'project_manager', 'expected_reader_id': self.pm.pk}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIsNotNone(response.data['project_manager']['shared_at'])
        old.refresh_from_db()
        self.assertIsNotNone(old.stopped_at)
        self.assertEqual(MeetingShare.objects.filter(Q(stopped_at__isnull=True)).count(), 1)


class BothLinksChangedTests(PairingBase):
    def test_the_old_leader_who_held_both_links_loses_the_plan(self):
        profile = self.employee.profile
        profile.italian_tl = self.lm
        profile.save()
        OneOnOnePlan.objects.create(
            leader=self.lm, employee=self.employee, cadence='weekly', effective_from=at(1).date())
        with self.captureOnCommitCallbacks(execute=True):
            record_leader_link_change(None, profile, 'albanian_tl', self.lm.pk, self.other_lm.pk)
            record_leader_link_change(None, profile, 'italian_tl', self.lm.pk, self.manager.pk)
            profile.albanian_tl = self.other_lm
            profile.italian_tl = self.manager
            profile.save()
        self.assertFalse(OneOnOnePlan.objects.exists())
