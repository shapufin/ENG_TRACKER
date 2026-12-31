"""The structured minutes and their PDF: who gets which version (LM meetings refactor, 5.0 and 5.2)."""
from datetime import date
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APIClient

from apps.permissions.models import UserRole
from apps.permissions.services.role_service import assign_role
from apps.plugins.models import PluginPermission
from apps.users.models import TeamMembership
from apps.users.services.pm_assignments import end_pm_assignment
from plugins.notifications.models import Notification
from plugins.tl_scorecard.models import Meeting, MeetingAttendee, MeetingShare
from plugins.tl_scorecard.test_meeting_live import ActionItemBase
from plugins.tl_scorecard.test_meeting_visibility import API, User

PRIVATE = ('SECRET-MARK', 'PMNOTE-MARK', 'published_minutes', 'revision')


@override_settings(PDF_RENDER_ORIGIN='http://print.internal:8080')
class MinutesDoorsBase(ActionItemBase):
    def _held(self, meeting_type='one_on_one', day=8, release=True):
        """A meeting with everything in it, given to the employee or the squad."""
        meeting = self._on(day, meeting_type)
        url = f'{self.LIVE}{meeting.pk}/'
        if meeting_type == 'one_on_one':
            body = {'sections': {'workload': ['Too many calls']},
                    'details': {'allocation_status': 'idle_risk', 'pulse_workload': 5}}
            self._call(self.lm, 'patch', f'{url}confidential/', {'revision': 0, 'key_signals': 'SECRET-MARK'})
        else:
            body = {'sections': {'priorities': ['Migration']}, 'pm_note': 'PMNOTE-MARK',
                    'attendance': [{'user': self.employee.pk, 'attended': False, 'absence_reason': 'shift'}]}
        self.assertEqual(self._patch({'revision': 0, **body}, url=url).status_code, 200)
        self._add(meeting, escalate=True, due_date='2026-12-20', owner=self.lm.pk)
        self.assertEqual(self._call(self.lm, 'post', f'{url}share/', {'revision': 1, 'expected_reader_id': self.pm.pk}).status_code, 200)
        if meeting_type == 'team_meeting' and release:
            self._release(meeting)
        return Meeting.objects.get(pk=meeting.pk)

    def _share_with(self, meeting, role, stop=False):
        door = 'stop-sharing' if stop else 'share-with'
        self.assertEqual(
            self._call(self.lm, 'post', f'{API}meetings/{meeting.pk}/{door}/', {'role': role, 'expected_reader_id': self.pm.pk}).status_code, 200)

    # Each door answers {summary, minutes} of one meeting, or None when it does not show it.
    def _mine(self, user, meeting):
        data = self._call(user, 'get', f'{API}my-records/').data
        rows = data['one_on_ones' if meeting.meeting_type == 'one_on_one' else 'team_meetings']
        return next(((row['summary'], row['minutes']) for row in rows if row['id'] == meeting.pk), None)

    def _pm_detail(self, meeting):
        response = self._call(self.pm, 'get', f'{API}pm/records/meeting/{meeting.pk}/')
        return (response.data['shared_summary'], response.data['minutes']) if response.status_code == 200 else None

    def _author(self, meeting):
        response = self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/minutes/')
        return (response.data['summary'], response.data['minutes'])

    def _pdf(self, user, meeting):
        """The status, and the payload the print page would get."""
        api = APIClient()
        api.force_authenticate(user)
        payload = []

        def render(url, **_kwargs):
            token = parse_qs(urlsplit(url).query)['token'][0]
            payload.append(APIClient().get('/api/exports/data/', {'token': token}).json())
            return b'PDF'

        with patch('apps.reports.export_views.render_url_to_pdf', side_effect=render):
            response = api.post(
                '/api/exports/pdf/', {'kind': 'tl_scorecard.meeting', 'params': {'meeting': meeting.pk}},
                format='json')
        self.response = response
        return response.status_code, payload[0] if payload else None


class StructuredMinutesTests(MinutesDoorsBase):
    def _partner(self, minutes):
        labels = [fact['label'] for fact in minutes['summary']]
        return 'Allocation' in labels, minutes['action_items'][0].get('escalate')

    def test_the_version_of_each_reader_of_a_one_on_one(self):
        meeting = self._held()
        self.assertEqual(self._mine(self.employee, meeting)[1]['action_items'], [
            {'text': 'Order laptop', 'owner': 'mv_lm', 'due_date': '2026-12-20', 'status': 'Open'}])
        for summary, minutes in (self._author(meeting),):
            self.assertEqual(summary, meeting.shared_summary)
            self.assertEqual(self._partner(minutes), (False, None))
            self.assertNotIn('escalate', minutes['action_items'][0])
            self.assertNotRegex(str(minutes), '(?i)idle')
        self.assertIsNone(self._pm_detail(meeting))
        self._share_with(meeting, 'project_manager')
        summary, minutes = self._pm_detail(meeting)
        self.assertEqual(summary, meeting.partner_summary)
        self.assertEqual(self._partner(minutes), (True, True))
        self.assertNotRegex(str(minutes), '|'.join(PRIVATE))
        self._share_with(meeting, 'project_manager', stop=True)
        self.assertIsNone(self._pm_detail(meeting))

    def test_the_version_of_each_reader_of_a_squad_meeting(self):
        meeting = self._held('team_meeting')
        for _summary, minutes in (self._mine(self.employee, meeting), self._author(meeting)):
            self.assertEqual(minutes['sections'], [
                {'key': 'priorities', 'heading': 'Priorities & Allocations', 'bullets': ['Migration']}])
            self.assertNotIn('escalate', minutes['action_items'][0])
            self.assertNotRegex(str(minutes), '|'.join(PRIVATE))
        self.assertTrue(self._pm_detail(meeting)[1]['action_items'][0]['escalate'])
        self._share_with(meeting, 'project_manager', stop=True)
        # A note alone lists the meeting for the PM, without its minutes.
        self.assertEqual(self._pm_detail(meeting), (None, None))

    def test_the_words_are_ready_to_show(self):
        minutes = self._mine(self.employee, self._held('team_meeting'))[1]
        self.assertEqual(minutes['attendance'], [
            {'name': 'mv_employee', 'role': None, 'status': 'Absent'},
            {'name': 'mv_hbpr', 'role': 'HBPR', 'status': None},
            {'name': 'mv_pm', 'role': 'Project Manager', 'status': None}])
        self.assertEqual(minutes['action_items'], [
            {'text': 'Order laptop', 'owner': 'mv_lm', 'due_date': '2026-12-20', 'status': 'Open'}])
        self.assertEqual((minutes['meeting_type'], minutes['date']), ('team_meeting', '2026-12-08'))
        self.assertIsNone(minutes['header']['team'])
        one_on_one = self._author(self._held())[1]
        self.assertEqual(one_on_one['summary'], [{'label': 'Workload pulse', 'value': '5/5 (5 = too much)'}])

    def test_the_text_and_the_view_say_the_same(self):
        for kind in ('one_on_one', 'team_meeting'):
            summary, minutes = self._author(self._held(kind))
            words = [f"{fact['label']}: {fact['value']}" for fact in minutes['summary']]
            words += [part for row in minutes['sections'] for part in (row['heading'], *row['bullets'])]
            words += [person['name'] for person in minutes['attendance']]
            words += [value for item in minutes['action_items'] for value in item.values()]
            words = ['20/12/2026' if word == '2026-12-20' else word for word in words]  # the page writes it itself
            for word in words:
                self.assertIn(word, summary)

    def test_never_the_live_text(self):
        meeting = self._held()
        self._patch({'revision': 1, 'sections': {'workload': ['Unshared edit']}}, url=f'{self.LIVE}{meeting.pk}/')
        for _summary, minutes in (self._author(meeting),):
            self.assertIn('Too many calls', str(minutes))
            self.assertNotIn('Unshared edit', str(minutes))

    def test_old_rows_and_unshared_meetings_have_none(self):
        self._allow_old_entries()
        old = self._meeting()
        summary, minutes = self._mine(self.employee, old)
        self.assertEqual((summary, minutes), ('', None))  # free text cannot be cut to tasks
        self._share_with(old, 'project_manager')
        self.assertEqual(self._pm_detail(old), (old.shared_summary, None))
        unshared = self._on(3)
        self.assertEqual(self._author(unshared), ('', None))

    def test_only_the_author_opens_the_door_of_the_author(self):
        meeting = self._held()
        for user in self._strangers():
            response = self._call(user, 'get', f'{self.LIVE}{meeting.pk}/minutes/')
            self.assertIn(response.status_code, (403, 404), user)


class MinutesPdfTests(MinutesDoorsBase):
    def test_a_reader_gets_the_version_of_their_door(self):
        meeting = self._held()
        self.assertEqual(self._pdf(self.employee, meeting)[1]['minutes'], self._mine(self.employee, meeting)[1])
        self.assertEqual(self._pdf(self.lm, meeting)[1]['minutes'], self._author(meeting)[1])
        self.assertEqual(self._pdf(self.pm, meeting)[0], 403)
        self._share_with(meeting, 'project_manager')
        status, payload = self._pdf(self.pm, meeting)
        self.assertEqual((status, payload['minutes']), (200, self._pm_detail(meeting)[1]))
        self.assertNotRegex(str(payload), '|'.join(PRIVATE))
        self._share_with(meeting, 'project_manager', stop=True)
        self.assertEqual(self._pdf(self.pm, meeting)[0], 403)

    def test_a_squad_meeting(self):
        meeting = self._held('team_meeting')
        status, payload = self._pdf(self.employee, meeting)
        self.assertEqual((status, payload['minutes']), (200, self._mine(self.employee, meeting)[1]))
        self.assertIn('meeting-minutes-2026-12-08.pdf', self.response['Content-Disposition'])
        self.assertEqual(self._pdf(self.pm, meeting)[0], 200)
        self._share_with(meeting, 'project_manager', stop=True)
        self.assertEqual(self._pdf(self.pm, meeting)[0], 403)  # the note alone opens no minutes
        # Sitting in the meeting opens nothing by itself.
        MeetingAttendee.objects.create(meeting=meeting, user=self.other_lm, attended=True)
        self.assertEqual(self._pdf(self.other_lm, meeting)[0], 403)

    def test_everybody_else_is_refused(self):
        for kind in ('one_on_one', 'team_meeting'):
            meeting = self._held(kind)
            if kind == 'team_meeting':
                self._share_with(meeting, 'project_manager', stop=True)
            for user in (self.staff, self.hbpr, self.pm, self.manager, self.other_lm):
                self.assertEqual(self._pdf(user, meeting)[0], 403, (kind, user))

    def test_a_project_manager_in_the_squad_reads_only_as_project_manager(self):
        # Meetings stored earlier, one in each form, list them as a member.
        self.pm.profile.albanian_tl = self.lm
        self.pm.profile.save()
        TeamMembership.objects.create(user_profile=self.pm.profile, team=self.team)
        squad, old = self._held('team_meeting'), self._meeting('team_meeting')
        for meeting in (squad, old):
            MeetingAttendee.objects.get_or_create(meeting=meeting, user=self.pm, defaults={'role': 'member'})
        self.assertEqual(self._call(self.pm, 'get', f'{API}my-records/').data['team_meetings'], [])
        self.assertEqual(self._pdf(self.pm, squad)[0], 200)
        self._share_with(squad, 'project_manager', stop=True)
        self.assertEqual(self._pdf(self.pm, squad)[0], 403)
        self.assertEqual(len(self._call(self.employee, 'get', f'{API}my-records/').data['team_meetings']), 2)
        again = self._call(
            self.lm, 'post', f'{API}meetings/{squad.pk}/share-with/',
            {'role': 'project_manager', 'expected_reader_id': self.pm.pk})
        self.assertEqual(again.status_code, 400)  # a released report is not granted by hand
        self.assertEqual(self._pdf(self.pm, squad)[0], 403)
        # The PM page is their door, also now: My Records stays closed.
        self.assertEqual(self._call(self.pm, 'get', f'{API}my-records/').data['team_meetings'], [])

    def test_no_alert_calls_a_project_manager_a_squad_member(self):
        self.pm.profile.albanian_tl = self.lm
        self.pm.profile.save()
        TeamMembership.objects.create(user_profile=self.pm.profile, team=self.team)
        self._held('team_meeting')
        self.assertTrue(Notification.objects.filter(user=self.employee).exists())
        # Their one alert is the Project Manager's.
        self.assertEqual(
            list(Notification.objects.filter(user=self.pm).values_list('link', flat=True)),
            [f'/pm/meetings?meeting={Meeting.objects.get().pk}'])

    def test_access_ends_with_the_pairing_the_role_the_team_and_the_grant(self):
        meeting, squad = self._held(), self._held('team_meeting')
        self._share_with(meeting, 'project_manager')
        self.assertEqual(self._pdf(self.pm, meeting)[0], 200)
        UserRole.objects.filter(user=self.pm).delete()
        self.assertEqual(self._pdf(User.objects.get(pk=self.pm.pk), meeting)[0], 403)
        assign_role(self.pm, 'project_manager')
        end_pm_assignment(self.pairing, effective_to=date(2026, 12, 14), actor=self.staff)
        self.assertEqual(self._pdf(User.objects.get(pk=self.pm.pk), meeting)[0], 403)
        self.assertEqual(self._pdf(self.employee, squad)[0], 200)
        self.employee.profile.albanian_tl = self.other_lm
        self.employee.profile.save()
        self.employee = User.objects.get(pk=self.employee.pk)
        self.assertEqual(self._pdf(self.employee, squad)[0], 403)
        self.assertEqual(self._pdf(self.employee, meeting)[0], 200)  # their own minutes stay theirs

    def test_the_hbpr_prints_no_one_on_one_even_with_a_left_over_share(self):
        meeting = self._held()
        MeetingShare.objects.create(meeting=meeting, reader=self.hbpr, shared_by=self.lm, role='hbpr')
        self.assertEqual(self._pdf(self.hbpr, meeting)[0], 403)

    def test_the_author_needs_their_page(self):
        # Their page asks for the plugin right; without it the PDF is closed as well.
        meeting = self._held()
        self.assertEqual(self._pdf(self.lm, meeting)[0], 200)
        PluginPermission.objects.filter(plugin_name='tl_scorecard', action='view').delete()
        cache.clear()
        fresh = User.objects.get(pk=self.lm.pk)
        self.assertEqual(self._call(fresh, 'get', f'{self.LIVE}{meeting.pk}/minutes/').status_code, 403)
        self.assertEqual(self._pdf(fresh, meeting)[0], 403)
        self.assertEqual(self._pdf(self.employee, meeting)[0], 200)

    def test_access_that_ends_between_the_check_and_the_file_name(self):
        meeting = self._held()
        with patch('plugins.tl_scorecard.export_kinds.minutes_audience', side_effect=['employee', None, None]):
            self.assertEqual(self._pdf(self.employee, meeting)[0], 403)

    def test_what_has_no_minutes_has_no_pdf(self):
        self._allow_old_entries()
        unshared, old = self._on(3), self._meeting()
        for user, meeting in ((self.lm, unshared), (self.lm, old), (self.employee, old)):
            self.assertEqual(self._pdf(user, meeting)[0], 403)
        meeting = self._held()
        MeetingShare.objects.all().delete()
        Meeting.objects.filter(pk=meeting.pk).delete()
        self.assertEqual(self._pdf(self.lm, meeting)[0], 403)
        api = APIClient()
        api.force_authenticate(self.lm)
        for params in ({}, {'meeting': 'x'}, {'meeting': 0}, {'meeting': 2**70}):
            response = api.post(
                '/api/exports/pdf/', {'kind': 'tl_scorecard.meeting', 'params': params}, format='json')
            self.assertEqual(response.status_code, 400, params)
