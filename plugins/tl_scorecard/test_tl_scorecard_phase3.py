"""Tests for Phase 3: Absence, PIPRecord, PromotionFlag, EPRCycle/EPRGoal,
and the computed (non-logged) escalation_candidates()."""
from datetime import date, timedelta

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.leave_management.models import LeaveRequest
from apps.permissions.models import Role, UserRole
from apps.permissions.services.role_service import assign_role
from apps.plugins.models import PluginPermission

from .testing import make_user as _make_user
from .models import Absence, EPRCycle, EPRGoal, IdleFlag, PIPRecord, PromotionFlag
from .services import (
    absence_metrics,
    epr_metrics,
    epr_stage_due_date,
    escalation_candidates,
    governance_records,
    pip_metrics,
    promotion_ratio,
)
from .viewsets import (
    AbsenceViewSet,
    EPRCycleViewSet,
    EPRGoalViewSet,
    PIPRecordViewSet,
    PromotionFlagViewSet,
    TLScorecardViewSet,
)


def _assign_tl_role(user, code='italian_tl'):
    role, _ = Role.objects.get_or_create(code=code, defaults={'name': code})
    UserRole.objects.get_or_create(user=user, role=role, defaults={'is_active': True})


def _future_business_days(min_days=10):
    """Two consecutive business days at least ``min_days`` ahead."""
    start = date.today() + timedelta(days=min_days)
    while start.weekday() > 3:  # Mon-Thu, so start+1 is also a business day
        start += timedelta(days=1)
    return start, start + timedelta(days=1)


class AbsenceServiceTests(TestCase):
    def setUp(self):
        self.leader = _make_user('leader_abs')
        self.member = _make_user('member_abs')

    def test_breached_5_day_sla_counted_when_still_open(self):
        Absence.objects.create(
            employee=self.member, flagged_by=self.leader,
            absence_date=date.today() - timedelta(days=10),
        )
        result = absence_metrics({self.member.id})
        self.assertEqual(result['open_count'], 1)
        self.assertEqual(result['breached_5_day_sla'], 1)

    def test_addressed_absence_not_counted_as_open(self):
        Absence.objects.create(
            employee=self.member, flagged_by=self.leader,
            absence_date=date.today() - timedelta(days=10), addressed_on=date.today(),
        )
        result = absence_metrics({self.member.id})
        self.assertEqual(result['open_count'], 0)
        self.assertEqual(result['breached_5_day_sla'], 0)


class PIPServiceTests(TestCase):
    def setUp(self):
        self.leader = _make_user('leader_pip')
        self.member = _make_user('member_pip')

    def test_pending_approval_counted_until_approved(self):
        PIPRecord.objects.create(employee=self.member, tl=self.leader, start_date=date.today())
        self.assertEqual(pip_metrics(self.leader)['pending_approval_count'], 1)

    def test_approved_pip_not_counted_as_pending(self):
        pip = PIPRecord.objects.create(employee=self.member, tl=self.leader, start_date=date.today())
        pip.approved_by = self.leader
        pip.approved_at = timezone.now()
        pip.save()
        self.assertEqual(pip_metrics(self.leader)['pending_approval_count'], 0)

    def test_metrics_and_escalations_exclude_returned_and_unapproved_active_plans(self):
        for status, approved in [('draft', False), ('active', False), ('active', True),
                                 ('cancelled', False), ('completed', True)]:
            pip = PIPRecord.objects.create(
                employee=self.member, tl=self.leader, start_date=date.today(), status=status,
                approved_at=timezone.now() if approved else None,
            )
            PIPRecord.objects.filter(pk=pip.pk).update(created_at=timezone.now() - timedelta(days=30))
        self.assertEqual(pip_metrics(self.leader), {'active_count': 1, 'pending_approval_count': 2})
        candidates = escalation_candidates(self.leader, include_leave=False)
        self.assertEqual(sum(row['kind'] == 'pip_pending_approval' for row in candidates), 2)

    def test_governance_export_labels_legacy_unapproved_active_pip_as_pending(self):
        PIPRecord.objects.create(employee=self.member, tl=self.leader, start_date=date.today(), status='active')
        rows = governance_records(self.leader, {self.member.id}, date.today().year)['open_pips']
        self.assertEqual(rows[0]['status'], 'draft')
        self.assertFalse(rows[0]['approved'])


class PromotionRatioServiceTests(TestCase):
    def test_ratio_computed_from_promoted_count_and_team_size(self):
        leader = _make_user('leader_promo')
        members = [_make_user(f'member_promo_{i}') for i in range(4)]
        PromotionFlag.objects.create(
            employee=members[0], nominated_by=leader, nominated_on=date.today(),
            status='promoted', decided_on=date.today(),
        )
        result = promotion_ratio({m.id for m in members}, date.today().year, leader)
        self.assertEqual(result['promoted_count'], 1)
        self.assertEqual(result['team_size'], 4)
        self.assertEqual(result['promoted_pct'], 25.0)

    def test_a_promoted_nominee_who_left_the_team_still_counts_once(self):
        # Owner ruling 2026-11-26: the leader nominated a member, the member was promoted and
        # moved out (a team split); the promotion stays the nominating leader's, and the person
        # is part of the team the rate is measured against.
        leader = _make_user('leader_split')
        members = [_make_user(f'member_split_{i}') for i in range(7)]
        promoted_away = _make_user('promoted_away')
        PromotionFlag.objects.create(
            employee=promoted_away, nominated_by=leader, nominated_on=date.today(),
            status='promoted', decided_on=date.today(),
        )
        result = promotion_ratio({m.id for m in members}, date.today().year, leader)
        self.assertEqual(result['promoted_count'], 1)
        self.assertEqual(result['team_size'], 8)
        self.assertEqual(result['promoted_pct'], 12.5)

    def test_nominated_member_still_in_the_team_is_not_counted_twice(self):
        leader = _make_user('leader_once')
        members = [_make_user(f'member_once_{i}') for i in range(4)]
        PromotionFlag.objects.create(
            employee=members[0], nominated_by=leader, nominated_on=date.today(),
            status='promoted', decided_on=date.today(),
        )
        result = promotion_ratio({m.id for m in members}, date.today().year, leader)
        self.assertEqual((result['promoted_count'], result['team_size']), (1, 4))

    def test_another_leaders_nomination_outside_the_team_does_not_count(self):
        leader = _make_user('leader_mine')
        other = _make_user('leader_other')
        members = [_make_user(f'member_mine_{i}') for i in range(4)]
        PromotionFlag.objects.create(
            employee=_make_user('their_person'), nominated_by=other, nominated_on=date.today(),
            status='promoted', decided_on=date.today(),
        )
        result = promotion_ratio({m.id for m in members}, date.today().year, leader)
        self.assertEqual((result['promoted_count'], result['team_size']), (0, 4))


class EPRServiceTests(TestCase):
    def test_due_dates_are_fixed_per_year_not_typed(self):
        self.assertEqual(epr_stage_due_date(2026, 'goal_setting'), date(2026, 3, 31))
        self.assertEqual(epr_stage_due_date(2026, 'mid_year'), date(2026, 9, 30))
        self.assertEqual(epr_stage_due_date(2026, 'final_review'), date(2026, 12, 31))

    def test_on_time_completion_measured_against_computed_due_date(self):
        member = _make_user('member_epr')
        cycle = EPRCycle.objects.create(
            user=member, year=2026,
            goal_setting_completed_at=timezone.make_aware(timezone.datetime(2026, 3, 15)),
        )
        for i in range(5):
            EPRGoal.objects.create(cycle=cycle, description=f'Goal {i}')

        result = epr_metrics({member.id}, 2026)
        self.assertEqual(result['stages']['goal_setting']['completed_on_time'], 1)
        self.assertEqual(result['cycles_with_5plus_goals'], 1)

    def test_late_completion_not_counted_on_time(self):
        member = _make_user('member_epr_late')
        EPRCycle.objects.create(
            user=member, year=2026,
            goal_setting_completed_at=timezone.make_aware(timezone.datetime(2026, 4, 15)),
        )
        result = epr_metrics({member.id}, 2026)
        self.assertEqual(result['stages']['goal_setting']['completed_on_time'], 0)


class EscalationCandidatesServiceTests(TestCase):
    def setUp(self):
        self.leader = _make_user('leader_esc')
        _assign_tl_role(self.leader)
        self.member = _make_user('member_esc')
        self.member.profile.italian_tl = self.leader
        self.member.profile.save()

    def test_stale_pending_leave_surfaces_as_candidate(self):
        LeaveRequest.objects.create(
            user=self.member, request_type='vacation',
            start_date=_future_business_days()[0], end_date=_future_business_days()[1],
            status='pending',
        )
        LeaveRequest.objects.filter(user=self.member).update(
            submitted_at=timezone.now() - timedelta(days=10)
        )
        candidates = escalation_candidates(self.leader)
        self.assertTrue(any(c['kind'] == 'leave_pending' for c in candidates))

    def test_recently_submitted_leave_does_not_escalate(self):
        LeaveRequest.objects.create(
            user=self.member, request_type='vacation',
            start_date=_future_business_days()[0], end_date=_future_business_days()[1],
            status='pending',
        )
        candidates = escalation_candidates(self.leader)
        self.assertFalse(any(c['kind'] == 'leave_pending' for c in candidates))

    def test_stale_idle_flag_surfaces_as_candidate(self):
        IdleFlag.objects.create(
            employee=self.member, flagged_by=self.leader,
            flagged_on=date.today() - timedelta(weeks=6), status='open',
        )
        candidates = escalation_candidates(self.leader)
        self.assertTrue(any(c['kind'] == 'idle_flag_stale' for c in candidates))

    def test_no_manual_escalation_model_exists(self):
        # This whole feature is computed, not logged — there's no
        # EscalationRecord model to create in the first place.
        from . import models
        self.assertFalse(hasattr(models, 'EscalationRecord'))


class AbsenceAPITests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.leader = _make_user('leader_abs_api')
        _assign_tl_role(self.leader)
        self.member = _make_user('member_abs_api')
        self.member.profile.italian_tl = self.leader
        self.member.profile.save()

    def test_cannot_flag_absence_for_non_team_member(self):
        outsider = _make_user('outsider_abs')
        request = self.factory.post('/api/plugins/tl_scorecard/absences/', {
            'employee': outsider.id, 'absence_date': str(date.today()),
        })
        force_authenticate(request, user=self.leader)
        resp = AbsenceViewSet.as_view({'post': 'create'})(request)
        self.assertEqual(resp.status_code, 400)

    def test_cannot_reassign_absence_to_non_team_member_via_update(self):
        outsider = _make_user('outsider_abs_update')
        absence = Absence.objects.create(
            employee=self.member, flagged_by=self.leader, absence_date=date.today(),
        )
        request = self.factory.patch(f'/api/plugins/tl_scorecard/absences/{absence.id}/', {
            'employee': outsider.id,
        })
        force_authenticate(request, user=self.leader)
        resp = AbsenceViewSet.as_view({'patch': 'partial_update'})(request, pk=absence.id)
        self.assertEqual(resp.status_code, 400)
        absence.refresh_from_db()
        self.assertEqual(absence.employee_id, self.member.id)


class PIPRecordAPITests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.leader = _make_user('leader_pip_api')
        _assign_tl_role(self.leader)
        self.member = _make_user('member_pip_api')
        self.member.profile.italian_tl = self.leader
        self.member.profile.save()
        self.staff = _make_user('staff_pip_api', is_staff=True)

    def test_tl_cannot_self_approve_own_pip(self):
        request = self.factory.post('/api/plugins/tl_scorecard/pip-records/', {
            'employee': self.member.id, 'start_date': str(date.today()), 'status': 'active',
        })
        force_authenticate(request, user=self.leader)
        resp = PIPRecordViewSet.as_view({'post': 'create'})(request)
        self.assertEqual(resp.status_code, 201, resp.data)
        pip_id = resp.data['id']

        approve_request = self.factory.post(f'/api/plugins/tl_scorecard/pip-records/{pip_id}/approve/')
        force_authenticate(approve_request, user=self.leader)
        approve_resp = PIPRecordViewSet.as_view({'post': 'approve'})(approve_request, pk=pip_id)
        self.assertEqual(approve_resp.status_code, 403)

    def test_cannot_reassign_pip_to_non_team_member_via_update(self):
        outsider = _make_user('outsider_pip_update')
        request = self.factory.post('/api/plugins/tl_scorecard/pip-records/', {
            'employee': self.member.id, 'start_date': str(date.today()), 'status': 'active',
        })
        force_authenticate(request, user=self.leader)
        pip_id = PIPRecordViewSet.as_view({'post': 'create'})(request).data['id']

        update_request = self.factory.patch(f'/api/plugins/tl_scorecard/pip-records/{pip_id}/', {
            'employee': outsider.id,
        })
        force_authenticate(update_request, user=self.leader)
        resp = PIPRecordViewSet.as_view({'patch': 'partial_update'})(update_request, pk=pip_id)
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(PIPRecord.objects.get(pk=pip_id).employee_id, self.member.id)

    def test_staff_can_approve_a_pip(self):
        request = self.factory.post('/api/plugins/tl_scorecard/pip-records/', {
            'employee': self.member.id, 'start_date': str(date.today()), 'status': 'active',
        })
        force_authenticate(request, user=self.leader)
        resp = PIPRecordViewSet.as_view({'post': 'create'})(request)
        pip_id = resp.data['id']

        approve_request = self.factory.post(f'/api/plugins/tl_scorecard/pip-records/{pip_id}/approve/')
        force_authenticate(approve_request, user=self.staff)
        approve_resp = PIPRecordViewSet.as_view({'post': 'approve'})(approve_request, pk=pip_id)
        self.assertEqual(approve_resp.status_code, 200, approve_resp.data)
        self.assertIsNotNone(approve_resp.data['approved_at'])


class PromotionFlagAPITests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.leader = _make_user('leader_promo_api')
        _assign_tl_role(self.leader)
        self.member = _make_user('member_promo_api')
        self.member.profile.italian_tl = self.leader
        self.member.profile.save()
        self.staff = _make_user('staff_promo_api', is_staff=True)

    def test_decide_sets_status_and_decided_on(self):
        create_request = self.factory.post('/api/plugins/tl_scorecard/promotion-flags/', {
            'employee': self.member.id, 'nominated_on': str(date.today()),
        })
        force_authenticate(create_request, user=self.leader)
        create_resp = PromotionFlagViewSet.as_view({'post': 'create'})(create_request)
        self.assertEqual(create_resp.status_code, 201, create_resp.data)
        flag_id = create_resp.data['id']

        decide_request = self.factory.post(
            f'/api/plugins/tl_scorecard/promotion-flags/{flag_id}/decide/', {'status': 'promoted'},
        )
        force_authenticate(decide_request, user=self.staff)
        decide_resp = PromotionFlagViewSet.as_view({'post': 'decide'})(decide_request, pk=flag_id)
        self.assertEqual(decide_resp.status_code, 200, decide_resp.data)
        self.assertEqual(decide_resp.data['status'], 'promoted')
        self.assertIsNotNone(decide_resp.data['decided_on'])

    def test_tl_cannot_self_approve_own_promotion_nomination(self):
        create_request = self.factory.post('/api/plugins/tl_scorecard/promotion-flags/', {
            'employee': self.member.id, 'nominated_on': str(date.today()),
        })
        force_authenticate(create_request, user=self.leader)
        flag_id = PromotionFlagViewSet.as_view({'post': 'create'})(create_request).data['id']

        decide_request = self.factory.post(
            f'/api/plugins/tl_scorecard/promotion-flags/{flag_id}/decide/', {'status': 'promoted'},
        )
        force_authenticate(decide_request, user=self.leader)
        resp = PromotionFlagViewSet.as_view({'post': 'decide'})(decide_request, pk=flag_id)
        self.assertEqual(resp.status_code, 403)
        self.assertEqual(PromotionFlag.objects.get(pk=flag_id).status, 'nominated')

    def test_decide_rejects_invalid_status(self):
        create_request = self.factory.post('/api/plugins/tl_scorecard/promotion-flags/', {
            'employee': self.member.id, 'nominated_on': str(date.today()),
        })
        force_authenticate(create_request, user=self.leader)
        flag_id = PromotionFlagViewSet.as_view({'post': 'create'})(create_request).data['id']

        decide_request = self.factory.post(
            f'/api/plugins/tl_scorecard/promotion-flags/{flag_id}/decide/', {'status': 'maybe'},
        )
        force_authenticate(decide_request, user=self.staff)
        resp = PromotionFlagViewSet.as_view({'post': 'decide'})(decide_request, pk=flag_id)
        self.assertEqual(resp.status_code, 400)

    def test_decide_rejects_an_already_decided_flag(self):
        create_request = self.factory.post('/api/plugins/tl_scorecard/promotion-flags/', {
            'employee': self.member.id, 'nominated_on': str(date.today()),
        })
        force_authenticate(create_request, user=self.leader)
        flag_id = PromotionFlagViewSet.as_view({'post': 'create'})(create_request).data['id']

        first_request = self.factory.post(
            f'/api/plugins/tl_scorecard/promotion-flags/{flag_id}/decide/', {'status': 'declined'},
        )
        force_authenticate(first_request, user=self.staff)
        first_resp = PromotionFlagViewSet.as_view({'post': 'decide'})(first_request, pk=flag_id)
        self.assertEqual(first_resp.status_code, 200, first_resp.data)

        second_request = self.factory.post(
            f'/api/plugins/tl_scorecard/promotion-flags/{flag_id}/decide/', {'status': 'promoted'},
        )
        force_authenticate(second_request, user=self.staff)
        second_resp = PromotionFlagViewSet.as_view({'post': 'decide'})(second_request, pk=flag_id)
        self.assertEqual(second_resp.status_code, 400)
        self.assertEqual(PromotionFlag.objects.get(pk=flag_id).status, 'declined')

    def test_cannot_reassign_promotion_flag_to_non_team_member_via_update(self):
        outsider = _make_user('outsider_promo_update')
        create_request = self.factory.post('/api/plugins/tl_scorecard/promotion-flags/', {
            'employee': self.member.id, 'nominated_on': str(date.today()),
        })
        force_authenticate(create_request, user=self.leader)
        flag_id = PromotionFlagViewSet.as_view({'post': 'create'})(create_request).data['id']

        update_request = self.factory.patch(f'/api/plugins/tl_scorecard/promotion-flags/{flag_id}/', {
            'employee': outsider.id,
        })
        force_authenticate(update_request, user=self.leader)
        resp = PromotionFlagViewSet.as_view({'patch': 'partial_update'})(update_request, pk=flag_id)
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(PromotionFlag.objects.get(pk=flag_id).employee_id, self.member.id)


class EPRCycleAPITests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.leader = _make_user('leader_epr_api')
        _assign_tl_role(self.leader)
        self.member = _make_user('member_epr_api')
        self.member.profile.italian_tl = self.leader
        self.member.profile.save()

    def _create_cycle(self):
        request = self.factory.post('/api/plugins/tl_scorecard/epr-cycles/', {
            'user': self.member.id, 'year': 2026,
        })
        force_authenticate(request, user=self.leader)
        return EPRCycleViewSet.as_view({'post': 'create'})(request)

    def test_cannot_complete_goal_setting_with_fewer_than_5_goals(self):
        cycle_id = self._create_cycle().data['id']
        request = self.factory.post(
            f'/api/plugins/tl_scorecard/epr-cycles/{cycle_id}/complete_stage/',
            {'stage': 'goal_setting', 'summary': 'Goals agreed.'},
            format='json',
        )
        force_authenticate(request, user=self.leader)
        resp = EPRCycleViewSet.as_view({'post': 'complete_stage'})(request, pk=cycle_id)
        self.assertEqual(resp.status_code, 400)
        self.assertIn('goals', resp.data)

    def test_can_complete_goal_setting_with_5_goals(self):
        cycle_id = self._create_cycle().data['id']
        cycle = EPRCycle.objects.get(pk=cycle_id)
        EPRGoal.objects.bulk_create(
            EPRGoal(cycle=cycle, description=f'Goal {i}') for i in range(5)
        )

        request = self.factory.post(
            f'/api/plugins/tl_scorecard/epr-cycles/{cycle_id}/complete_stage/',
            {'stage': 'goal_setting', 'summary': 'Goals agreed.'},
            format='json',
        )
        force_authenticate(request, user=self.leader)
        resp = EPRCycleViewSet.as_view({'post': 'complete_stage'})(request, pk=cycle_id)
        self.assertEqual(resp.status_code, 200, resp.data)

    def test_duplicate_cycle_for_same_user_year_rejected_cleanly(self):
        self._create_cycle()
        resp = self._create_cycle()
        self.assertEqual(resp.status_code, 400)

    def test_cannot_reassign_cycle_to_non_team_member_via_update(self):
        outsider = _make_user('outsider_epr_update')
        cycle_id = self._create_cycle().data['id']
        request = self.factory.patch(f'/api/plugins/tl_scorecard/epr-cycles/{cycle_id}/', {
            'user': outsider.id,
        })
        force_authenticate(request, user=self.leader)
        resp = EPRCycleViewSet.as_view({'patch': 'partial_update'})(request, pk=cycle_id)
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(EPRCycle.objects.get(pk=cycle_id).user_id, self.member.id)

    def test_goal_endpoint_rejects_updates_even_with_valid_scope(self):
        outsider = _make_user('outsider_epr_goal_update')
        outsider_cycle = EPRCycle.objects.create(user=outsider, year=2026)
        cycle_id = self._create_cycle().data['id']
        cycle = EPRCycle.objects.get(pk=cycle_id)
        goal = EPRGoal.objects.create(cycle=cycle, description='Goal 0')

        update_request = self.factory.patch(f'/api/plugins/tl_scorecard/epr-goals/{goal.id}/', {
            'cycle': outsider_cycle.id,
        })
        force_authenticate(update_request, user=self.leader)
        resp = EPRGoalViewSet.as_view({'patch': 'partial_update'})(update_request, pk=goal.id)
        self.assertEqual(resp.status_code, 405)
        self.assertEqual(EPRGoal.objects.get(pk=goal.id).cycle_id, cycle_id)


class ScorecardTrendTests(TestCase):
    def test_trend_returns_requested_number_of_months_oldest_first(self):
        factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        leader = _make_user('leader_trend')
        _assign_tl_role(leader)

        request = factory.get('/api/plugins/tl_scorecard/trend/', {'months': '3', 'month': '2026-09-01'})
        force_authenticate(request, user=leader)
        resp = TLScorecardViewSet.as_view({'get': 'trend'})(request)

        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(len(resp.data), 3)
        self.assertEqual(
            [point['month'] for point in resp.data],
            ['2026-07-01', '2026-08-01', '2026-09-01'],
        )

    def test_trend_rejects_out_of_range_months(self):
        factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        leader = _make_user('leader_trend_range')
        _assign_tl_role(leader)

        request = factory.get('/api/plugins/tl_scorecard/trend/', {'months': '99'})
        force_authenticate(request, user=leader)
        resp = TLScorecardViewSet.as_view({'get': 'trend'})(request)
        self.assertEqual(resp.status_code, 400)


class EprProgressTests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.year = date.today().year
        self.leader = _make_user('leader_epr_progress')
        _assign_tl_role(self.leader)
        self.member = _make_user('member_epr_progress')
        self.member.profile.italian_tl = self.leader
        self.member.profile.save()
        EPRCycle.objects.create(user=self.member, year=self.year)

    def _get(self, user, params=None):
        request = self.factory.get('/api/plugins/tl_scorecard/epr-progress/', params or {})
        force_authenticate(request, user=user)
        return TLScorecardViewSet.as_view({'get': 'epr_progress'})(request)

    def test_tl_gets_progress_for_own_team(self):
        resp = self._get(self.leader, {'year': str(self.year)})

        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(resp.data['cycles_started'], 1)
        self.assertEqual(resp.data['stages']['goal_setting']['team_size'], 1)
        self.assertEqual(
            set(resp.data['stages']),
            {'goal_setting', 'mid_year', 'final_review'},
        )

    def test_staff_can_name_a_leader_with_leader_id(self):
        staff = _make_user('staff_epr_progress', is_staff=True)

        resp = self._get(staff, {'year': str(self.year), 'leader_id': str(self.leader.id)})

        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(resp.data['cycles_started'], 1)

    def test_hbpr_cannot_read_an_out_of_scope_leader(self):
        hbpr = _make_user('hbpr_epr_progress')
        assign_role(hbpr, 'hbpr')
        PluginPermission.objects.get(plugin_name='tl_scorecard', action='view') \
            .allowed_roles.add(Role.objects.get(code='hbpr'))

        resp = self._get(hbpr, {'year': str(self.year), 'leader_id': str(self.leader.id)})

        self.assertEqual(resp.status_code, 403)

    def test_rejects_a_year_outside_the_allowed_range(self):
        resp = self._get(self.leader, {'year': '1999'})

        self.assertEqual(resp.status_code, 400)

    def test_rejects_a_non_integer_year(self):
        resp = self._get(self.leader, {'year': 'abc'})

        self.assertEqual(resp.status_code, 400)


class ScorecardExportTests(TestCase):
    def test_export_returns_an_xlsx_workbook(self):
        factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        leader = _make_user('leader_export')
        _assign_tl_role(leader)
        member = _make_user('member_export')
        member.profile.italian_tl = leader
        member.profile.save()
        PIPRecord.objects.create(employee=member, tl=leader, start_date=date.today())
        Absence.objects.create(employee=member, flagged_by=leader, absence_date=date.today())
        PromotionFlag.objects.create(employee=member, nominated_by=leader, nominated_on=date.today())
        EPRCycle.objects.create(user=member, year=date.today().year)

        request = factory.get('/api/plugins/tl_scorecard/export/')
        force_authenticate(request, user=leader)
        resp = TLScorecardViewSet.as_view({'get': 'export'})(request)

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(
            resp['Content-Type'],
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        self.assertIn('attachment; filename="tl_scorecard_leader_export_', resp['Content-Disposition'])
        self.assertGreater(len(resp.content), 0)
        # A real .xlsx is a zip archive — starts with the PK local-file-header magic bytes.
        self.assertEqual(resp.content[:2], b'PK')


class ScorecardIncludesPhase3Metrics(TestCase):
    def test_scorecard_endpoint_serializes_phase3_sections(self):
        factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        leader = _make_user('leader_full_scorecard')
        _assign_tl_role(leader)
        request = factory.get('/api/plugins/tl_scorecard/scorecard/')
        force_authenticate(request, user=leader)
        resp = TLScorecardViewSet.as_view({'get': 'scorecard'})(request)
        self.assertEqual(resp.status_code, 200, resp.data)
        for key in ('absences', 'pip', 'promotion', 'escalation_count'):
            self.assertIn(key, resp.data)
