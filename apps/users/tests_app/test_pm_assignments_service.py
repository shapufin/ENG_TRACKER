"""PM pairing service (spec §3.4): every write validated, atomic and audited."""
from datetime import date, timedelta

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.test import TestCase

from apps.permissions.services.role_service import assign_role
from apps.reports.models import AuditLog
from apps.users.models import PmLineManagerAssignment
from apps.users.services.pm_assignments import (
    assign_pm,
    cancel_pm_assignment,
    end_pm_assignment,
    in_effect_q,
    pm_assignment_error,
)
from apps.users.tests_app.pm_clock import FrozenPmClockMixin

D1 = date(2026, 11, 1)
D2 = date(2026, 11, 15)


def _user(name, *roles, **kwargs):
    user = User.objects.create_user(name, password='x', **kwargs)
    for role in roles:
        assign_role(user, role)
    return user


def _audits():
    return AuditLog.objects.filter(extra_data__operation='pm_assignment_changed').count()


class PmAssignmentServiceTests(FrozenPmClockMixin, TestCase):
    def setUp(self):
        self.admin = _user('pms_admin', is_staff=True)
        self.pm = _user('pms_pm', 'project_manager')
        self.pm2 = _user('pms_pm2', 'project_manager')
        self.lm = _user('pms_lm', 'albanian_tl')
        self.lm2 = _user('pms_lm2', 'albanian_tl')

    def _assign(self, lm=None, pm=None, on=D1):
        return assign_pm(
            line_manager=lm or self.lm, project_manager=pm or self.pm,
            effective_from=on, actor=self.admin,
        )

    def test_assign_creates_an_open_row_and_audits_it(self):
        before = _audits()
        row = self._assign()
        self.assertIsNone(row.effective_to)
        self.assertEqual(row.assigned_by, self.admin)
        self.assertEqual(_audits(), before + 1)

    def test_one_pm_leads_many_line_managers(self):
        self._assign()
        self._assign(lm=self.lm2)
        self.assertEqual(
            PmLineManagerAssignment.objects.filter(project_manager=self.pm).count(), 2
        )

    def test_target_must_hold_the_project_manager_role(self):
        plain = _user('pms_plain')
        with self.assertRaisesMessage(ValidationError, 'Project Manager role'):
            self._assign(pm=plain)

    def test_line_manager_must_hold_the_line_manager_role(self):
        plain = _user('pms_plain2')
        with self.assertRaisesMessage(ValidationError, 'Line Manager role'):
            self._assign(lm=plain)

    def test_inactive_people_are_refused(self):
        self.pm.is_active = False
        self.pm.save(update_fields=['is_active'])
        with self.assertRaises(ValidationError):
            self._assign()

    def test_never_self(self):
        both = _user('pms_both', 'project_manager', 'albanian_tl')
        with self.assertRaisesMessage(ValidationError, 'own Project Manager'):
            self._assign(lm=both, pm=both)

    def test_no_cycle_between_two_people(self):
        a = _user('pms_a', 'project_manager', 'albanian_tl')
        b = _user('pms_b', 'project_manager', 'albanian_tl')
        self._assign(lm=b, pm=a)
        with self.assertRaisesMessage(ValidationError, 'each other'):
            self._assign(lm=a, pm=b)

    def test_reassign_ends_the_old_row_the_day_before(self):
        old = self._assign()
        new = self._assign(pm=self.pm2, on=D2)
        old.refresh_from_db()
        self.assertEqual(old.effective_to, date(2026, 11, 14))
        self.assertEqual(old.ended_by, self.admin)
        self.assertIsNone(new.effective_to)

    def test_reassign_must_start_after_the_current_pairing(self):
        self._assign(on=D2)
        with self.assertRaisesMessage(ValidationError, 'must start after'):
            self._assign(pm=self.pm2, on=D2)
        self.assertEqual(PmLineManagerAssignment.objects.count(), 1)

    def test_a_new_pairing_cannot_overlap_an_ended_one(self):
        row = self._assign()
        end_pm_assignment(row, effective_to=D2, actor=self.admin)
        with self.assertRaisesMessage(ValidationError, 'overlaps'):
            self._assign(pm=self.pm2, on=date(2026, 11, 10))

    def test_reassigning_to_the_same_pm_is_refused(self):
        self._assign()
        with self.assertRaisesMessage(ValidationError, 'already'):
            self._assign(on=D2)

    def test_end_sets_the_last_day_and_audits(self):
        row = self._assign()
        before = _audits()
        end_pm_assignment(row, effective_to=D2, actor=self.admin)
        row.refresh_from_db()
        self.assertEqual(row.effective_to, D2)
        self.assertEqual(row.ended_by, self.admin)
        self.assertEqual(_audits(), before + 1)

    def test_end_before_start_or_twice_is_refused(self):
        row = self._assign(on=D2)
        with self.assertRaises(ValidationError):
            end_pm_assignment(row, effective_to=D1, actor=self.admin)
        end_pm_assignment(row, effective_to=D2, actor=self.admin)
        with self.assertRaisesMessage(ValidationError, 'already ended'):
            end_pm_assignment(row, effective_to=D2, actor=self.admin)

    def test_in_effect_q_covers_start_and_last_day(self):
        row = self._assign()
        end_pm_assignment(row, effective_to=D2, actor=self.admin)
        rows = PmLineManagerAssignment.objects
        self.assertTrue(rows.filter(in_effect_q(D1)).exists())
        self.assertTrue(rows.filter(in_effect_q(D2)).exists())
        self.assertFalse(rows.filter(in_effect_q(date(2026, 10, 31))).exists())
        self.assertFalse(rows.filter(in_effect_q(date(2026, 11, 16))).exists())

    def test_error_helper_returns_text_without_writing(self):
        self.assertIsNone(pm_assignment_error(self.pm.id, self.lm.id))
        self.assertIn('Project Manager role', pm_assignment_error(self.lm.id, self.lm2.id))
        self.assertEqual(PmLineManagerAssignment.objects.count(), 0)


class PmAssignmentCancelTests(TestCase):
    """Final review #1: a mistaken pairing that has not run yet can be removed."""

    def setUp(self):
        from core.utils.clock_testing import pin_clock
        from core.utils.timezone_local import business_today

        self.addCleanup(pin_clock(date(2026, 11, 25)))
        self.today = business_today()
        self.admin = _user('pmc_admin', is_staff=True)
        self.pm = _user('pmc_pm', 'project_manager')
        self.pm2 = _user('pmc_pm2', 'project_manager')
        self.lm = _user('pmc_lm', 'albanian_tl')

    def _assign(self, pm, on):
        return assign_pm(line_manager=self.lm, project_manager=pm, effective_from=on, actor=self.admin)

    def test_a_pairing_starting_today_cannot_be_cancelled(self):
        # Owner ruling M1 (2026-11-24): from its first day a PM may decide leave
        # under the pairing, so only a future start can be removed; today's is ended.
        started = self._assign(self.pm, self.today)
        with self.assertRaisesMessage(ValidationError, 'already started'):
            cancel_pm_assignment(started, actor=self.admin)
        self.assertTrue(PmLineManagerAssignment.objects.filter(pk=started.pk).exists())

    def test_a_pairing_starting_tomorrow_can_be_cancelled_and_redone(self):
        wrong = self._assign(self.pm, self.today + timedelta(days=1))
        before = _audits()
        cancel_pm_assignment(wrong, actor=self.admin)
        self.assertFalse(PmLineManagerAssignment.objects.filter(pk=wrong.pk).exists())
        self.assertEqual(_audits(), before + 1)
        self._assign(self.pm2, self.today + timedelta(days=1))

    def test_a_future_typo_can_be_cancelled(self):
        typo = self._assign(self.pm, self.today + timedelta(days=365))
        cancel_pm_assignment(typo, actor=self.admin)
        self._assign(self.pm2, self.today)

    def test_a_pairing_that_already_ran_cannot_be_cancelled(self):
        ran = self._assign(self.pm, self.today - timedelta(days=1))
        with self.assertRaisesMessage(ValidationError, 'already started'):
            cancel_pm_assignment(ran, actor=self.admin)
        self.assertTrue(PmLineManagerAssignment.objects.filter(pk=ran.pk).exists())


class PmAssignmentCancelRestoresTests(TestCase):
    """Whole-change review I1: cancelling a replacement reopens the pairing it ended."""

    def setUp(self):
        from core.utils.clock_testing import pin_clock
        from core.utils.timezone_local import business_today

        self.addCleanup(pin_clock(date(2026, 11, 25)))
        self.today = business_today()
        self.admin = _user('pmr_admin', is_staff=True)
        self.pm_a = _user('pmr_a', 'project_manager')
        self.pm_b = _user('pmr_b', 'project_manager')
        self.lm = _user('pmr_lm', 'albanian_tl')
        self.original = assign_pm(
            line_manager=self.lm, project_manager=self.pm_a,
            effective_from=self.today - timedelta(days=20), actor=self.admin,
        )

    def test_cancelling_a_future_replacement_reopens_the_original(self):
        typo = assign_pm(line_manager=self.lm, project_manager=self.pm_b,
                         effective_from=self.today + timedelta(days=365), actor=self.admin)
        self.original.refresh_from_db()
        self.assertIsNotNone(self.original.effective_to)
        before = _audits()
        cancel_pm_assignment(typo, actor=self.admin)
        self.original.refresh_from_db()
        self.assertIsNone(self.original.effective_to)
        self.assertIsNone(self.original.ended_by)
        self.assertEqual(_audits(), before + 2)  # the cancel and the reopen

    def test_cancelling_a_replacement_starting_tomorrow_reopens_the_original(self):
        wrong = assign_pm(line_manager=self.lm, project_manager=self.pm_b,
                          effective_from=self.today + timedelta(days=1), actor=self.admin)
        cancel_pm_assignment(wrong, actor=self.admin)
        self.original.refresh_from_db()
        self.assertIsNone(self.original.effective_to)

    def test_an_original_ended_on_purpose_earlier_is_not_reopened(self):
        end_pm_assignment(self.original, effective_to=self.today - timedelta(days=5), actor=self.admin)
        later = assign_pm(line_manager=self.lm, project_manager=self.pm_b,
                          effective_from=self.today + timedelta(days=3), actor=self.admin)
        cancel_pm_assignment(later, actor=self.admin)
        self.original.refresh_from_db()
        self.assertEqual(self.original.effective_to, self.today - timedelta(days=5))

    def test_an_independently_ended_adjacent_pairing_is_not_reopened(self):
        end_pm_assignment(self.original, effective_to=self.today, actor=self.admin)
        later = assign_pm(line_manager=self.lm, project_manager=self.pm_b,
                          effective_from=self.today + timedelta(days=1), actor=self.admin)
        cancel_pm_assignment(later, actor=self.admin)
        self.original.refresh_from_db()
        self.assertEqual(self.original.effective_to, self.today)

    def test_cannot_cancel_pairing_with_a_scheduled_successor(self):
        middle = assign_pm(line_manager=self.lm, project_manager=self.pm_b,
                           effective_from=self.today + timedelta(days=2), actor=self.admin)
        assign_pm(line_manager=self.lm, project_manager=self.pm_a,
                  effective_from=self.today + timedelta(days=3), actor=self.admin)
        with self.assertRaises(ValidationError):
            cancel_pm_assignment(middle, actor=self.admin)

    def test_ambiguous_legacy_replacement_requires_manual_review(self):
        later = assign_pm(line_manager=self.lm, project_manager=self.pm_b,
                          effective_from=self.today + timedelta(days=1), actor=self.admin)
        PmLineManagerAssignment.objects.filter(pk=later.pk).update(
            replaces=None, replacement_history_known=False,
        )
        later.refresh_from_db()
        with self.assertRaises(ValidationError):
            cancel_pm_assignment(later, actor=self.admin)
        self.original.refresh_from_db()
        self.assertEqual(self.original.effective_to, self.today)

    def test_cancelling_replacement_with_deactivated_predecessor_deletes_without_reopening(self):
        wrong = assign_pm(
            line_manager=self.lm, project_manager=self.pm_b,
            effective_from=self.today + timedelta(days=2), actor=self.admin,
        )
        self.pm_a.is_active = False
        self.pm_a.save(update_fields=['is_active'])
        cancel_pm_assignment(wrong, actor=self.admin)
        self.assertFalse(PmLineManagerAssignment.objects.filter(pk=wrong.pk).exists())
        self.original.refresh_from_db()
        self.assertEqual(self.original.effective_to, self.today + timedelta(days=1))
        entry = AuditLog.objects.filter(
            action='DELETE',
            model_name='pm_line_manager_assignment',
            extra_data__operation='pm_assignment_changed',
        ).order_by('-id').first()
        self.assertIsNotNone(entry)
        self.assertEqual(entry.new_values.get('reopened'), False)
        self.assertTrue(entry.new_values.get('reason'))

    def test_cancelling_replacement_with_unlinked_later_pairing_deletes_without_reopening(self):
        wrong = assign_pm(
            line_manager=self.lm, project_manager=self.pm_b,
            effective_from=self.today + timedelta(days=2), actor=self.admin,
        )
        # End wrong and create an unlinked later pairing starting after original.effective_to.
        wrong.effective_to = self.today + timedelta(days=3)
        wrong.save(update_fields=['effective_to', 'updated_at'])
        later = PmLineManagerAssignment.objects.create(
            line_manager=self.lm, project_manager=self.pm_a,
            effective_from=self.today + timedelta(days=4),
        )
        cancel_pm_assignment(wrong, actor=self.admin)
        self.assertFalse(PmLineManagerAssignment.objects.filter(pk=wrong.pk).exists())
        self.assertTrue(PmLineManagerAssignment.objects.filter(pk=later.pk).exists())
        self.original.refresh_from_db()
        self.assertEqual(self.original.effective_to, self.today + timedelta(days=1))
        entry = AuditLog.objects.filter(
            action='DELETE',
            model_name='pm_line_manager_assignment',
            extra_data__operation='pm_assignment_changed',
        ).order_by('-id').first()
        self.assertIsNotNone(entry)
        self.assertEqual(entry.new_values.get('reopened'), False)
        self.assertTrue(entry.new_values.get('reason'))


class PmAssignmentDateBoundTests(FrozenPmClockMixin, TestCase):
    """Owner ruling M2 (2026-11-24): pairing dates never reach a closed month or year.

    The clock is 20 November 2026, so October is closed (its cutoff was 5 November)
    and November is open.
    """

    def setUp(self):
        self.admin = _user('pmd_admin', is_staff=True)
        self.pm = _user('pmd_pm', 'project_manager')
        self.pm2 = _user('pmd_pm2', 'project_manager')
        self.lm = _user('pmd_lm', 'albanian_tl')

    def _assign(self, pm, on):
        return assign_pm(line_manager=self.lm, project_manager=pm, effective_from=on, actor=self.admin)

    def test_a_start_inside_the_open_month_is_allowed(self):
        self._assign(self.pm, date(2026, 11, 2))

    def test_a_start_in_a_closed_month_is_refused(self):
        with self.assertRaisesMessage(ValidationError, 'October 2026 is closed'):
            self._assign(self.pm, date(2026, 10, 31))
        self.assertFalse(PmLineManagerAssignment.objects.exists())

    def test_an_end_in_a_closed_month_is_refused(self):
        row = PmLineManagerAssignment.objects.create(
            project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 9, 1),
        )
        with self.assertRaisesMessage(ValidationError, 'October 2026 is closed'):
            end_pm_assignment(row, effective_to=date(2026, 10, 15), actor=self.admin)
        end_pm_assignment(row, effective_to=date(2026, 11, 3), actor=self.admin)

    def test_a_replacement_cannot_end_the_old_pairing_inside_a_closed_month(self):
        PmLineManagerAssignment.objects.create(
            project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 9, 1),
        )
        # Starting on 1 November ends the old pairing on 31 October: refused.
        with self.assertRaisesMessage(ValidationError, 'October 2026 is closed'):
            self._assign(self.pm2, date(2026, 11, 1))
        self._assign(self.pm2, date(2026, 11, 2))

    def test_a_closed_year_refuses_every_date_in_it(self):
        from apps.users.models import ClosedYear
        from apps.users.services.approval_periods import clear_closed_year_cache

        ClosedYear.objects.create(year=2026, closed_at=self.frozen_now)
        clear_closed_year_cache()
        self.addCleanup(clear_closed_year_cache)
        with self.assertRaisesMessage(ValidationError, '2026 is closed'):
            self._assign(self.pm, date(2026, 11, 25))
