"""Share alerts sent before meetings got their own PM page still open it."""
from importlib import import_module

from django.apps import apps
from django.contrib.auth import get_user_model
from django.test import TestCase

from plugins.notifications.models import Notification

OLD = '/pm/scorecard?tab=records'


class OldMeetingLinkTests(TestCase):
    def test_only_the_stored_share_alerts_move_to_pm_meetings(self):
        user = get_user_model().objects.create_user('old_link_pm', password='x')
        share = Notification.objects.create(
            user=user, title='t', message='m', link=OLD, dedupe_key=f'one-on-one-shared:1:user:{user.pk}',
        )
        other = Notification.objects.create(user=user, title='t', message='m', link=OLD)

        migration = import_module('plugins.notifications.migrations.0013_meeting_share_alert_links')
        migration.open_pm_meetings(apps, None)

        share.refresh_from_db()
        other.refresh_from_db()
        self.assertEqual(share.link, '/pm/meetings')
        self.assertEqual(other.link, OLD)
