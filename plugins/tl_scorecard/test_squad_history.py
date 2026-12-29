"""Squad meeting history, the read-only earlier entries, the year-end pack and the reminders
after the partnership log became the squad meeting (owner ruling 2026-12-27).

Today is Tuesday 15 December 2026.
"""
import csv
import json
from datetime import date
from io import BytesIO, StringIO

from openpyxl import load_workbook

from apps.users.models.hbpr import HbprAlbanianTlAssignment
from apps.users.services.hbpr_assignments import end_assignment, reassign_assignment
from plugins.notifications.models import Notification

from . import signals
from .meeting_plans import process_meeting_plan_reminders
from .models import HbprGovernanceEvidence, Meeting, MeetingAttendee, MeetingPlan, MeetingPlanSkip
from .reminders import process_cadence_reminders
from .test_squad_cadence import TODAY, _at, _Base
from .testing import payload_text, report_payload

API = '/api/plugins/tl_scorecard/'
HISTORY = f'{API}squad-meetings/'
EVIDENCE = f'{API}hbpr-evidence/'
PRIVATE = ('secret-notes', 'secret-pm-note', 'secret-partner', 'secret-minutes', 'secret-link', 'secret-reason')


class _History(_Base):
    def setUp(self):
        super().setUp()
        self.former = self._user('sh_former', 'hbpr')
        self.old_assignment = HbprAlbanianTlAssignment.objects.create(
            hbpr=self.former, albanian_tl=self.lm, cadence='monthly',
            effective_from=date(2026, 1, 1), effective_to=date(2026, 6, 30))
        self.assignment = self._assignment(effective_from=date(2026, 7, 1), cadence='monthly')
        self.old_row = self._row(
            self.old_assignment, date(2026, 5, 4), shared_summary='former-text',
            action_items='former-actions', reference_url='https://example.test/secret-link')
        self.row = self._row(self.assignment, date(2026, 11, 2), shared_summary='current-text')
        self.meeting = Meeting.objects.create(
            meeting_type='team_meeting', organizer=self.lm, occurred_on=date(2026, 12, 1),
            shared_at=_at(date(2026, 12, 1)), shared_summary='minutes-text', notes='secret-notes',
            pm_note='secret-pm-note', partner_summary='secret-partner',
            published_minutes={'note': 'secret-minutes'})
        MeetingAttendee.objects.create(meeting=self.meeting, user=self.report, role='member', attended=True)
        self.unshared = self._squad(date(2026, 12, 8), shared=False)
        self.skip = MeetingPlanSkip.objects.create(
            leader=self.lm, meeting_type='team_meeting', slot_date=date(2026, 11, 16), reason='secret-reason')

    def _history(self, user, **params):
        response = self._api(user).get(HISTORY, params)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def _keys(self, user, **params):
        return [(row['source'], row['id']) for row in self._history(user, **params)['results']]


class PublishedAttendanceTests(_Base):
    """Readers of template minutes see attendance as last shared; the organizer sees it live."""

    def setUp(self):
        super().setUp()
        self._assignment()
        response = self._api(self.lm).post(f'{API}live-meetings/start/', {'meeting_type': 'team_meeting'}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.live = f'{API}live-meetings/{response.data["id"]}/'
        self.pk = response.data['id']
        self.revision = response.data['revision']
        # A meeting started before squad reports were released by time: the HBPR reads each share.
        Meeting.objects.filter(pk=self.pk).update(release_due_at=None)

    def _save(self, **changes):
        response = self._api(self.lm).patch(self.live, {'revision': self.revision, **changes}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.revision = response.data['revision']
        return response.data

    def _attend(self, attended, reason=''):
        self._save(attendance=[{'user': self.report.id, 'attended': attended, 'absence_reason': reason}])

    def _share(self):
        response = self._api(self.lm).post(f'{self.live}share/', {'revision': self.revision}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(response.data['edited_since_share'])

    def _member(self, attendees):
        return [(a['user'], a['attended'], a['absence_reason']) for a in attendees if a['role'] == 'member']

    def _seen(self, user):
        """The member rows through the detail, the list and the CSV download."""
        api = self._api(user)
        detail = self._member(api.get(f'{API}meetings/{self.pk}/').data['attendees'])
        listed = next(r for r in api.get(f'{API}meetings/').data['results'] if r['id'] == self.pk)
        self.assertEqual(self._member(listed['attendees']), detail)
        csv_text = api.get(f'{API}meetings/', {'file_format': 'csv'}).content.decode('utf-8-sig')
        row = next(r for r in csv.DictReader(StringIO(csv_text)) if r['id'] == str(self.pk))
        self.assertEqual(self._member(json.loads(row['attendees'])), detail)
        return detail

    def test_hbpr_sees_only_published_attendance(self):
        self._attend(True)
        for user in (self.hbpr, self.staff):
            self.assertEqual(self._seen(user), [])
        self.assertEqual(self._seen(self.lm), [(self.report.id, True, '')])
        self._save(sections={'priorities': ['A point']})
        self._share()
        self._attend(False, 'leave')  # autosaved, not shared again
        published = [(self.report.id, True, '')]
        for user in (self.hbpr, self.staff):
            self.assertEqual(self._seen(user), published)
        history = self._api(self.hbpr).get(HISTORY).data['results'][0]
        self.assertEqual(self._member(history['attendance']), published)
        self.assertEqual(self._seen(self.lm), [(self.report.id, False, 'leave')])
        self._share()
        self.assertEqual(self._seen(self.hbpr), [(self.report.id, False, 'leave')])

    def test_the_role_listed_is_the_one_shared(self):
        self._attend(True)
        self._save(sections={'priorities': ['A point']})
        self._share()
        MeetingAttendee.objects.filter(meeting=self.pk, user=self.report).update(role='observer')
        self.assertEqual(self._member(self._api(self.hbpr).get(f'{API}meetings/{self.pk}/').data['attendees']),
                         [(self.report.id, True, '')])

    def test_a_copy_without_identifiers_is_not_matched_by_name(self):
        self._attend(True)
        self._save(sections={'priorities': ['A point']})
        self._share()
        meeting = Meeting.objects.get(pk=self.pk)
        for row in meeting.published_minutes['attendance']:
            del row['user']
        meeting.save(update_fields=['published_minutes'])
        attendees = self._api(self.hbpr).get(f'{API}meetings/{self.pk}/').data['attendees']
        self.assertEqual(self._member(attendees), [(None, True, '')])
        self.assertFalse(self._api(self.lm).get(self.live).data['edited_since_share'])


class HistoryTests(_History):
    def test_the_line_manager_reads_both_sources_and_skips_newest_first(self):
        self.assertEqual(self._keys(self.lm), [
            ('meeting', self.meeting.id), ('skipped', self.skip.id),
            ('earlier', self.row.id), ('earlier', self.old_row.id)])

    def test_the_year_filters_every_source_and_is_validated(self):
        older = self._row(self.old_assignment, date(2025, 3, 3))
        self.assertIn(('earlier', older.id), self._keys(self.lm))
        self.assertEqual(self._keys(self.lm, year=2025), [('earlier', older.id)])
        self.assertEqual(self._history(self.lm, year=2026)['count'], 4)
        self.assertEqual(self._keys(self.lm, year=2024), [])
        for year in ('x', '0', '99999', '-1'):
            self.assertEqual(self._api(self.lm).get(HISTORY, {'year': year}).status_code, 400, year)

    def test_the_evidence_list_takes_several_kinds(self):
        epr = HbprGovernanceEvidence.objects.create(
            assignment=self.assignment, kind='epr_mid_year', occurred_on=date(2026, 7, 1), reporting_year=2026,
            recorded_by=self.lm)

        def ids(kind):
            return {r['id'] for r in self._api(self.hbpr).get(EVIDENCE, {'kind': kind}).data['results']}

        self.assertEqual(ids('epr_mid_year,epr_year_end'), {epr.id})
        self.assertEqual(ids('cadence_meeting'), {self.row.id})

    def test_rows_carry_only_the_shared_fields(self):
        rows = {(r['source'], r['id']): r for r in self._history(self.lm)['results']}
        meeting = rows['meeting', self.meeting.id]
        self.assertEqual(
            set(meeting), {'source', 'id', 'date', 'leader', 'leader_name', 'status', 'attendance',
                           'shared_summary', 'action_items', 'cancel_reason'})
        self.assertEqual(
            (meeting['date'], meeting['status'], meeting['shared_summary'], meeting['leader']),
            ('2026-12-01', 'held', 'minutes-text', self.lm.id))
        self.assertEqual(
            [(a['user'], a['attended']) for a in meeting['attendance']], [(self.report.id, True)])
        earlier = rows['earlier', self.old_row.id]
        self.assertEqual(
            (earlier['attendance'], earlier['shared_summary'], earlier['action_items']),
            (None, 'former-text', 'former-actions'))
        self.assertEqual(rows['skipped', self.skip.id]['cancel_reason'], 'secret-reason')

    def test_no_private_field_leaves(self):
        for user in (self.hbpr, self.former):
            body = payload_text(self._history(user))
            for secret in PRIVATE:
                self.assertNotIn(secret, body)
        body = payload_text(self._history(self.lm))
        for secret in PRIVATE[:-1]:
            self.assertNotIn(secret, body)

    def test_a_new_hbpr_reads_no_old_text_of_the_previous_one(self):
        self.assertEqual(self._keys(self.hbpr), [
            ('meeting', self.meeting.id), ('skipped', self.skip.id), ('earlier', self.row.id)])
        data = self._history(self.hbpr)
        self.assertNotIn('former-', payload_text(data))
        skipped = data['results'][1]
        self.assertEqual(
            (skipped['date'], skipped['status'], skipped['shared_summary'], skipped['cancel_reason'],
             skipped['attendance']), ('2026-11-16', 'skipped', '', '', None))

    def test_the_former_hbpr_still_reads_their_own_entries_and_nothing_else(self):
        self.assertEqual(self._keys(self.former), [('earlier', self.old_row.id)])

    def test_staff_read_everything_shared(self):
        self.assertEqual(len(self._keys(self.staff)), 4)

    def test_other_leaders_read_nothing_of_this_one(self):
        other = self._user('sh_other_lm', 'albanian_tl')
        other_hbpr = self._user('sh_other_hbpr', 'hbpr')
        self.assertEqual(self._keys(other), [])
        self.assertEqual(self._keys(other_hbpr), [])

    def test_pm_squad_member_and_plain_employee_are_refused(self):
        pm = self._user('sh_pm', 'project_manager')
        for user in (pm, self.report, self._user('sh_plain', 'employee')):
            self.assertEqual(self._api(user).get(HISTORY).status_code, 403, user)

    def test_invalid_pack_year_returns_400(self):
        api = self._api(self.lm)
        huge = '9' * 30
        good = {'assignment': self.assignment.id, 'year': 2026}
        for bad in ({'year': 0}, {'year': 10000}, {'year': 'x'}, {'year': huge}, {'assignment': huge},
                    {'assignment': 0}, {'year': ''}):
            response = api.get(f'{EVIDENCE}year-end-pack/', {**good, **bad})
            self.assertEqual(response.status_code, 400, bad)
        for leader in (huge, '0', 'x'):
            self.assertEqual(api.get(HISTORY, {'leader': leader}).status_code, 400, leader)
        for year in (2000, 2100):
            self.assertEqual(api.get(f'{EVIDENCE}year-end-pack/', {**good, 'year': year}).status_code, 200, year)

    def test_it_is_paged_and_filtered_by_leader(self):
        data = self._history(self.lm, page_size=3, page=2)
        self.assertEqual((data['count'], [r['id'] for r in data['results']]), (4, [self.old_row.id]))
        self.assertEqual(self._history(self.staff, leader=self.report.id)['count'], 0)
        self.assertEqual(self._api(self.lm).get(HISTORY, {'leader': 'x'}).status_code, 400)


class ReadOnlyEarlierEntryTests(_History):
    def test_earlier_entries_cannot_be_created(self):
        response = self._api(self.lm).post(EVIDENCE, {
            'assignment': self.assignment.id, 'kind': 'cadence_meeting', 'occurred_on': '2026-12-14',
        }, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(HbprGovernanceEvidence.objects.count(), 2)

    def test_earlier_entries_cannot_be_edited_or_turned_into_epr_rows(self):
        for body in ({'shared_summary': 'x'}, {'kind': 'epr_mid_year', 'reporting_year': 2026}):
            response = self._api(self.lm).patch(f'{EVIDENCE}{self.row.id}/', body, format='json')
            self.assertEqual(response.status_code, 400, body)
        self.row.refresh_from_db()
        self.assertEqual((self.row.kind, self.row.shared_summary), ('cadence_meeting', 'current-text'))

    def test_epr_entries_are_unchanged_but_cannot_become_meetings(self):
        api = self._api(self.lm)
        created = api.post(EVIDENCE, {
            'assignment': self.assignment.id, 'kind': 'epr_mid_year', 'reporting_year': 2026,
            'occurred_on': '2026-12-14'}, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        url = f'{EVIDENCE}{created.data["id"]}/'
        self.assertEqual(api.patch(url, {'shared_summary': 'x'}, format='json').status_code, 200)
        self.assertEqual(
            api.patch(url, {'kind': 'cadence_meeting', 'reporting_year': None}, format='json').status_code, 400)


class YearEndPackTests(_History):
    def _pack(self, user, assignment):
        response = self._api(user).get(f'{EVIDENCE}year-end-pack/', {'assignment': assignment.id, 'year': 2026})
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def test_both_sources_count_within_the_assignment_dates(self):
        self._squad(date(2026, 3, 2))  # the earlier assignment's
        self._plan(cadence='weekly', effective_from=date(2026, 7, 1))
        pack = self._pack(self.lm, self.assignment)
        self.assertEqual(
            [(r['source'], r['occurred_on']) for r in pack['meetings']],
            [('earlier', '2026-11-02'), ('meeting', '2026-12-01')])
        self.assertEqual(
            [(r['source'], r['occurred_on'], r['cancel_reason']) for r in pack['cancelled_meetings']],
            [('skipped', '2026-11-16', 'secret-reason')])
        self.assertEqual((pack['cadence_held'], pack['cadence_cancelled']), (2, 1))
        # A current assignment is measured against the plan, not the stored cadence.
        self.assertEqual((pack['assignment']['cadence'], pack['cadence_expected']), ('weekly', 24))

    def test_an_ended_assignment_keeps_its_stored_cadence_and_shows_no_minutes_to_its_former_hbpr(self):
        march = self._squad(date(2026, 3, 2))
        march.shared_summary = 'march-minutes'
        march.save()
        self._plan(cadence='weekly')
        pack = self._pack(self.former, self.old_assignment)
        self.assertEqual((pack['assignment']['cadence'], pack['cadence_expected']), ('monthly', 6))
        self.assertEqual(pack['cadence_held'], 2)
        self.assertEqual([r['shared_summary'] for r in pack['meetings']], ['', 'former-text'])
        self.assertEqual(self._pack(self.lm, self.old_assignment)['meetings'][0]['shared_summary'], 'march-minutes')

    def test_the_hbpr_reads_only_the_date_of_a_skip(self):
        pack = self._pack(self.hbpr, self.assignment)
        self.assertNotIn('secret-', payload_text(pack))
        self.assertEqual([r['occurred_on'] for r in pack['cancelled_meetings']], ['2026-11-16'])
        self.assertEqual(pack['meetings'][-1]['shared_summary'], 'minutes-text')


class ReportExportTests(_History):
    def _entries(self, user):
        data = report_payload(user, leader_id=self.lm.id, month=TODAY, scope='year')
        return data['hbpr_evidence']

    def test_the_line_manager_exports_both_sources(self):
        rows = self._entries(self.lm)
        self.assertEqual(
            [r['occurred_on'] for r in rows], ['2026-12-01', '2026-11-16', '2026-11-02', '2026-05-04'])
        self.assertEqual(
            (rows[0]['kind_display'], rows[0]['shared_summary']), ('Squad Meeting', 'minutes-text'))
        self.assertEqual(
            (rows[1]['kind_display'], rows[1]['status'], rows[1]['cancel_reason']),
            ('Squad Meeting', 'skipped', 'secret-reason'))

    def test_an_hbpr_exports_only_their_own_dates(self):
        self._squad(date(2026, 3, 2))
        rows = self._entries(self.hbpr)
        self.assertEqual([r['occurred_on'] for r in rows], ['2026-12-01', '2026-11-16', '2026-11-02'])
        for secret in PRIVATE:
            self.assertNotIn(secret, payload_text(rows))

    def test_the_workbook_sheet_is_renamed(self):
        response = self._api(self.lm).get(f'{API}export/', {'file_format': 'xlsx', 'leader_id': self.lm.id})
        self.assertEqual(response.status_code, 200)
        book = load_workbook(BytesIO(response.content))
        sheet = book['Squad Meetings and EPR']
        self.assertEqual(sheet['A1'].value, 'Squad Meetings and EPR participation')
        self.assertIn('Skipped', [c for row in sheet.iter_rows(values_only=True) for c in row])


class SquadReminderTests(_Base):
    """One squad alert per slot: due to the Line Manager, overdue to them and today's HBPR."""

    def setUp(self):
        super().setUp()
        signals.connect()
        self.assignment = self._assignment(effective_from=date(2026, 12, 1))

    def _run(self):
        with self.captureOnCommitCallbacks(execute=True):
            process_cadence_reminders()
            process_meeting_plan_reminders()

    def _alerts(self, user):
        return list(Notification.objects.filter(user=user).exclude(
            title__icontains='assigned').values_list('title', 'message'))

    def test_one_due_alert_for_the_line_manager(self):
        self._plan(effective_from=date(2026, 12, 8))
        self._run()
        self._run()
        self.assertEqual(self._alerts(self.lm), [(
            'Squad Meeting due today',
            'Your Squad Meeting is due today. Start the squad meeting, or skip it with a reason.')])
        self.assertEqual(self._alerts(self.hbpr), [])

    def test_overdue_reaches_the_line_manager_and_todays_hbpr_once_per_leader_and_slot(self):
        self._plan(effective_from=date(2026, 12, 1))
        self._run()
        self.assertEqual([t for t, _ in self._alerts(self.lm)], ['Squad Meeting overdue'])
        self.assertEqual([t for t, _ in self._alerts(self.hbpr)], ['Squad Meeting overdue'])
        newer = self._user('sr_newer', 'hbpr')
        reassign_assignment(
            albanian_tl=self.lm, new_hbpr=newer, effective_from=date(2026, 12, 11), actor=self.staff)
        self._run()
        self.assertEqual([t for t, _ in self._alerts(self.lm)], ['Squad Meeting overdue'])
        self.assertEqual([t for t, _ in self._alerts(newer)], ['Squad Meeting overdue'])

    def test_a_line_manager_without_an_hbpr_is_still_reminded(self):
        end_assignment(assignment=self.assignment, effective_to=date(2026, 12, 10), actor=self.staff)
        self._plan(effective_from=date(2026, 12, 8))
        self._run()
        self.assertEqual([t for t, _ in self._alerts(self.lm)], ['Squad Meeting due today'])
        self.assertEqual(self._alerts(self.hbpr), [])

    def test_the_weekly_plan_alert_counts_manager_meetings_only(self):
        manager = self._user('sr_manager', 'italian_tl')
        self._plan(effective_from=date(2026, 12, 8))
        MeetingPlan.objects.create(
            leader=self.lm, meeting_type='tl_sync', counterparty=manager, cadence='weekly',
            effective_from=date(2026, 12, 1))
        self.assertEqual(process_meeting_plan_reminders(), 1)
        self.assertEqual(
            [m for t, m in self._alerts(self.lm) if t == 'Meetings due'],
            ['1 planned meeting is due. Log or skip each one.'])

    def test_the_hbpr_is_told_squad_minutes_were_shared(self):
        with self.captureOnCommitCallbacks(execute=True):
            Meeting.objects.create(
                meeting_type='team_meeting', organizer=self.lm, occurred_on=TODAY, template_version=1,
                shared_at=_at(TODAY), first_shared_at=_at(TODAY))
        self.assertIn(
            ('Squad Meeting minutes shared',
             'A team leader you partner with shared the minutes of a Squad Meeting.'),
            self._alerts(self.hbpr))
