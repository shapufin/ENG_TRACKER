"""One failed row in a bulk update must not half-apply to that user."""
from unittest.mock import patch

from django.contrib.auth.models import User
from django.db import IntegrityError
from rest_framework.test import APIRequestFactory, APITestCase, force_authenticate

from apps.users.models import Team
from plugins.control_room.models import ControlRoomAccess, ControlRoomTeamScope
from plugins.control_room.viewsets import ControlRoomAccessViewSet


class BulkPartialFailureTests(APITestCase):
    def test_the_failed_user_keeps_their_previous_teams(self):
        admin = User.objects.create_user('bulk_admin', password='x', is_staff=True)
        user = User.objects.create_user('bulk_user', password='x')
        old, new = Team.objects.create(name='Old', code='OLD'), Team.objects.create(name='New', code='NEW')
        access = ControlRoomAccess.objects.create(user=user)
        ControlRoomTeamScope.objects.create(access=access, team=old)
        request = APIRequestFactory().post(
            '/x/', {'user_ids': [user.pk], 'team_ids': [new.pk]}, format='json')
        force_authenticate(request, user=admin)
        with patch.object(ControlRoomTeamScope.objects, 'bulk_create', side_effect=IntegrityError):
            response = ControlRoomAccessViewSet.as_view({'post': 'bulk_update_cr_users'})(request)
        self.assertEqual(response.data['failed_ids'], [user.pk])
        self.assertEqual(list(access.team_scopes.values_list('team_id', flat=True)), [old.pk])
