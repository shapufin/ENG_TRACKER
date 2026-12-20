from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role
from apps.plugins.models import PluginPermission
from apps.users.services.pm_assignments import assign_pm
from core.utils.clock_testing import pin_clock
from plugins.skills.models import Skill, SkillCategory, UserSkill
from plugins.skills.services.team_query import can_edit_user_skill, visible_user_ids

User = get_user_model()


def _mk(username, *roles, **kwargs):
    user = User.objects.create_user(
        username=username, email=f'{username}@example.com', password='pw', **kwargs
    )
    for role in roles:
        assign_role(user, role)
    return user


class PmSkillsReadScopeTests(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.admin = _mk('pmsk_admin', is_staff=True)
        self.pm = _mk('pmsk_pm', 'project_manager')
        self.lm = _mk('pmsk_lm', 'albanian_tl')
        self.other_lm = _mk('pmsk_other_lm', 'albanian_tl')
        self.emp = _mk('pmsk_emp', 'employee')
        self.other_emp = _mk('pmsk_other_emp', 'employee')
        self.emp.profile.albanian_tl = self.lm
        self.emp.profile.save(update_fields=['albanian_tl'])
        self.other_emp.profile.albanian_tl = self.other_lm
        self.other_emp.profile.save(update_fields=['albanian_tl'])
        assign_pm(project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 1), actor=self.admin)

    def test_pm_sees_paired_lm_and_team_read_only(self):
        visible = visible_user_ids(self.pm)
        self.assertIn(self.pm.id, visible)
        self.assertIn(self.lm.id, visible)
        self.assertIn(self.emp.id, visible)
        self.assertNotIn(self.other_lm.id, visible)
        self.assertNotIn(self.other_emp.id, visible)

        cat = SkillCategory.objects.create(name='Ops', code='OPS_PM')
        skill = Skill.objects.create(category=cat, name='Linux', code='LNX_PM')
        rating = UserSkill.objects.create(user=self.emp, skill=skill, level=3)
        self.assertFalse(can_edit_user_skill(self.pm, rating))

    def test_api_excludes_foreign_ratings_and_rejects_edits(self):
        PluginPermission.objects.update_or_create(plugin_name='skills', action='view', defaults={'is_public': True})
        PluginPermission.objects.update_or_create(plugin_name='skills', action='manage', defaults={'is_public': True})
        category = SkillCategory.objects.create(name='Ops', code='OPS_PM')
        skill = Skill.objects.create(category=category, name='Linux', code='LNX_PM')
        own = UserSkill.objects.create(user=self.emp, skill=skill, level=3)
        foreign = UserSkill.objects.create(user=self.other_emp, skill=skill, level=2)
        client = APIClient()
        client.force_authenticate(self.pm)
        response = client.get('/api/plugins/skills/user-skills/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual({row['id'] for row in response.data['results']}, {own.id})
        self.assertEqual(client.get(f'/api/plugins/skills/user-skills/{foreign.id}/').status_code, 404)
        self.assertEqual(client.patch(f'/api/plugins/skills/user-skills/{own.id}/', {'level': 4}).status_code, 403)

    def test_pm_only_scope_does_not_expose_rating_notes_in_api_or_csv(self):
        for action in ('view', 'export'):
            PluginPermission.objects.update_or_create(plugin_name='skills', action=action, defaults={'is_public': True})
        category = SkillCategory.objects.create(name='Ops', code='OPS_PM')
        skill = Skill.objects.create(category=category, name='Linux', code='LNX_PM')
        rating = UserSkill.objects.create(user=self.emp, skill=skill, level=3, notes='PRIVATE RATING NOTE')
        own = UserSkill.objects.create(user=self.pm, skill=skill, level=2, notes='OWN RATING NOTE')
        client = APIClient()
        client.force_authenticate(self.pm)
        listing = client.get('/api/plugins/skills/user-skills/')
        self.assertNotIn('PRIVATE RATING NOTE', str(listing.data))
        self.assertIn('OWN RATING NOTE', str(listing.data))
        detail = client.get(f'/api/plugins/skills/user-skills/{rating.id}/')
        self.assertNotIn('PRIVATE RATING NOTE', str(detail.data))
        export = client.get('/api/plugins/skills/export/export/')
        self.assertEqual(export.status_code, 200)
        content = b''.join(export.streaming_content).decode()
        self.assertNotIn('PRIVATE RATING NOTE', content)
        self.assertIn('OWN RATING NOTE', content)
        self.assertEqual(client.get(f'/api/plugins/skills/user-skills/{own.id}/').status_code, 200)

    def test_pm_with_line_manager_role_keeps_direct_report_rating_notes(self):
        for action in ('view', 'export'):
            PluginPermission.objects.update_or_create(plugin_name='skills', action=action, defaults={'is_public': True})
        assign_role(self.pm, 'albanian_tl')
        self.other_emp.profile.albanian_tl = self.pm
        self.other_emp.profile.save(update_fields=['albanian_tl'])
        category = SkillCategory.objects.create(name='Ops', code='OPS_PM')
        skill = Skill.objects.create(category=category, name='Linux', code='LNX_PM')
        rating = UserSkill.objects.create(user=self.other_emp, skill=skill, level=3, notes='DIRECT REPORT NOTE')
        UserSkill.objects.create(user=self.emp, skill=skill, level=3, notes='PM ONLY PRIVATE NOTE')
        client = APIClient()
        client.force_authenticate(self.pm)
        self.assertIn('DIRECT REPORT NOTE', str(client.get(f'/api/plugins/skills/user-skills/{rating.id}/').data))
        listing = str(client.get('/api/plugins/skills/user-skills/').data)
        self.assertIn('DIRECT REPORT NOTE', listing)
        self.assertNotIn('PM ONLY PRIVATE NOTE', listing)
        export = client.get('/api/plugins/skills/export/export/')
        content = b''.join(export.streaming_content).decode()
        self.assertIn('DIRECT REPORT NOTE', content)
        self.assertNotIn('PM ONLY PRIVATE NOTE', content)
