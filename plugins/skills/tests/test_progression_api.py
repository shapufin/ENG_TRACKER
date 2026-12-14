"""Access and scope tests for the skill progression endpoint."""
from datetime import date, datetime, timezone as dt_timezone

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient, APIRequestFactory, force_authenticate

from apps.permissions.services.role_service import assign_role
from apps.permissions.models import Role
from apps.plugins.models import Plugin, PluginPermission
from apps.users.models.core import UserProfile
from apps.users.services.hbpr_assignments import create_assignment
from plugins.skills import signals  # noqa: F401
from plugins.skills.models import Skill, SkillCategory, SkillRatingHistory, UserSkill
from plugins.skills.viewsets import SkillProgressionViewSet


class ProgressionApiTest(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        cat = SkillCategory.objects.create(name="Backend", code="backend")
        self.python = Skill.objects.create(category=cat, name="Python", code="python")

        self.tl = User.objects.create_user(username="tl_bob", password="x")
        assign_role(self.tl, "italian_tl")
        self.alice = User.objects.create_user(username="alice", password="x")
        UserProfile.objects.filter(user=self.alice).update(italian_tl=self.tl)
        self.outsider = User.objects.create_user(username="outsider", password="x")
        self.other_tl = User.objects.create_user(username="tl_carl", password="x")
        assign_role(self.other_tl, "italian_tl")

        self.employee_rating()
        PluginPermission.objects.update_or_create(
            plugin_name="skills", action="view", defaults={"is_public": True}
        )

    def employee_rating(self):
        us = UserSkill.objects.create(
            user=self.alice, skill=self.python, level=2, last_updated_by=self.alice
        )
        row = SkillRatingHistory.objects.filter(user_skill=us).first()
        SkillRatingHistory.objects.filter(pk=row.pk).update(
            changed_at=datetime(2026, 1, 5, 12, tzinfo=dt_timezone.utc)
        )

    def get(self, user, **params):
        query = {"leader_id": self.tl.id, "period_start": "2026-01-01", "period_end": "2026-03-31"}
        query.update(params)
        query = {k: v for k, v in query.items() if v is not None}
        request = self.factory.get("/api/plugins/skills/progression/", query)
        force_authenticate(request, user)
        return SkillProgressionViewSet.as_view({"get": "list"})(request)

    def test_tl_sees_own_team(self):
        resp = self.get(self.tl)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["summary"]["member_count"], 1)
        self.assertEqual(resp.data["members"][0]["user_id"], self.alice.id)
        self.assertEqual(resp.data["members"][0]["name"], "alice")

    def test_other_tl_is_forbidden(self):
        resp = self.get(self.other_tl)
        self.assertEqual(resp.status_code, 403)

    def test_employee_cannot_see_a_team_leader_scorecard(self):
        resp = self.get(self.alice)
        self.assertEqual(resp.status_code, 403)

    def test_leader_id_must_be_a_team_leader(self):
        admin = User.objects.create_user(username="admin", password="x", is_staff=True)
        resp = self.get(admin, leader_id=self.outsider.id)
        self.assertEqual(resp.status_code, 400)

    def test_missing_period_is_rejected(self):
        resp = self.get(self.tl, period_start=None)
        self.assertEqual(resp.status_code, 400)

    def test_period_longer_than_twelve_months_is_rejected(self):
        resp = self.get(self.tl, period_start="2025-01-01", period_end="2026-03-31")
        self.assertEqual(resp.status_code, 400)

    def test_hbpr_without_assignment_is_forbidden(self):
        hbpr = User.objects.create_user(username="hbpr_dan", password="x")
        assign_role(hbpr, "hbpr")
        resp = self.get(hbpr)
        self.assertEqual(resp.status_code, 403)

    def test_hbpr_assigned_to_leader_sees_only_visible_members(self):
        line_manager = User.objects.create_user(username="lm_fay", password="x")
        assign_role(line_manager, "albanian_tl")
        UserProfile.objects.filter(user=self.alice).update(italian_tl=line_manager)
        hbpr = User.objects.create_user(username="hbpr_eve", password="x")
        assign_role(hbpr, "hbpr")
        create_assignment(hbpr=hbpr, albanian_tl=line_manager, effective_from=date(2025, 1, 1))
        resp = self.get(hbpr, leader_id=line_manager.id)
        self.assertEqual(resp.status_code, 200)
        # A non-HR HBPR's visible set is only themselves, so no team member rows.
        self.assertEqual(resp.data["summary"]["member_count"], 0)

    def test_viewer_without_skills_view_grant_gets_403(self):
        PluginPermission.objects.filter(plugin_name="skills", action="view").update(is_public=False)
        resp = self.get(self.outsider)
        self.assertEqual(resp.status_code, 403)

    def test_denied_body_contains_no_roster(self):
        resp = self.get(self.other_tl)
        self.assertEqual(resp.status_code, 403)
        self.assertNotIn("members", resp.data)
        self.assertNotIn("summary", resp.data)
        self.assertNotIn("alice", str(resp.data))

    def test_team_leader_of_another_team_is_not_in_the_roster(self):
        manager = User.objects.create_user(username="mgr_max", password="x")
        assign_role(manager, "italian_tl")
        UserProfile.objects.filter(user=manager).update(italian_tl=self.tl)
        resp = self.get(self.tl)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual([m["user_id"] for m in resp.data["members"]], [self.alice.id])

    def test_years_outside_the_supported_range_are_rejected(self):
        resp = self.get(self.tl, period_end="9999-12-31")
        self.assertEqual(resp.status_code, 400)

    def test_year_range_is_checked_even_for_a_short_period(self):
        resp = self.get(self.tl, period_start="1999-01-01", period_end="1999-03-31")
        self.assertEqual(resp.status_code, 400)

    def test_payload_has_username_full_name(self):
        User.objects.filter(pk=self.alice.pk).update(first_name="Alice", last_name="Liddell")
        member = self.get(self.tl).data["members"][0]
        self.assertEqual(member["username"], "alice")
        self.assertEqual(member["full_name"], "Alice Liddell")

    def test_full_name_falls_back_to_username(self):
        member = self.get(self.tl).data["members"][0]
        self.assertEqual(member["full_name"], "alice")

    def test_code_visible_to_leader_and_staff(self):
        UserProfile.objects.filter(user=self.alice).update(code="EMP-0042")
        staff = User.objects.create_user(username="staff_gina", password="x", is_staff=True)
        self.assertEqual(self.get(self.tl).data["members"][0]["code"], "EMP-0042")
        self.assertEqual(self.get(staff).data["members"][0]["code"], "EMP-0042")

    def test_code_hidden_from_hbpr(self):
        UserProfile.objects.filter(user=self.alice).update(code="EMP-0042")
        line_manager = User.objects.create_user(username="lm_ivo", password="x")
        assign_role(line_manager, "albanian_tl")
        UserProfile.objects.filter(user=self.alice).update(albanian_tl=line_manager)
        hbpr = User.objects.create_user(username="hbpr_ivo", password="x")
        assign_role(hbpr, "hbpr")
        assign_role(hbpr, "hr")
        create_assignment(hbpr=hbpr, albanian_tl=line_manager, effective_from=date(2025, 1, 1))
        resp = self.get(hbpr, leader_id=line_manager.id)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["members"][0]["user_id"], self.alice.id)
        self.assertIsNone(resp.data["members"][0]["code"])

    def test_name_stays_username_for_compat(self):
        User.objects.filter(pk=self.alice.pk).update(first_name="Alice", last_name="Liddell")
        self.assertEqual(self.get(self.tl).data["members"][0]["name"], "alice")


class PersonalProgressionApiTest(TestCase):
    url = "/api/plugins/skills/progression/summary/"

    @classmethod
    def setUpTestData(cls):
        category = SkillCategory.objects.create(name="Backend", code="backend")
        cls.skill = Skill.objects.create(category=category, name="Python", code="python")
        cls.employee = User.objects.create_user(
            username="alice", first_name="Alice", last_name="Liddell"
        )
        cls.outsider = User.objects.create_user(username="outsider")
        cls.manager = User.objects.create_user(username="manager")
        cls.line_manager = User.objects.create_user(username="line_manager")
        cls.inactive = User.objects.create_user(username="inactive", is_active=False)
        cls.hr = User.objects.create_user(username="hr")
        cls.staff = User.objects.create_user(username="staff", is_staff=True)
        cls.hbpr = User.objects.create_user(username="hbpr")
        assign_role(cls.manager, "italian_tl")
        assign_role(cls.line_manager, "albanian_tl")
        assign_role(cls.hr, "hr")
        assign_role(cls.hbpr, "hbpr")
        UserProfile.objects.filter(user_id__in=[cls.employee.id, cls.inactive.id]).update(
            italian_tl=cls.manager, albanian_tl=cls.line_manager,
        )
        Plugin.objects.update_or_create(
            name="skills", defaults={"verbose_name": "Skills", "version": "1", "is_enabled": True}
        )
        cls.view_grant, _ = PluginPermission.objects.update_or_create(
            plugin_name="skills", action="view", defaults={"is_public": True}
        )
        cls.view_grant.denied_roles.set(Role.objects.filter(code="hbpr"))
        cls.view_grant.denial_override_roles.set(Role.objects.filter(code__in=["italian_tl", "albanian_tl"]))
        UserSkill.objects.create(
            user=cls.employee, skill=cls.skill, level=3, last_updated_by=cls.employee
        )

    def get(self, viewer, **params):
        query = {"skill_id": self.skill.id}
        query.update(params)
        client = APIClient()
        client.force_authenticate(viewer)
        return client.get(self.url, {k: v for k, v in query.items() if v is not None})

    def test_employee_default_and_blank_user_resolve_to_self(self):
        for params in ({}, {"user_id": ""}):
            with self.subTest(params=params):
                response = self.get(self.employee, **params)
                self.assertEqual(response.status_code, 200)
                data = response.json()
                self.assertEqual(data["user"], {
                    "id": self.employee.id, "username": "alice", "full_name": "Alice Liddell",
                })
                self.assertEqual(data["skill"], {
                    "id": self.skill.id, "name": "Python", "category_name": "Backend",
                    "is_active": True,
                })
                self.assertEqual(data["months_count"], 6)
                self.assertEqual(data["current_level"], 3)
                self.assertNotIn("gap_closure", str(data))
                self.assertNotIn("velocity", str(data))

    def test_invisible_inactive_and_nonexistent_users_have_identical_responses(self):
        for viewer, subject in [
            (self.employee, self.outsider.id), (self.manager, self.outsider.id),
            (self.manager, self.inactive.id), (self.manager, self.outsider.id + 1000),
            (self.staff, self.inactive.id),
        ]:
            with self.subTest(viewer=viewer.username, subject=subject):
                response = self.get(viewer, user_id=subject, skill_id=self.skill.id + 1000)
                self.assertEqual(response.status_code, 404)
                self.assertEqual(response.json(), {"detail": "User not found."})

    def test_leaders_hr_and_staff_can_open_active_report_including_inactive_skill(self):
        Skill.objects.filter(pk=self.skill.pk).update(is_active=False)
        for user in (self.manager, self.line_manager, self.hr, self.staff):
            with self.subTest(user=user.username):
                response = self.get(user, user_id=self.employee.id, months=2)
                self.assertEqual(response.status_code, 200)
                data = response.json()
                self.assertEqual(data["user"]["id"], self.employee.id)
                self.assertEqual(data["months_count"], 2)
                self.assertFalse(data["skill"]["is_active"])

    def test_hbpr_denial_and_multirole_override(self):
        self.assertEqual(self.get(self.hbpr).status_code, 403)
        assign_role(self.manager, "hbpr")
        self.assertEqual(self.get(self.manager, user_id=self.employee.id).status_code, 200)

    def test_missing_view_grant_and_disabled_plugin_deny_access(self):
        PluginPermission.objects.filter(pk=self.view_grant.pk).delete()
        self.assertEqual(self.get(self.employee).status_code, 403)
        Plugin.objects.filter(name="skills").update(is_enabled=False)
        self.assertEqual(self.get(self.staff).status_code, 403)

    def test_invalid_query_parameters(self):
        invalid = {
            "skill_id": [None, "", "-", "1.5", "1_0", 0, -1],
            "months": ["", "abc", "3.0", 1, 13],
            "user_id": ["abc", "1.5", 0, -1],
            "leader_id": [1],
            "format": ["json", "xml"],
        }
        for param, values in invalid.items():
            for value in values:
                with self.subTest(param=param, value=value):
                    response = self.get(self.employee, **{param: value})
                    self.assertEqual(response.status_code, 400)

    def test_unknown_skill_for_visible_user_returns_404(self):
        response = self.get(self.employee, skill_id=self.skill.id + 1000)
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"detail": "Skill not found."})
