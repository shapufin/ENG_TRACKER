from datetime import timedelta

from unittest.mock import patch

from django.contrib.auth.models import User
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.permissions.models import Role
from apps.permissions.services.role_service import assign_role
from apps.plugins.models import Plugin, PluginPermission
from apps.users.models import Tech, TechLevel
from core.utils.timezone_local import business_today
from plugins.data_import.importers.skill_categories import SkillCategoryImporter
from plugins.data_import.importers.skills import SkillImporter
from plugins.skills.models import Skill, SkillCategory, UserSkill
from plugins.skills.services.standards import _category_bindings, select_effective_revision


class StandardsTests(TestCase):
    base = '/api/plugins/skills/'

    @classmethod
    def setUpTestData(cls):
        cls.staff = User.objects.create(username='standards-admin', is_staff=True)
        cls.field = Tech.objects.create(name='Infrastructure', code='INFRA')
        cls.grade = TechLevel.objects.create(tech=cls.field, name='One', code='L1', rank=1)
        cls.category = SkillCategory.objects.create(name='Cloud', code='CLOUD')
        cls.skill = Skill.objects.create(category=cls.category, name='Networking', code='NET')

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.staff)
        self.tomorrow = business_today() + timedelta(days=1)

    def bind(self, tech_id):
        return self.client.put(
            f'{self.base}categories/{self.category.pk}/field/',
            {'tech_id': tech_id}, format='json',
        )

    def publish(self, day=None, requirements=None):
        if requirements is None:
            requirements = [{'skill_id': self.skill.pk, 'required_level': 3, 'is_critical': True}]
        return self.client.post(f'{self.base}standards/', {
            'tech_level_id': self.grade.pk,
            'effective_from': (day or self.tomorrow).isoformat(),
            'requirements': requirements,
        }, format='json')

    def test_standards_are_immutable_and_can_be_retired(self):
        self.assertEqual(self.bind(self.field.pk).status_code, 200)
        self.assertEqual(self.publish(requirements=[]).status_code, 400)
        self.assertEqual(self.publish(business_today()).status_code, 400)
        first = self.publish()
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(self.publish().status_code, 409)
        self.assertEqual(self.bind(self.field.pk).status_code, 200)
        self.assertEqual(self.bind(None).status_code, 409)
        retirement = self.publish(self.tomorrow + timedelta(days=1), requirements=[])
        self.assertEqual(retirement.status_code, 201, retirement.data)
        self.assertIsNone(select_effective_revision(self.grade.pk))
        self.assertEqual(select_effective_revision(self.grade.pk, self.tomorrow).pk, first.data['id'])
        self.assertEqual(
            select_effective_revision(self.grade.pk, self.tomorrow + timedelta(days=1)).pk,
            retirement.data['id'],
        )
        response = self.client.get(f'{self.base}standards/', {'tech_level_id': self.grade.pk})
        self.assertEqual([row['id'] for row in response.data], [retirement.data['id'], first.data['id']])
        self.assertEqual(self.client.patch(f'{self.base}standards/').status_code, 405)
        self.assertEqual(self.client.delete(f'{self.base}standards/').status_code, 405)



    def test_category_import_update_keeps_the_field_binding(self):
        self.assertEqual(self.bind(self.field.pk).status_code, 200)
        result = SkillCategoryImporter().commit_row(
            {'code': 'CLOUD', 'name': 'Cloud', 'description': 'Changed'},
            {'update_existing': True}, existing=SkillCategory.objects.get(pk=self.category.pk),
        )
        self.assertEqual(result.status, 'updated', result.errors)
        self.category.refresh_from_db()
        self.assertEqual((self.category.tech_id, self.category.description), (self.field.pk, 'Changed'))

    def test_authoring_requires_staff_or_superuser_and_enabled_plugin(self):
        for action, role_code in (('configure', 'hr'), ('manage', 'cr_admin')):
            grant, _ = PluginPermission.objects.get_or_create(plugin_name='skills', action=action)
            grant.allowed_roles.add(Role.objects.get(code=role_code))

        for role in ('hr', 'cr_admin', 'italian_tl', 'albanian_tl', 'hbpr'):
            with self.subTest(role=role):
                user = User.objects.create(username=f'restricted-{role}')
                assign_role(user, role)
                self.client.force_authenticate(user)
                self.assert_authoring_denied()

        superuser = User.objects.create(username='super-only', is_superuser=True)
        self.client.force_authenticate(superuser)
        self.assertEqual(self.client.get(f'{self.base}fields/').status_code, 200)
        self.assertEqual(self.bind(self.field.pk).status_code, 200)
        self.assertEqual(self.publish().status_code, 201)
        Plugin.objects.update_or_create(name='skills', defaults={'is_enabled': False})
        for user in (self.staff, superuser):
            self.client.force_authenticate(user)
            self.assert_authoring_denied()

    def assert_authoring_denied(self):
        for response in (
            self.client.get(f'{self.base}fields/'),
            self.client.get(f'{self.base}standards/', {'tech_level_id': self.grade.pk}),
            self.bind(self.field.pk),
            self.publish(),
        ):
            self.assertEqual(response.status_code, 403, response.data)

    def test_fields_and_revision_query_validation_and_active_filter(self):
        inactive = Tech.objects.create(name='Inactive', code='INACTIVE', is_active=False)
        TechLevel.objects.create(tech=self.field, name='Inactive', code='I', rank=2, is_active=False)
        TechLevel.objects.create(tech=self.field, name='Three', code='L3', rank=3)
        self.assertEqual(self.bind(inactive.pk).status_code, 400)
        self.assertEqual(self.bind(inactive.pk + 999).status_code, 404)
        self.assertEqual(self.bind(self.field.pk).data['tech_code'], self.field.code)
        fields = self.client.get(f'{self.base}fields/', {'page_size': 1}).data
        self.assertEqual(fields['count'], 1)
        self.assertEqual([row['rank'] for row in fields['results'][0]['levels']], [1, 3])
        self.assertEqual(fields['results'][0]['categories'][0]['id'], self.category.pk)
        for query in ({'foo': 'bar'}, {'page_size': 0}, {'page': '1.0'}):
            self.assertEqual(self.client.get(f'{self.base}fields/', query).status_code, 400)
        for query in ({}, {'tech_level_id': '1.1'}, {'tech_level_id': self.grade.pk, 'extra': 1}):
            self.assertEqual(self.client.get(f'{self.base}standards/', query).status_code, 400)
        self.assertEqual(
            self.client.get(f'{self.base}standards/', {'tech_level_id': self.grade.pk + 999}).status_code,
            404,
        )

    def test_requirements_must_be_strict_and_active_and_within_field(self):
        valid = {'skill_id': self.skill.pk, 'required_level': 3, 'is_critical': False}
        self.assertEqual(self.publish().status_code, 400)
        self.assertEqual(self.bind(self.field.pk).status_code, 200)
        for invalid in (
            {'skill_id': self.skill.pk}, [valid] * 251, [valid, valid],
            [{**valid, 'skill_id': 999999}], [{**valid, 'required_level': 5.0}],
            [{**valid, 'required_level': True}], [{**valid, 'required_level': 0}],
            [{**valid, 'required_level': 6}], [{**valid, 'is_critical': 0}],
        ):
            with self.subTest(invalid=repr(invalid)[:100]):
                self.assertEqual(self.publish(requirements=invalid).status_code, 400)
        self.assertEqual(self.publish(business_today() - timedelta(days=1)).status_code, 400)
        for obj in (self.category, self.skill, self.grade, self.field):
            type(obj).objects.filter(pk=obj.pk).update(is_active=False)
            self.assertEqual(self.publish().status_code, 400)
            type(obj).objects.filter(pk=obj.pk).update(is_active=True)
        first = self.publish(self.tomorrow + timedelta(days=1))
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(self.publish().status_code, 409)
        Skill.objects.filter(pk=self.skill.pk).update(is_active=False)
        TechLevel.objects.filter(pk=self.grade.pk).update(is_active=False)
        effective = select_effective_revision(self.grade.pk, self.tomorrow + timedelta(days=1))
        self.assertEqual(effective.requirements.get().skill_id, self.skill.pk)
        response = self.client.get(f'{self.base}standards/', {'tech_level_id': self.grade.pk})
        self.assertFalse(response.data[0]['requirements'][0]['skill_is_active'])

    def test_catalog_and_import_reject_moving_referenced_skill_across_fields(self):
        self.bind(self.field.pk)
        self.assertEqual(self.publish().status_code, 201)
        other_field = Tech.objects.create(name='Database', code='DB')
        unbound = SkillCategory.objects.create(name='Data', code='DATA')
        other = SkillCategory.objects.create(name='Storage', code='STORAGE', tech=other_field)
        compatible = SkillCategory.objects.create(name='Platform', code='PLATFORM', tech=self.field)
        url = f'{self.base}skills/{self.skill.pk}/'
        for target in (unbound, other):
            self.assertEqual(self.client.patch(url, {'category': target.pk}, format='json').status_code, 409)
            for dry_run in (True, False):
                result = SkillImporter().commit_row(
                    {'code': self.skill.code, 'category_code': target.code},
                    {'update_existing': True}, dry_run=dry_run,
                )
                self.assertEqual(result.status, 'error')
                self.assertIn('published Standard', result.errors[0])

        self.assertEqual(self.client.delete(url).status_code, 409)
        self.assertEqual(self.client.patch(url, {'category': compatible.pk}, format='json').status_code, 200)
        self.skill.refresh_from_db()
        self.assertEqual(self.skill.category, compatible)
        rated = Skill.objects.create(category=compatible, name='Rated', code='RATED')
        UserSkill.objects.create(skill=rated, user=self.staff, level=2)
        self.assertEqual(self.client.delete(f'{self.base}skills/{rated.pk}/').status_code, 400)
        self.assertEqual(self.client.delete(f'{self.base}categories/{compatible.pk}/').status_code, 400)

    def test_publish_retries_if_category_binding_changed_before_lock(self):
        self.bind(self.field.pk)
        with patch(
            'plugins.skills.services.standards._category_bindings',
            side_effect=[{self.category.pk: None}, _category_bindings([self.category.pk])],
        ) as bindings:
            self.assertEqual(self.publish().status_code, 201)
        self.assertEqual(bindings.call_count, 2)


    def test_revision_history_query_count_does_not_grow_with_revisions(self):
        self.bind(self.field.pk)
        self.assertEqual(self.publish().status_code, 201)
        url = f'{self.base}standards/?tech_level_id={self.grade.pk}'
        with CaptureQueriesContext(connection) as first:
            self.assertEqual(len(self.client.get(url).data), 1)
        first_count = len(first)
        self.assertGreater(first_count, 0)
        for offset in range(1, 5):
            self.assertEqual(self.publish(self.tomorrow + timedelta(days=offset)).status_code, 201)
        with self.assertNumQueries(first_count):
            self.assertEqual(len(self.client.get(url).data), 5)
