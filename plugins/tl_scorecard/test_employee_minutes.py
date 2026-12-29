"""What an employee reads of their own 1-on-1, and what a squad reads of an absence
(owner rulings 2026-12-29)."""
from io import BytesIO
from zipfile import ZipFile

from django.utils import timezone

from plugins.tl_scorecard.models import Meeting, MeetingActionItem
from plugins.tl_scorecard.test_meeting_minutes_doors import MinutesDoorsBase
from plugins.tl_scorecard.test_meeting_visibility import API

# Everything a 1-on-1 holds beside its tasks.
NOT_FOR_THE_EMPLOYEE = ('Too many calls', 'Workload', 'pulse', 'Allocation', 'Standby', 'SECRET-MARK', 'PMNOTE-MARK')


class EmployeeTasksOnlyTests(MinutesDoorsBase):
    def _held_with_a_done_task(self):
        meeting = self._held()
        done = MeetingActionItem.objects.get()
        done.pk, done.text, done.status = None, 'Renew the certificate', 'closed'
        done.closed_in, done.closed_on = meeting, meeting.occurred_on
        done.save()
        url = f'{self.LIVE}{meeting.pk}/'
        revision = Meeting.objects.get(pk=meeting.pk).revision
        self.assertEqual(self._call(self.lm, 'post', f'{url}share/', {
            'revision': revision, 'expected_reader_id': self.pm.pk}).status_code, 200)
        return Meeting.objects.get(pk=meeting.pk)

    def _word_text(self, user, meeting):
        response = self._call(user, 'get', f'{API}meeting-word/{meeting.pk}/')
        self.assertEqual(response.status_code, 200)
        with ZipFile(BytesIO(response.content)) as archive:
            return archive.read('word/document.xml').decode()

    def _assert_tasks_only(self, text):
        for mark in NOT_FOR_THE_EMPLOYEE:
            self.assertNotIn(mark, text)

    def test_my_records_gives_only_done_and_next_tasks(self):
        meeting = self._held_with_a_done_task()
        summary, minutes = self._mine(self.employee, meeting)
        self.assertEqual(
            [minutes[key] for key in ('summary', 'attendance', 'sections')], [[], [], []])
        self.assertTrue(minutes['tasks_only'])
        self.assertEqual(set(minutes['header']), {'employee', 'line_manager'})
        self.assertEqual(
            sorted((item['text'], item['status']) for item in minutes['action_items']),
            [('Order laptop', 'Open'), ('Renew the certificate', 'Closed')])
        self._assert_tasks_only(summary + str(minutes))
        self.assertLess(summary.index('Done'), summary.index('Renew the certificate'))
        self.assertLess(summary.index('Next action points'), summary.index('Order laptop'))

    def test_the_pdf_and_word_of_an_employee_hold_tasks_only(self):
        meeting = self._held_with_a_done_task()
        status, payload = self._pdf(self.employee, meeting)
        self.assertEqual(status, 200)
        self.assertTrue(payload['minutes']['tasks_only'])
        self._assert_tasks_only(str(payload['minutes']))
        document = self._word_text(self.employee, meeting)
        self._assert_tasks_only(document)
        self.assertIn('Renew the certificate', document)
        self.assertIn('Next action points', document)

    def test_only_the_leader_who_held_it_is_named(self):
        meeting = self._held_with_a_done_task()
        published = meeting.published_minutes
        # A Manager's 1-on-1: the header names them as Manager, and the employee's Line Manager too.
        published['header'] = {
            'employee': 'mv_employee', 'manager': self.lm.username, 'line_manager': 'OTHER-LEADER'}
        Meeting.objects.filter(pk=meeting.pk).update(published_minutes=published)
        _summary, minutes = self._mine(self.employee, meeting)
        self.assertEqual(minutes['header'], {'employee': 'mv_employee', 'manager': self.lm.username})
        document = self._word_text(self.employee, meeting)
        self.assertIn(f'Manager: {self.lm.username}', document)
        self.assertNotIn('OTHER-LEADER', document + str(self._pdf(self.employee, meeting)[1]['minutes']))

    def test_the_author_and_the_pm_keep_everything(self):
        meeting = self._held_with_a_done_task()
        self.assertIn('Too many calls', str(self._author(meeting)))
        self.assertIn('Too many calls', self._word_text(self.lm, meeting))
        self._share_with(meeting, 'project_manager')
        self.assertIn('Too many calls', str(self._pm_detail(meeting)))

    def test_an_old_free_text_one_on_one_shows_no_text_to_the_employee(self):
        meeting = Meeting.objects.create(
            organizer=self.lm, counterparty=self.employee, meeting_type='one_on_one',
            occurred_on=timezone.localdate(), shared_at=timezone.now(), shared_summary='OLD-FREE-TEXT')
        summary, minutes = self._mine(self.employee, meeting)
        self.assertEqual((summary, minutes), ('', None))


class SquadAbsenceReasonTests(MinutesDoorsBase):
    def test_the_squad_reads_present_or_absent_without_the_reason(self):
        meeting = self._held('team_meeting')
        summary, minutes = self._mine(self.employee, meeting)
        absent = [row['status'] for row in minutes['attendance'] if (row['status'] or '').startswith('Absent')]
        self.assertEqual(absent, ['Absent'])
        self.assertNotIn('shift', (summary + str(minutes)).lower())
        _status, payload = self._pdf(self.employee, meeting)
        self.assertNotIn('shift', str(payload['minutes']['attendance']).lower())
