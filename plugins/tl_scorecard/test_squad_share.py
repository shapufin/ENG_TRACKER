"""One Share gives squad minutes to the squad, its HBPR and the paired Project Manager
(owner ruling, 2026-12-28). Nothing else grants anything, and a 1-on-1 stays by hand.
"""
from datetime import date, timedelta
from unittest.mock import patch

from django.utils import timezone

from apps.permissions.services.role_service import assign_role
from apps.users.services.pm_assignments import assign_pm, end_pm_assignment
from apps.users.services.pm_scope import current_pm_id
from plugins.notifications.models import Notification
from plugins.tl_scorecard import meeting_access
from plugins.tl_scorecard.models import Meeting, MeetingShare
from plugins.tl_scorecard.test_meeting_live import DAY
from plugins.tl_scorecard.test_meeting_visibility import API, MEETINGS
from plugins.tl_scorecard.test_squad_meeting import SquadBase


class SquadShareTests(SquadBase):
    def setUp(self):
        super().setUp()
        self.meeting = self._squad_meeting()
        # A meeting started before squad reports were released by time: still shared by hand.
        Meeting.objects.filter(pk=self.meeting.pk).update(release_due_at=None)
        self.url = f'{self.LIVE}{self.meeting.pk}/'
        self.revision = 0
        self._write('Migration')

    def _write(self, text):
        saved = self._call(self.lm, 'patch', self.url, {
            'revision': self.revision, 'sections': {'priorities': [text]}})
        self.assertEqual(saved.status_code, 200, saved.data)
        self.revision = saved.data['revision']

    def _share(self, **extra):
        """The page names the Project Manager of today, so that is who it confirms."""
        body = {'revision': self.revision, 'expected_reader_id': current_pm_id(self.lm), **extra}
        return self._call(self.lm, 'post', f'{self.url}share/', body)

    def _shared(self, **extra):
        response = self._share(**extra)
        self.assertEqual(response.status_code, 200, response.data)

    def _pm_reads(self, user=None):
        response = self._call(user or self.pm, 'get', f'{API}pm/records/meeting/{self.meeting.pk}/')
        return response.data['shared_summary'] if response.status_code == 200 else None

    def _active(self):
        return list(MeetingShare.objects.filter(
            meeting=self.meeting, stopped_at__isnull=True).values_list('reader_id', 'role', 'shared_by_id'))

    def _pair(self, day=15):
        newer = self._user('ss_pm2', 'project_manager')
        assign_pm(project_manager=newer, line_manager=self.lm, effective_from=date(2026, 12, day), actor=self.staff)
        return newer

    def _alerts(self, user):
        return Notification.objects.filter(user=user, link=f'/pm/meetings?meeting={self.meeting.pk}').count()

    def test_the_first_share_opens_the_minutes_for_the_squad_the_hbpr_and_the_pm(self):
        self._shared()
        self.assertEqual(self._active(), [(self.pm.pk, 'project_manager', self.lm.pk)])
        self.assertIn('Migration', self._pm_reads())
        self.assertIn('Migration', str(self._call(self.employee, 'get', f'{API}my-records/').data['team_meetings']))
        self.assertIn('Migration', str(self._call(self.hbpr, 'get', f'{MEETINGS}{self.meeting.pk}/').data))
        self.assertEqual(self._alerts(self.pm), 1)
        readers = self._call(self.lm, 'get', f'{MEETINGS}{self.meeting.pk}/readers/').data
        self.assertIsNotNone(readers['project_manager']['shared_at'])

    def test_nobody_else_gets_them(self):
        other_pm = self._user('ss_other_pm', 'project_manager')
        assign_pm(project_manager=other_pm, line_manager=self.other_lm, effective_from=date(2026, 12, 1),
                  actor=self.staff)
        hr = self._user('ss_hr', 'hr')
        self._shared()
        self.assertIsNone(self._pm_reads(other_pm))
        for user in (other_pm, hr, self.other_lm, self.manager, self.employee):
            self.assertNotEqual(self._call(user, 'get', f'{MEETINGS}{self.meeting.pk}/').status_code, 200, user)
            self.assertIsNone(self._pm_reads(user), user)

    def test_sharing_again_keeps_one_grant_and_one_alert_and_gives_the_new_text(self):
        self._shared()
        self._write('Upgrade')
        self.assertNotIn('Upgrade', self._pm_reads())
        self._shared()
        self.assertIn('Upgrade', self._pm_reads())
        self.assertEqual(MeetingShare.objects.count(), 1)
        self.assertEqual(self._alerts(self.pm), 1)

    def test_without_a_pairing_the_squad_still_gets_them(self):
        self.pairing.delete()
        self._shared(expected_reader_id=None)
        self.assertEqual(self._active(), [])
        self.assertTrue(self._call(self.employee, 'get', f'{API}my-records/').data['team_meetings'])

    def test_a_pm_who_left_since_the_confirmation_does_not_block_the_squad(self):
        self.pairing.delete()
        self._shared(expected_reader_id=self.pm.pk)
        self.assertEqual(self._active(), [])

    def test_a_replaced_pm_loses_them_and_the_new_one_waits_for_the_next_share(self):
        self._shared()
        newer = self._pair()
        self.assertIsNone(self._pm_reads())
        self.assertIsNone(self._pm_reads(newer))  # a pairing change grants nothing
        self._shared()
        self.assertEqual(self._active(), [(newer.pk, 'project_manager', self.lm.pk)])
        self.assertIn('Migration', self._pm_reads(newer))
        self.assertIsNone(self._pm_reads())

    def test_a_pm_other_than_the_one_confirmed_must_be_confirmed_first(self):
        newer = self._pair()
        for confirmed in (self.pm.pk, None):
            response = self._share(expected_reader_id=confirmed)
            self.assertEqual(response.status_code, 409, response.data)
            self.assertNotIn('current', response.data)
        self.meeting.refresh_from_db()
        self.assertEqual((self.meeting.shared_at, self._active()), (None, []))
        self._shared(expected_reader_id=newer.pk)
        self.assertEqual(self._active(), [(newer.pk, 'project_manager', self.lm.pk)])

    def test_a_page_that_names_nobody_must_be_confirmed_first(self):
        response = self._call(self.lm, 'post', f'{self.url}share/', {'revision': self.revision})
        self.assertEqual(response.status_code, 409, response.data)
        self.meeting.refresh_from_db()
        self.assertEqual((self.meeting.shared_at, self._active()), (None, []))
        self.pairing.delete()
        response = self._call(self.lm, 'post', f'{self.url}share/', {'revision': self.revision})
        self.assertEqual(response.status_code, 200, response.data)

    def _repair(self, *, publish):
        """Shared this morning, unpaired since yesterday, and the same person paired again today."""
        self._shared()
        MeetingShare.objects.update(shared_at=timezone.now() - timedelta(hours=3))
        end_pm_assignment(self.pairing, effective_to=date(2026, 12, 14), actor=self.staff)
        if publish:
            self._write('Unpaired text')
            self._shared()
            self.assertEqual(self._active(), [])
        assign_pm(project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 15), actor=self.staff)

    def test_minutes_published_while_unpaired_stay_closed_after_a_pairing_on_the_same_day(self):
        self._repair(publish=True)
        self.assertIsNone(self._pm_reads())
        self._shared()
        self.assertIn('Unpaired text', self._pm_reads())

    def test_a_pairing_made_again_on_the_same_day_reopens_nothing(self):
        self._repair(publish=False)
        self.assertIsNone(self._pm_reads())
        self._shared()
        self.assertEqual(len(self._active()), 1)
        self.assertIn('Migration', self._pm_reads())

    def _pairing_ends_meanwhile(self):
        """Another request ends the pairing between finding the reader and giving them the minutes."""
        found = meeting_access.paired_reader

        def and_ends(meeting):
            reader = found(meeting)
            self.pairing.delete()
            return reader
        return patch.object(meeting_access, 'paired_reader', and_ends)

    def test_a_pairing_that_ends_during_the_share_is_a_conflict_and_saves_nothing(self):
        with self._pairing_ends_meanwhile():
            self.assertEqual(self._share().status_code, 409)
        self.meeting.refresh_from_db()
        self.assertEqual((self.meeting.shared_at, self._active()), (None, []))

    def test_the_share_waits_for_a_pairing_being_written(self):
        order = []
        found = meeting_access.paired_reader
        with patch('plugins.tl_scorecard.meeting_release.lock_person', side_effect=lambda pk: order.append(pk)), \
                patch.object(meeting_access, 'paired_reader', side_effect=lambda m: order.append('reader') or found(m)):
            self._shared()
        self.assertEqual(order, [self.lm.pk, 'reader'])

    def test_the_readers_say_whether_the_note_can_be_read(self):
        path = f'{MEETINGS}{self.meeting.pk}/readers/'
        self.assertIsNone(self._call(self.lm, 'get', path).data['pm_note_error'])
        Meeting.objects.filter(pk=self.meeting.pk).update(occurred_on=date(2026, 12, 14))
        self._pair()
        data = self._call(self.lm, 'get', path).data
        self.assertIsNotNone(data['project_manager'])
        self.assertIn('paired after this meeting', data['pm_note_error'])

    def test_a_grant_of_an_earlier_pairing_is_replaced(self):
        self._shared()
        MeetingShare.objects.update(shared_at=timezone.now().replace(year=2025))
        self.assertIsNone(self._pm_reads())
        self._shared()
        self.assertEqual(len(self._active()), 1)
        self.assertIn('Migration', self._pm_reads())

    def test_a_stopped_grant_comes_back_only_with_an_explicit_share(self):
        self._shared()
        self._call(self.lm, 'post', f'{MEETINGS}{self.meeting.pk}/stop-sharing/', {'role': 'project_manager'})
        self._write('Later')
        self._call(self.lm, 'get', self.url)
        self.assertIsNone(self._pm_reads())
        self._shared()
        self.assertIn('Later', self._pm_reads())

    def test_reading_and_saving_grant_nothing_and_earlier_minutes_are_not_opened(self):
        Meeting.objects.filter(pk=self.meeting.pk).update(shared_at=timezone.now(), shared_summary='Early')
        self._call(self.lm, 'get', self.url)
        self._call(self.lm, 'get', f'{MEETINGS}{self.meeting.pk}/readers/')
        self._write('Later')
        self.assertEqual(self._active(), [])
        self.assertIsNone(self._pm_reads())

    def test_a_refused_share_grants_nothing(self):
        self._write('')
        self.assertEqual(self._share().status_code, 400)
        self._write('Migration')
        self.assertEqual(self._share(revision=0).status_code, 409)
        with patch('plugins.tl_scorecard.meeting_live.is_year_closed', return_value=True):
            self.assertEqual(self._share().status_code, 400)
        self.assertFalse(MeetingShare.objects.exists())

    def test_the_note_stays_separate(self):
        saved = self._call(self.lm, 'patch', self.url, {'revision': self.revision, 'pm_note': 'NOTE-MARK'})
        self.revision = saved.data['revision']
        self.assertEqual(self._active(), [])  # a note alone opens no minutes
        self._shared()
        self.assertNotIn('NOTE-MARK', self._pm_reads())
        for user in (self.employee, self.hbpr):
            path = f'{API}my-records/' if user == self.employee else f'{MEETINGS}{self.meeting.pk}/'
            self.assertNotIn('NOTE-MARK', str(self._call(user, 'get', path).data))

    def test_a_manager_without_a_pm_shares_with_their_squad(self):
        report = self._user('ss_report', 'employee', italian_tl=self.manager)
        started = self._squad(self.manager)
        url = f"{self.LIVE}{started.data['id']}/"
        self._call(self.manager, 'patch', url, {'revision': 0, 'sections': {'priorities': ['Plan']}})
        self.assertEqual(self._call(self.manager, 'post', f'{url}share/', {'revision': 1}).status_code, 200)
        self.assertTrue(self._call(report, 'get', f'{API}my-records/').data['team_meetings'])
        self.assertFalse(MeetingShare.objects.exists())


class OtherSharesTests(SquadBase):
    def test_a_one_on_one_still_waits_for_the_share_by_hand(self):
        started = self._start().data
        url = f"{self.LIVE}{started['id']}/"
        self._call(self.lm, 'patch', url, {'revision': 0, 'sections': {'workload': ['Calls']}})
        self.assertEqual(self._call(self.lm, 'post', f'{url}share/', {'revision': 1}).status_code, 200)
        self.assertFalse(MeetingShare.objects.exists())

    def _old_share(self, user, meeting_type, **confirmed):
        meeting = self._meeting(meeting_type, shared_at=None, occurred_on=DAY)
        response = self._call(user, 'post', f'{MEETINGS}{meeting.pk}/share/', {'summary': 'Text', **confirmed})
        self.assertEqual(response.status_code, 200, response.data)
        return [row.reader_id for row in MeetingShare.objects.filter(meeting=meeting)]

    def test_an_old_squad_meeting_follows_the_same_rule_for_its_holder_only(self):
        assign_role(self.staff, 'admin')
        self.assertEqual(self._old_share(self.lm, 'team_meeting', expected_reader_id=self.pm.pk), [self.pm.pk])
        # Only who held it decides about the Project Manager.
        self.assertEqual(self._old_share(self.staff, 'team_meeting'), [])
        for kind in ('one_on_one', 'tl_sync'):
            self.assertEqual(self._old_share(self.lm, kind), [])

    def _old_squad(self):
        meeting = self._meeting('team_meeting', shared_at=None, shared_summary='', occurred_on=DAY)

        def share(**confirmed):
            return self._call(
                self.lm, 'post', f'{MEETINGS}{meeting.pk}/share/', {'summary': 'Text', **confirmed}).status_code

        def state():
            meeting.refresh_from_db()
            return meeting.shared_summary, meeting.shared_at, meeting.shares.filter(stopped_at__isnull=True).count()
        return share, state

    def test_an_old_squad_meeting_needs_the_confirmed_project_manager_too(self):
        share, state = self._old_squad()
        for confirmed in ({}, {'expected_reader_id': None}, {'expected_reader_id': self.employee.pk},
                          {'expected_reader_id': str(self.pm.pk)}):
            self.assertEqual(share(**confirmed), 409, confirmed)
            self.assertEqual(state(), ('', None, 0))
        self.pairing.delete()
        self.assertEqual((share(), share(expected_reader_id=None)), (200, 200))

    def test_an_old_squad_meeting_shared_again_without_a_pairing_ends_the_grant(self):
        share, state = self._old_squad()
        self.assertEqual(share(expected_reader_id=self.pm.pk), 200)
        self.assertEqual(state()[2], 1)
        self.pairing.delete()
        self.assertEqual(share(expected_reader_id=None), 200)
        self.assertEqual(state()[2], 0)

    def _one_on_one_by_hand(self):
        started = self._start().data
        url = f"{self.LIVE}{started['id']}/"
        self._call(self.lm, 'patch', url, {'revision': 0, 'sections': {'workload': ['Calls']}})
        self._call(self.lm, 'post', f'{url}share/', {'revision': 1})
        return started['id']

    def _by_hand(self, meeting_id):
        given = self._call(self.lm, 'post', f'{MEETINGS}{meeting_id}/share-with/', {
            'role': 'project_manager', 'expected_reader_id': self.pm.pk})
        self.assertEqual(given.status_code, 200, given.data)

    def test_a_one_on_one_share_does_not_reopen_after_a_pairing_made_again_the_same_day(self):
        meeting_id = self._one_on_one_by_hand()

        def reads():
            return self._call(self.pm, 'get', f'{API}pm/records/meeting/{meeting_id}/').status_code == 200
        self._by_hand(meeting_id)
        self.assertTrue(reads())
        MeetingShare.objects.update(shared_at=timezone.now() - timedelta(hours=3))
        end_pm_assignment(self.pairing, effective_to=date(2026, 12, 14), actor=self.staff)
        assign_pm(project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 15), actor=self.staff)
        self.assertFalse(reads())
        readers = self._call(self.lm, 'get', f'{MEETINGS}{meeting_id}/readers/').data
        self.assertIsNone(readers['project_manager']['shared_at'])
        self._by_hand(meeting_id)
        self.assertTrue(reads())
        self.assertEqual(MeetingShare.objects.filter(stopped_at__isnull=True).count(), 1)

    def test_a_share_by_hand_waits_for_a_pairing_being_written(self):
        meeting_id, order = self._one_on_one_by_hand(), []
        found = meeting_access.paired_reader
        with patch('plugins.tl_scorecard.viewsets.records.lock_person', side_effect=lambda pk: order.append(pk)), \
                patch('plugins.tl_scorecard.viewsets.records.paired_reader',
                      side_effect=lambda *a: order.append('reader') or found(*a)):
            self._by_hand(meeting_id)
        self.assertEqual(order[:2], [self.lm.pk, 'reader'])

    def test_a_one_on_one_shared_again_without_a_pairing_keeps_the_grant_by_hand(self):
        started = self._start().data
        url = f"{self.LIVE}{started['id']}/"
        self._call(self.lm, 'patch', url, {'revision': 0, 'sections': {'workload': ['Calls']}})
        self._call(self.lm, 'post', f'{url}share/', {'revision': 1})
        given = self._call(self.lm, 'post', f"{MEETINGS}{started['id']}/share-with/", {
            'role': 'project_manager', 'expected_reader_id': self.pm.pk})
        self.assertEqual(given.status_code, 200, given.data)
        self.assertNotIn('pm_note_error', given.data)
        self.pairing.delete()
        self.assertEqual(self._call(self.lm, 'post', f'{url}share/', {'revision': 1}).status_code, 200)
        self.assertTrue(MeetingShare.objects.filter(stopped_at__isnull=True).exists())
