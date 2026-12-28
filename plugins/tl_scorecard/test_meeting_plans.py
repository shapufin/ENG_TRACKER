"""Recurring squad and Manager meetings: next due, skip, ownership and reminders."""
from datetime import date

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.dashboard.models.calendar import PublicHoliday
from apps.leave_management.models import LeaveRequest
from apps.permissions.services.role_service import assign_role
from apps.users.models import Team, TeamMembership
from core.utils.clock_testing import pin_clock
from plugins.notifications.models import Notification
from plugins.tl_scorecard.meeting_plans import process_meeting_plan_reminders
from plugins.tl_scorecard.models import Meeting, MeetingPlan, MeetingPlanSkip

User = get_user_model()
URL = '/api/plugins/tl_scorecard/meeting-plans/'
MONDAY = 0


def _mk(username, *roles, team=None):
    user = User.objects.create_user(username=username, password='pw')
    for role in roles:
        assign_role(user, role)
    if team is not None:
        TeamMembership.objects.create(user_profile=user.profile, team=team, is_primary_team=True)
    return user


class MeetingPlanTests(TestCase):
    """Today is Tuesday 15 December 2026; the plans start on Tuesday 1 December."""

    def setUp(self):
        cache.clear()
        call_command('seed_plugin_permissions', verbosity=0)
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.team = Team.objects.create(name='Squad A', code='MPA')
        self.other_team = Team.objects.create(name='Squad B', code='MPB')
        self.manager = _mk('mp_manager', 'italian_tl')
        self.lm = _mk('mp_lm', 'albanian_tl', team=self.team)
        self.other_lm = _mk('mp_other_lm', 'albanian_tl', team=self.other_team)
        self.employee = _mk('mp_employee', 'employee', team=self.team)
        self.employee.profile.albanian_tl = self.lm
        self.employee.profile.save()
        self.api = self._api(self.lm)

    def _api(self, user):
        api = APIClient()
        api.force_authenticate(user)
        return api

    def _save(self, api=None, **overrides):
        body = {
            'meeting_type': 'team_meeting', 'cadence': 'weekly',
            'cadence_day_of_week': MONDAY, 'effective_from': '2026-12-01', **overrides,
        }
        return (api or self.api).post(URL, body, format='json')

    def _manager_plan(self, **overrides):
        return self._save(**{
            'meeting_type': 'tl_sync', 'counterparty': self.manager.id, **overrides})

    def _hold(self, day, **extra):
        Meeting.objects.create(occurred_on=day, **{'organizer': self.lm,
            'meeting_type': 'team_meeting', 'team': self.team, 'shared_at': timezone.now(), **extra})

    def _due(self):
        return {row['meeting_type']: (row['next_due_on'], row['status']) for row in self.api.get(URL).data}

    def test_next_due_follows_the_last_held_meeting(self):
        response = self._save()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            (response.data['with_name'], response.data['cadence_display'], response.data['team']),
            ('All direct reports', 'Weekly (Monday)', None))
        self.assertEqual(self._due()['team_meeting'], (date(2026, 12, 7), 'overdue'))
        self._hold(date(2026, 12, 14))
        self.assertEqual(self._due()['team_meeting'], (date(2026, 12, 21), 'upcoming'))

    def test_squad_and_manager_meetings_are_tracked_apart(self):
        self._save()
        self.assertEqual(self._manager_plan().data['with_name'], 'mp_manager')
        self._hold(date(2026, 12, 14), meeting_type='tl_sync', team=None, counterparty=self.manager)
        self._hold(date(2026, 12, 14), organizer=self.other_lm)   # another leader
        self._hold(date(2026, 12, 14), meeting_type='one_on_one', team=None, counterparty=self.employee)
        self.assertEqual(self._due(), {
            'team_meeting': (date(2026, 12, 7), 'overdue'), 'tl_sync': (date(2026, 12, 21), 'upcoming')})

    def test_a_manager_meeting_that_also_names_a_team_still_counts(self):
        self._manager_plan()
        self._hold(date(2026, 12, 7), meeting_type='tl_sync', team=None, counterparty=self.manager)
        self._hold(date(2026, 12, 14), meeting_type='tl_sync', counterparty=self.manager)
        self.assertEqual(self._due()['tl_sync'], (date(2026, 12, 21), 'upcoming'))

    def test_holidays_and_the_leaders_leave_move_the_slot(self):
        self._save()
        self._hold(date(2026, 12, 14))
        PublicHoliday.objects.create(name='Holiday', date=date(2026, 12, 21))
        LeaveRequest.objects.create(
            user=self.lm, request_type='vacation', status='approved',
            start_date=date(2026, 12, 28), end_date=date(2026, 12, 30))
        row = self.api.get(URL).data[0]
        self.assertEqual((row['next_due_on'], row['moved_from'], row['moved_reason']),
                         (date(2027, 1, 4), date(2026, 12, 21), 'holiday'))

    def test_saving_again_replaces_the_schedule(self):
        self._save()
        self._save(cadence='biweekly', cadence_day_of_week=2)
        self.assertEqual([p.cadence for p in MeetingPlan.objects.all()], ['biweekly'])

    def test_skip_needs_a_reason_and_a_due_slot(self):
        plan_id = self._save().data['id']
        url = f'{URL}{plan_id}/skip/'
        self.assertEqual(self.api.post(url, {'reason': ' '}, format='json').status_code, 400)
        first = self.api.post(url, {'reason': 'Client outage'}, format='json')
        self.assertEqual((first.status_code, first.data['next_due_on']), (200, date(2026, 12, 14)))
        self.assertEqual(self.api.post(url, {'reason': 'Again'}, format='json').data['next_due_on'], date(2026, 12, 21))
        self.assertEqual(self.api.post(url, {'reason': 'Too early'}, format='json').status_code, 400)
        self.assertEqual(MeetingPlanSkip.objects.count(), 2)
        self.assertEqual(Meeting.objects.count(), 0)  # a skip is never a held meeting

    def test_skip_all_due_records_one_skip_per_slot(self):
        plan_id = self._save().data['id']
        url = f'{URL}{plan_id}/skip/'
        self.assertEqual(self.api.post(url, {'reason': '', 'all_due': True}, format='json').status_code, 400)
        response = self.api.post(url, {'reason': 'Client outage', 'all_due': True}, format='json')
        self.assertEqual((response.status_code, response.data['next_due_on']), (200, date(2026, 12, 21)))
        self.assertEqual(
            sorted(MeetingPlanSkip.objects.values_list('slot_date', 'reason')),
            [(date(2026, 12, 7), 'Client outage'), (date(2026, 12, 14), 'Client outage')])
        self.assertEqual(self.api.post(url, {'reason': 'x', 'all_due': True}, format='json').status_code, 400)

    def test_one_squad_plan_without_a_team_and_real_managers(self):
        self.assertIn('team', self._save(team=self.team.id).data)
        self.assertIn('counterparty', self._save(meeting_type='tl_sync', counterparty=self.employee.id).data)
        self.assertIn('cadence', self._save(cadence='daily').data)
        self.employee.profile.albanian_tl = None
        self.employee.profile.save()
        self.assertIn('meeting_type', self._save().data)
        self.assertEqual(MeetingPlan.objects.count(), 0)

    def test_old_team_meetings_and_skips_move_the_one_squad_plan_on(self):
        self._save()
        self._hold(date(2026, 12, 7), team=self.other_team)
        MeetingPlanSkip.objects.create(
            leader=self.lm, meeting_type='team_meeting', team=self.team, slot_date=date(2026, 12, 14), reason='x')
        self.assertEqual(self._due()['team_meeting'], (date(2026, 12, 21), 'upcoming'))

    def test_only_a_line_manager_can_plan(self):
        TeamMembership.objects.create(user_profile=self.manager.profile, team=self.team)
        admin = User.objects.create_user(username='mp_admin', password='pw', is_staff=True)
        for user in (self.manager, admin):
            self.assertEqual(self._save(self._api(user)).status_code, 400)
        self.assertEqual(MeetingPlan.objects.count(), 0)

    def test_plans_are_private_to_their_leader(self):
        plan_id = self._save().data['id']
        other = self._api(self.other_lm)
        self.assertEqual(other.get(URL).data, [])
        self.assertEqual(other.delete(f'{URL}{plan_id}/').status_code, 404)
        self.assertEqual(other.post(f'{URL}{plan_id}/skip/', {'reason': 'x'}, format='json').status_code, 404)
        self.assertEqual(self._api(self.employee).get(URL).status_code, 403)

    def test_removing_the_plan_keeps_its_skips(self):
        plan_id = self._save().data['id']
        self.api.post(f'{URL}{plan_id}/skip/', {'reason': 'Client outage'}, format='json')
        self.assertEqual(self.api.delete(f'{URL}{plan_id}/').status_code, 204)
        self.assertEqual((MeetingPlan.objects.count(), MeetingPlanSkip.objects.count()), (0, 1))

    def test_no_direct_report_or_a_departed_manager_pauses_the_plan(self):
        self._save()
        self._manager_plan()
        User.objects.filter(pk=self.employee.pk).update(is_active=False)
        User.objects.filter(pk=self.manager.pk).update(is_active=False)
        rows = self.api.get(URL).data
        self.assertEqual({row['status'] for row in rows}, {'inactive'})
        for row in rows:
            response = self.api.post(f"{URL}{row['id']}/skip/", {'reason': 'x'}, format='json')
            self.assertEqual(response.status_code, 400)
        self.assertEqual(MeetingPlanSkip.objects.count(), 0)
        self.assertEqual(process_meeting_plan_reminders(), 0)

    def test_one_reminder_a_week_with_the_count(self):
        self._save()
        self._manager_plan()
        self.assertEqual(process_meeting_plan_reminders(), 1)
        process_meeting_plan_reminders()
        alerts = Notification.objects.filter(user=self.lm, title='Meetings due')
        self.assertEqual([a.message for a in alerts], ['1 planned meeting is due. Log or skip each one.'])

    def test_query_count_does_not_grow_with_plans(self):
        self._save()
        self._manager_plan()
        with CaptureQueriesContext(connection) as few:
            self.api.get(URL)
        for index in range(3):
            self._manager_plan(counterparty=_mk(f'mp_manager_{index}', 'italian_tl').id)
        with CaptureQueriesContext(connection) as many:
            self.assertEqual(len(self.api.get(URL).data), 5)
        self.assertEqual(len(few), len(many))
