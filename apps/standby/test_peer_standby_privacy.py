"""A colleague on a shared calendar learns who is on standby, never the notes about it."""
from uuid import uuid4

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from apps.dashboard.models.calendar import CalendarWorkspace
from apps.permissions.services.role_service import assign_role
from apps.standby.models import StandbyLog
from apps.users.models import Team
from core.utils.timezone_local import business_today

STANDBY = '/api/standby/logs/'
NOTES = ('description', 'evidence', 'rejection_reason')


class PeerStandbyPrivacyTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner, cls.peer, cls.leader, cls.staff = (
            User.objects.create_user(username=f'ps_{name}', password='x', is_staff=name == 'staff')
            for name in ('owner', 'peer', 'leader', 'staff')
        )
        assign_role(cls.leader, 'italian_tl')
        cls.owner.profile.refresh_from_db()
        cls.owner.profile.italian_tl = cls.leader
        cls.owner.profile.save()
        team = Team.objects.create(name='PS Team', code='PST')
        for user in (cls.owner, cls.peer, cls.leader, cls.staff):
            user.profile.teams.add(team)
        ws = CalendarWorkspace.objects.create(
            name='PS WS', code=f'ws-{uuid4().hex[:8]}', team=team, is_public=True,
        )
        cls.query = f'?workspace_ids={ws.id}&calendar=true&ignore_date_filter=true'
        cls.log = StandbyLog.objects.create(
            user=cls.owner, date=business_today(), hours=4, description='oncall-note',
            evidence='ticket-77', status='rejected', rejection_reason='not-agreed',
        )

    def _get(self, actor, url):
        self.client.force_authenticate(User.objects.get(pk=actor.pk))
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        return response.data

    def _rows(self, actor, extra=''):
        return {row['id']: row for row in self._get(actor, f'{STANDBY}{self.query}{extra}')['results']}

    def test_colleague_sees_the_shift_without_notes(self):
        listed = self._rows(self.peer)[self.log.pk]
        detail = self._get(self.peer, f'{STANDBY}{self.log.pk}/{self.query}')
        for row in (listed, detail):
            self.assertEqual([row[name] for name in NOTES], ['', '', ''])
            self.assertEqual(float(row['hours']), 4.0)

    def test_colleague_cannot_probe_notes_by_searching(self):
        for term in ('oncall-note', 'ticket-77'):
            with self.subTest(term=term):
                self.assertNotIn(self.log.pk, self._rows(self.peer, f'&search={term}'))

    def test_owner_leader_and_staff_keep_the_notes(self):
        for actor in (self.owner, self.leader, self.staff):
            with self.subTest(actor=actor.username):
                row = self._rows(actor)[self.log.pk]
                self.assertEqual([row[name] for name in NOTES], ['oncall-note', 'ticket-77', 'not-agreed'])
                self.assertIn(self.log.pk, self._rows(actor, '&search=oncall-note'))
