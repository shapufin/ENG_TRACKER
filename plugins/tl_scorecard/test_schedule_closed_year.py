"""A recurring schedule never asks for, or records, anything in a closed year.

Today is Tuesday 12 January 2027 and 2026 is closed. All plans are weekly on Mondays.
"""
from datetime import date, datetime, timezone as dt_timezone

from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase

from apps.permissions.services.role_service import assign_role
from apps.users.models import ClosedYear
from apps.users.services.approval_periods import clear_closed_year_cache
from core.utils.clock_testing import pin_clock

from . import meeting_plans, one_on_one
from .models import Meeting, MeetingPlan, MeetingPlanSkip, OneOnOnePlan, OneOnOneSkip
from .testing import make_user

TODAY = date(2027, 1, 12)
MONDAY = {'cadence': 'weekly', 'cadence_day_of_week': 0, 'effective_from': date(2026, 11, 2)}


class ClosedYearScheduleTests(TestCase):
    def setUp(self):
        cache.clear()
        clear_closed_year_cache()
        self.addCleanup(clear_closed_year_cache)
        self.addCleanup(pin_clock(TODAY))
        call_command('seed_plugin_permissions', verbosity=0)
        self.lm = make_user('cy_lm')
        assign_role(self.lm, 'albanian_tl')
        self.report = make_user('cy_report')
        assign_role(self.report, 'employee')
        self.report.profile.albanian_tl = self.lm
        self.report.profile.save()
        ClosedYear.objects.create(year=2026, closed_at=datetime(2027, 1, 5, tzinfo=dt_timezone.utc))

    def test_a_squad_plan_moves_past_the_closed_year_without_recording_skips(self):
        plan = MeetingPlan.objects.create(leader=self.lm, meeting_type='team_meeting', **MONDAY)
        Meeting.objects.create(
            meeting_type='team_meeting', organizer=self.lm, occurred_on=date(2026, 12, 7),
            shared_at=datetime(2026, 12, 7, tzinfo=dt_timezone.utc))

        slot = meeting_plans.next_slots([plan])[plan.id]
        self.assertEqual((slot.due_on, slot.status), (date(2027, 1, 4), 'overdue'))
        self.assertFalse(MeetingPlanSkip.objects.exists())

        skips = meeting_plans.skip_all_due(plan, reason='Away', expected=date(2027, 1, 4))
        self.assertEqual([s.slot_date for s in skips], [date(2027, 1, 4), date(2027, 1, 11)])

    def test_a_1_on_1_plan_moves_past_the_closed_year_too(self):
        plan = OneOnOnePlan.objects.create(leader=self.lm, employee=self.report, **MONDAY)

        self.assertEqual(one_on_one.next_slot(plan).due_on, date(2027, 1, 4))
        one_on_one.skip_slot(self.lm, self.report, reason='Away')

        self.assertEqual([s.slot_date for s in OneOnOneSkip.objects.all()], [date(2027, 1, 4)])

    def test_a_manager_plan_moves_past_the_closed_year(self):
        manager = make_user('cy_manager')
        assign_role(manager, 'italian_tl')
        plan = MeetingPlan.objects.create(leader=self.lm, meeting_type='tl_sync', counterparty=manager, **MONDAY)

        self.assertEqual(meeting_plans.next_slots([plan])[plan.id].due_on, date(2027, 1, 4))
