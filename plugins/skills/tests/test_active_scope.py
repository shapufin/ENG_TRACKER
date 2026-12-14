"""Deactivated people never reach Skills data, whoever the viewer is.

Deactivation deliberately keeps the ``italian_tl`` / ``albanian_tl`` links, so
``UserProfile.get_team_member_ids()`` still returns inactive reports. Admin and
HR visibility already filtered ``is_active=True``; the Team Leader branch did
not, so a leader's matrix, exports and progression described a different
cohort from the one HR saw for the same team.
"""
import csv
import io

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.permissions.services.role_service import assign_role
from apps.plugins.models import PluginPermission
from apps.users.models.core import UserProfile
from plugins.skills import signals  # noqa: F401
from plugins.skills.models import Skill, SkillCategory, UserSkill
from plugins.skills.services.export import export_matrix_csv
from plugins.skills.services.team_query import matrix_user_ids, visible_user_ids
from plugins.skills.viewsets import SkillExportViewSet, SkillProgressionViewSet


class ActiveScopeTest(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        cat = SkillCategory.objects.create(name="Backend", code="backend")
        self.python = Skill.objects.create(category=cat, name="Python", code="python")

        self.tl = User.objects.create_user(username="tl_bob", password="x")
        assign_role(self.tl, "italian_tl")
        self.active = User.objects.create_user(username="alice", password="x")
        self.gone = User.objects.create_user(username="dora", password="x")
        UserProfile.objects.filter(user__in=[self.active, self.gone]).update(
            italian_tl=self.tl
        )
        for person, level in ((self.active, 4), (self.gone, 2)):
            UserSkill.objects.create(
                user=person, skill=self.python, level=level, last_updated_by=person
            )
        # Deactivate through a fresh query: saving the cached ``self.gone``
        # would fire ``save_user_profile``, which re-saves a stale profile and
        # silently wipes the leader link this test is about.
        User.objects.filter(pk=self.gone.pk).update(is_active=False)
        # Guard against a vacuous pass: the link must survive deactivation.
        self.assertEqual(
            UserProfile.objects.get(user=self.gone).italian_tl_id, self.tl.id
        )
        self.assertIn(self.gone.id, self.tl.profile.get_team_member_ids())

        for action in ("view", "export"):
            PluginPermission.objects.update_or_create(
                plugin_name="skills", action=action, defaults={"is_public": True}
            )

    def test_leader_visibility_excludes_deactivated_reports(self):
        visible = visible_user_ids(self.tl)
        self.assertIn(self.active.id, visible)
        self.assertIn(self.tl.id, visible)
        self.assertNotIn(self.gone.id, visible)

    def test_matrix_scope_excludes_deactivated_reports(self):
        self.assertNotIn(self.gone.id, matrix_user_ids(self.tl))

    def test_leader_csv_export_without_search_excludes_deactivated_reports(self):
        request = self.factory.get("/api/plugins/skills/export/export/")
        force_authenticate(request, self.tl)
        response = SkillExportViewSet.as_view({"get": "export"})(request)
        body = b"".join(response.streaming_content).decode()
        usernames = [row[0] for row in csv.reader(io.StringIO(body))][1:]
        self.assertEqual(usernames, ["alice"])

    def test_csv_service_ignores_deactivated_ids_it_is_handed(self):
        # The service must not trust its caller to have pre-filtered.
        response = export_matrix_csv({self.active.id, self.gone.id})
        body = b"".join(response.streaming_content).decode()
        usernames = [row[0] for row in csv.reader(io.StringIO(body))][1:]
        self.assertEqual(usernames, ["alice"])

    def test_leader_progression_excludes_deactivated_reports(self):
        request = self.factory.get(
            "/api/plugins/skills/progression/",
            {
                "leader_id": self.tl.id,
                "period_start": "2026-01-01",
                "period_end": "2026-03-31",
            },
        )
        force_authenticate(request, self.tl)
        response = SkillProgressionViewSet.as_view({"get": "list"})(request)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [m["user_id"] for m in response.data["members"]], [self.active.id]
        )
