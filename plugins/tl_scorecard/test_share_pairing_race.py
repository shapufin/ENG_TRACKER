"""A share and a change of the pairing at the same moment: one waits for the other.

PostgreSQL only (the CI ``backend-postgres`` job): SQLite ignores row locks. Both orders are held
open on purpose, so the test proves the waiting instead of hoping that two threads collide.
"""
import threading
from datetime import date, timedelta
from unittest import skipUnless
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection, connections, transaction
from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.permissions.models import Role
from apps.permissions.services.role_service import assign_role
from apps.plugins.services.permission_manifest import sync_plugin_permission_manifest
from apps.users.services.pm_assignments import assign_pm
from core.plugins.registry import plugin_registry
from core.utils.clock_testing import pin_clock
from plugins.tl_scorecard import meeting_access
from plugins.tl_scorecard.meeting_access import can_read_shared_meeting
from plugins.tl_scorecard.models import Meeting, MeetingShare, TeamMeetingDetail
from plugins.tl_scorecard.test_meeting_visibility import API

User = get_user_model()
DAY = date(2026, 12, 15)
BLOCKED = 1.0  # seconds after which the other side counts as waiting


class RaceBase(TransactionTestCase):
    """A paired Line Manager with one employee, and requests that run in their own threads."""

    def setUp(self):
        cache.clear()
        # An earlier TransactionTestCase flush removes the roles and permissions seeded by migrations.
        plugin = plugin_registry.get_plugin('tl_scorecard')
        rules = plugin.get_permission_manifest().values()
        named = {code for rule in rules for key in ('roles', 'denied_roles', 'denial_override_roles')
                 for code in rule.get(key, [])}
        for code in named | {'project_manager', 'albanian_tl', 'employee'}:
            Role.objects.get_or_create(code=code, defaults={'name': code})
        sync_plugin_permission_manifest(plugin)
        self.addCleanup(pin_clock(DAY))
        self.staff = User.objects.create_user(username='race_staff', password='pw', is_staff=True)
        self.old_pm, self.new_pm = self._user('race_pm', 'project_manager'), self._user('race_pm2', 'project_manager')
        self.lm = self._user('race_lm', 'albanian_tl')
        self.employee = self._user('race_employee', 'employee')
        self.employee.profile.albanian_tl = self.lm
        self.employee.profile.save()
        assign_pm(project_manager=self.old_pm, line_manager=self.lm, effective_from=DAY - timedelta(days=5),
                  actor=self.staff)

    def _user(self, username, role):
        user = User.objects.create_user(username=username, password='pw')
        assign_role(user, role)
        return user

    def _post(self, path, body):
        api = APIClient()
        api.force_authenticate(User.objects.get(pk=self.lm.pk))
        return api.post(f'{API}{path}', body, format='json')

    def _thread(self, work):
        """``work`` in a thread with its own connection; (thread, finished, what it answered)."""
        finished, answer = threading.Event(), {}

        def run():
            try:
                answer['value'] = work()
            except Exception as error:  # shown by the assertion of the test
                answer['error'] = repr(error)
            finally:
                connections.close_all()
                finished.set()
        thread = threading.Thread(target=run)
        thread.start()
        self.addCleanup(thread.join, 10)
        return thread, finished, answer


@skipUnless(connection.vendor == 'postgresql', 'row locks are only real on PostgreSQL')
class SharePairingRaceTests(RaceBase):
    def _squad(self):
        meeting = Meeting.objects.create(
            meeting_type='team_meeting', organizer=self.lm, occurred_on=DAY, template_version=1,
            sections={'priorities': ['Migration']})
        TeamMeetingDetail.objects.create(meeting=meeting)
        return meeting, lambda: self._post(
            f'live-meetings/{meeting.pk}/share/', {'revision': 0, 'expected_reader_id': self.old_pm.pk})

    def _one_on_one(self):
        meeting = Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.lm, counterparty=self.employee, occurred_on=DAY,
            shared_summary='Text', shared_at=timezone.now())
        return meeting, lambda: self._post(f'meetings/{meeting.pk}/share-with/', {
            'role': 'project_manager', 'expected_reader_id': self.old_pm.pk})

    def _pair(self):
        assign_pm(project_manager=self.new_pm, line_manager=self.lm, effective_from=DAY, actor=self.staff)

    def _pairing_waits(self, make):
        meeting, share = make()
        inside, go = threading.Event(), threading.Event()
        self.addCleanup(go.set)
        give = meeting_access.grant_to

        def held(*args):
            inside.set()
            go.wait(10)
            return give(*args)
        with patch.object(meeting_access, 'grant_to', held), \
                patch('plugins.tl_scorecard.viewsets.records.grant_to', held):
            sharing, _done, shared = self._thread(share)
            self.assertTrue(inside.wait(10), shared)
            pairing, paired, outcome = self._thread(self._pair)
            self.assertFalse(paired.wait(BLOCKED), 'the pairing did not wait for the share')
            go.set()
            sharing.join(10)
            pairing.join(10)
        self.assertEqual(outcome, {'value': None})
        self.assertEqual(shared['value'].status_code, 200, shared)
        # The share was for the Project Manager of that moment. The change opens nothing.
        self.assertEqual(MeetingShare.objects.get(meeting=meeting).reader, self.old_pm)
        for user in (self.old_pm, self.new_pm):
            self.assertFalse(can_read_shared_meeting(user, meeting))

    def test_a_change_of_the_pairing_waits_for_the_share(self):
        self._pairing_waits(self._squad)

    def test_a_change_of_the_pairing_waits_for_a_share_by_hand(self):
        self._pairing_waits(self._one_on_one)

    def _share_waits(self, make):
        meeting, share = make()
        inside, go = threading.Event(), threading.Event()
        self.addCleanup(go.set)

        def pair():
            with transaction.atomic():
                self._pair()
                inside.set()
                go.wait(10)
        pairing, _done, outcome = self._thread(pair)
        self.assertTrue(inside.wait(10), outcome)
        sharing, shared_done, shared = self._thread(share)
        self.assertFalse(shared_done.wait(BLOCKED), 'the share did not wait for the pairing')
        go.set()
        pairing.join(10)
        sharing.join(10)
        self.assertEqual(outcome, {'value': None})
        self.assertEqual(shared['value'].status_code, 409, shared)
        self.assertFalse(MeetingShare.objects.filter(meeting=meeting).exists())

    def test_a_share_waits_for_the_change_of_the_pairing_and_is_refused(self):
        self._share_waits(self._squad)

    def test_a_share_by_hand_waits_for_the_change_of_the_pairing_and_is_refused(self):
        self._share_waits(self._one_on_one)
