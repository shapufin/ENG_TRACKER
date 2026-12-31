from django.contrib.auth.models import User
from django.core.management import call_command
from rest_framework.test import APITestCase


class LevelFilterTests(APITestCase):
    def test_a_level_that_is_not_a_number_is_a_400(self):
        call_command('seed_plugin_permissions', verbosity=0)
        self.client.force_authenticate(User.objects.create_user('lf_staff', password='x', is_staff=True))
        for name in ('min_level', 'max_level'):
            response = self.client.get('/api/plugins/skills/user-skills/', {name: 'abc'})
            self.assertEqual(response.status_code, 400, name)
