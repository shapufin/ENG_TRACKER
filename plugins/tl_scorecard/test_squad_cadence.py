"""The partnership log is the squad meeting (owner ruling 2026-12-27): one schedule
(``MeetingPlan``), held = a shared squad meeting or an old held cadence entry.

Today is Tuesday 15 December 2026.
"""
from datetime import date, datetime, timezone as dt_timezone
from io import StringIO

from django.apps import apps as django_apps
from django.core.cache import cache
from django.core.management import call_command
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.dashboard.models.calendar import PublicHoliday
from apps.permissions.services.role_service import assign_role
from apps.users.models.hbpr import HbprAlbanianTlAssignment
from apps.users.services.hbpr_assignments import purge_ended_assignments
from core.utils.clock_testing import pin_clock

from . import squad_cadence
from .meeting_plans import next_slots, skip_all_due
from .models import HbprGovernanceEvidence, Meeting, MeetingPlan, MeetingPlanSkip
from .squad_sync import add_missing_squad_plans
from .testing import make_user

TODAY = date(2026, 12, 15)
ADMIN_URL = '/api/users/hbpr-assignments/'
CADENCE_URL = '/api/plugins/tl_scorecard/partnership/cadence/'
PLANS_URL = '/api/plugins/tl_scorecard/meeting-plans/'


def _at(day):
    return datetime(day.year, day.month, day.day, 9, tzinfo=dt_timezone.utc)


class _Base(TestCase):
    def setUp(self):
        cache.clear()
        call_command('seed_plugin_permissions', verbosity=0)
        self.addCleanup(pin_clock(TODAY))
        self.hbpr = self._user('sc_hbpr', 'hbpr')
        self.lm = self._user('sc_lm', 'albanian_tl')
        self.report = self._report(self.lm, 'sc_report')
        self.staff = self._user('sc_staff', is_staff=True)

    def _user(self, name, *roles, **extra):
        user = make_user(name, **extra)
        for role in roles:
            assign_role(user, role)
        return user

    def _report(self, leader, name):
        user = self._user(name, 'employee')
        user.profile.albanian_tl = leader
        user.profile.save()
        return user

    def _assignment(self, lm=None, **extra):
        return HbprAlbanianTlAssignment.objects.create(**{
            'hbpr': self.hbpr, 'albanian_tl': lm or self.lm, 'effective_from': date(2026, 12, 1), **extra})

    def _plan(self, lm=None, **extra):
        return MeetingPlan.objects.create(**{
            'leader': lm or self.lm, 'meeting_type': 'team_meeting', 'cadence': 'weekly',
            'effective_from': date(2026, 12, 1), **extra})

    def _squad(self, day, *, shared=True, organizer=None):
        return Meeting.objects.create(
            meeting_type='team_meeting', organizer=organizer or self.lm, occurred_on=day,
            shared_at=_at(day) if shared else None)

    def _row(self, assignment, day, **extra):
        return HbprGovernanceEvidence.objects.create(
            assignment=assignment, kind='cadence_meeting', occurred_on=day, recorded_by=self.lm, **extra)

    def _state(self):
        return squad_cadence.states([self.lm.id])[self.lm.id]

    def _api(self, user):
        api = APIClient()
        api.force_authenticate(user)
        return api


class StatesTests(_Base):
    def test_without_a_plan_the_schedule_is_not_set(self):
        self._assignment(cadence='weekly')
        state = self._state()
        self.assertEqual(
            (state.status, state.cadence, state.cadence_display, state.next_due_on),
            ('cadence_not_set', None, 'Not set', None))

    def test_never_held_goes_from_not_started_to_due_and_overdue(self):
        plan = self._plan()
        for start, status in ((date(2026, 12, 9), 'not_started'), (date(2026, 12, 8), 'due'),
                              (date(2026, 12, 7), 'overdue')):
            with self.subTest(start=start):
                plan.effective_from = start
                plan.save()
                self.assertEqual(self._state().status, status)

    def test_only_a_shared_squad_meeting_is_held(self):
        self._plan()
        self._squad(date(2026, 12, 14), shared=False)
        self.assertEqual((self._state().status, self._state().last_held_on), ('overdue', None))
        self._squad(date(2026, 12, 11))
        state = self._state()
        self.assertEqual(
            (state.status, state.last_held_on, state.next_due_on),
            ('on_track', date(2026, 12, 11), date(2026, 12, 18)))

    def test_an_old_held_entry_counts_and_a_cancelled_one_only_moves_the_slot(self):
        assignment = self._assignment()
        self._plan()
        self._row(assignment, date(2026, 12, 10))
        self._row(assignment, date(2026, 12, 14), status='cancelled', cancel_reason='away')
        state = self._state()
        self.assertEqual((state.last_held_on, state.next_due_on), (date(2026, 12, 10), date(2026, 12, 21)))

    def test_a_skip_moves_the_slot_and_is_not_held(self):
        self._plan()
        MeetingPlanSkip.objects.create(
            leader=self.lm, meeting_type='team_meeting', slot_date=date(2026, 12, 14), reason='x')
        state = self._state()
        self.assertEqual((state.status, state.last_held_on), ('on_track', None))

    def test_paused_without_a_direct_report(self):
        self._plan()
        self.report.profile.albanian_tl = None
        self.report.profile.save()
        self.assertEqual((self._state().status, self._state().next_due_on), ('paused', None))

    def test_the_meeting_plan_slot_counts_only_shared_squad_meetings(self):
        plan = self._plan()
        self._squad(date(2026, 12, 14), shared=False)
        self.assertEqual(next_slots([plan])[plan.id].due_on, date(2026, 12, 8))


class PlanStartTests(_Base):
    """Nothing handled before a squad plan starts counts towards its slots."""

    def test_prior_december_history_cannot_make_january_plan_overdue(self):
        assignment = self._assignment()
        self._plan(cadence_day_of_week=0, effective_from=date(2027, 1, 4))
        anchors = {
            'held meeting': lambda: self._squad(date(2026, 12, 14)),
            'old held entry': lambda: self._row(assignment, date(2026, 12, 14)),
            'cancelled entry': lambda: self._row(
                assignment, date(2026, 12, 14), status='cancelled', cancel_reason='away'),
            'skip': lambda: MeetingPlanSkip.objects.create(
                leader=self.lm, meeting_type='team_meeting', slot_date=date(2026, 12, 14), reason='x'),
        }
        for name, create in anchors.items():
            with self.subTest(name):
                row = create()
                state = self._state()
                self.assertEqual((state.status, state.next_due_on), ('not_started', date(2027, 1, 4)))
                self.assertEqual(state.last_held_on, date(2026, 12, 14) if 'held' in name else None)
                row.delete()

    def test_a_holiday_on_the_first_slot_moves_it(self):
        PublicHoliday.objects.create(name='Closed', date=date(2027, 1, 4))
        self._plan(cadence_day_of_week=0, effective_from=date(2027, 1, 4))
        self._squad(date(2026, 12, 14))
        state = self._state()
        self.assertEqual((state.next_due_on, state.moved_from), (date(2027, 1, 11), date(2027, 1, 4)))


class SkipRetryTests(_Base):
    def setUp(self):
        super().setUp()
        self.plan = self._plan(effective_from=date(2026, 11, 24))  # due 1, 8 and 15 December

    def _skip(self, **body):
        return self._api(self.lm).post(f'{PLANS_URL}{self.plan.pk}/skip/', {'reason': 'x', **body}, format='json')

    def _slots(self):
        return list(MeetingPlanSkip.objects.order_by('slot_date').values_list('slot_date', flat=True))

    def test_repeated_skip_does_not_consume_second_overdue_slot(self):
        self.assertEqual(self._skip(due_on='2026-12-01').status_code, 200)
        for body in ({}, {'all_due': True}):
            self.assertEqual(self._skip(due_on='2026-12-01', **body).status_code, 409, body)
        self.assertEqual(self._slots(), [date(2026, 12, 1)])

    def test_all_due_skips_from_the_slot_shown(self):
        self.assertEqual(self._skip(due_on='2026-12-01', all_due=True).status_code, 200)
        self.assertEqual(self._slots(), [date(2026, 12, 1), date(2026, 12, 8), date(2026, 12, 15)])
        self.assertEqual(self._skip(due_on='2026-12-01', all_due=True).status_code, 409)

    def test_a_caller_without_the_date_still_skips(self):
        self.assertEqual(self._skip().status_code, 200)
        self.assertEqual(self._slots(), [date(2026, 12, 1)])

    def test_a_malformed_date_is_refused(self):
        self.assertEqual(self._skip(due_on='soon').status_code, 400)
        self.assertEqual(self._slots(), [])

    def test_all_due_locks_once_and_loads_the_calendar_once(self):
        with CaptureQueriesContext(connection) as queries:
            self.assertEqual(len(skip_all_due(self.plan, reason='x')), 3)
        tables = [q['sql'].split(' FROM ')[1].split()[0] for q in queries
                  if q['sql'].startswith('SELECT') and ' FROM ' in q['sql']]
        self.assertEqual(tables.count('"leave_requests"'), 1, tables)


class PartnershipScheduleTests(_Base):
    def test_the_line_manager_change_writes_the_plan_and_keeps_the_stored_cadence(self):
        assignment = self._assignment(cadence='monthly')
        response = self._api(self.lm).post(
            CADENCE_URL, {'cadence': 'weekly', 'cadence_day_of_week': 3}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        data = response.data['assignment']
        self.assertEqual((data['cadence'], data['cadence_display']), ('weekly', 'Weekly (Thursday)'))
        plan = MeetingPlan.objects.get()
        self.assertEqual(
            (plan.cadence, plan.cadence_day_of_week, plan.effective_from), ('weekly', 3, assignment.effective_from))
        assignment.refresh_from_db()
        self.assertEqual(assignment.cadence, 'monthly')

    def test_a_squad_plan_of_a_paired_line_manager_starts_with_the_assignment(self):
        assignment = self._assignment(effective_from=date(2026, 11, 2))
        for cadence in ('weekly', 'monthly'):
            response = self._api(self.lm).post(
                PLANS_URL, {'meeting_type': 'team_meeting', 'cadence': cadence}, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(MeetingPlan.objects.get().effective_from, assignment.effective_from)

    def test_a_squad_plan_without_an_hbpr_starts_today(self):
        self._api(self.lm).post(PLANS_URL, {'meeting_type': 'team_meeting', 'cadence': 'weekly'}, format='json')
        self.assertEqual(MeetingPlan.objects.get().effective_from, TODAY)


class AdminScheduleTests(_Base):
    def _create(self, **extra):
        response = self._api(self.staff).post(ADMIN_URL, {
            'hbpr': self.hbpr.id, 'albanian_tl': self.lm.id, 'effective_from': '2026-12-01', **extra,
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def test_create_sets_the_first_schedule_on_the_plan(self):
        data = self._create(cadence='weekly', cadence_day_of_week=1)
        self.assertEqual((data['cadence'], data['cadence_day_of_week'], data['cadence_status']),
                         ('weekly', 1, 'overdue'))
        plan = MeetingPlan.objects.get()
        self.assertEqual((plan.cadence, plan.effective_from), ('weekly', date(2026, 12, 1)))
        self.assertIsNone(HbprAlbanianTlAssignment.objects.get().cadence)

    def test_create_does_not_replace_an_existing_plan(self):
        self._plan(cadence='biweekly')
        self.assertEqual(self._create(cadence='weekly')['cadence'], 'biweekly')

    def test_an_edit_leaves_the_schedule_alone(self):
        data = self._create(cadence='weekly')
        response = self._api(self.staff).patch(
            f"{ADMIN_URL}{data['id']}/", {'cadence': None, 'effective_from': '2026-12-02'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data['cadence'], response.data['effective_from']), ('weekly', '2026-12-02'))
        self.assertEqual(MeetingPlan.objects.get().cadence, 'weekly')

    def test_reassign_leaves_an_existing_plan(self):
        data = self._create(cadence='weekly', cadence_day_of_week=1)
        other = self._user('sc_hbpr2', 'hbpr')
        url = f"{ADMIN_URL}{data['id']}/reassign/"
        response = self._api(self.staff).post(
            url, {'new_hbpr': other.id, 'cadence': 'weekly', 'effective_from': '2026-12-10'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(MeetingPlan.objects.get().cadence_day_of_week, 1)  # same cadence: day kept
        response = self._api(self.staff).post(
            f"{ADMIN_URL}{response.data['id']}/reassign/",
            {'new_hbpr': self.hbpr.id, 'cadence': 'monthly', 'effective_from': '2026-12-12'}, format='json')
        self.assertEqual(response.data['cadence'], 'weekly')  # a squad plan wins
        self.assertEqual(MeetingPlan.objects.get().effective_from, date(2026, 12, 1))

    def test_list_shows_the_plan_and_the_meetings_of_each_assignment(self):
        ended = self._assignment(
            effective_from=date(2026, 1, 1), effective_to=date(2026, 11, 30), cadence='monthly')
        current = self._assignment()
        self._plan()
        self._squad(date(2026, 11, 20))
        self._squad(date(2026, 12, 11))
        self._squad(date(2026, 12, 14), organizer=self.staff)
        rows = {r['id']: r for r in self._api(self.staff).get(ADMIN_URL).data['results']}
        row = rows[current.id]
        self.assertEqual(
            (row['cadence'], row['last_meeting_on'], row['cadence_status']),
            ('weekly', date(2026, 12, 11), 'on_track'))
        row = rows[ended.id]
        self.assertEqual(
            (row['cadence'], row['last_meeting_on'], row['cadence_status']),
            ('monthly', date(2026, 11, 20), 'ended'))


class PurgeTests(_Base):
    def test_an_ended_assignment_with_a_shared_squad_meeting_stays(self):
        kept = self._assignment(effective_from=date(2025, 1, 1), effective_to=date(2025, 3, 31))
        gone = self._assignment(effective_from=date(2025, 4, 1), effective_to=date(2025, 5, 31))
        self._squad(date(2025, 2, 3))
        self._squad(date(2025, 5, 5), shared=False)
        self.assertEqual(purge_ended_assignments(), 1)
        self.assertEqual(list(HbprAlbanianTlAssignment.objects.values_list('pk', flat=True)), [kept.pk])
        self.assertNotEqual(kept.pk, gone.pk)


class SyncTests(_Base):
    def _sync(self):
        return add_missing_squad_plans(django_apps, today=TODAY)

    def test_adds_only_missing_plans_and_never_touches_history(self):
        kept_lm = self._user('sc_lm_kept', 'albanian_tl')
        self._assignment(kept_lm, cadence='weekly')
        self._plan(kept_lm, cadence='biweekly')
        current = self._assignment(cadence='monthly', cadence_day_of_week=3, cadence_nth_week=2,
                                   effective_from=date(2026, 3, 1), effective_to=date(2026, 12, 31))
        self._assignment(cadence='weekly', effective_from=date(2027, 1, 1))
        self._row(current, date(2026, 12, 10))
        future_lm = self._user('sc_lm_future', 'albanian_tl')
        self._assignment(future_lm, cadence='biweekly', effective_from=date(2027, 2, 1))
        self._assignment(self._user('sc_lm_none', 'albanian_tl'))
        ended_lm = self._user('sc_lm_ended', 'albanian_tl')
        self._assignment(ended_lm, cadence='weekly', effective_from=date(2025, 1, 1),
                         effective_to=date(2025, 2, 1))
        evidence = list(HbprGovernanceEvidence.objects.values())

        self.assertEqual(sorted(self._sync()), sorted([self.lm.id, future_lm.id]))
        plans = {p.leader_id: (p.cadence, p.cadence_day_of_week, p.cadence_nth_week, p.effective_from)
                 for p in MeetingPlan.objects.all()}
        self.assertEqual(plans, {
            kept_lm.id: ('biweekly', None, None, date(2026, 12, 1)),
            self.lm.id: ('monthly', 3, 2, date(2026, 3, 1)),
            future_lm.id: ('biweekly', None, None, date(2027, 2, 1)),
        })
        self.assertEqual(self._sync(), [])
        self.assertEqual(list(HbprGovernanceEvidence.objects.values()), evidence)

    def test_command_dry_run_writes_nothing(self):
        self._assignment(cadence='weekly')
        out = StringIO()
        call_command('sync_squad_schedules', '--dry-run', stdout=out)
        self.assertIn('1', out.getvalue())
        self.assertFalse(MeetingPlan.objects.exists())
        call_command('sync_squad_schedules', stdout=StringIO())
        self.assertEqual(MeetingPlan.objects.count(), 1)


class SquadStartGuestTests(_Base):
    def test_the_hbpr_is_listed_with_attendance_not_recorded(self):
        self._assignment()
        response = self._api(self.lm).post(
            '/api/plugins/tl_scorecard/live-meetings/start/', {'meeting_type': 'team_meeting'}, format='json')
        self.assertIn(response.status_code, (200, 201), response.data)
        rows = {r['user']: (r['role'], r['attended']) for r in response.data['attendees']}
        self.assertEqual(rows[self.hbpr.id], ('hrbp', None))


class RemovedScheduleTests(_Base):
    def test_sync_does_not_bring_back_a_removed_schedule(self):
        ended = self._assignment(
            effective_from=date(2026, 6, 1), effective_to=date(2026, 11, 30), cadence='monthly')
        current = self._assignment(cadence='weekly', cadence_day_of_week=0)
        plan = self._plan(cadence_day_of_week=0)
        client = APIClient()
        client.force_authenticate(self.lm)

        self.assertEqual(client.delete(f'{PLANS_URL}{plan.id}/').status_code, 204)

        self.assertEqual(add_missing_squad_plans(django_apps), [])
        self.assertFalse(MeetingPlan.objects.exists())
        current.refresh_from_db()
        ended.refresh_from_db()
        self.assertEqual((current.cadence, current.cadence_day_of_week, current.cadence_nth_week), (None, None, None))
        self.assertEqual(ended.cadence, 'monthly')  # history, read by its year-end pack
