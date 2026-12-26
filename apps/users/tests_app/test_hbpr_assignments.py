"""Tests for the explicit HBPR ↔ Line Manager assignment model and admin API.

The assignment is the single source of truth for HBPR scope: an HBPR sees
exactly the Line Managers they are assigned to (and those TLs' team members),
never a global role population. One open assignment per Line Manager is enforced in
the write service; history is retained via effective dates.
"""

from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from apps.permissions.models import Role
from apps.permissions.services.role_service import (
    HbprAssignmentRevokeBlockedError,
    assign_role,
    revoke_role,
)
from apps.users.models import Team, TeamMembership
from apps.users.models.hbpr import HbprAlbanianTlAssignment
from apps.users.services.hbpr_assignments import (
    AssignmentError,
    active_assignment_for_tl,
    active_assignments_for_hbpr,
    create_assignment,
    end_assignment,
    purge_ended_assignments,
    reassign_assignment,
    today,
    update_assignment,
)

User = get_user_model()


def _user(name, **kwargs):
    return User.objects.create_user(username=name, password="testpass", **kwargs)


class HbprAssignmentTestBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        for code, name in [
            ("hbpr", "HBPR"),
            ("albanian_tl", "Line Manager"),
            ("italian_tl", "Manager"),
            ("employee", "Employee"),
        ]:
            Role.objects.get_or_create(code=code, defaults={"name": name})

        cls.admin = _user("admin", is_staff=True, is_superuser=True)
        cls.hbpr = _user("hbpr-user")
        assign_role(cls.hbpr, "hbpr")
        cls.hbpr2 = _user("hbpr-user-2")
        assign_role(cls.hbpr2, "hbpr")
        cls.al_tl = _user("al-tl")
        assign_role(cls.al_tl, "albanian_tl")
        cls.al_tl2 = _user("al-tl-2")
        assign_role(cls.al_tl2, "albanian_tl")
        cls.plain = _user("plain")

        cls.team = Team.objects.create(
            name="AL Team", code="ALT", team_leader=cls.al_tl
        )
        cls.member = _user("al-member")
        TeamMembership.objects.create(
            user_profile=cls.member.profile, team=cls.team, is_primary_team=True
        )


class AssignmentModelTests(HbprAssignmentTestBase):
    def test_clean_rejects_non_hbpr_user(self):
        assignment = HbprAlbanianTlAssignment(
            hbpr=self.plain, albanian_tl=self.al_tl, cadence="weekly",
            effective_from=date(2026, 10, 1),
        )
        with self.assertRaisesMessage(Exception, "hbpr"):
            assignment.clean()

    def test_clean_rejects_non_albanian_tl(self):
        assignment = HbprAlbanianTlAssignment(
            hbpr=self.hbpr, albanian_tl=self.hbpr2, cadence="weekly",
            effective_from=date(2026, 10, 1),
        )
        with self.assertRaisesMessage(Exception, "albanian"):
            assignment.clean()

    def test_clean_rejects_end_before_start(self):
        assignment = HbprAlbanianTlAssignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl, cadence="weekly",
            effective_from=date(2026, 10, 2), effective_to=date(2026, 10, 1),
        )
        with self.assertRaisesMessage(Exception, "effective_to"):
            assignment.clean()

    def test_clean_rejects_unknown_cadence(self):
        assignment = HbprAlbanianTlAssignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl, cadence="yearly",
            effective_from=date(2026, 10, 1),
        )
        with self.assertRaisesMessage(Exception, "cadence"):
            assignment.clean()

    def test_is_current_true_for_open_assignment(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        self.assertTrue(assignment.is_current)

    def test_is_current_false_after_end(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        ended = end_assignment(
            assignment=assignment, effective_to=date(2026, 10, 2),
            actor=self.admin,
        )
        self.assertFalse(ended.is_current)

    def test_next_due_on_nth_weekday_monthly(self):
        # Oct 2026: Thursdays are 1st (Oct 1), 2nd (Oct 8), 3rd (Oct 15), 4th (Oct 22), 5th/Last (Oct 29)
        # Nov 2026: Thursdays are 1st (Nov 5), 2nd (Nov 12), 3rd (Nov 19), 4th (Nov 26)
        assignment = HbprAlbanianTlAssignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="monthly", cadence_nth_week=2, cadence_day_of_week=3,
            effective_from=date(2026, 10, 1),
        )
        self.assertEqual(assignment.cadence_display, "Monthly (2nd Thursday)")
        # 1st meeting before any meeting occurred (in Oct 2026) -> Oct 8
        self.assertEqual(assignment.next_due_on(last_meeting_on=None), date(2026, 10, 8))
        # After meeting on Oct 8 -> Nov 2026 2nd Thursday is Nov 12
        self.assertEqual(assignment.next_due_on(last_meeting_on=date(2026, 10, 8)), date(2026, 11, 12))

        # Check 1st Thursday:
        assignment.cadence_nth_week = 1
        self.assertEqual(assignment.cadence_display, "Monthly (1st Thursday)")
        self.assertEqual(assignment.next_due_on(last_meeting_on=None), date(2026, 10, 1))
        self.assertEqual(assignment.next_due_on(last_meeting_on=date(2026, 10, 1)), date(2026, 11, 5))

        # Check 3rd Thursday:
        assignment.cadence_nth_week = 3
        self.assertEqual(assignment.cadence_display, "Monthly (3rd Thursday)")
        self.assertEqual(assignment.next_due_on(last_meeting_on=None), date(2026, 10, 15))
        self.assertEqual(assignment.next_due_on(last_meeting_on=date(2026, 10, 15)), date(2026, 11, 19))

        # Check Last Thursday:
        assignment.cadence_nth_week = -1
        self.assertEqual(assignment.cadence_display, "Monthly (Last Thursday)")
        self.assertEqual(assignment.next_due_on(last_meeting_on=None), date(2026, 10, 29))
        self.assertEqual(assignment.next_due_on(last_meeting_on=date(2026, 10, 29)), date(2026, 11, 26))

    def test_next_due_on_weekly_and_biweekly_with_weekday(self):
        # Effective from Monday Oct 5, 2026. Target is Thursday (weekday 3)
        assignment = HbprAlbanianTlAssignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", cadence_day_of_week=3,
            effective_from=date(2026, 10, 5),
        )
        self.assertEqual(assignment.cadence_display, "Weekly (Thursday)")
        # First meeting on or after Oct 5 is Thursday Oct 8
        self.assertEqual(assignment.next_due_on(last_meeting_on=None), date(2026, 10, 8))
        # After meeting on Oct 8, next is Oct 15
        self.assertEqual(assignment.next_due_on(last_meeting_on=date(2026, 10, 8)), date(2026, 10, 15))

        # Biweekly on Thursday
        assignment.cadence = "biweekly"
        self.assertEqual(assignment.cadence_display, "Biweekly (Thursday)")
        self.assertEqual(assignment.next_due_on(last_meeting_on=None), date(2026, 10, 8))
        self.assertEqual(assignment.next_due_on(last_meeting_on=date(2026, 10, 8)), date(2026, 10, 22))


class AssignmentServiceTests(HbprAssignmentTestBase):
    def test_create_assignment_persists_and_audits(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="biweekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        self.assertEqual(assignment.cadence, "biweekly")
        self.assertEqual(assignment.assigned_by, self.admin)
        self.assertIsNone(assignment.effective_to)

    def test_update_assignment_updates_cadence_and_schedule(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        updated = update_assignment(
            assignment=assignment,
            cadence="monthly",
            cadence_nth_week=3,
            cadence_day_of_week=3,
            effective_from=date(2026, 10, 5),
            actor=self.admin,
        )
        self.assertEqual(updated.cadence, "monthly")
        self.assertEqual(updated.cadence_nth_week, 3)
        self.assertEqual(updated.cadence_day_of_week, 3)
        self.assertEqual(updated.effective_from, date(2026, 10, 5))
        self.assertEqual(updated.cadence_display, "Monthly (3rd Thursday)")

    def test_update_assignment_rejects_overlap_with_past_assignment(self):
        # 1st assignment: Sep 1 to Sep 30
        past = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 9, 1),
            assigned_by=self.admin,
        )
        end_assignment(assignment=past, effective_to=date(2026, 9, 30), actor=self.admin)

        # 2nd assignment: Oct 1 onwards
        current = create_assignment(
            hbpr=self.hbpr2, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )

        # Attempting to move start date to Sep 25 (overlaps past) should be rejected
        with self.assertRaises(AssignmentError):
            update_assignment(
                assignment=current,
                effective_from=date(2026, 9, 25),
            )

    def test_update_assignment_rejects_start_date_after_existing_evidence(self):
        from plugins.tl_scorecard.models import HbprGovernanceEvidence
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        # Log evidence on Oct 8
        HbprGovernanceEvidence.objects.create(
            assignment=assignment,
            kind="cadence_meeting",
            occurred_on=date(2026, 10, 8),
            shared_summary="Discussed roadmap",
            recorded_by=self.al_tl,
        )
        # Moving start date to Oct 15 would orphan the Oct 8 meeting -> rejected
        with self.assertRaises(AssignmentError):
            update_assignment(
                assignment=assignment,
                effective_from=date(2026, 10, 15),
            )
        # Moving start date to Oct 5 (before Oct 8) -> allowed
        update_assignment(
            assignment=assignment,
            effective_from=date(2026, 10, 5),
        )
        assignment.refresh_from_db()
        self.assertEqual(assignment.effective_from, date(2026, 10, 5))

    def test_second_open_assignment_for_same_tl_is_rejected(self):
        create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        with self.assertRaises(AssignmentError):
            create_assignment(
                hbpr=self.hbpr2, albanian_tl=self.al_tl,
                cadence="weekly", effective_from=date(2026, 10, 5),
                assigned_by=self.admin,
            )

    def test_overlapping_dated_range_is_rejected(self):
        create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        end_assignment(
            assignment=HbprAlbanianTlAssignment.objects.get(
                albanian_tl=self.al_tl
            ),
            effective_to=date(2026, 10, 20), actor=self.admin,
        )
        with self.assertRaises(AssignmentError):
            create_assignment(
                hbpr=self.hbpr2, albanian_tl=self.al_tl,
                cadence="weekly", effective_from=date(2026, 10, 2),
                assigned_by=self.admin,
            )

    def test_reassignment_closes_prior_and_creates_new(self):
        start = today() + timedelta(days=5)
        first = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=today() - timedelta(days=10),
            assigned_by=self.admin,
        )
        replacement = reassign_assignment(
            albanian_tl=self.al_tl, new_hbpr=self.hbpr2,
            cadence="monthly", effective_from=start,
            actor=self.admin,
        )
        first.refresh_from_db()
        self.assertEqual(first.effective_to, start - timedelta(days=1))
        self.assertEqual(first.ended_by, self.admin)
        self.assertTrue(replacement.is_current)
        # The outgoing assignment stays in effect through its last day.
        self.assertTrue(first.is_current)

    def test_historical_rows_retained_after_end(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        end_assignment(
            assignment=assignment, effective_to=date(2026, 10, 2),
            actor=self.admin,
        )
        self.assertTrue(
            HbprAlbanianTlAssignment.objects.filter(
                pk=assignment.pk, effective_to=date(2026, 10, 2)
            ).exists()
        )

    def test_active_assignment_for_tl_returns_current_only(self):
        create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        current = active_assignment_for_tl(self.al_tl.id)
        self.assertIsNotNone(current)
        self.assertEqual(current.hbpr_id, self.hbpr.id)

    def test_active_assignment_for_tl_none_when_ended(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        end_assignment(
            assignment=assignment, effective_to=date(2026, 10, 2),
            actor=self.admin,
        )
        self.assertIsNone(active_assignment_for_tl(self.al_tl.id))

    def test_active_assignments_for_hbpr_excludes_ended(self):
        a1 = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl2,
            cadence="monthly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        end_assignment(assignment=a1, effective_to=date(2026, 10, 2),
                       actor=self.admin)
        current = active_assignments_for_hbpr(self.hbpr)
        self.assertEqual({a.albanian_tl_id for a in current}, {self.al_tl2.id})

    def test_next_due_on_weekly(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        self.assertEqual(
            assignment.next_due_on(last_meeting_on=date(2026, 10, 6)),
            date(2026, 10, 13),
        )

    def test_next_due_on_biweekly(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="biweekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        self.assertEqual(
            assignment.next_due_on(last_meeting_on=date(2026, 10, 6)),
            date(2026, 10, 20),
        )

    def test_next_due_on_monthly_clamps_to_month_end(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="monthly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        self.assertEqual(
            assignment.next_due_on(last_meeting_on=date(2026, 1, 31)),
            date(2026, 2, 28),
        )

    def test_next_due_on_monthly_leap_year(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="monthly", effective_from=date(2028, 1, 1),
            assigned_by=self.admin,
        )
        self.assertEqual(
            assignment.next_due_on(last_meeting_on=date(2028, 1, 31)),
            date(2028, 2, 29),
        )

    def test_next_due_on_monthly_dec_to_jan_rollover(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="monthly", effective_from=date(2026, 1, 1),
            assigned_by=self.admin,
        )
        self.assertEqual(
            assignment.next_due_on(last_meeting_on=date(2026, 12, 15)),
            date(2027, 1, 15),
        )

    def test_next_due_on_falls_back_to_effective_from(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        self.assertEqual(
            assignment.next_due_on(last_meeting_on=None), date(2026, 10, 8)
        )


class AssignmentPurgeTests(HbprAssignmentTestBase):
    """Ended rows purge after a 6-month retention window — but only rows no
    governance evidence references (the evidence FK is PROTECT). There is no
    scheduler, so the sweep runs on the staff-only admin list read and at
    container start via ``purge_hbpr_archive``."""

    def _ended_assignment(self, *, al_tl, hbpr=None, ended_days_ago):
        end = today() - timedelta(days=ended_days_ago)
        assignment = create_assignment(
            hbpr=hbpr or self.hbpr,
            albanian_tl=al_tl,
            cadence="weekly",
            effective_from=end - timedelta(days=30),
            assigned_by=self.admin,
        )
        return end_assignment(
            assignment=assignment, effective_to=end, actor=self.admin
        )

    def test_purge_deletes_evidence_free_rows_older_than_six_months(self):
        ended = self._ended_assignment(al_tl=self.al_tl, ended_days_ago=200)
        self.assertEqual(purge_ended_assignments(), 1)
        self.assertFalse(
            HbprAlbanianTlAssignment.objects.filter(pk=ended.pk).exists()
        )

    def test_purge_query_count_does_not_grow_with_rows(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        self._ended_assignment(al_tl=self.al_tl, ended_days_ago=600)
        with CaptureQueriesContext(connection) as ctx:
            self.assertEqual(purge_ended_assignments(), 1)
        few = len(ctx.captured_queries)
        for ago in range(560, 240, -40):
            self._ended_assignment(al_tl=self.al_tl, ended_days_ago=ago)
        with CaptureQueriesContext(connection) as ctx:
            self.assertEqual(purge_ended_assignments(), 8)
        self.assertEqual(few, len(ctx.captured_queries))

    def test_purge_keeps_recently_ended_rows(self):
        ended = self._ended_assignment(al_tl=self.al_tl, ended_days_ago=10)
        self.assertEqual(purge_ended_assignments(), 0)
        self.assertTrue(
            HbprAlbanianTlAssignment.objects.filter(pk=ended.pk).exists()
        )

    def test_purge_never_touches_open_assignments(self):
        assignment = create_assignment(
            hbpr=self.hbpr,
            albanian_tl=self.al_tl,
            cadence="weekly",
            effective_from=today() - timedelta(days=400),
            assigned_by=self.admin,
        )
        self.assertEqual(purge_ended_assignments(), 0)
        self.assertTrue(
            HbprAlbanianTlAssignment.objects.filter(pk=assignment.pk).exists()
        )

    def test_purge_respects_the_six_month_boundary(self):
        from dateutil.relativedelta import relativedelta

        cutoff = today() - relativedelta(months=6)
        # One ends exactly at the cutoff (kept); a different TL's row ends the
        # day before (purged).
        boundary = create_assignment(
            hbpr=self.hbpr,
            albanian_tl=self.al_tl,
            cadence="weekly",
            effective_from=cutoff - timedelta(days=10),
            assigned_by=self.admin,
        )
        end_assignment(assignment=boundary, effective_to=cutoff, actor=self.admin)
        older = create_assignment(
            hbpr=self.hbpr,
            albanian_tl=self.al_tl2,
            cadence="weekly",
            effective_from=cutoff - timedelta(days=40),
            assigned_by=self.admin,
        )
        end_assignment(
            assignment=older,
            effective_to=cutoff - timedelta(days=1),
            actor=self.admin,
        )
        self.assertEqual(purge_ended_assignments(), 1)
        self.assertTrue(
            HbprAlbanianTlAssignment.objects.filter(pk=boundary.pk).exists()
        )
        self.assertFalse(
            HbprAlbanianTlAssignment.objects.filter(pk=older.pk).exists()
        )


class RoleRevocationGuardTests(HbprAssignmentTestBase):
    def test_revoking_hbpr_role_blocked_while_assignment_active(self):
        create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        with self.assertRaises(HbprAssignmentRevokeBlockedError):
            revoke_role(self.hbpr, "hbpr")

    def test_revoking_albanian_tl_role_blocked_while_assignment_active(self):
        create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        with self.assertRaises(HbprAssignmentRevokeBlockedError):
            revoke_role(self.al_tl, "albanian_tl")

    def test_revocation_allowed_after_assignment_ended(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        end_assignment(
            assignment=assignment, effective_to=date(2026, 10, 2),
            actor=self.admin,
        )
        revoke_role(self.hbpr, "hbpr")
        revoke_role(self.al_tl, "albanian_tl")


class AssignmentApiTests(HbprAssignmentTestBase):
    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def _list_url(self):
        return reverse("hbpr-assignment-list")

    def _detail_url(self, pk):
        return reverse("hbpr-assignment-detail", args=[pk])

    def _payload(self, **overrides):
        data = {
            "hbpr": self.hbpr.id,
            "albanian_tl": self.al_tl.id,
            "cadence": "weekly",
            "effective_from": "2026-10-01",
        }
        data.update(overrides)
        return data

    def test_admin_can_create_assignment(self):
        response = self.client.post(self._list_url(), self._payload())
        self.assertEqual(response.status_code, 201)
        self.assertTrue(
            HbprAlbanianTlAssignment.objects.filter(
                hbpr=self.hbpr, albanian_tl=self.al_tl
            ).exists()
        )

    def test_non_admin_cannot_create(self):
        self.client.force_authenticate(user=self.plain)
        response = self.client.post(self._list_url(), self._payload())
        self.assertEqual(response.status_code, 403)

    def test_hbpr_cannot_create_own_assignment(self):
        self.client.force_authenticate(user=self.hbpr)
        response = self.client.post(self._list_url(), self._payload())
        self.assertEqual(response.status_code, 403)

    def test_create_with_non_hbpr_id_is_400(self):
        response = self.client.post(
            self._list_url(), self._payload(hbpr=self.plain.id)
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("hbpr", str(response.data))

    def test_create_with_non_tl_id_is_400(self):
        response = self.client.post(
            self._list_url(), self._payload(albanian_tl=self.plain.id)
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("albanian_tl", str(response.data))

    def test_create_with_unknown_id_is_400(self):
        response = self.client.post(
            self._list_url(), self._payload(hbpr=99999)
        )
        self.assertEqual(response.status_code, 400)

    def test_admin_can_list_and_filter_current(self):
        create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.get(self._list_url(), {"current": "true"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["results"]), 1)
        row = response.data["results"][0]
        self.assertEqual(row["cadence"], "weekly")
        self.assertTrue(row["is_current"])

    def test_current_filter_follows_the_end_date(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=today() - timedelta(days=30),
            assigned_by=self.admin,
        )
        end = today() + timedelta(days=10)
        self.client.post(
            self._detail_url(assignment.pk) + "end/", {"effective_to": end.isoformat()},
        )
        listed = lambda flag: len(  # noqa: E731
            self.client.get(self._list_url(), {"current": flag}).data["results"]
        )
        self.assertEqual((listed("true"), listed("false")), (1, 0))
        assignment.refresh_from_db()
        assignment.effective_to = today() - timedelta(days=1)
        assignment.save(update_fields=["effective_to"])
        self.assertEqual((listed("true"), listed("false")), (0, 1))

    def test_list_sweeps_stale_evidence_free_archive_rows(self):
        end = today() - timedelta(days=200)
        stale = create_assignment(
            hbpr=self.hbpr,
            albanian_tl=self.al_tl,
            cadence="weekly",
            effective_from=end - timedelta(days=30),
            assigned_by=self.admin,
        )
        end_assignment(assignment=stale, effective_to=end, actor=self.admin)
        response = self.client.get(self._list_url())
        self.assertEqual(response.status_code, 200)
        self.assertFalse(
            HbprAlbanianTlAssignment.objects.filter(pk=stale.pk).exists()
        )

    def test_end_action_closes_assignment(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.post(
            self._detail_url(assignment.pk) + "end/",
            {"effective_to": "2026-10-02"},
        )
        self.assertEqual(response.status_code, 200)
        assignment.refresh_from_db()
        self.assertEqual(assignment.effective_to, date(2026, 10, 2))
        self.assertEqual(assignment.ended_by, self.admin)

    def test_end_requires_date(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.post(self._detail_url(assignment.pk) + "end/", {})
        self.assertEqual(response.status_code, 400)

    def test_reassign_closes_prior_and_creates_replacement(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.post(
            self._detail_url(assignment.pk) + "reassign/",
            {
                "new_hbpr": self.hbpr2.id,
                "cadence": "monthly",
                "effective_from": "2026-11-01",
            },
        )
        self.assertEqual(response.status_code, 200, response.data)
        assignment.refresh_from_db()
        self.assertEqual(assignment.effective_to, date(2026, 10, 31))
        current = HbprAlbanianTlAssignment.objects.get(
            albanian_tl=self.al_tl, effective_to__isnull=True
        )
        self.assertEqual(current.hbpr_id, self.hbpr2.id)
        self.assertEqual(current.cadence, "monthly")

    def test_reassign_requires_new_hbpr(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.post(
            self._detail_url(assignment.pk) + "reassign/",
            {"cadence": "monthly", "effective_from": "2026-11-01"},
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("new_hbpr", str(response.data))

    def test_reassign_rejects_unknown_new_hbpr(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.post(
            self._detail_url(assignment.pk) + "reassign/",
            {"new_hbpr": 999999, "cadence": "monthly", "effective_from": "2026-11-01"},
        )
        self.assertEqual(response.status_code, 400)

    def test_reassign_requires_cadence(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.post(
            self._detail_url(assignment.pk) + "reassign/",
            {"new_hbpr": self.hbpr2.id, "effective_from": "2026-11-01"},
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("cadence", str(response.data))

    def test_non_admin_cannot_reassign(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        self.client.force_authenticate(user=self.plain)
        response = self.client.post(
            self._detail_url(assignment.pk) + "reassign/",
            {"new_hbpr": self.hbpr2.id, "cadence": "monthly", "effective_from": "2026-11-01"},
        )
        self.assertEqual(response.status_code, 403)

    def test_patch_cannot_change_identity_fields(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.patch(
            self._detail_url(assignment.pk),
            {"hbpr": self.hbpr2.id},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        assignment.refresh_from_db()
        self.assertEqual(assignment.hbpr_id, self.hbpr.id)

    def test_patch_can_change_cadence(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.patch(
            self._detail_url(assignment.pk), {"cadence": "biweekly"}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.data)
        assignment.refresh_from_db()
        self.assertEqual(assignment.cadence, "biweekly")

    def test_admin_patch_null_cadence_clears_schedule(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="monthly", cadence_day_of_week=3, cadence_nth_week=2,
            effective_from=date(2026, 10, 1), assigned_by=self.admin,
        )
        response = self.client.patch(
            self._detail_url(assignment.pk), {"cadence": None}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.data)
        assignment.refresh_from_db()
        self.assertIsNone(assignment.cadence)
        self.assertIsNone(assignment.cadence_day_of_week)
        self.assertIsNone(assignment.cadence_nth_week)
        self.assertEqual(response.data["cadence_status"], "cadence_not_set")

    def test_patch_without_cadence_key_leaves_it_unchanged(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.patch(
            self._detail_url(assignment.pk),
            {"effective_from": "2026-10-05"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        assignment.refresh_from_db()
        self.assertEqual(assignment.cadence, "weekly")

    def test_non_admin_cannot_clear_cadence(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        self.client.force_authenticate(user=self.plain)
        response = self.client.patch(
            self._detail_url(assignment.pk), {"cadence": None}, format="json"
        )
        self.assertEqual(response.status_code, 403)
        assignment.refresh_from_db()
        self.assertEqual(assignment.cadence, "weekly")

    def test_patch_can_change_effective_from(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.patch(
            self._detail_url(assignment.pk),
            {"effective_from": "2026-10-05"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        assignment.refresh_from_db()
        self.assertEqual(assignment.effective_from, date(2026, 10, 5))

    def test_patch_can_set_recurrence_pattern(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="monthly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.patch(
            self._detail_url(assignment.pk),
            {
                "cadence": "monthly",
                "cadence_nth_week": 2,
                "cadence_day_of_week": 3,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        assignment.refresh_from_db()
        self.assertEqual(assignment.cadence_nth_week, 2)
        self.assertEqual(assignment.cadence_day_of_week, 3)
        self.assertEqual(assignment.cadence_display, "Monthly (2nd Thursday)")
        # In Oct 2026, 2nd Thursday is Oct 8 (>= Oct 1)
        self.assertEqual(assignment.next_due_on(last_meeting_on=None), date(2026, 10, 8))

    def test_patch_cannot_change_effective_to(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.patch(
            self._detail_url(assignment.pk),
            {"effective_to": "2026-10-02"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        assignment.refresh_from_db()
        self.assertIsNone(assignment.effective_to)

    def test_non_admin_cannot_end(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        self.client.force_authenticate(user=self.plain)
        response = self.client.post(
            self._detail_url(assignment.pk) + "end/",
            {"effective_to": "2026-10-02"},
        )
        self.assertEqual(response.status_code, 403)

    def test_no_delete_after_creation(self):
        assignment = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl,
            cadence="weekly", effective_from=date(2026, 10, 1),
            assigned_by=self.admin,
        )
        response = self.client.delete(self._detail_url(assignment.pk))
        self.assertIn(response.status_code, (400, 403, 405))
        self.assertTrue(
            HbprAlbanianTlAssignment.objects.filter(pk=assignment.pk).exists()
        )

    def test_list_query_count_is_bounded(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        for i in range(12):
            tl = _user(f"al-tl-bulk-{i}")
            assign_role(tl, "albanian_tl")
            create_assignment(
                hbpr=self.hbpr, albanian_tl=tl,
                cadence="weekly", effective_from=date(2026, 10, 1),
                assigned_by=self.admin,
            )
        with CaptureQueriesContext(connection) as ctx:
            response = self.client.get(self._list_url())
        self.assertEqual(response.status_code, 200)
        self.assertLess(len(ctx.captured_queries), 30)


class CadenceHolidayPushTests(HbprAssignmentTestBase):
    """A due date that is a public holiday moves to the next slot of the cadence."""

    def _assignment(self, **kw):
        return HbprAlbanianTlAssignment.objects.create(
            hbpr=self.hbpr, albanian_tl=self.al_tl, effective_from=date(2026, 1, 1), **kw)

    def _holiday(self, day):
        from apps.dashboard.models.calendar import PublicHoliday
        PublicHoliday.objects.create(name='H', date=day, country_code='AL', is_global=True)

    def test_weekly_due_on_a_holiday_moves_one_week(self):
        a = self._assignment(cadence='weekly', cadence_day_of_week=2)  # Wednesday
        self._holiday(date(2026, 3, 11))
        self.assertEqual(a.next_due_on(last_meeting_on=date(2026, 3, 4)), date(2026, 3, 18))
        self.assertEqual(
            a.next_due_slot(last_meeting_on=date(2026, 3, 4)),
            (date(2026, 3, 18), date(2026, 3, 11)))

    def test_biweekly_and_monthly_move_one_step_and_chain_over_holidays(self):
        b = self._assignment(cadence='biweekly', cadence_day_of_week=2)
        self._holiday(date(2026, 3, 18))
        self.assertEqual(b.next_due_on(last_meeting_on=date(2026, 3, 4)), date(2026, 4, 1))
        m = HbprAlbanianTlAssignment.objects.create(
            hbpr=self.hbpr, albanian_tl=self.al_tl2, effective_from=date(2026, 1, 1),
            cadence='monthly')
        self._holiday(date(2026, 4, 10))
        self._holiday(date(2026, 5, 10))
        self.assertEqual(m.next_due_on(last_meeting_on=date(2026, 3, 10)), date(2026, 6, 10))

    def test_non_holiday_due_date_is_unchanged(self):
        a = self._assignment(cadence='weekly', cadence_day_of_week=2)
        self.assertEqual(a.next_due_slot(last_meeting_on=date(2026, 3, 4)), (date(2026, 3, 11), None))


class OptionalCadenceTests(HbprAssignmentTestBase):
    """An assignment may be created without a schedule (the Line Manager sets it)."""

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)
        self.url = reverse("hbpr-assignment-list")

    def _payload(self, **overrides):
        data = {
            "hbpr": self.hbpr.id,
            "albanian_tl": self.al_tl.id,
            "effective_from": "2026-10-01",
        }
        data.update(overrides)
        return data

    def test_admin_creates_without_cadence(self):
        for extra in ({}, {"cadence": None}, {"cadence": ""}):
            HbprAlbanianTlAssignment.objects.all().delete()
            response = self.client.post(self.url, self._payload(**extra), format="json")
            self.assertEqual(response.status_code, 201, response.data)
            self.assertIsNone(response.data["cadence"])
            self.assertEqual(response.data["cadence_display"], "Not set")
            self.assertEqual(response.data["cadence_status"], "cadence_not_set")
            self.assertIsNone(response.data["next_due_on"])

    def test_one_open_assignment_per_line_manager_still_enforced(self):
        self.assertEqual(self.client.post(self.url, self._payload()).status_code, 201)
        response = self.client.post(self.url, self._payload(hbpr=self.hbpr2.id))
        self.assertEqual(response.status_code, 400)

    def test_invalid_cadence_value_still_rejected(self):
        response = self.client.post(self.url, self._payload(cadence="daily"))
        self.assertEqual(response.status_code, 400)

    def test_weekday_without_cadence_rejected(self):
        response = self.client.post(self.url, self._payload(cadence_day_of_week=2))
        self.assertEqual(response.status_code, 400)
        self.assertFalse(HbprAlbanianTlAssignment.objects.exists())

    def test_model_helpers_are_none_safe(self):
        row = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl, effective_from=date(2026, 10, 1)
        )
        self.assertIsNone(row.cadence)
        self.assertEqual(row.cadence_display, "Not set")
        self.assertIsNone(row.next_due_on(last_meeting_on=None))
        self.assertEqual(row.next_due_slot(last_meeting_on=None), (None, None))

    def test_cadence_can_be_set_later_and_status_normalises(self):
        row = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl, effective_from=date(2026, 10, 1)
        )
        row = update_assignment(assignment=row, cadence="weekly")
        self.assertEqual(row.cadence, "weekly")
        from apps.users.services.hbpr_assignments import cadence_status

        self.assertEqual(
            cadence_status(row, last_meeting_on=None, on_date=date(2026, 10, 7)), "not_started"
        )

    def test_existing_cadence_unchanged(self):
        row = create_assignment(
            hbpr=self.hbpr, albanian_tl=self.al_tl, cadence="biweekly",
            effective_from=date(2026, 10, 1),
        )
        row.refresh_from_db()
        self.assertEqual(row.cadence, "biweekly")
        self.assertEqual(row.cadence_display, "Biweekly")
