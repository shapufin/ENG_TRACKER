"""Tests for Phase 2 event-logging endpoints: Meeting, IdleFlag,
ReviewDelivery, EngagementSurveyResponse."""
from datetime import date

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.permissions.models import Role, UserRole
from apps.users.models import Team
from core.utils.clock_testing import pin_clock

from .testing import make_user as _make_user
from .models import EngagementSurveyResponse, IdleFlag, Meeting
from .viewsets import (
    EngagementSurveyResponseViewSet,
    IdleFlagViewSet,
    IdleStatusUpdateViewSet,
    MeetingViewSet,
    ReviewDeliveryViewSet,
)


def _assign_tl_role(user, code='italian_tl'):
    role, _ = Role.objects.get_or_create(code=code, defaults={'name': code})
    UserRole.objects.get_or_create(user=user, role=role, defaults={'is_active': True})


class MeetingAPITests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.leader = _make_user('leader_m')
        _assign_tl_role(self.leader, 'italian_tl')
        self.member = _make_user('member_m')
        self.member.profile.italian_tl = self.leader
        self.member.profile.save()
        self.other_leader = _make_user('leader_m2')
        _assign_tl_role(self.other_leader, 'italian_tl')

    def _create(self, user, data):
        request = self.factory.post('/api/plugins/tl_scorecard/meetings/', data)
        force_authenticate(request, user=user)
        return MeetingViewSet.as_view({'post': 'create'})(request)

    def _list(self, user):
        request = self.factory.get('/api/plugins/tl_scorecard/meetings/')
        force_authenticate(request, user=user)
        return MeetingViewSet.as_view({'get': 'list'})(request)

    def test_create_one_on_one_requires_counterparty(self):
        resp = self._create(self.leader, {'meeting_type': 'one_on_one', 'occurred_on': '2026-09-10'})
        self.assertEqual(resp.status_code, 400)
        self.assertIn('counterparty', resp.data)

    def test_create_team_meeting_requires_team(self):
        resp = self._create(self.leader, {'meeting_type': 'team_meeting', 'occurred_on': '2026-09-10'})
        self.assertEqual(resp.status_code, 400)
        self.assertIn('team', resp.data)

    def test_create_one_on_one_sets_organizer_to_caller(self):
        resp = self._create(self.leader, {
            'meeting_type': 'one_on_one', 'occurred_on': '2026-09-10', 'counterparty': self.member.id,
        })
        self.assertEqual(resp.status_code, 201, resp.data)
        meeting = Meeting.objects.get(pk=resp.data['id'])
        self.assertEqual(meeting.organizer, self.leader)
        self.assertEqual(meeting.recorded_by, self.leader)

    def _sync(self, counterparty, user=None):
        return self._create(user or self.leader, {
            'meeting_type': 'tl_sync', 'occurred_on': '2026-09-10', 'counterparty': counterparty.id,
        })

    def test_tl_sync_needs_another_active_manager(self):
        # Not a direct report, but it must be a Manager (F8).
        self.assertEqual(self._sync(self.other_leader).status_code, 201)
        gone = _make_user('leader_gone', is_active=False)
        _assign_tl_role(gone, 'italian_tl')
        for counterparty in (_make_user('outsider_m'), self.leader, gone):
            resp = self._sync(counterparty)
            self.assertEqual(resp.status_code, 400, counterparty)
            self.assertIn('counterparty', resp.data)
        self.assertEqual(self._sync(self.member, _make_user('admin_m', is_staff=True)).status_code, 201)

    def test_team_meeting_needs_an_own_active_team(self):
        own = Team.objects.create(name='Own', code='EVO', team_leader=self.leader)
        other = Team.objects.create(name='Other', code='EVX', team_leader=self.other_leader)
        archived = Team.objects.create(name='Old', code='EVA', team_leader=self.leader, is_active=False)

        def create(team, user=self.leader):
            return self._create(user, {
                'meeting_type': 'team_meeting', 'occurred_on': '2026-09-10', 'team': team.id})

        self.assertEqual(create(own).status_code, 201)
        for team in (other, archived):
            resp = create(team)
            self.assertEqual(resp.status_code, 400)
            self.assertIn('team', resp.data)
        self.assertEqual(create(other, _make_user('admin_t', is_staff=True)).status_code, 201)

    def test_an_old_sync_with_an_outsider_is_still_editable(self):
        outsider = _make_user('outsider_old')
        row = Meeting.objects.create(
            meeting_type='tl_sync', organizer=self.leader, counterparty=outsider, occurred_on=date(2026, 9, 10))
        request = self.factory.patch('/x/', {'notes': 'changed', 'counterparty': outsider.id})
        force_authenticate(request, user=self.leader)
        resp = MeetingViewSet.as_view({'patch': 'partial_update'})(request, pk=row.pk)
        self.assertEqual(resp.status_code, 200, resp.data)

    def test_leader_only_sees_own_meetings(self):
        self._create(self.leader, {
            'meeting_type': 'one_on_one', 'occurred_on': '2026-09-10', 'counterparty': self.member.id,
        })
        resp = self._list(self.other_leader)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.data['results']), 0)


class MeetingDateTests(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.leader = _make_user('leader_d')
        _assign_tl_role(self.leader, 'italian_tl')
        self.member = _make_user('member_d')
        self.member.profile.italian_tl = self.leader
        self.member.profile.save()

    def _call(self, method, action, data, pk=None):
        request = getattr(self.factory, method)('/x/', data)
        force_authenticate(request, user=self.leader)
        kwargs = {'pk': pk} if pk else {}
        return MeetingViewSet.as_view({method: action})(request, **kwargs)

    def _create(self, occurred_on):
        return self._call('post', 'create', {
            'meeting_type': 'one_on_one', 'occurred_on': occurred_on, 'counterparty': self.member.id,
        })

    def _old_future_row(self):
        return Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.leader, counterparty=self.member,
            occurred_on=date(2027, 1, 10))

    def test_a_future_date_is_refused_and_today_is_accepted(self):
        resp = self._create('2026-12-16')
        self.assertEqual(resp.status_code, 400)
        self.assertIn('occurred_on', resp.data)
        self.assertEqual(self._create('2026-12-15').status_code, 201)

    def test_an_old_future_row_can_still_be_edited_but_not_moved_later(self):
        row = self._old_future_row()
        resp = self._call('patch', 'partial_update', {'notes': 'x', 'occurred_on': '2027-01-10'}, row.id)
        self.assertEqual(resp.status_code, 200, resp.data)
        resp = self._call('patch', 'partial_update', {'occurred_on': '2027-01-11'}, row.id)
        self.assertEqual(resp.status_code, 400)


class IdleFlagAPITests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.leader = _make_user('leader_idle')
        _assign_tl_role(self.leader, 'albanian_tl')
        self.employee = _make_user('employee_idle')
        self.employee.profile.albanian_tl = self.leader
        self.employee.profile.save()
        self.other_leader = _make_user('leader_idle2')
        _assign_tl_role(self.other_leader, 'albanian_tl')

    def _create(self, user, data):
        request = self.factory.post('/api/plugins/tl_scorecard/idle-flags/', data)
        force_authenticate(request, user=user)
        return IdleFlagViewSet.as_view({'post': 'create'})(request)

    def _update_status(self, user, data):
        request = self.factory.post('/api/plugins/tl_scorecard/idle-status-updates/', data)
        force_authenticate(request, user=user)
        return IdleStatusUpdateViewSet.as_view({'post': 'create'})(request)

    def test_create_sets_flagged_by_to_caller(self):
        resp = self._create(self.leader, {
            'employee': self.employee.id, 'flagged_on': '2026-09-10', 'status': 'open',
        })
        self.assertEqual(resp.status_code, 201, resp.data)
        flag = IdleFlag.objects.get(pk=resp.data['id'])
        self.assertEqual(flag.flagged_by, self.leader)

    def test_cannot_flag_a_non_team_member_as_idle(self):
        outsider = _make_user('outsider_idle')
        resp = self._create(self.leader, {
            'employee': outsider.id, 'flagged_on': '2026-09-10', 'status': 'open',
        })
        self.assertEqual(resp.status_code, 400)
        self.assertIn('employee', resp.data)

    def test_weekly_status_update_rejected_for_non_owner(self):
        flag = IdleFlag.objects.create(employee=self.employee, flagged_by=self.leader, flagged_on='2026-09-10')
        resp = self._update_status(self.other_leader, {
            'flag': flag.id, 'week_of': '2026-09-08', 'status_note': 'still idle',
        })
        self.assertEqual(resp.status_code, 403)

    def test_weekly_status_update_allowed_for_owner(self):
        flag = IdleFlag.objects.create(employee=self.employee, flagged_by=self.leader, flagged_on='2026-09-10')
        resp = self._update_status(self.leader, {
            'flag': flag.id, 'week_of': '2026-09-08', 'status_note': 'still idle',
        })
        self.assertEqual(resp.status_code, 201, resp.data)

    def test_duplicate_weekly_status_update_rejected_cleanly(self):
        flag = IdleFlag.objects.create(employee=self.employee, flagged_by=self.leader, flagged_on='2026-09-10')
        self._update_status(self.leader, {'flag': flag.id, 'week_of': '2026-09-08', 'status_note': 'first'})
        resp = self._update_status(self.leader, {'flag': flag.id, 'week_of': '2026-09-08', 'status_note': 'second'})
        self.assertEqual(resp.status_code, 400)

    def test_cannot_reassign_idle_flag_to_non_team_member_via_update(self):
        outsider = _make_user('outsider_idle_update')
        flag = IdleFlag.objects.create(employee=self.employee, flagged_by=self.leader, flagged_on='2026-09-10')
        request = self.factory.patch(f'/api/plugins/tl_scorecard/idle-flags/{flag.id}/', {
            'employee': outsider.id,
        })
        force_authenticate(request, user=self.leader)
        resp = IdleFlagViewSet.as_view({'patch': 'partial_update'})(request, pk=flag.id)
        self.assertEqual(resp.status_code, 400)
        flag.refresh_from_db()
        self.assertEqual(flag.employee_id, self.employee.id)

    def test_cannot_reassign_status_update_to_a_flag_you_do_not_own_via_update(self):
        own_flag = IdleFlag.objects.create(employee=self.employee, flagged_by=self.leader, flagged_on='2026-09-10')
        other_employee = _make_user('other_employee_idle')
        other_employee.profile.albanian_tl = self.other_leader
        other_employee.profile.save()
        other_flag = IdleFlag.objects.create(
            employee=other_employee, flagged_by=self.other_leader, flagged_on='2026-09-10',
        )
        create_resp = self._update_status(self.leader, {
            'flag': own_flag.id, 'week_of': '2026-09-08', 'status_note': 'still idle',
        })
        status_update_id = create_resp.data['id']

        request = self.factory.patch(f'/api/plugins/tl_scorecard/idle-status-updates/{status_update_id}/', {
            'flag': other_flag.id,
        })
        force_authenticate(request, user=self.leader)
        resp = IdleStatusUpdateViewSet.as_view({'patch': 'partial_update'})(request, pk=status_update_id)
        self.assertEqual(resp.status_code, 403)


class ReviewDeliveryAPITests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.leader = _make_user('leader_rd')
        _assign_tl_role(self.leader)

    def test_create_sets_leader_to_caller(self):
        request = self.factory.post('/api/plugins/tl_scorecard/review-deliveries/', {
            'period': '2026-09', 'recipient': 'Ops', 'delivered_on': '2026-09-15',
        })
        force_authenticate(request, user=self.leader)
        resp = ReviewDeliveryViewSet.as_view({'post': 'create'})(request)
        self.assertEqual(resp.status_code, 201, resp.data)
        self.assertEqual(resp.data['leader'], self.leader.id)


class EngagementSurveyResponseAPITests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.leader = _make_user('leader_survey')
        _assign_tl_role(self.leader)
        self.employee = _make_user('employee_survey')  # deliberately NOT a TL
        self.employee.profile.italian_tl = self.leader
        self.employee.profile.save()
        self.other_employee = _make_user('other_employee_survey')

    def _create(self, user, data):
        request = self.factory.post('/api/plugins/tl_scorecard/engagement-survey-responses/', data)
        force_authenticate(request, user=user)
        return EngagementSurveyResponseViewSet.as_view({'post': 'create'})(request)

    def _team_average(self, user, **params):
        request = self.factory.get('/api/plugins/tl_scorecard/engagement-survey-responses/team-average/', params)
        force_authenticate(request, user=user)
        return EngagementSurveyResponseViewSet.as_view({'get': 'team_average'})(request)

    def test_any_employee_can_submit_their_own_response(self):
        # Not a TL — proves the 'configure' bucket is genuinely public,
        # unlike every other action in this plugin.
        resp = self._create(self.employee, {'period': '2026-09', 'score': 9})
        self.assertEqual(resp.status_code, 201, resp.data)
        self.assertEqual(resp.data['respondent'], self.employee.id)

    def test_duplicate_response_for_same_period_rejected(self):
        EngagementSurveyResponse.objects.create(respondent=self.employee, period='2026-09', score=7)
        resp = self._create(self.employee, {'period': '2026-09', 'score': 9})
        self.assertEqual(resp.status_code, 400)

    def test_team_average_aggregates_without_exposing_individual_scores(self):
        EngagementSurveyResponse.objects.create(respondent=self.employee, period='2026-09', score=8)
        outsider_flag = EngagementSurveyResponse.objects.create(
            respondent=self.other_employee, period='2026-09', score=2,
        )
        resp = self._team_average(self.leader, period='2026-09')
        self.assertEqual(resp.status_code, 200)
        # One respondent: the "average" would be that person's score.
        self.assertIsNone(resp.data['average_score'])
        self.assertEqual(resp.data['response_count'], 1)
        self.assertNotIn('responses', resp.data)
        for i in range(2):
            extra = _make_user(f'extra_resp_{i}')
            extra.profile.italian_tl = self.leader
            extra.profile.save()
            EngagementSurveyResponse.objects.create(respondent=extra, period='2026-09', score=10 - 2 * i)
        # A request gets a fresh user; the team lookup is memoised per user object.
        resp = self._team_average(type(self.leader).objects.get(pk=self.leader.pk), period='2026-09')
        self.assertEqual(resp.data['average_score'], 8.7)
        self.assertEqual(resp.data['response_count'], 3)
        # Outsider's score never leaks into this leader's aggregate.
        self.assertEqual(outsider_flag.score, 2)

    def test_survey_period_must_be_year_month(self):
        resp = self._create(self.employee, {'period': 'sept-26', 'score': 9})
        self.assertEqual(resp.status_code, 400)


class AnnualSurveyReadingTests(TestCase):
    def setUp(self):
        call_command('seed_plugin_permissions')
        self.factory = APIRequestFactory()
        self.leader = _make_user('annual_survey_leader')
        _assign_tl_role(self.leader)
        self.employee = _make_user('annual_survey_employee')
        self.employee.profile.italian_tl = self.leader
        self.employee.profile.save()

    def _annual(self, year):
        request = self.factory.get('/x/', {'year': year})
        force_authenticate(request, user=self.leader)
        return EngagementSurveyResponseViewSet.as_view({'get': 'team_year_average'})(request)

    def test_annual_is_response_weighted_and_suppresses_a_small_month(self):
        from datetime import date

        from django.utils import timezone

        from core.utils.timezone_local import business_today

        from .models import ScorecardMonthSnapshot

        year = business_today().year - 1
        self.assertEqual(self._annual(year).data['state'], 'suppressed')
        members = [self.employee]
        for i in range(3):
            person = _make_user(f'annual_survey_member_{i}')
            person.profile.italian_tl = self.leader
            person.profile.save()
            members.append(person)
        for month in (1, 2, 3, 12):
            ScorecardMonthSnapshot.objects.create(
                leader=self.leader, month=date(year, month, 1),
                member_ids=[p.pk for p in members], computed_at=timezone.now(),
            )
        self.leader.refresh_from_db()
        self.assertEqual(self._annual(year).data['state'], 'empty')
        for month, people, score in ((1, members[:3], 2), (2, members, 8)):
            for person in people:
                EngagementSurveyResponse.objects.create(
                    respondent=person, period=f'{year}-{month:02}', score=score,
                )

        result = self._annual(year)
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data, {
            'year': year, 'state': 'available', 'average_score': 5.4, 'response_count': 7,
        })
        EngagementSurveyResponse.objects.create(
            respondent=self.employee, period=f'{year}-03', score=5,
        )
        self.assertEqual(self._annual(year).data, {
            'year': year, 'state': 'suppressed', 'average_score': None, 'response_count': None,
        })

        # A rollover or personnel move must not replace the previously fixed cohort.
        EngagementSurveyResponse.objects.filter(period=f'{year}-03').delete()
        moved = members[3]
        moved.profile.italian_tl = None
        moved.profile.save()
        self.leader.refresh_from_db()
        self.assertEqual(self._annual(year).data['state'], 'suppressed')

    def test_unrelated_viewer_cannot_select_the_leaders_annual_cohort(self):
        from core.utils.timezone_local import business_today

        request = self.factory.get('/x/', {
            'year': business_today().year - 1, 'leader_id': self.leader.pk,
        })
        force_authenticate(request, user=self.employee)
        response = EngagementSurveyResponseViewSet.as_view({'get': 'team_year_average'})(request)
        self.assertEqual(response.status_code, 403)
