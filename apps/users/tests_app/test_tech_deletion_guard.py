from unittest.mock import patch

from django.db.models import ProtectedError

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from apps.users.models import Tech, TechLevel, UserTech
from core.utils.timezone_local import business_today
from plugins.skills.models import SkillCategory, SkillStandardRevision


class TechDeletionGuardTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.staff = User.objects.create(username='catalog-admin', is_staff=True)
        cls.inactive = User.objects.create(username='inactive-holder', is_active=False)
        cls.tech = Tech.objects.create(name='Infrastructure', code='INFRA')
        cls.level = TechLevel.objects.create(tech=cls.tech, name='One', code='L1', rank=1)
        cls.assignment = UserTech.objects.create(
            user_profile=cls.inactive.profile, tech=cls.tech, level=cls.level,
        )

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.staff)
        self.tech_url = f'/api/users/techs/{self.tech.pk}/'
        self.level_url = f'/api/users/tech-levels/{self.level.pk}/'

    def preview(self, url):
        response = self.client.get(url + 'deletion-impact/')
        self.assertEqual(response.status_code, 200)
        return response.data

    def confirm(self, url, token):
        return self.client.delete(url, query_params={'confirm': token})

    def test_level_delete_clears_grade_and_retains_inactive_assignment(self):
        preview = self.preview(self.level_url)
        self.assertEqual(preview['grades_cleared_count'], 1)
        self.assertEqual(preview['assignments_retained_count'], 1)
        self.assertEqual(self.confirm(self.tech_url, preview['confirm_token']).status_code, 409)
        self.assertEqual(self.confirm(self.level_url, preview['confirm_token']).status_code, 204)
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.level_id)

    def test_missing_expired_and_stale_confirmations_return_current_impact(self):
        missing = self.client.delete(self.tech_url)
        self.assertEqual(missing.status_code, 409)
        self.assertEqual(missing.data['assignments_removed_count'], 1)
        with patch('django.core.signing.time.time', return_value=100):
            token = self.preview(self.tech_url)['confirm_token']
        self.assertEqual(self.confirm(self.tech_url, token).status_code, 409)
        token = self.preview(self.tech_url)['confirm_token']
        UserTech.objects.filter(pk=self.assignment.pk).update(level=None)
        stale = self.confirm(self.tech_url, token)
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.data['graded_assignments_count'], 0)
        self.assertEqual(self.confirm(self.tech_url, stale.data['confirm_token']).status_code, 204)
        self.assertFalse(TechLevel.objects.filter(pk=self.level.pk).exists())
        self.assertFalse(UserTech.objects.filter(pk=self.assignment.pk).exists())



    def test_protected_fields_and_grades_cannot_be_deleted(self):
        SkillCategory.objects.create(name='Cloud', code='CLOUD', tech=self.tech)
        self.assertEqual(self.preview(self.tech_url)['protected_categories_count'], 1)
        SkillStandardRevision.objects.create(tech_level=self.level, effective_from=business_today())
        for url in (self.tech_url, self.level_url):
            preview = self.preview(url)
            self.assertEqual(preview['protected_revisions_count'], 1)
            self.assertFalse(preview['can_delete'])
            result = self.confirm(url, preview['confirm_token'])
            self.assertEqual(result.status_code, 409)
            self.assertFalse(result.data['can_delete'])
        self.assertTrue(Tech.objects.filter(pk=self.tech.pk).exists())
        self.assertTrue(TechLevel.objects.filter(pk=self.level.pk).exists())

    def test_another_protect_relation_returns_conflict(self):
        token = self.preview(self.level_url)['confirm_token']
        with patch.object(TechLevel, 'delete', side_effect=ProtectedError('blocked', [])):
            response = self.confirm(self.level_url, token)
        self.assertEqual(response.status_code, 409)
        self.assertFalse(response.data['can_delete'])
        self.assertIn('Deactivate', response.data['detail'])

    def test_token_detects_same_counts_with_different_assignment_rows(self):
        token = self.preview(self.tech_url)['confirm_token']
        other = User.objects.create(username='replacement')
        UserTech.objects.filter(pk=self.assignment.pk).update(user_profile=other.profile)
        response = self.confirm(self.tech_url, token)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['assignments_removed_count'], 1)

    def test_preview_is_staff_only(self):
        self.client.force_authenticate(self.inactive)
        for url in (self.tech_url, self.level_url):
            self.assertEqual(self.client.get(url + 'deletion-impact/').status_code, 403)
            self.assertEqual(self.client.delete(url).status_code, 403)
