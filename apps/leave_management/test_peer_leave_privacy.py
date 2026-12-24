"""A colleague on a shared calendar learns that someone is on leave, never why or which kind."""
from uuid import uuid4

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from apps.dashboard.models.calendar import CalendarWorkspace
from apps.leave_management.models import LeaveRequest
from apps.permissions.services.role_service import assign_role
from apps.users.models import Team
from core.utils.timezone_local import business_today

LEAVE = '/api/leave-management/requests/'


class PeerLeavePrivacyTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner, cls.peer, cls.leader, cls.staff = (
            User.objects.create_user(username=f'pl_{name}', password='x', is_staff=name == 'staff')
            for name in ('owner', 'peer', 'leader', 'staff')
        )
        assign_role(cls.leader, 'italian_tl')
        cls.owner.profile.refresh_from_db()
        cls.owner.profile.italian_tl = cls.leader
        cls.owner.profile.save()
        team = Team.objects.create(name='PL Team', code='PLT')
        for user in (cls.owner, cls.peer):
            user.profile.teams.add(team)
        ws = CalendarWorkspace.objects.create(
            name='PL WS', code=f'ws-{uuid4().hex[:8]}', team=team, is_public=True,
        )
        cls.query = f'?workspace_ids={ws.id}&calendar=true&ignore_date_filter=true'
        day = business_today()
        cls.leave = LeaveRequest.objects.create(
            user=cls.owner, request_type='sick', start_date=day, end_date=day, reason='migraine',
        )

    def _get(self, actor, url):
        self.client.force_authenticate(User.objects.get(pk=actor.pk))
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        return response.data

    def _rows(self, actor, extra=''):
        return {row['id']: row for row in self._get(actor, f'{LEAVE}{self.query}{extra}')['results']}

    def test_colleague_sees_only_that_it_is_leave(self):
        listed = self._rows(self.peer)[self.leave.pk]
        detail = self._get(self.peer, f'{LEAVE}{self.leave.pk}/{self.query}')
        for row in (listed, detail):
            self.assertEqual(row['request_type'], 'leave')
            self.assertEqual(row['request_type_display'], 'Leave')
            self.assertEqual(row['reason'], '')
            self.assertIsNone(row['balance_id'])

    def test_colleague_cannot_probe_type_or_reason_by_filtering(self):
        for extra in ('&request_type=sick', '&search=migraine'):
            with self.subTest(extra=extra):
                self.assertNotIn(self.leave.pk, self._rows(self.peer, extra))

    def test_owner_leader_and_staff_keep_full_detail(self):
        for actor in (self.owner, self.leader, self.staff):
            with self.subTest(actor=actor.username):
                row = self._rows(actor)[self.leave.pk]
                self.assertEqual((row['request_type'], row['reason']), ('sick', 'migraine'))
                self.assertIn(self.leave.pk, self._rows(actor, '&search=migraine'))

    def test_colleague_gets_no_half_day_or_decision_fields(self):
        LeaveRequest.objects.filter(pk=self.leave.pk).update(
            request_type='vacation', is_half_day=True, half_day_period='morning',
            status='pending', rejection_reason='cover',
        )
        row = self._get(self.peer, f'{LEAVE}{self.leave.pk}/{self.query}')
        probe = self.client.get(f'{LEAVE}{self.leave.pk}/{self.query}&request_type=vacation')
        self.assertEqual(probe.status_code, 404)
        self.assertEqual(
            (row['request_type'], row['is_half_day'], row['half_day_period'], row['rejection_reason']),
            ('leave', False, None, ''),
        )

    def test_colleague_does_not_see_rejected_or_cancelled_leave(self):
        for decided in ('rejected', 'cancelled'):
            with self.subTest(status=decided):
                LeaveRequest.objects.filter(pk=self.leave.pk).update(status=decided)
                self.assertNotIn(self.leave.pk, self._rows(self.peer))
                self.client.force_authenticate(User.objects.get(pk=self.peer.pk))
                response = self.client.get(f'{LEAVE}{self.leave.pk}/{self.query}')
                self.assertEqual(response.status_code, 404)
                for actor in (self.owner, self.leader, self.staff):
                    self.assertIn(self.leave.pk, self._rows(actor))
