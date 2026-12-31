"""Removing a staff account or reading its second-factor state takes a superuser."""
from django.contrib.auth.models import User
from rest_framework.test import APITestCase

BASE = '/api/users/users/'


class StaffAccountRuleTests(APITestCase):
    def setUp(self):
        self.staff = User.objects.create_user('rule_staff', password='x', is_staff=True)
        self.peer = User.objects.create_user('rule_peer', password='x', is_staff=True)
        self.employee = User.objects.create_user('rule_employee', password='x')

    def test_staff_cannot_delete_another_staff_account(self):
        self.client.force_authenticate(self.staff)
        self.assertEqual(self.client.delete(f'{BASE}{self.peer.pk}/').status_code, 403)
        response = self.client.post(f'{BASE}bulk_delete/', {'ids': [self.peer.pk, self.employee.pk]}, format='json')
        self.assertEqual([f['id'] for f in response.data['failed_users']], [self.peer.pk])
        self.assertTrue(User.objects.filter(pk=self.peer.pk).exists())
        self.assertFalse(User.objects.filter(pk=self.employee.pk).exists())

    def test_staff_read_their_own_and_employees_second_factor_only(self):
        self.client.force_authenticate(self.staff)
        codes = [self.client.get(f'{BASE}{u.pk}/mfa_status/').status_code
                 for u in (self.peer, self.staff, self.employee)]
        self.assertEqual(codes, [403, 200, 200])

    def test_a_superuser_still_can(self):
        self.client.force_authenticate(User.objects.create_superuser('rule_root', 'r@example.com', 'x'))
        self.assertEqual(self.client.get(f'{BASE}{self.peer.pk}/mfa_status/').status_code, 200)
        self.assertEqual(self.client.delete(f'{BASE}{self.peer.pk}/').status_code, 204)
