"""The employee's read-only view of records about them: PIP, EPR, 1-on-1s only,
whitelisted fields, never another person's data, never TL-private text."""
from apps.permissions.services.role_service import assign_role
from datetime import date

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate


from .testing import make_user as _make_user
from .models import (
    Absence, EPRCycle, EPRGoal, EPRStageRecord, IdleFlag, Meeting, PIPRecord, PromotionFlag,
)
from .viewsets_my_records import MyRecordsViewSet


class MyRecordsTests(TestCase):
    def setUp(self):
        self.tl = _make_user('tl_mr', first_name='Tina', last_name='Lead')
        self.emp = _make_user('emp_mr')
        self.other = _make_user('other_mr')
        today = date.today()

        self.shared = Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.tl, counterparty=self.emp, occurred_on=today,
            notes='PRIVATE tl notes', shared_summary='Agreed to pair on reviews', shared_at=timezone.now())
        self.unshared = Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.tl, counterparty=self.emp, occurred_on=today,
            notes='PRIVATE other notes')
        Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.tl, counterparty=self.other, occurred_on=today,
            notes='someone else', shared_summary='not mine', shared_at=timezone.now())
        Meeting.objects.create(
            meeting_type='tl_sync', organizer=self.tl, counterparty=self.emp, occurred_on=today)

        self.draft_pip = PIPRecord.objects.create(
            employee=self.emp, tl=self.tl, start_date=today, notes='PRIVATE pip evidence')
        self.active_pip = PIPRecord.objects.create(
            employee=self.emp, tl=self.tl, start_date=today, status='active',
            approved_at=timezone.now(), notes='PRIVATE evidence 2', shared_notes='Focus on code review')
        PIPRecord.objects.create(employee=self.other, tl=self.tl, start_date=today, status='active',
                                 approved_at=timezone.now())

        cycle = EPRCycle.objects.create(user=self.emp, year=today.year)
        EPRGoal.objects.create(cycle=cycle, description='Ship the importer')
        EPRCycle.objects.create(user=self.other, year=today.year)

        PromotionFlag.objects.create(employee=self.emp, nominated_by=self.tl, nominated_on=today,
                                     notes='PRIVATE promo')
        IdleFlag.objects.create(employee=self.emp, flagged_by=self.tl, flagged_on=today)
        Absence.objects.create(employee=self.emp, flagged_by=self.tl, absence_date=today)

    def _get(self, user):
        request = APIRequestFactory().get('/x/')
        force_authenticate(request, user=user)
        return MyRecordsViewSet.as_view({'get': 'list'})(request)

    def test_requires_login(self):
        request = APIRequestFactory().get('/x/')
        self.assertIn(MyRecordsViewSet.as_view({'get': 'list'})(request).status_code, (401, 403))

    def test_hbpr_only_user_is_denied(self):
        """My Records is denied for HBPR-only identities (approved decision 13).

        It is a self-service surface with no plugin grant, so the denial comes
        from `HbprBlockedMixin`, not from a permission manifest.
        """
        from apps.permissions.models import Role
        from apps.permissions.services.role_service import assign_role

        Role.objects.get_or_create(code='hbpr', defaults={'name': 'hbpr'})
        hbpr = _make_user('hbpr_mr')
        assign_role(hbpr, 'hbpr')
        self.assertEqual(self._get(hbpr).status_code, 403)

    def test_multi_role_user_keeps_my_records(self):
        # HBPR+HR keeps the non-HBPR role's access; the block is HBPR-only.
        from apps.permissions.models import Role
        from apps.permissions.services.role_service import assign_role

        Role.objects.get_or_create(code='italian_tl', defaults={'name': 'italian_tl'})
        multi = _make_user('hbpr_tl_mr')
        assign_role(multi, 'hbpr')
        assign_role(multi, 'italian_tl')
        self.assertEqual(self._get(multi).status_code, 200)

    def test_shows_only_shared_one_on_ones_about_me(self):
        data = self._get(self.emp).data
        self.assertEqual(len(data['one_on_ones']), 1)
        row = data['one_on_ones'][0]
        self.assertEqual(row['summary'], '')  # old free text cannot be cut to tasks
        self.assertEqual(set(row), {'id', 'occurred_on', 'with_name', 'summary', 'minutes'})
        self.assertEqual(row['with_name'], 'Tina Lead')

    def test_unshared_and_other_peoples_meetings_never_appear(self):
        text = str(self._get(self.emp).data)
        for leaked in ('PRIVATE', 'not mine', 'someone else'):
            self.assertNotIn(leaked, text)

    def test_pip_visible_only_after_approval_with_shared_notes_only(self):
        pips = self._get(self.emp).data['pips']
        self.assertEqual(len(pips), 1)
        self.assertEqual(set(pips[0]), {'id', 'status', 'start_date', 'closed_on', 'shared_notes'})
        self.assertEqual(pips[0]['status'], 'active')
        self.assertEqual(pips[0]['shared_notes'], 'Focus on code review')

    def test_returned_draft_is_never_shown(self):
        PIPRecord.objects.filter(pk=self.draft_pip.pk).update(status='cancelled')
        self.assertEqual(len(self._get(self.emp).data['pips']), 1)

    def test_epr_is_mine_with_goals(self):
        cycles = self._get(self.emp).data['epr_cycles']
        self.assertEqual(len(cycles), 1)
        self.assertEqual([g['description'] for g in cycles[0]['goals']], ['Ship the importer'])
        self.assertEqual(
            set(cycles[0]),
            {'id', 'year', 'goal_setting_completed_at', 'mid_year_completed_at',
             'final_review_completed_at', 'goals', 'stage_summaries'},
        )

    def test_only_shared_stage_summaries_reach_the_employee(self):
        mine = EPRCycle.objects.get(user=self.emp)
        theirs = EPRCycle.objects.get(user=self.other)
        for cycle, stage, text, shared in (
            (mine, 'mid_year', 'SHARED mid-year words', True),
            (mine, 'final_review', 'PRIVATE final words', False),
            (theirs, 'mid_year', 'SHARED but not mine', True),
        ):
            EPRStageRecord.objects.create(
                cycle=cycle, stage=stage, summary=text, shared_with_employee=shared,
                recorded_by=self.tl, hbpr_present=True, reference_url='https://workday.example/x')
        data = self._get(self.emp).data['epr_cycles'][0]
        self.assertEqual(data['stage_summaries'], [{'stage': 'mid_year', 'summary': 'SHARED mid-year words'}])
        text = str(self._get(self.emp).data)
        for leaked in ('PRIVATE final', 'not mine', 'workday.example', 'hbpr_present'):
            self.assertNotIn(leaked, text)

    def test_nothing_else_is_ever_exposed(self):
        self.assertEqual(set(self._get(self.emp).data), {
            'one_on_ones', 'next_one_on_one', 'team_meetings', 'manager_syncs', 'pips', 'epr_cycles'})

    def test_a_user_with_no_records_gets_empty_lists(self):
        stranger = _make_user('stranger_mr')
        self.assertEqual(
            self._get(stranger).data,
            {'one_on_ones': [], 'next_one_on_one': None, 'team_meetings': [], 'manager_syncs': [],
             'pips': [], 'epr_cycles': []})


class MyRecordsPureHrTests(TestCase):
    def test_pure_hr_is_denied(self):
        hr = _make_user('hr_mr')
        assign_role(hr, 'hr')
        assign_role(hr, 'hr')
        hr.profile.save()
        request = APIRequestFactory().get('/x/')
        force_authenticate(request, user=hr)
        self.assertEqual(MyRecordsViewSet.as_view({'get': 'list'})(request).status_code, 403)


class MyNextOneOnOneTests(MyRecordsTests):
    """Ruling R3: the employee sees the date of their next 1-on-1, and nothing else about the plan."""

    def setUp(self):
        super().setUp()
        self.emp.profile.albanian_tl = self.tl
        self.emp.profile.save()

    def _plan(self, leader=None):
        from .models import OneOnOnePlan
        return OneOnOnePlan.objects.create(
            leader=leader or self.tl, employee=self.emp, cadence='weekly',
            cadence_day_of_week=2, effective_from=date(2030, 1, 1),
        )

    def test_none_without_a_plan(self):
        self.assertIsNone(self._get(self.emp).data['next_one_on_one'])

    def test_shows_date_leader_and_schedule_only(self):
        self._plan()
        row = self._get(self.emp).data['next_one_on_one']
        self.assertEqual(set(row), {'with_name', 'next_due_on', 'cadence_display'})
        self.assertEqual(row['with_name'], 'Tina Lead')
        self.assertEqual(row['cadence_display'], 'Weekly (Wednesday)')

    def test_a_plan_from_a_former_leader_is_not_shown(self):
        self._plan(leader=self.other)
        self.assertIsNone(self._get(self.emp).data['next_one_on_one'])

    def test_status_and_skip_reasons_never_reach_the_employee(self):
        from .models import OneOnOneSkip
        self._plan()
        OneOnOneSkip.objects.create(
            leader=self.tl, employee=self.emp, slot_date=date(2030, 1, 2), reason='PRIVATE skip reason')
        text = str(self._get(self.emp).data)
        self.assertNotIn('PRIVATE skip reason', text)
        self.assertNotIn('overdue', text)
