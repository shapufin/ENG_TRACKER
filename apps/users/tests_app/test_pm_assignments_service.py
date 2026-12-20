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

D1 = date(2026, 11, 1)
D2 = date(2026, 11, 15)


def _user(name, *roles, **kwargs):
    user = User.objects.create_user(name, password='x', **kwargs)
    for role in roles:
        assign_role(user, role)
    return user


def _audits():
    return AuditLog.objects.filter(extra_data__operation='pm_assignment_changed').count()


class PmAssignmentServiceTests(TestCase):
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
        from core.utils.timezone_local import business_today

        self.today = business_today()
        self.admin = _user('pmc_admin', is_staff=True)
        self.pm = _user('pmc_pm', 'project_manager')
        self.pm2 = _user('pmc_pm2', 'project_manager')
        self.lm = _user('pmc_lm', 'albanian_tl')

    def _assign(self, pm, on):
        return assign_pm(line_manager=self.lm, project_manager=pm, effective_from=on, actor=self.admin)

    def test_a_pairing_starting_today_can_be_cancelled_and_redone(self):
        wrong = self._assign(self.pm, self.today)
        before = _audits()
        cancel_pm_assignment(wrong, actor=self.admin)
        self.assertFalse(PmLineManagerAssignment.objects.filter(pk=wrong.pk).exists())
        self.assertEqual(_audits(), before + 1)
        self._assign(self.pm2, self.today)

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
        from core.utils.timezone_local import business_today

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

    def test_cancelling_a_replacement_starting_today_reopens_the_original(self):
        wrong = assign_pm(line_manager=self.lm, project_manager=self.pm_b,
                          effective_from=self.today, actor=self.admin)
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
