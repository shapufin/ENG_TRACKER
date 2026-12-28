"""Cadence reminders (due today, overdue), the cancelled-slot wording and the
EPR evidence backfill command."""
from datetime import date, timedelta
from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from apps.permissions.models import Role
from apps.permissions.services.role_service import assign_role
from apps.users.models.hbpr import HbprAlbanianTlAssignment
from apps.users.services.hbpr_scope import get_hbpr_scope
from core.utils.clock_testing import pin_clock
from plugins.notifications.models import Notification

from . import services_hbpr, signals, squad_cadence
from .models import EPRCycle, EPRStageRecord, HbprGovernanceEvidence, MeetingPlan
from .reminders import process_cadence_reminders
from .testing import make_user as _make_user, squad_plans


class _Base(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        signals.connect()

    def setUp(self):
        for code in ('hbpr', 'albanian_tl'):
            Role.objects.get_or_create(code=code, defaults={'name': code})
        self.hbpr = _make_user('hbpr_rem')
        assign_role(self.hbpr, 'hbpr')
        self.tl = _make_user('tl_rem')
        assign_role(self.tl, 'albanian_tl')
        self.assignment = HbprAlbanianTlAssignment.objects.create(
            hbpr=self.hbpr, albanian_tl=self.tl, cadence='weekly',
            effective_from=date(2020, 1, 1))
        report = _make_user('emp_rem')
        report.profile.albanian_tl = self.tl
        report.profile.save()
        squad_plans()
        self.today = date(2026, 6, 10)

    def _slot(self, days_ago, **extra):
        with self.captureOnCommitCallbacks(execute=True):
            return HbprGovernanceEvidence.objects.create(
                assignment=self.assignment, kind='cadence_meeting',
                occurred_on=self.today - timedelta(days=days_ago),
                recorded_by=self.tl, **extra)

    def _titles(self, user):
        return list(Notification.objects.filter(user=user).values_list('title', flat=True))

    def _reminders(self, user):
        return [t for t in self._titles(user) if 'due' in t.lower() or 'overdue' in t.lower()]


class CancelledWordingTests(_Base):
    def test_cancelled_slot_is_announced_as_cancelled(self):
        self._slot(0, status='cancelled', cancel_reason='HBPR on leave')
        self.assertEqual(self._titles(self.hbpr), ['A Squad Meeting was cancelled'])
        # Generic copy: the reason never rides in a push or lock-screen preview.
        message = Notification.objects.get(user=self.hbpr).message
        self.assertNotIn('HBPR on leave', message)


class NeverHeldTests(_Base):
    """A partnership whose first meeting never happened (owner ruling 2026-12-26)."""

    def setUp(self):
        super().setUp()
        self.addCleanup(pin_clock(self.today))

    def _starts(self, days_ago):
        self.assignment.effective_from = self.today - timedelta(days=days_ago)
        self.assignment.save(update_fields=['effective_from'])
        MeetingPlan.objects.update(effective_from=self.assignment.effective_from)

    def _status(self):
        return squad_cadence.states([self.tl.id], today=self.today)[self.tl.id].status

    def test_screen_and_reminders_agree_before_on_and_after_the_first_slot(self):
        cases = ((6, 'not_started', 0, []), (7, 'due', 1, ['Squad Meeting due today']),
                 (8, 'overdue', 1, ['Squad Meeting overdue']))
        for days_ago, status, reminders, titles in cases:
            with self.subTest(days_ago=days_ago):
                Notification.objects.all().delete()
                self._starts(days_ago)
                self.assertEqual(self._status(), status)
                leader = services_hbpr.partnership(self.tl, viewer=self.tl)['assignment']
                self.assertEqual(leader['cadence_status'], status)
                attention = services_hbpr.overview(get_hbpr_scope(self.hbpr))['needs_attention']
                self.assertEqual(attention['cadence_overdue'], int(status == 'overdue'))
                self.assertEqual(attention['cadence_due'], int(status == 'due'))
                self.assertEqual(process_cadence_reminders(self.today), reminders)
                self.assertEqual(self._reminders(self.tl), titles)

    def test_a_partnership_that_starts_later_is_not_started(self):
        self._starts(-10)
        self.assertEqual(self._status(), 'not_started')

    def test_a_cancelled_first_slot_moves_the_schedule_on(self):
        self._starts(8)
        self._slot(1, status='cancelled', cancel_reason='HBPR on leave')
        leader = services_hbpr.partnership(self.tl, viewer=self.tl)['assignment']
        self.assertEqual(leader['cadence_status'], 'on_track')
        self.assertEqual(process_cadence_reminders(self.today), 0)


class ReminderTests(_Base):
    def test_due_today_reminds_the_line_manager_once(self):
        self._slot(7)  # weekly: due exactly today
        self.assertEqual(process_cadence_reminders(self.today), 1)
        self.assertEqual(self._reminders(self.tl), ['Squad Meeting due today'])
        self.assertEqual(self._reminders(self.hbpr), [])
        self.assertEqual(process_cadence_reminders(self.today), 1)  # idempotent re-run
        self.assertEqual(len(self._reminders(self.tl)), 1)

    def test_overdue_tells_both_once_per_due_date(self):
        self._slot(20)  # due 13 days ago
        process_cadence_reminders(self.today)
        self.assertEqual(self._reminders(self.tl), ['Squad Meeting overdue'])
        self.assertEqual(self._reminders(self.hbpr), ['Squad Meeting overdue'])
        process_cadence_reminders(self.today + timedelta(days=1))
        self.assertEqual(len(self._reminders(self.tl)), 1)

    def test_on_track_is_silent_and_an_ended_hbpr_is_not_told(self):
        self._slot(2)  # due in 5 days
        process_cadence_reminders(self.today)
        self.assertEqual(self._reminders(self.tl), [])
        HbprGovernanceEvidence.objects.all().delete()
        self._slot(20)
        self.assignment.effective_to = self.today - timedelta(days=1)
        self.assignment.save()
        process_cadence_reminders(self.today)
        # The squad meeting is still the leader's; the former HBPR is no longer told.
        self.assertEqual(self._reminders(self.tl), ['Squad Meeting overdue'])
        self.assertEqual(self._reminders(self.hbpr), [])

    def test_a_holiday_slot_is_not_due_until_it_moves(self):
        from apps.dashboard.models.calendar import PublicHoliday
        self._slot(7)
        PublicHoliday.objects.create(name='H', date=self.today, country_code='AL', is_global=True)
        process_cadence_reminders(self.today)
        self.assertEqual(self._reminders(self.tl), [])


class BackfillTests(_Base):
    def _stage(self, stage, hbpr_present=True):
        member = _make_user(f'emp_bf_{stage}')
        member.profile.albanian_tl = self.tl
        member.profile.save()
        cycle = EPRCycle.objects.create(user=member, year=2026, **{f'{stage}_completed_at': timezone.now()})
        EPRStageRecord.objects.create(
            cycle=cycle, stage=stage, summary='x', recorded_by=self.tl, hbpr_present=hbpr_present)

    def test_backfill_creates_missing_rows_only_for_attended_stages(self):
        self._stage('mid_year')
        self._stage('final_review', hbpr_present=False)
        out = StringIO()
        call_command('backfill_hbpr_epr_evidence', stdout=out)
        kinds = set(HbprGovernanceEvidence.objects.values_list('kind', flat=True))
        self.assertEqual(kinds, {'epr_mid_year'})
        call_command('backfill_hbpr_epr_evidence', stdout=out)  # idempotent
        self.assertEqual(HbprGovernanceEvidence.objects.count(), 1)

    def test_dry_run_writes_nothing(self):
        self._stage('mid_year')
        call_command('backfill_hbpr_epr_evidence', '--dry-run', stdout=StringIO())
        self.assertEqual(HbprGovernanceEvidence.objects.count(), 0)
