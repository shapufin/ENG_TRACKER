"""Notifications are written by the system; a user reads, marks and deletes their own."""

from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework.test import APITestCase

from plugins.notifications.models import Notification

URL = '/api/plugins/notifications/notifications/'


class NotificationApiMethodTests(APITestCase):
    def setUp(self):
        cache.clear()
        User = get_user_model()
        self.user = User.objects.create_user(username='nam_user', password='x')
        self.other = User.objects.create_user(username='nam_other', password='x')
        self.row = Notification.objects.create(user=self.user, title='Original', message='Text')
        self.client.force_authenticate(self.user)

    def test_api_neither_creates_nor_rewrites_a_notification(self):
        body = {'user': self.other.pk, 'title': 'Changed', 'message': 'Changed'}
        self.assertEqual(self.client.post(URL, body, format='json').status_code, 405)
        for method in (self.client.put, self.client.patch):
            self.assertEqual(method(f'{URL}{self.row.pk}/', body, format='json').status_code, 405)
        self.row.refresh_from_db()
        self.assertEqual((self.row.user, self.row.title), (self.user, 'Original'))
        self.assertFalse(Notification.objects.filter(user=self.other).exists())

    def test_read_mark_and_delete_still_work_for_the_owner_only(self):
        self.assertEqual(self.client.get(URL).data['count'], 1)
        self.assertEqual(self.client.get(f'{URL}{self.row.pk}/').status_code, 200)
        self.assertEqual(self.client.post(f'{URL}{self.row.pk}/mark_read/').status_code, 200)
        self.assertEqual(self.client.post(f'{URL}mark_all_read/').status_code, 200)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.delete(f'{URL}{self.row.pk}/').status_code, 404)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.delete(f'{URL}{self.row.pk}/').status_code, 204)
