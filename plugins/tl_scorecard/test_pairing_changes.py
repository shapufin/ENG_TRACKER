"""Pairing changes, moves and deactivation: nothing breaks, nobody new reads old text.

The rules are in ``docs/lm-meetings.md`` under "When people or pairings change".
"""
from datetime import date, datetime, timezone as dt_timezone
from io import BytesIO
from unittest.mock import patch

from django.utils import timezone
from openpyxl import load_workbook
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role, revoke_role
from apps.users.services.hbpr_assignments import end_assignment, reassign_assignment
from apps.users.services.pm_assignments import assign_pm
from apps.users.services.user_creation import leader_link_changed, record_leader_link_change

from plugins.notifications.models import Notification

from . import leader_moves, meeting_plans, reminders
from .meeting_access import can_read_shared_meeting
from .meeting_minutes import build_minutes
from .models import (
    HbprGovernanceEvidence,
    MeetingActionItem,
    MeetingPlan,
    MeetingShare,
    OneOnOnePlan,
)
from .notification_types import HbprCadenceEvidenceRecorded
from .test_meeting_visibility import API, MEETINGS, MeetingReadersBase
from .testing import squad_plans

PM = f'{API}pm/'


def at(day):
    return datetime(2026, 12, day, 10, tzinfo=dt_timezone.utc)


class PairingBase(MeetingReadersBase):
    def setUp(self):
        super().setUp()
        # A suite booted on an empty database skips the plugin's ready().
        before = len(leader_link_changed.receivers)
        leader_moves.connect()
        if len(leader_link_changed.receivers) > before:
            self.addCleanup(leader_moves.disconnect)

    def _pair(self, pm, day):
        return assign_pm(
            project_manager=pm, line_manager=self.lm, effective_from=date(2026, 12, day), actor=self.staff)

    def _share(self, meeting, day=10):
        return MeetingShare.objects.create(
            meeting=meeting, reader=self.pm, shared_by=self.lm, role='project_manager', shared_at=at(day))

    def _move(self, field, new):
        old = getattr(self.employee.profile, f'{field}_id')
        with self.captureOnCommitCallbacks(execute=True):
            record_leader_link_change(None, self.employee.profile, field, old, new.pk if new else None)
            setattr(self.employee.profile, field, new)
            self.employee.profile.save()


class PmReadsFromTheStartOfThePairingTests(PairingBase):
    def _records(self, user):
        response = self._get(user, f'{PM}records/', type='meeting')
        self.assertEqual(response.status_code, 200)
        return {row['record_id']: row for row in response.data['results']}

    def test_new_pm_does_not_read_a_note_written_for_the_previous_one(self):
        old = self._meeting('team_meeting', pm_note='OLDNOTE', occurred_on='2026-12-09')
        newer = self._user('pc_pm2', 'project_manager')
        self._pair(newer, 11)
        fresh = self._meeting('team_meeting', pm_note='FRESHNOTE', occurred_on='2026-12-11')

        self.assertEqual(set(self._records(newer)), {fresh.pk})
        self.assertEqual(self._get(newer, f'{PM}records/meeting/{old.pk}/').status_code, 404)
        self.assertEqual(self._get(newer, f'{PM}records/', search='oldnote').data['count'], 0)
        self.assertEqual(self._get(newer, f'{PM}meeting-totals/').data['notes'], 1)
        book = load_workbook(BytesIO(self._get(newer, f'{PM}records/export/').content))
        self.assertNotIn('OLDNOTE', str(list(book.active.values)))

    def test_a_returning_pm_does_not_get_earlier_shares_back(self):
        # Entered on its first day, as in the app: the fixture enters every pairing "today".
        type(self.pairing).objects.filter(pk=self.pairing.pk).update(created_at=at(1))
        squad = self._meeting('team_meeting', pm_note='', template_version=1, sections={})
        single = self._meeting('one_on_one', pm_note='OLDNOTE', template_version=1, sections={})
        for meeting in (squad, single):
            meeting.refresh_from_db()
            meeting.published_minutes = build_minutes(meeting)
            meeting.save(update_fields=['published_minutes'])
            self._share(meeting)
        self.assertTrue(can_read_shared_meeting(self.pm, single))

        self._pair(self._user('pc_pm2', 'project_manager'), 11)
        self._pair(self.pm, 13)

        self.assertEqual(self._records(self.pm), {})
        for meeting in (squad, single):
            self.assertFalse(can_read_shared_meeting(self.pm, meeting))
            self.assertEqual(self._get(self.pm, f'{PM}records/meeting/{meeting.pk}/').status_code, 404)
        api = APIClient()
        api.force_authenticate(self.lm)
        readers = api.get(f'{MEETINGS}{single.pk}/readers/').data
        self.assertIsNone(readers['project_manager']['shared_at'])
        self.assertEqual(readers['active_grant_roles'], ['project_manager'])
        # Stop and share again opens it: the share is then newer than the entry of the pairing.
        MeetingShare.objects.filter(meeting=single).update(shared_at=timezone.now())
        self.assertTrue(can_read_shared_meeting(self.pm, single))


class LeaderMoveTests(PairingBase):
    def test_returning_to_a_line_manager_does_not_reopen_shares(self):
        meeting = self._meeting('one_on_one')
        share = self._share(meeting)
        self._move('albanian_tl', self.other_lm)
        self._move('albanian_tl', self.lm)
        share.refresh_from_db()
        self.assertIsNotNone(share.stopped_at)
        self.assertFalse(can_read_shared_meeting(self.pm, meeting))

    def _manager_plan(self):
        self._move('italian_tl', self.manager)
        return OneOnOnePlan.objects.create(
            leader=self.manager, employee=self.employee, cadence='weekly', effective_from=date(2026, 12, 1))

    def test_a_manager_change_ends_the_previous_managers_plan(self):
        plan = self._manager_plan()
        self._move('italian_tl', self._user('pc_manager2', 'italian_tl'))
        self.assertFalse(OneOnOnePlan.objects.filter(pk=plan.pk).exists())

    def test_a_manager_who_still_leads_the_person_directly_keeps_the_plan(self):
        assign_role(self.manager, 'albanian_tl')
        self._move('albanian_tl', self.manager)
        plan = self._manager_plan()
        self._move('italian_tl', None)
        self.assertTrue(OneOnOnePlan.objects.filter(pk=plan.pk).exists())

    def test_open_actions_of_a_moved_or_deactivated_person_can_still_be_closed(self):
        meeting = self._meeting('one_on_one', template_version=1)
        item = MeetingActionItem.objects.create(
            leader=self.lm, employee=self.employee, owner=self.employee, opened_in=meeting, text='Follow up')
        self._move('albanian_tl', self.other_lm)
        self.employee.is_active = False
        self.employee.save(update_fields=['is_active'])
        api = APIClient()
        api.force_authenticate(self.lm)
        self.assertEqual(api.get(f'{API}live-meetings/overview/').status_code, 200)
        listed = api.get(f'{API}action-items/')
        self.assertEqual(listed.status_code, 200)
        rows = listed.data['results'] if 'results' in listed.data else listed.data
        self.assertTrue(rows[0]['owner_name'])
        closed = api.post(
            f'{API}action-items/{item.pk}/close/', {'meeting': meeting.pk, 'revision': item.revision},
            format='json')
        self.assertEqual(closed.status_code, 200, closed.data)


class PlanReminderTests(PairingBase):
    def test_no_squad_or_manager_meeting_reminder_once_no_longer_a_line_manager(self):
        for kind, extra in (('team_meeting', {}), ('tl_sync', {'counterparty': self.manager})):
            MeetingPlan.objects.create(
                leader=self.lm, meeting_type=kind, cadence='weekly', effective_from=date(2026, 12, 1), **extra)
        self.assertEqual(meeting_plans.process_meeting_plan_reminders(date(2026, 12, 15)), 1)
        # The same person now leads the employee as Manager only.
        self._move('albanian_tl', None)
        assign_role(self.lm, 'italian_tl')
        with patch('apps.permissions.services.role_service._assert_no_active_hbpr_assignment'), \
                patch('apps.permissions.services.role_service._assert_no_active_pm_assignment'):
            revoke_role(self.lm, 'albanian_tl')
        self._move('italian_tl', self.lm)

        self.assertEqual(meeting_plans.process_meeting_plan_reminders(date(2026, 12, 15)), 0)
        self.assertEqual({row['status'] for row in meeting_plans.plan_payloads(self.lm)}, {'inactive'})


class HbprChangeTests(PairingBase):
    def setUp(self):
        super().setUp()
        self.assignment.cadence = 'weekly'
        self.assignment.save(update_fields=['cadence'])
        squad_plans()

    def _reassign(self, day=11):
        newer = self._user('pc_hbpr2', 'hbpr')
        return newer, reassign_assignment(
            albanian_tl=self.lm, new_hbpr=newer, effective_from=date(2026, 12, day), actor=self.staff)

    def test_no_cadence_reminder_about_a_deactivated_person(self):
        self.assertEqual(reminders.process_cadence_reminders(date(2026, 12, 15)), 1)
        Notification.objects.all().delete()
        type(self.hbpr).objects.filter(pk=self.hbpr.pk).update(is_active=False)
        reminders.process_cadence_reminders(date(2026, 12, 15))
        self.assertEqual(set(Notification.objects.values_list('user_id', flat=True)), {self.lm.pk})
        type(self.lm).objects.filter(pk=self.lm.pk).update(is_active=False)
        self.assertEqual(reminders.process_cadence_reminders(date(2026, 12, 15)), 0)

    def test_an_ended_assignment_stops_the_hbpr_alert_only(self):
        end_assignment(assignment=self.assignment, effective_to=date(2026, 12, 12), actor=self.staff)
        Notification.objects.all().delete()
        self.assertEqual(reminders.process_cadence_reminders(date(2026, 12, 15)), 1)
        self.assertEqual(set(Notification.objects.values_list('user_id', flat=True)), {self.lm.pk})

    def test_editing_old_evidence_does_not_alert_the_previous_hbpr(self):
        evidence = HbprGovernanceEvidence.objects.create(
            assignment=self.assignment, kind='cadence_meeting', occurred_on=date(2026, 12, 8),
            recorded_by=self.lm)
        recipients = HbprCadenceEvidenceRecorded().recipients
        self.assertEqual(list(recipients({'instance': evidence})), [self.hbpr])
        self._reassign()
        evidence.refresh_from_db()
        self.assertEqual(list(recipients({'instance': evidence})), [])

    def test_squad_minutes_follow_the_current_hbpr_and_evidence_pages_still_open(self):
        meeting = self._meeting('team_meeting')
        HbprGovernanceEvidence.objects.create(
            assignment=self.assignment, kind='cadence_meeting', occurred_on=date(2026, 12, 8),
            recorded_by=self.lm)
        newer, _ = self._reassign()
        self.assertEqual(self._get(self.hbpr, f'{MEETINGS}{meeting.pk}/').status_code, 404)
        self.assertEqual(self._get(newer, f'{MEETINGS}{meeting.pk}/').status_code, 200)
        for user in (self.hbpr, newer, self.lm):
            self.assertEqual(self._get(user, f'{API}hbpr-evidence/').status_code, 200)
