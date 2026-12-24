"""N1: ``?workspace_ids=`` shows calendar peers' rows; it must never allow writing them."""
from datetime import timedelta
from uuid import uuid4

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from apps.dashboard.models.calendar import CalendarWorkspace
from apps.leave_management.models import LeaveRequest
from apps.standby.models import StandbyLog
from apps.users.models import Team
from apps.permissions.services.role_service import assign_role
from core.utils.timezone_local import business_today

LEAVE = '/api/leave-management/requests/'
STANDBY = '/api/standby/logs/'


class WorkspacePeerWriteTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner, cls.peer, cls.pm, cls.leader, cls.staff = (
            User.objects.create_user(username=f'n1_{name}', password='x', is_staff=name == 'staff')
            for name in ('owner', 'peer', 'pm', 'leader', 'staff')
        )
        assign_role(cls.pm, 'project_manager')
        assign_role(cls.leader, 'italian_tl')
        cls.owner.profile.refresh_from_db()
        cls.owner.profile.italian_tl = cls.leader
        cls.owner.profile.save()
        team = Team.objects.create(name='N1 Team', code='N1T')
        for user in (cls.owner, cls.peer, cls.pm):
            user.profile.teams.add(team)
        ws = CalendarWorkspace.objects.create(
            name='N1 WS', code=f'ws-{uuid4().hex[:8]}', team=team, is_public=True,
        )
        cls.query = f'?workspace_ids={ws.id}&calendar=true&ignore_date_filter=true'
        day = business_today()
        while day.weekday() >= 5:
            day -= timedelta(days=1)
        cls.day = day.isoformat()
        cls.leave = LeaveRequest.objects.create(
            user=cls.owner, request_type='sick', start_date=day, end_date=day, reason='original',
        )
        cls.standby = StandbyLog.objects.create(user=cls.owner, date=day, hours=4, status='pending')

    def _leave(self, actor, method, **data):
        self.client.force_authenticate(User.objects.get(pk=actor.pk))
        return getattr(self.client, method)(f'{LEAVE}{self.leave.pk}/{self.query}', data, format='json')

    def _put_data(self):
        return {'request_type': 'sick', 'start_date': self.day, 'end_date': self.day, 'reason': 'changed'}

    def test_peers_and_pm_cannot_write_a_colleagues_leave(self):
        for actor in (self.peer, self.pm):
            for method, data in (('patch', {'reason': 'changed'}), ('put', self._put_data()), ('delete', {})):
                with self.subTest(actor=actor.username, method=method):
                    response = self._leave(actor, method, **data)
                    self.assertEqual(response.status_code, 404)
                    self.assertEqual(LeaveRequest.objects.get(pk=self.leave.pk).reason, 'original')

    def test_peer_and_pm_cannot_delete_a_colleagues_standby(self):
        for actor in (self.peer, self.pm):
            with self.subTest(actor=actor.username):
                self.client.force_authenticate(actor)
                response = self.client.delete(f'{STANDBY}{self.standby.pk}/{self.query}')
                self.assertEqual(response.status_code, 404)
                self.assertTrue(StandbyLog.objects.filter(pk=self.standby.pk).exists())

    def test_peer_can_still_read_on_the_calendar(self):
        self.client.force_authenticate(self.peer)
        for url, row in ((LEAVE, self.leave), (STANDBY, self.standby)):
            with self.subTest(url=url):
                listed = self.client.get(f'{url}{self.query}')
                self.assertIn(row.pk, {item['id'] for item in listed.data['results']})
                self.assertEqual(self.client.get(f'{url}{row.pk}/{self.query}').status_code, 200)

    def test_owner_leader_and_staff_still_write(self):
        for actor in (self.owner, self.leader, self.staff):
            with self.subTest(actor=actor.username):
                self.assertEqual(self._leave(actor, 'patch', reason=actor.username).status_code, 200)
                self.assertEqual(self._leave(actor, 'put', **self._put_data()).status_code, 200)
        self.assertEqual(self._leave(self.leader, 'delete').status_code, 204)

    def test_owner_deletes_own_leave_and_standby(self):
        self.assertEqual(self._leave(self.owner, 'delete').status_code, 204)
        response = self.client.delete(f'{STANDBY}{self.standby.pk}/{self.query}')
        self.assertEqual(response.status_code, 204)

    def test_leader_and_staff_still_decide(self):
        for actor, verb in ((self.leader, 'approve'), (self.staff, 'reject')):
            with self.subTest(actor=actor.username):
                self.client.force_authenticate(User.objects.get(pk=actor.pk))
                response = self.client.post(f'{LEAVE}{self.leave.pk}/{verb}/{self.query}', {})
                self.assertEqual(response.status_code, 200)
