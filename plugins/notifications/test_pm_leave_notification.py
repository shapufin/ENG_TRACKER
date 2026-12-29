"""PR3 Task 4: the paired Project Manager hears when their Line Manager asks for leave."""
from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.leave_management.models import LeaveBalance, LeaveRequest
from apps.permissions.services.role_service import assign_role
from apps.users.services.pm_assignments import assign_pm
from core.utils.clock_testing import pin_clock
from core.utils.timezone_local import business_today
from plugins.notifications.models import Notification, NotificationEventTypeConfig

User = get_user_model()
EVENT = 'line_manager_leave_submitted'
URL = '/api/leave-management/requests/'
WEEK = {'start_date': '2026-12-07', 'end_date': '2026-12-11', 'request_type': 'vacation', 'reason': 't'}


def _user(name, *roles, **kwargs):
    user = User.objects.create_user(name, password='x', first_name=name.title(), **kwargs)
    for role in roles:
        assign_role(user, role)
    return user


class PmLeaveNotificationTests(TestCase):
    def setUp(self):
        from plugins.notifications import signals

        self.addCleanup(pin_clock(date(2026, 11, 25)))
        signals.connect()
        self.api = APIClient()
        self.admin = _user('pmn_admin', is_staff=True)
        self.manager = _user('pmn_manager', 'italian_tl')
        self.lm = _user('pmn_lm', 'albanian_tl')
        self.pm = _user('pmn_pm', 'project_manager')
        self.emp = _user('pmn_emp')
        self.lm.profile.italian_tl = self.manager
        self.lm.profile.save()
        self.emp.profile.albanian_tl = self.lm
        self.emp.profile.save()
        for person in (self.lm, self.emp):
            LeaveBalance.objects.create(
                user=person, leave_type='vacation', year=2026, total_days=25,
                accrual_start_date=date(2000, 1, 1),
            )
        assign_pm(line_manager=self.lm, project_manager=self.pm, effective_from=business_today(), actor=self.admin)

    def _submit(self, person):
        self.api.force_authenticate(user=person)
        response = self.api.post(URL, WEEK, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data['id']

    def _pm_notes(self):
        return Notification.objects.filter(user=self.pm)

    def test_paired_line_manager_submits_and_the_pm_is_notified_once(self):
        self._submit(self.lm)
        notes = self._pm_notes()
        self.assertEqual(notes.count(), 1)
        note = notes.get()
        self.assertEqual(note.title, 'Line Manager leave to review')
        self.assertEqual(note.link, '/pm/leave')
        self.assertIn('Pmn_Lm', note.message)

    def test_the_manager_keeps_the_team_alert(self):
        self._submit(self.lm)
        self.assertTrue(
            Notification.objects.filter(user=self.manager, title='Action Required: New Leave Request').exists()
        )

    def test_a_resubmission_after_an_edit_notifies_with_resubmitted_wording(self):
        leave_id = self._submit(self.lm)
        self.api.force_authenticate(user=self.manager)
        self.api.post(f'{URL}{leave_id}/approve/', {}, format='json')
        self.api.force_authenticate(user=self.lm)
        response = self.api.patch(f'{URL}{leave_id}/', {'reason': 'changed', 'end_date': '2026-12-10'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(LeaveRequest.objects.get(pk=leave_id).status, 'pending')
        self.assertTrue(self._pm_notes().filter(title='Line Manager leave resubmitted').exists())

    def test_an_employee_submission_never_reaches_the_pm(self):
        self._submit(self.emp)
        self.assertFalse(self._pm_notes().exists())

    def test_an_inactive_pm_gets_nothing_and_nothing_fails(self):
        self.pm.is_active = False
        self.pm.save(update_fields=['is_active'])
        self._submit(self.lm)
        self.assertFalse(self._pm_notes().exists())

    def test_the_admin_kill_switch_silences_it(self):
        NotificationEventTypeConfig.objects.create(event_type=EVENT, is_enabled=False)
        self._submit(self.lm)
        self.assertFalse(self._pm_notes().exists())

    def test_a_raw_save_sends_nothing(self):
        from django.db.models.signals import post_save

        leave = LeaveRequest(
            user=self.lm, start_date=date(2026, 12, 14), end_date=date(2026, 12, 14),
            request_type='sick', reason='x',
        )
        leave._skip_notifications = True
        leave.save()
        del leave._skip_notifications
        post_save.send(sender=LeaveRequest, instance=leave, created=True, raw=True)
        self.assertFalse(self._pm_notes().exists())

    def _withdraw(self, leave_id, actor=None):
        self.api.force_authenticate(user=actor or self.lm)
        response = self.api.delete(f'{URL}{leave_id}/')
        self.assertEqual(response.status_code, 204, getattr(response, 'data', None))

    def test_withdrawing_a_pending_request_tells_the_pm_without_type_or_reason(self):
        self._withdraw(self._submit(self.lm))
        note = self._pm_notes().get(title='Line Manager leave withdrawn')
        self.assertEqual(note.link, '/pm/leave')
        self.assertIn('Pmn_Lm', note.message)
        self.assertNotIn('vacation', note.message.lower())

    def test_deleting_a_decided_request_tells_the_pm_nothing_more(self):
        leave_id = self._submit(self.lm)
        self.api.force_authenticate(user=self.pm)
        self.api.post(f'{URL}{leave_id}/approve/', {}, format='json')
        self._withdraw(leave_id, actor=self.admin)
        self.assertFalse(self._pm_notes().filter(title='Line Manager leave withdrawn').exists())

    def test_an_employee_withdrawal_never_reaches_the_pm(self):
        self._withdraw(self._submit(self.emp), actor=self.emp)
        self.assertFalse(self._pm_notes().exists())

    def test_a_delete_marked_silent_sends_nothing(self):
        leave = LeaveRequest.objects.get(pk=self._submit(self.lm))
        leave._skip_notifications = True
        leave.delete()
        self.assertFalse(self._pm_notes().filter(title='Line Manager leave withdrawn').exists())

    def test_preferences_offer_the_pm_category_only_to_pms(self):
        def keys(person):
            self.api.force_authenticate(user=person)
            response = self.api.get('/api/plugins/notifications/notifications/preferences/')
            self.assertEqual(response.status_code, 200, response.data)
            rows = response.data if isinstance(response.data, list) else response.data.get('results', response.data)
            return {row['event_type'] for row in rows}

        self.assertIn(EVENT, keys(self.pm))
        self.assertIn('line_manager_leave_withdrawn', keys(self.pm))
        self.assertNotIn(EVENT, keys(self.lm))
        self.assertNotIn(EVENT, keys(self.emp))
