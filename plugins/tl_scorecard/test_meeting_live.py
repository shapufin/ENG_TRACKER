"""Template meetings: sections, deadline, minutes and the live door (LM meetings refactor, phase 3)."""
from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.dashboard.models.calendar import PublicHoliday
from apps.leave_management.models import LeaveRequest
from apps.overtime.models import Client
from apps.permissions.services.role_service import assign_role
from apps.users.models import ClosedYear, Team, TeamMembership
from apps.users.services.approval_periods import clear_closed_year_cache
from plugins.audit_log.models import AuditLog
from plugins.notifications.models import Notification
from plugins.tl_scorecard import meeting_live, meeting_release, signals
from plugins.tl_scorecard.meeting_deadline import minutes_due_at
from plugins.tl_scorecard.meeting_minutes import as_text, build_minutes, for_reader
from plugins.tl_scorecard.meeting_template import (
    clean_sections,
    section_keys,
    template_texts,
)
from plugins.tl_scorecard.meeting_types import MEETING_TYPES, definition_of
from plugins.tl_scorecard.models import (
    Meeting,
    MeetingActionItem,
    MeetingAttendee,
    MeetingConfidential,
    MeetingPlan,
    MeetingShare,
    OneOnOneDetail,
    ScorecardMonthSnapshot,
    TeamMeetingDetail,
)
from plugins.tl_scorecard.scope import scoreable_member_ids
from plugins.tl_scorecard.serializers_live import OneOnOneDetailSerializer, TeamMeetingDetailSerializer
from plugins.tl_scorecard.test_meeting_visibility import API, MeetingReadersBase

User = get_user_model()
DAY = date(2026, 12, 8)
TIRANE = ZoneInfo('Europe/Tirane')


class CleanSectionsTests(SimpleTestCase):
    def _refused(self, data, meeting_type='one_on_one'):
        with self.assertRaises(ValidationError) as caught:
            clean_sections(meeting_type, data)
        self.assertIn('sections', caught.exception.detail)

    def test_keys_belong_to_a_meeting_type(self):
        self.assertEqual(section_keys('one_on_one'), ('workload', 'blockers', 'growth'))
        self.assertEqual(
            section_keys('team_meeting'), ('priorities', 'standby', 'topic_knowledge', 'topic_improvement'))

    def test_good_data_comes_back_trimmed_without_empty_bullets(self):
        self.assertEqual(
            clean_sections('one_on_one', {'workload': ['  Ready for level 2 ', '', '   '], 'growth': []}),
            {'workload': ['Ready for level 2'], 'growth': []})
        self.assertEqual(clean_sections('team_meeting', {'topic_knowledge': ['Demo']}), {'topic_knowledge': ['Demo']})

    def test_limits(self):
        full = {'workload': ['x' * 500] * 12}
        self.assertEqual(clean_sections('one_on_one', full), full)
        self._refused({'workload': ['x'] * 13})
        self._refused({'workload': ['x' * 501]})

    def test_wrong_shape_is_refused(self):
        for data in (
            {'other': ['x']}, {'priorities': ['x']}, {'workload': 'x'}, {'workload': {'a': 1}}, {'workload': [1]},
            {'workload': [None]}, {'workload': [['x']]}, {'workload': None}, ['workload'], 'workload', None,
            {'workload': ['bad\x00text']},
        ):
            with self.subTest(data=data):
                self._refused(data)
        self._refused({'workload': ['x']}, 'team_meeting')


class TemplateTextsTests(SimpleTestCase):
    def test_every_section_has_a_heading_and_a_hint(self):
        for meeting_type in MEETING_TYPES:
            sections = template_texts(meeting_type)['sections']
            self.assertEqual(tuple(section['key'] for section in sections), section_keys(meeting_type))
            for section in sections:
                self.assertEqual(section['heading'], definition_of(meeting_type).sections[section['key']])
                self.assertTrue(section['hint'].strip(), section)
        hints = {section['key']: section['hint'] for section in template_texts('team_meeting')['sections']}
        self.assertNotEqual(hints['topic_knowledge'], hints['topic_improvement'])

    def test_only_a_one_on_one_has_a_question_guide(self):
        guide = template_texts('one_on_one')['guide']
        self.assertEqual({key: len(questions) for key, questions in guide.items()}, {'core': 2, 'odd': 2, 'even': 2})
        self.assertIsNone(template_texts('team_meeting')['guide'])

    def test_the_words_on_screen(self):
        # WI 52: the Word files say TL, LM, HR and HRBP.
        for meeting_type in MEETING_TYPES:
            self.assertNotRegex(str(template_texts(meeting_type)), r'\b(TL|LM|HR|HRBP|Italian|Albanian)\b')


class MinutesDeadlineTests(TestCase):
    """The examples of report g. 7 December 2026 is a Monday."""

    def setUp(self):
        cache.clear()

    def _due(self, day, hour, minute=0):
        return minutes_due_at(datetime(2026, 12, day, hour, minute, tzinfo=TIRANE))

    def _at(self, day, hour):
        return datetime(2026, 12, day, hour, tzinfo=TIRANE)

    def _holiday(self, day):
        PublicHoliday.objects.create(name='Holiday', date=date(2026, 12, day))

    def test_plain_week(self):
        self.assertEqual(self._due(8, 10), self._at(9, 10))
        self.assertEqual(self._due(11, 15), self._at(14, 15))
        self.assertEqual(self._due(12, 11), self._at(15, 0))  # Saturday: end of Monday

    def test_holiday_on_monday(self):
        self._holiday(14)
        self.assertEqual(self._due(11, 15), self._at(15, 15))
        self.assertEqual(self._due(12, 11), self._at(16, 0))  # end of Tuesday

    def test_holiday_on_thursday(self):
        self._holiday(10)
        self.assertEqual(self._due(9, 16), self._at(11, 16))

    def test_holiday_on_friday(self):
        self._holiday(11)
        self.assertEqual(self._due(10, 16), self._at(14, 16))

    def test_meeting_on_a_wednesday_holiday(self):
        self._holiday(9)
        self.assertEqual(self._due(9, 9), self._at(11, 0))  # end of Thursday

    def test_the_day_is_the_one_in_tirane(self):
        # Sunday 23:30 UTC is already Monday 00:30 in Tirane.
        start = datetime(2026, 12, 6, 23, 30, tzinfo=dt_timezone.utc)
        self.assertEqual(minutes_due_at(start), datetime(2026, 12, 8, 0, 30, tzinfo=TIRANE))

    def test_clock_change_keeps_the_clock_time(self):
        # Summer time ends on Sunday 25 October 2026.
        due = minutes_due_at(datetime(2026, 10, 23, 15, tzinfo=TIRANE))
        self.assertEqual(due.astimezone(dt_timezone.utc), datetime(2026, 10, 26, 14, tzinfo=dt_timezone.utc))


class MinutesTests(MeetingReadersBase):
    SECRETS = ('CONFIDENTIAL-MARK', 'NOTES-MARK', 'PMNOTE-MARK', 'ATTENDEE-NOTE-MARK')

    def _template(self, meeting_type, **extra):
        target = {'team': self.team} if meeting_type == 'team_meeting' else {'counterparty': self.employee}
        return Meeting.objects.create(**{
            'meeting_type': meeting_type, 'organizer': self.lm, 'occurred_on': DAY, 'template_version': 1,
            'revision': 4, 'notes': 'NOTES-MARK', 'pm_note': 'PMNOTE-MARK', 'header': {'line_manager': 'LM Name'},
            **target, **extra})

    def _one_on_one(self):
        meeting = self._template(
            'one_on_one', onboarding_discussed=True, sections={'workload': ['Too many calls'], 'blockers': []})
        OneOnOneDetail.objects.create(
            meeting=meeting, allocation_status='idle_risk', pulse_workload=4, pulse_autonomy=5, pulse_motivation=2,
            standby_load='critical', call_count=7)
        MeetingConfidential.objects.create(
            meeting=meeting, key_signals='CONFIDENTIAL-MARK', escalation_topic='CONFIDENTIAL-MARK')
        return meeting

    def _squad(self):
        meeting = self._template('team_meeting', sections={
            'priorities': ['Migration'], 'standby': [], 'topic_knowledge': ['Chosen topic'], 'topic_improvement': ['Hidden topic']})
        TeamMeetingDetail.objects.create(
            meeting=meeting, topic_type='knowledge', topic_title='Ana: Restore drill', team_pulse=3, next_topic_type='improvement',
            next_presenter='Guest speaker', next_topic='Backups')
        MeetingAttendee.objects.create(
            meeting=meeting, user=self.employee, attended=False, absence_reason='leave', notes='ATTENDEE-NOTE-MARK')
        return meeting

    def _item(self, meeting, text='Order laptop', **extra):
        target = {'team': meeting.team} if meeting.team_id else {'employee': meeting.counterparty}
        return MeetingActionItem.objects.create(**{
            'leader': self.lm, 'owner': self.employee, 'opened_in': meeting, 'text': text,
            'due_date': date(2026, 12, 20), 'escalate': True, **target, **extra})

    def test_nothing_private_in_any_version(self):
        for meeting in (self._one_on_one(), self._squad()):
            minutes = build_minutes(meeting)
            versions = [for_reader(minutes, audience) for audience in ('employee', 'squad', 'partner')]
            for version in [minutes, *versions, *(as_text(v) for v in [minutes, *versions])]:
                for secret in (*self.SECRETS, 'onboarding'):
                    self.assertNotIn(secret, str(version))

    def test_hints_and_questions_never_enter_the_minutes(self):
        for meeting in (self._one_on_one(), self._squad()):
            texts = template_texts(meeting.meeting_type)
            helpers = [section['hint'] for section in texts['sections']]
            helpers += [question for group in (texts['guide'] or {}).values() for question in group]
            minutes = build_minutes(meeting)
            versions = [for_reader(minutes, audience) for audience in ('employee', 'squad', 'partner')]
            for version in [minutes, *versions, *(as_text(v) for v in [minutes, *versions])]:
                for helper in helpers:
                    self.assertNotIn(helper, str(version))

    def test_only_the_partner_sees_the_escalation_flag(self):
        meeting = self._one_on_one()
        self._item(meeting)
        minutes = build_minutes(meeting)
        for audience in ('employee', 'squad'):
            self.assertNotIn('escalate', str(for_reader(minutes, audience)))
        self.assertIs(for_reader(minutes, 'partner')['action_items'][0]['escalate'], True)
        self.assertIs(minutes['action_items'][0]['escalate'], True)  # the stored copy is not changed
        self.assertNotIn('escalat', as_text(minutes).lower())
        for audience in ('admin', '', None):
            with self.assertRaises(ValueError):
                for_reader(minutes, audience)

    def test_every_typed_field_is_in_the_minutes_or_left_out_by_decision(self):
        # Two lists on purpose: a field added to the page must not enter the minutes by itself.
        # A new one goes into `details` of its type or, with a reason, into `left_out`.
        left_out = {'one_on_one': set(), 'team_meeting': set()}
        for meeting_type, serializer in (
                ('one_on_one', OneOnOneDetailSerializer), ('team_meeting', TeamMeetingDetailSerializer)):
            listed = {field.name for field in definition_of(meeting_type).details}
            self.assertEqual(listed | left_out[meeting_type], set(serializer.Meta.fields))
            self.assertFalse(listed & left_out[meeting_type])

    def test_the_text_writes_a_date_like_the_screens(self):
        meeting = self._one_on_one()
        self._item(meeting, due_date=date(2027, 1, 15))
        text = as_text(for_reader(build_minutes(meeting), 'employee'))
        self.assertIn('due 15/01/2027', text)
        self.assertNotIn('2027-01-15', text)

    def test_a_key_added_later_reaches_nobody_by_itself(self):
        minutes = {**build_minutes(self._one_on_one()), 'secret': 'x'}
        for audience in ('employee', 'squad', 'partner'):
            self.assertNotIn('secret', for_reader(minutes, audience))

    def test_content_of_a_one_on_one(self):
        meeting = self._one_on_one()
        self._item(meeting)
        minutes = build_minutes(meeting)
        self.assertEqual(
            (minutes['version'], minutes['date'], minutes['revision'], minutes['header']),
            (1, '2026-12-08', 4, {'line_manager': 'LM Name'}))
        self.assertEqual(minutes['detail'], {
            'allocation_status': 'idle_risk', 'pulse_workload': 4, 'pulse_autonomy': 5, 'pulse_motivation': 2,
            'standby_load': 'critical'})
        self.assertEqual(minutes['action_items'], [{
            'text': 'Order laptop', 'owner': 'mv_employee', 'due_date': '2026-12-20', 'status': 'open',
            'escalate': True}])
        text = as_text(minutes)
        for part in ('Workload, Standby & EPR Evidence', '- Too many calls', 'IDLE risk', '4/5', '5/5', '2/5',
                     'Critical', 'Order laptop', 'mv_employee', '20/12/2026', 'Open'):
            self.assertIn(part, text)
        self.assertNotIn('Blockers', text)  # an empty section has no heading

    def test_content_of_a_squad_meeting(self):
        minutes = build_minutes(self._squad())
        self.assertEqual(minutes['attendance'], [
            {'user': self.employee.id, 'name': 'mv_employee', 'role': 'member', 'attended': False,
             'absence_reason': 'leave'}])
        self.assertNotIn('Hidden topic', str(minutes))
        text = as_text(minutes)
        self.assertEqual(minutes['detail']['topic_title'], 'Ana: Restore drill')
        for part in ('Migration', 'Topic: Ana: Restore drill', 'Chosen topic', 'Knowledge sharing', '3/5', 'Guest speaker', 'Backups',
                     'mv_employee', 'Leave'):
            self.assertIn(part, text)

    def test_no_topic_chosen_shows_neither_text(self):
        meeting = self._squad()
        TeamMeetingDetail.objects.filter(meeting=meeting).update(topic_type='')
        minutes = build_minutes(Meeting.objects.get(pk=meeting.pk))
        self.assertNotIn('Chosen topic', str(minutes))
        self.assertNotIn('Hidden topic', str(minutes))

    def test_sections_are_a_list_in_the_order_of_the_template(self):
        meeting = self._one_on_one()
        # PostgreSQL does not keep the order of the keys in stored JSON.
        meeting.sections = {'growth': ['Course'], 'blockers': [], 'workload': ['Too many calls']}
        meeting.save()
        self.assertEqual(build_minutes(Meeting.objects.get(pk=meeting.pk))['sections'], [
            {'key': 'workload', 'heading': 'Workload, Standby & EPR Evidence', 'bullets': ['Too many calls']},
            {'key': 'blockers', 'heading': 'Blockers, Friction & Support', 'bullets': []},
            {'key': 'growth', 'heading': 'Two-Way Feedback & Growth', 'bullets': ['Course']}])
        squad = build_minutes(self._squad())['sections']
        self.assertEqual([section['key'] for section in squad], ['priorities', 'standby', 'topic_knowledge'])

    def test_items_of_this_person_and_date_only(self):
        meeting = self._one_on_one()
        later = self._template('one_on_one', occurred_on=date(2026, 12, 15))
        earlier = self._template('one_on_one', occurred_on=date(2026, 12, 1))
        self._item(earlier, 'carried over', status='ongoing')
        self._item(earlier, 'closed here', status='closed', closed_in=meeting)
        self._item(earlier, 'closed before', status='closed', closed_in=earlier)
        self._item(earlier, 'closed and gone', status='closed')
        self._item(earlier, 'source gone', opened_in=None)
        self._item(later, 'from a later meeting')
        self._item(meeting, 'other leader', leader=self.other_lm)
        self._item(meeting, 'other person', employee=self.staff)
        self._item(meeting, 'squad item', employee=None, team=self.team)
        texts = [item['text'] for item in build_minutes(meeting)['action_items']]
        self.assertEqual(texts, ['carried over', 'closed here', 'source gone'])

    def test_a_meeting_whose_employee_is_gone_lists_no_foreign_items(self):
        meeting = self._one_on_one()
        self._item(meeting, 'squad item', employee=None, team=self.team)
        meeting.counterparty = None
        self.assertEqual(build_minutes(meeting)['action_items'], [])


class LiveBase(MeetingReadersBase):
    """Today is Tuesday 15 December 2026, midday in Tirane."""
    LIVE = f'{API}live-meetings/'

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        # Connected at startup only for plugins enabled in the database, so not on CI.
        signals.connect()

    def _call(self, user, method, path, body=None):
        api = APIClient()
        api.force_authenticate(user)
        with self.captureOnCommitCallbacks(execute=True):
            return getattr(api, method)(path, body, format='json')

    def _start(self, user=None, **body):
        body = body or {'meeting_type': 'one_on_one', 'counterparty': self.employee.id}
        return self._call(user or self.lm, 'post', f'{self.LIVE}start/', body)

    def _start_squad(self, **body):
        return self._start(**{'meeting_type': 'team_meeting', **body})

    def _release(self, meeting):
        """As if the deadline of this squad report had just passed."""
        Meeting.objects.filter(pk=meeting.pk).update(release_due_at=timezone.now())
        with self.captureOnCommitCallbacks(execute=True):
            meeting_release.release(meeting.pk)

    def _allow_old_entries(self):
        """For tests of something else that need a history longer than the entry limit."""
        patcher = patch.object(meeting_live, 'PAST_ENTRY_DAYS', 800)
        patcher.start()
        self.addCleanup(patcher.stop)

    def _strangers(self):
        """Everybody but the author, with a superuser and the PM and HBPR of the Line Manager."""
        root = type(self.staff).objects.create_superuser(username='mv_root', password='pw')
        return [self.staff, root, self.hbpr, self.pm, self.manager, self.employee, self.other_lm]

    def _close_year(self, year):
        ClosedYear.objects.create(year=year, closed_at=datetime(2026, 1, 5, tzinfo=TIRANE))
        clear_closed_year_cache()
        self.addCleanup(clear_closed_year_cache)


class LiveStartTests(LiveBase):
    def test_start_a_one_on_one(self):
        self.employee.profile.italian_tl = self.manager
        self.employee.profile.save()
        self.employee.profile.clients.add(Client.objects.create(name='ACME'))
        response = self._start()
        self.assertEqual(response.status_code, 201, response.data)
        data = response.data
        self.assertEqual((data['template_version'], data['revision'], data['occurred_on']), (1, 0, '2026-12-15'))
        self.assertEqual(data['header'], {
            'employee': 'mv_employee', 'team': None, 'clients': ['ACME'], 'manager': 'mv_manager',
            'line_manager': 'mv_lm', 'hbpr': 'mv_hbpr', 'project_manager': 'mv_pm'})
        self.assertEqual(data['sections'], {'workload': [], 'blockers': [], 'growth': []})
        self.assertEqual(set(data['details']), {
            'allocation_status', 'pulse_workload', 'pulse_autonomy', 'pulse_motivation', 'standby_load'})
        self.assertEqual(data['attendees'], [])
        meeting = Meeting.objects.get(pk=data['id'])
        self.assertEqual((meeting.organizer, meeting.recorded_by), (self.lm, self.lm))
        self.assertEqual(meeting.minutes_due_at, minutes_due_at(meeting.started_at))
        self.assertEqual(self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/').data, data)

    def test_missing_names_are_null(self):
        self.pairing.delete()
        self.assignment.delete()
        header = self._start().data['header']
        self.assertEqual((header['manager'], header['hbpr'], header['project_manager'], header['clients']),
                         (None, None, None, []))

    def test_start_a_squad_meeting_lists_every_direct_report(self):
        at_work = self._user('mv_member2', 'employee', albanian_tl=self.lm)  # in no team
        elsewhere = self._user('mv_member3', 'employee', albanian_tl=self.other_lm)
        gone = self._user('mv_member4', 'employee', albanian_tl=self.lm)
        half = self._user('mv_member5', 'employee', albanian_tl=self.lm)
        for user in (elsewhere, self.lm):
            TeamMembership.objects.create(user_profile=user.profile, team=self.team)
        gone.is_active = False
        gone.save()
        for user, extra in (
            (self.employee, {'request_type': 'sick'}),
            (half, {'request_type': 'vacation', 'is_half_day': True, 'half_day_period': 'morning'}),
        ):
            LeaveRequest.objects.create(
                user=user, status='approved', start_date=date(2026, 12, 15),
                end_date=date(2026, 12, 15), reason='SICK-MARK', **extra)
        response = self._start_squad()
        self.assertEqual(response.status_code, 201, response.data)
        rows = {row['name']: (row['role'], row['attended'], row['absence_reason'])
                for row in response.data['attendees']}
        self.assertEqual(rows, {
            'mv_employee': ('member', False, 'leave'), at_work.username: ('member', None, ''),
            'mv_member5': ('member', None, ''), 'mv_pm': ('project_manager', None, ''),
            'mv_hbpr': ('hrbp', None, '')})
        self.assertNotIn('sick', str(response.data).lower())
        self.assertEqual((response.data['header']['team'], response.data['header']['employee']), (None, None))
        self.assertEqual(set(response.data['details']), {
            'topic_type', 'topic_title', 'team_pulse', 'next_presenter', 'next_topic'})
        # The squad form has no rotating topic any more: only what was planned, read from the title.
        self.assertEqual(set(response.data['sections']), {'priorities', 'standby'})

    def _planned(self, day, **planned):
        """A squad meeting on that December day that plans the next one."""
        response = self._start_squad(started_at=datetime(2026, 12, day, 10, tzinfo=TIRANE).isoformat())
        TeamMeetingDetail.objects.filter(meeting=response.data['id']).update(**planned)
        details = response.data['details']
        return details['topic_type'], details['topic_title']

    def test_the_planned_topic_is_carried_forward(self):
        self._allow_old_entries()
        plan = {'next_topic_type': 'knowledge', 'next_presenter': 'Ana', 'next_topic': 'Backups'}
        self.assertEqual(self._planned(8, **plan), ('', ''))  # the first meeting
        self.assertEqual(self._planned(2, next_topic='Older plan'), ('', ''))  # entered later: nothing newer
        self.assertEqual(self._planned(9, next_presenter='Ana'), ('', 'Ana: Backups'))
        self.assertEqual(self._planned(10, next_topic='Backups'), ('', 'Ana'))
        self.assertEqual(self._planned(11, next_presenter='A' * 255, next_topic='Backups'), ('', 'Backups'))
        self.assertEqual(self._planned(14), ('', 'A' * 255))
        self.assertEqual(self._planned(15), ('', ''))  # only the newest earlier meeting counts

    def test_the_plan_of_another_leader_or_old_meeting_is_ignored(self):
        plan = {'next_topic_type': 'knowledge', 'next_topic': 'Foreign plan'}
        for extra in ({'organizer': self.other_lm}, {'template_version': 0}):
            meeting = Meeting.objects.create(**{
                'meeting_type': 'team_meeting', 'organizer': self.lm, 'team': self.team, 'occurred_on': DAY,
                'template_version': 1, **extra})
            TeamMeetingDetail.objects.create(meeting=meeting, **plan)
        self.assertEqual(self._planned(9), ('', ''))

    def test_a_closed_year_says_why_nothing_can_be_changed(self):
        started = self._start().data
        self.assertIsNone(started['read_only'])
        self._close_year(2026)
        opened = self._call(self.lm, 'get', f"{self.LIVE}{started['id']}/").data
        self.assertEqual(opened['read_only'], '2026 is closed, so its meetings are read-only.')

    def test_the_guests_that_may_be_added(self):
        squad = self._start_squad().data
        self.assertEqual(
            [(guest['user'], guest['role']) for guest in squad['guests']],
            [(self.hbpr.pk, 'hrbp'), (self.pm.pk, 'project_manager')])
        self.assertEqual(squad['guests'][1]['name'], 'mv_pm')
        self.assertEqual(self._start().data['guests'], [])

    def test_the_page_gets_the_texts_of_its_template(self):
        for start in (self._start, self._start_squad):
            started = start().data
            page = self._call(self.lm, 'get', f"{self.LIVE}{started['id']}/").data
            built_in = template_texts(page['meeting_type'])
            # A new squad meeting has no rotating topic (owner ruling 2026-12-31).
            built_in['sections'] = [row for row in built_in['sections'] if not row['key'].startswith('topic_')]
            self.assertEqual(page['template'], built_in)
            refused = self._call(self.lm, 'patch', f"{self.LIVE}{started['id']}/", {'revision': 0, 'template': {}})
            self.assertEqual(refused.status_code, 400)

    def test_a_second_start_opens_the_same_meeting(self):
        for start in (self._start, self._start_squad):
            first = start()
            again = start()
            self.assertEqual((first.status_code, again.status_code), (201, 200), again.data)
            self.assertEqual(first.data['id'], again.data['id'])
            # Two requests at once: the second one looked before the first had saved.
            real = meeting_live._existing
            with patch.object(meeting_live, '_existing', side_effect=[None, real(Meeting.objects.get(
                    pk=first.data['id']))]):
                raced = start()
            self.assertEqual((raced.status_code, raced.data['id']), (200, first.data['id']))
        self.assertEqual(Meeting.objects.count(), 2)
        self.assertEqual(MeetingAttendee.objects.count(), 3)  # the member, the PM and the HBPR

    def test_the_time_of_the_meeting(self):
        body = {'meeting_type': 'one_on_one', 'counterparty': self.employee.id}
        past = self._start(**body, started_at='2026-12-10T10:00:00+01:00')
        self.assertEqual((past.status_code, past.data['occurred_on']), (201, '2026-12-10'))
        self.assertEqual(Meeting.objects.get(pk=past.data['id']).minutes_due_at,
                         datetime(2026, 12, 11, 10, tzinfo=TIRANE))
        future = self._start(**body, started_at='2026-12-15T13:00:00+01:00')
        self.assertEqual(future.status_code, 400)
        self.assertIn('started_at', future.data)
        early = self._start(**body, started_at='2026-12-14T23:30:00Z')  # 00:30 in Tirane
        self.assertEqual(early.data['occurred_on'], '2026-12-15')

    def test_a_closed_year_is_refused(self):
        self._close_year(2025)
        response = self._start(
            meeting_type='one_on_one', counterparty=self.employee.id, started_at='2025-12-30T10:00:00+01:00')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(Meeting.objects.count(), 0)

    def test_what_the_start_dialog_offers(self):
        self._allow_old_entries()
        for leader, month in ((self.lm, 11), (self.other_lm, 10)):
            ScorecardMonthSnapshot.objects.create(
                leader=leader, month=date(2026, month, 1), computed_at=timezone.now())
        answer = self._call(self.lm, 'get', f'{self.LIVE}start-options/')
        self.assertEqual(answer.status_code, 200)
        self.assertEqual(answer.json(), {'has_squad_members': True, 'final_months': ['2026-11-01']})
        # A meeting of a final month is kept for good.
        late = self._start(
            meeting_type='one_on_one', counterparty=self.employee.pk, started_at='2026-11-10T10:00:00+01:00')
        self.assertEqual(late.status_code, 201)
        self.assertEqual(self._call(self.lm, 'delete', f"{self.LIVE}{late.data['id']}/").status_code, 409)

    def test_frequency_comes_from_the_request_the_plan_or_stays_empty(self):
        self.assertEqual(self._start().data['frequency'], '')
        MeetingPlan.objects.create(
            leader=self.lm, meeting_type='team_meeting', cadence='biweekly',
            effective_from=date(2026, 12, 1))
        self.assertEqual(self._start_squad().data['frequency'], 'biweekly')
        self.assertEqual(self._start_squad(
            started_at='2026-12-14T10:00:00+01:00', frequency='monthly').data['frequency'], 'monthly')
        self.assertEqual(self._start_squad(
            started_at='2026-12-11T10:00:00+01:00', frequency='daily').status_code, 400)

    def test_nobody_is_told(self):
        self._start()
        self._start_squad()
        self.assertEqual(Notification.objects.count(), 0)

    def test_only_the_line_manager_for_their_own_people(self):
        for body in (
            {'meeting_type': 'one_on_one', 'counterparty': self.other_lm.id},
            {'meeting_type': 'one_on_one'}, {'meeting_type': 'team_meeting', 'team': self.team.id},
            {'meeting_type': 'team_meeting', 'counterparty': self.employee.id},
            {'meeting_type': 'tl_sync', 'counterparty': self.manager.id}, {},
        ):
            self.assertEqual(self._call(self.lm, 'post', f'{self.LIVE}start/', body).status_code, 400, body)
        for user in self._strangers():
            # Being in the team gives nobody else the right to hold its meeting.
            TeamMembership.objects.get_or_create(user_profile=user.profile, team=self.team)
            for body in ({'meeting_type': 'one_on_one', 'counterparty': self.employee.id},
                         {'meeting_type': 'team_meeting'}):
                expected = 400 if user == self.other_lm else 403
                self.assertEqual(self._start(user, **body).status_code, expected, user)
        self.assertEqual(Meeting.objects.count(), 0)

    def test_an_inactive_person_cannot_be_met_but_the_history_stays(self):
        url = f"{self.LIVE}{self._start().data['id']}/"
        type(self.employee).objects.filter(pk=self.employee.pk).update(is_active=False)
        self.assertEqual(self._start(
            meeting_type='one_on_one', counterparty=self.employee.id,
            started_at='2026-12-07T10:00:00+01:00').status_code, 400)
        self.assertEqual(self._call(self.lm, 'get', url).status_code, 200)

    def test_only_the_author_opens_it_and_old_rows_are_elsewhere(self):
        url = f"{self.LIVE}{self._start().data['id']}/"
        for user in self._strangers():
            self.assertIn(self._call(user, 'get', url).status_code, (403, 404), user)
        old = self._meeting()
        self.assertEqual(self._call(self.lm, 'get', f'{self.LIVE}{old.pk}/').status_code, 404)


class ManagerLiveMeetingTests(LiveBase):
    """A Manager holds meetings with direct reports on the same page (owner ruling, 2026-12-25)."""

    def setUp(self):
        super().setUp()
        self.report = self._user('mv_report', 'employee', italian_tl=self.manager)
        self.team_of_report = Team.objects.create(name='Squad M', code='MVM', team_leader=self.manager)
        TeamMembership.objects.create(user_profile=self.report.profile, team=self.team_of_report)

    def _one(self, user=None, employee=None):
        return self._start(
            user or self.manager, meeting_type='one_on_one', counterparty=(employee or self.report).id)

    def _squad(self):
        return self._start(self.manager, meeting_type='team_meeting')

    def test_a_one_on_one_with_a_direct_report_from_start_to_share(self):
        started = self._one()
        self.assertEqual(started.status_code, 201, started.data)
        url = f"{self.LIVE}{started.data['id']}/"
        self.assertEqual(self._call(
            self.manager, 'patch', url, {'revision': 0, 'sections': {'workload': ['Busy']}}).status_code, 200)
        shared = self._call(self.manager, 'post', f'{url}share/', {'revision': 1})
        self.assertEqual(shared.status_code, 200, shared.data)
        records = self._call(self.report, 'get', f'{API}my-records/').data['one_on_ones']
        self.assertEqual([row['with_name'] for row in records], ['mv_manager'])
        # Nothing reaches a Project Manager or HBPR: a Manager has neither.
        readers = self._call(self.manager, 'get', f"{API}meetings/{started.data['id']}/readers/").data
        self.assertEqual(readers, {
            'project_manager': None,
            'active_grant_roles': [], 'sharing_blocked_reason': None,
        })
        self.assertEqual(MeetingShare.objects.count(), 0)

    def test_the_minutes_do_not_call_the_manager_a_line_manager(self):
        self.employee.profile.italian_tl = self.manager
        self.employee.profile.save()
        header = self._one().data['header']
        self.assertEqual((header['manager'], header['line_manager']), ('mv_manager', None))
        header = self._one(employee=self.employee).data['header']
        self.assertEqual((header['manager'], header['line_manager']), ('mv_manager', 'mv_lm'))
        header = self._squad().data['header']
        self.assertEqual((header['manager'], header['line_manager']), ('mv_manager', None))

    def test_only_direct_reports(self):
        self.lm.profile.italian_tl = self.manager
        self.lm.profile.save()
        for person in (self.employee, self.lm, self.other_lm, self.pm, self.manager):
            self.assertEqual(self._one(employee=person).status_code, 400, person)
        self.assertEqual(self._start(
            self.manager, meeting_type='tl_sync', counterparty=self.report.id).status_code, 400)
        self.assertEqual(Meeting.objects.count(), 0)

    def test_a_squad_meeting_lists_only_direct_reports(self):
        TeamMembership.objects.create(user_profile=self.employee.profile, team=self.team_of_report)
        started = self._squad()
        self.assertEqual(started.status_code, 201, started.data)
        self.assertEqual([row['user'] for row in started.data['attendees']], [self.report.id])

    def test_a_manager_of_line_managers_only_holds_a_squad_meeting(self):
        self.report.profile.italian_tl = None
        self.report.profile.save()
        self.lm.profile.italian_tl = self.manager
        self.lm.profile.save()
        started = self._squad()
        self.assertEqual(started.status_code, 201, getattr(started, 'data', None))
        self.assertIn(self.lm.id, [row['user'] for row in started.data['attendees']])
        options = self._call(self.manager, 'get', f'{self.LIVE}start-options/')
        self.assertTrue(options.data['has_squad_members'])
        # The 1-on-1 rules are unchanged: a Line Manager is governed by their HBPR.
        self.assertEqual(self._one(employee=self.lm).status_code, 403)

    def test_nobody_else_starts_or_opens_it(self):
        url = f"{self.LIVE}{self._one().data['id']}/"
        self.assertEqual(self._call(self.manager, 'get', url).status_code, 200)
        self._call(self.manager, 'patch', f'{url}confidential/', {'revision': 0, 'key_signals': 'PRIVATE'})
        # The Line Manager of the same person is a stranger to the Manager's meeting.
        self.report.profile.albanian_tl = self.lm
        self.report.profile.save()
        other = self._user('mv_other_manager', 'italian_tl')
        root = User.objects.create_superuser(username='mv_root', password='pw')
        strangers = [self.staff, root, self.hbpr, self.pm, self.lm, self.other_lm, self.report, other]
        for user in strangers:
            for path in ('', 'confidential/', 'minutes/', 'discard-preview/'):
                self.assertIn(self._call(user, 'get', url + path).status_code, (403, 404), (user, path))
            self.assertIn(self._call(user, 'patch', url, {'revision': 0}).status_code, (403, 404), user)
        for user in (self.staff, root, self.hbpr, self.pm, self.report, other):
            self.assertEqual(self._one(user).status_code, 403, user)

    def test_the_manager_opens_no_meeting_of_a_line_manager(self):
        self.employee.profile.italian_tl = self.manager
        self.employee.profile.save()
        url = f"{self.LIVE}{self._start().data['id']}/"
        for path in ('', 'confidential/', 'minutes/'):
            self.assertEqual(self._call(self.manager, 'get', url + path).status_code, 404, path)

    def test_a_link_without_the_role_is_not_enough_and_a_pm_is_never_a_leader(self):
        assign_role(self.pm, 'italian_tl')
        for user in (self.pm, self.hbpr, self.staff):
            self.report.profile.italian_tl = user
            self.report.profile.save()
            self.assertEqual(self._one(user).status_code, 403, user)
        self.assertEqual(Meeting.objects.count(), 0)

    def test_a_project_manager_is_no_member_of_the_squad(self):
        self.pm.profile.italian_tl = self.manager
        self.pm.profile.save()
        started = self._squad()
        self.assertEqual([row['user'] for row in started.data['attendees']], [self.report.id])
        added = self._call(self.manager, 'patch', f"{self.LIVE}{started.data['id']}/", {
            'revision': 0, 'attendance': [{'user': self.pm.id, 'attended': True}]})
        self.assertEqual(added.status_code, 400)
        # Alone, a Project Manager makes no squad.
        self.report.profile.italian_tl = None
        self.report.profile.save()
        Meeting.objects.all().delete()
        self.assertEqual(self._squad().status_code, 403 if not scoreable_member_ids(self.manager) else 400)

    def test_an_inactive_direct_report_cannot_be_met_but_the_history_stays(self):
        url = f"{self.LIVE}{self._one().data['id']}/"
        User.objects.filter(pk=self.report.pk).update(is_active=False)
        # Nobody active is left, so the Manager holds no meeting at all.
        self.assertEqual(self._one().status_code, 403)
        self._user('mv_report_2', 'employee', italian_tl=self.manager)
        self.manager = User.objects.get(pk=self.manager.pk)
        late = {'meeting_type': 'one_on_one', 'counterparty': self.report.id,
                'started_at': '2026-12-07T10:00:00+01:00'}
        self.assertEqual(self._start(self.manager, **late).status_code, 400)
        self.assertNotIn(self.report.id, [row['user'] for row in self._squad().data['attendees']])
        self.assertEqual(self._call(self.manager, 'get', url).status_code, 200)

    def test_a_manager_gains_no_other_right(self):
        self._one()
        self.assertEqual(self._call(self.manager, 'post', f'{API}meeting-plans/', {
            'meeting_type': 'team_meeting', 'team': self.team_of_report.id, 'cadence': 'weekly',
            'cadence_day_of_week': 0}).status_code, 400)
        self.assertNotIn(self.manager.id, scoreable_member_ids(self.lm))


class LiveEditBase(LiveBase):
    def _begin(self, meeting_type='one_on_one'):
        data = (self._start() if meeting_type == 'one_on_one' else self._start_squad()).data
        self.url = f"{self.LIVE}{data['id']}/"
        return Meeting.objects.get(pk=data['id'])

    def _patch(self, body, user=None, url=None):
        return self._call(user or self.lm, 'patch', url or self.url, body)

    def _stored(self, meeting):
        """Every saved value of the meeting and its rows, times of saving left out."""
        rows = [Meeting.objects.filter(pk=meeting.pk)] + [
            model.objects.filter(meeting=meeting)
            for model in (OneOnOneDetail, TeamMeetingDetail, MeetingAttendee, MeetingConfidential)]
        return [{k: v for k, v in row.items() if k != 'updated_at'} for query in rows for row in query.values()]


class LivePatchTests(LiveEditBase):
    def test_each_field_of_a_one_on_one_saves_alone(self):
        self._begin()
        changes = [
            {'sections': {'workload': [' Busy ']}}, {'sections': {'growth': ['Training']}},
            {'details': {'allocation_status': 'idle_risk'}}, {'details': {'pulse_workload': 4, 'pulse_autonomy': 3}},
            {'details': {'pulse_workload': None}}, {'details': {'standby_load': 'high'}},
            {'frequency': 'weekly'}, {'onboarding_discussed': True},
        ]
        for revision, change in enumerate(changes):
            response = self._patch({'revision': revision, **change})
            self.assertEqual((response.status_code, response.data.get('revision')), (200, revision + 1), response.data)
        data = self._call(self.lm, 'get', self.url).data
        self.assertEqual(data, response.data)
        self.assertEqual(data['sections'], {'workload': ['Busy'], 'blockers': [], 'growth': ['Training']})
        self.assertEqual(data['details'], {
            'allocation_status': 'idle_risk', 'pulse_workload': None, 'pulse_autonomy': 3,
            'pulse_motivation': None, 'standby_load': 'high'})
        self.assertEqual((data['frequency'], data['onboarding_discussed']), ('weekly', True))

    def test_each_field_of_a_squad_meeting_saves(self):
        meeting = self._begin('team_meeting')
        response = self._patch({
            'revision': 0, 'pm_note': ' For the PM ', 'sections': {'topic_knowledge': ['Demo']},
            'details': {'topic_type': 'knowledge', 'team_pulse': 5,
                        'next_presenter': 'Guest', 'next_topic': 'Backups'}})
        self.assertEqual(response.status_code, 200, response.data)
        meeting.refresh_from_db()
        self.assertEqual((meeting.pm_note, meeting.sections['topic_knowledge']), ('For the PM', ['Demo']))
        self.assertEqual((meeting.team_detail.team_pulse, meeting.team_detail.next_presenter), (5, 'Guest'))

    def test_a_stale_save_changes_nothing_and_answers_with_the_current_row(self):
        meeting = self._begin('team_meeting')
        self._patch({'revision': 0, 'sections': {'priorities': ['First']}})
        before = self._stored(meeting)
        for revision in (0, 2):
            response = self._patch({
                'revision': revision, 'sections': {'priorities': ['Second']}, 'details': {'team_pulse': 1},
                'attendance': [{'user': self.employee.id, 'attended': True}], 'pm_note': 'x'})
            self.assertEqual(response.status_code, 409)
            self.assertEqual(response.data['current']['sections']['priorities'], ['First'])
            self.assertEqual(response.data['current']['revision'], 1)
            self.assertEqual(self._stored(meeting), before)

    def test_bad_input_saves_nothing(self):
        cases = {
            'one_on_one': [
                {'sections': {'workload': ['x']}}, {'revision': None}, {'revision': 0, 'pm_note': 'x'},
                {'revision': 0, 'sections': {'priorities': ['x']}}, {'revision': 0, 'details': {'team_pulse': 1}},
                {'revision': 0, 'details': {'pulse_workload': 6}}, {'revision': 0, 'details': ['x']},
                {'revision': 0, 'details': {'allocation_status': 'gone'}}, {'revision': 0, 'frequency': 'daily'},
                {'revision': 0, 'occurred_on': '2026-12-01'}, {'revision': 0, 'shared_summary': 'x'},
                {'revision': 0, 'sections': {'growth': ['good']}, 'details': {'pulse_autonomy': 0}},
                {'revision': 0, 'details': {'call_count': 1}},
                {'revision': 0, 'attendance': [{'user': self.employee.id, 'attended': True}]},
            ],
            'team_meeting': [
                {'revision': 0, 'onboarding_discussed': True}, {'revision': 0, 'details': {'pulse_workload': 1}},
                {'revision': 0, 'attendance': [{'user': self.staff.id}]}, {'revision': 0, 'attendance': 'x'},
                {'revision': 0, 'attendance': [{'user': self.other_lm.id, 'attended': True}]},
                {'revision': 0, 'attendance': [{'user': 999999}]}, {'revision': 0, 'attendance': [{}]},
                {'revision': 0, 'attendance': [{'user': self.employee.id}] * 2},
                {'revision': 0, 'attendance': [
                    {'user': self.employee.id, 'attended': True, 'absence_reason': 'leave'}]},
                {'revision': 0, 'attendance': [{'user': self.employee.id, 'absence_reason': 'leave'}]},
                {'revision': 0, 'attendance': [
                    {'user': self.employee.id, 'attended': False, 'absence_reason': 'sick'}]},
            ],
        }
        for meeting_type, bodies in cases.items():
            meeting = self._begin(meeting_type)
            before = self._stored(meeting)
            for body in bodies:
                with self.subTest(meeting_type, body=body):
                    self.assertEqual(self._patch(body).status_code, 400)
                    self.assertEqual(self._stored(meeting), before)

    def test_attendance(self):
        meeting = self._begin('team_meeting')
        response = self._patch({'revision': 0, 'attendance': [
            {'user': self.employee.id, 'attended': False, 'absence_reason': 'client_work'},
            {'user': self.hbpr.id, 'role': 'member', 'attended': True}, {'user': self.pm.id}]})
        self.assertEqual(response.status_code, 200, response.data)

        def rows():
            return {a.user_id: (a.role, a.attended, a.absence_reason) for a in meeting.attendees.all()}

        self.assertEqual(rows(), {
            self.employee.id: ('member', False, 'client_work'), self.hbpr.id: ('hrbp', True, ''),
            self.pm.id: ('project_manager', None, '')})
        # Somebody already listed can be edited after leaving the team; coming after all clears the reason.
        self.employee.profile.albanian_tl = self.other_lm
        self.employee.profile.save()
        self.assertEqual(self._patch(
            {'revision': 1, 'attendance': [{'user': self.employee.id, 'attended': True}]}).status_code, 200)
        self.assertEqual(rows()[self.employee.id], ('member', True, ''))
        self.assertEqual(len(rows()), 3)

    def test_a_partner_can_attend_a_one_on_one(self):
        self._begin()
        response = self._patch({'revision': 0, 'attendance': [{'user': self.hbpr.id, 'attended': True}]})
        self.assertEqual([row['role'] for row in response.data['attendees']], ['hrbp'])

    def test_a_note_needs_a_project_manager_to_read_it(self):
        self._begin('team_meeting')
        self.pairing.delete()
        response = self._patch({'revision': 0, 'pm_note': 'x'})
        self.assertEqual(response.status_code, 400)
        self.assertIn('pm_note', response.data)

    def test_a_closed_year_is_read_only(self):
        meeting = self._begin()
        self._close_year(2026)
        before = self._stored(meeting)
        for url in (self.url, f'{self.url}confidential/'):
            self.assertEqual(self._patch({'revision': 0}, url=url).status_code, 400, url)
            self.assertEqual(self._call(self.lm, 'get', url).status_code, 200, url)
        self.assertEqual(self._stored(meeting), before)

    def test_saving_tells_nobody(self):
        for meeting_type, change in (
            ('one_on_one', {'sections': {'growth': ['x']}}), ('team_meeting', {'pm_note': 'x'}),
        ):
            self._begin(meeting_type)
            self.assertEqual(self._patch({'revision': 0, **change}).status_code, 200)
        self.assertEqual(Notification.objects.count(), 0)

    def test_only_the_author_edits(self):
        meeting = self._begin()
        before = self._stored(meeting)
        for user in self._strangers():
            self.assertIn(self._patch({'revision': 0}, user).status_code, (403, 404), user)
        self.assertEqual(self._stored(meeting), before)

    def test_the_old_door_does_not_write_template_meetings(self):
        meeting = self._begin()
        before = self._stored(meeting)
        old = self._meeting('one_on_one')
        for user in (self.lm, self.staff):
            for method, path, body in (
                ('patch', '', {'notes': 'x'}), ('put', '', {}), ('post', 'share/', {'summary': 'x'}),
            ):
                response = self._call(user, method, f'{API}meetings/{meeting.pk}/{path}', body)
                self.assertEqual(response.status_code, 409, (user, method, path))
                self.assertIn('detail', response.data)
            self.assertEqual(self._stored(meeting), before)
            self.assertEqual(
                self._call(user, 'patch', f'{API}meetings/{old.pk}/', {'notes': 'x'}).status_code, 200)
            self.assertEqual(
                self._call(user, 'post', f'{API}meetings/{old.pk}/share/', {'summary': 'x'}).status_code, 200)
        self.assertEqual(self._call(self.other_lm, 'patch', f'{API}meetings/{meeting.pk}/', {}).status_code, 404)
        rows = self._call(self.lm, 'get', f'{API}meetings/').data['results']
        self.assertEqual({row['id']: row['template_version'] for row in rows}, {meeting.pk: 1, old.pk: 0})


class LiveConfidentialTests(LiveEditBase):
    SECRET = 'KEYSIGNAL-MARK'
    BODY = {
        'attrition_risk': 'high', 'key_signals': SECRET, 'escalation_needed': True,
        'escalation_topic': 'TOPIC-MARK', 'escalation_date': '2026-12-20'}

    def _begin(self, meeting_type='one_on_one'):
        meeting = super()._begin(meeting_type)
        self.block = f'{self.url}confidential/'
        return meeting

    def test_the_author_reads_and_writes(self):
        self._begin()
        empty = self._call(self.lm, 'get', self.block)
        self.assertEqual((empty.status_code, empty.data), (200, {
            'attrition_risk': '', 'key_signals': '', 'escalation_needed': False, 'escalation_topic': '',
            'escalation_date': None, 'revision': 0}))
        self.assertEqual(MeetingConfidential.objects.count(), 0)  # looking creates nothing
        saved = self._patch({'revision': 0, **self.BODY}, url=self.block)
        self.assertEqual((saved.status_code, saved.data), (200, {**self.BODY, 'revision': 1}))
        self._patch({'revision': 1, 'attrition_risk': 'low'}, url=self.block)
        again = self._call(self.lm, 'get', self.block)
        self.assertEqual(again.data, {**self.BODY, 'attrition_risk': 'low', 'revision': 2})
        for response in (empty, saved, again):
            self.assertIn('no-store', response['Cache-Control'])

    def test_a_stale_or_bad_save_changes_nothing(self):
        meeting = self._begin()
        self._patch({'revision': 0, **self.BODY}, url=self.block)
        before = self._stored(meeting)
        stale = self._patch({'revision': 0, 'key_signals': 'other'}, url=self.block)
        self.assertEqual((stale.status_code, stale.data['current']), (409, {**self.BODY, 'revision': 1}))
        self.assertIn('no-store', stale['Cache-Control'])
        for body in ({'key_signals': 'x'}, {'revision': 1, 'attrition_risk': 'extreme'},
                     {'revision': 1, 'escalation_date': 'soon'}, {'revision': 1, 'signals': 'x'}):
            self.assertEqual(self._patch(body, url=self.block).status_code, 400, body)
        self.assertEqual(self._stored(meeting), before)

    def test_a_squad_meeting_has_none(self):
        self._begin('team_meeting')
        self.assertEqual(self._call(self.lm, 'get', self.block).status_code, 400)
        self.assertEqual(self._patch({'revision': 0, **self.BODY}, url=self.block).status_code, 400)
        self.assertEqual(MeetingConfidential.objects.count(), 0)

    def test_the_meeting_does_not_say_that_it_exists(self):
        self._begin()
        before = self._call(self.lm, 'get', self.url).data
        self._patch({'revision': 0, **self.BODY}, url=self.block)
        self.assertEqual(self._call(self.lm, 'get', self.url).data, before)

    def test_nobody_else_and_no_other_door(self):
        meeting = self._begin()
        self._patch({'revision': 0, **self.BODY}, url=self.block)
        # The widest case: shared with the employee, the PM and the HBPR.
        Meeting.objects.filter(pk=meeting.pk).update(shared_at=timezone.now(), shared_summary='Minutes')
        for role, reader in (('project_manager', self.pm), ('hbpr', self.hbpr)):
            MeetingShare.objects.create(meeting=meeting, reader=reader, shared_by=self.lm, role=role)
        strangers = self._strangers()
        before = self._stored(meeting)
        doors = [
            self.url, f'{API}meetings/', f'{API}meetings/{meeting.pk}/', f'{API}meetings/?q={self.SECRET}',
            f'{API}meetings/?file_format=csv', f'{API}my-records/',
            f'{API}pm/records/', f'{API}pm/records/meeting/{meeting.pk}/',
            f'{API}pm/records/?search={self.SECRET}', f'{API}hbpr/records/?kind=meetings',
        ]
        for user in (*strangers, self.lm):
            for door in doors:
                response = self._call(user, 'get', door)
                self.assertIn(response.status_code, (200, 403, 404), door)
                for word in (self.SECRET, 'TOPIC-MARK', 'confidential', 'attrition'):
                    self.assertNotIn(word, response.content.decode(), (user, door))
        # An employee's new Line Manager is a stranger too.
        self.employee.profile.albanian_tl = self.other_lm
        self.employee.profile.save()
        for user in strangers:
            self.assertIn(self._call(user, 'get', self.block).status_code, (403, 404), user)
            self.assertIn(self._patch({'revision': 1}, user, self.block).status_code, (403, 404), user)
        self.assertEqual(self._stored(meeting), before)
        self.assertEqual(self._call(self.lm, 'get', self.block).status_code, 200)
        for model in (Notification, AuditLog):
            self.assertNotIn(self.SECRET, str(list(model.objects.values())))

    def test_nothing_is_logged(self):
        self._begin()
        with self.assertLogs(level='DEBUG') as logs:
            self._patch({'revision': 0, **self.BODY}, url=self.block)
            self._patch({'revision': 0, **self.BODY}, url=self.block)
            self._patch({'revision': 1, 'escalation_date': 'soon', 'key_signals': self.SECRET}, url=self.block)
        app_logs = [record for record in logs.records if not record.name.startswith('django.db')]
        self.assertNotIn(self.SECRET, str([record.getMessage() for record in app_logs]))


class ActionItemBase(LiveEditBase):
    ITEMS = f'{API}action-items/'

    def setUp(self):
        super().setUp()
        self._allow_old_entries()

    def _on(self, day, meeting_type='one_on_one'):
        started_at = datetime(2026, 12, day, 10, tzinfo=TIRANE).isoformat()
        if meeting_type == 'one_on_one':
            response = self._start(meeting_type=meeting_type, counterparty=self.employee.id, started_at=started_at)
        else:
            response = self._start_squad(started_at=started_at)
        return Meeting.objects.get(pk=response.data['id'])

    def _add(self, meeting, user=None, **extra):
        return self._call(
            user or self.lm, 'post', self.ITEMS, {'meeting': meeting.pk, 'text': 'Order laptop', **extra})

    def _item_call(self, item_id, body, door='', user=None):
        return self._call(user or self.lm, 'post' if door else 'patch', f'{self.ITEMS}{item_id}/{door}', body)

    def _listed(self, meeting):
        data = self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/').data
        in_page = [item['text'] for item in data['action_items']]
        self.assertEqual([item['text'] for item in build_minutes(meeting)['action_items']], in_page)
        return in_page


class ActionItemTests(ActionItemBase):
    def test_create_copies_the_target_from_the_meeting(self):
        meeting = self._on(8)
        response = self._add(
            meeting, text='  Order laptop ', owner=self.employee.id, due_date='2026-12-20', escalate=True,
            status='ongoing')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data, {
            'id': response.data['id'], 'revision': 0, 'employee': self.employee.id, 'team': None,
            'opened_in': meeting.pk, 'opened_on': meeting.occurred_on, 'closed_in': None,
            'closed_on': None, 'owner': self.employee.id,
            'owner_name': 'mv_employee', 'text': 'Order laptop', 'due_date': '2026-12-20', 'status': 'ongoing',
            'escalate': True})
        self.assertEqual(MeetingActionItem.objects.get().leader, self.lm)
        squad = self._add(self._on(8, 'team_meeting'), owner=self.lm.id).data
        self.assertEqual((squad['employee'], squad['team'], squad['status']), (None, None, 'open'))

    def _unfinished(self, on=None, user=None):
        response = self._call(user or self.lm, 'get', f"{self.ITEMS}unfinished/{f'?on={on}' if on else ''}")
        self.assertEqual(response.status_code, 200, response.data)
        return response.json()

    def test_unfinished_counts_are_those_the_meeting_page_would_list(self):
        single, squad = self._on(8), self._on(8, 'team_meeting')
        done = self._add(single, text='Done later').data
        self._add(single, status='ongoing')
        self._add(squad)
        self._item_call(done['id'], {'revision': 0, 'meeting': self._on(10).pk}, 'close/')
        self._add(self._on(11), text='Later')
        person = str(self.employee.pk)
        self.assertEqual(self._unfinished(), {'people': {person: 2}, 'squad': 1})
        self.assertEqual(self._unfinished('2026-12-10'), {'people': {person: 1}, 'squad': 1})
        self.assertEqual(self._unfinished('2026-12-07'), {'people': {}, 'squad': 0})
        page = self._call(self.lm, 'get', f'{self.LIVE}{self._on(12).pk}/').data['action_items']
        self.assertEqual(len([item for item in page if item['status'] != 'closed']), 2)

    def test_unfinished_counts_are_the_callers_own(self):
        self._add(self._on(8))
        self.assertEqual(self._unfinished(user=self.other_lm), {'people': {}, 'squad': 0})
        self.assertEqual(self._call(self.lm, 'get', f'{self.ITEMS}unfinished/?on=soon').status_code, 400)

    def test_bad_input_saves_nothing(self):
        meeting = self._on(8)
        for body in (
            {'text': ' '}, {'text': 'x' * 501}, {'status': 'closed'}, {'owner': self.other_lm.id},
            {'owner': self.manager.id}, {'owner': 999999}, {'employee': self.staff.id}, {'closed_on': '2026-12-08'},
        ):
            self.assertEqual(self._add(meeting, **body).status_code, 400, body)
        self.assertEqual(self._call(self.lm, 'post', self.ITEMS, {'text': 'x'}).status_code, 400)
        self.assertEqual(self._add(self._meeting('one_on_one')).status_code, 404)  # an old-form meeting
        self.assertEqual(MeetingActionItem.objects.count(), 0)

    def test_the_owner_of_a_squad_item_is_a_current_member(self):
        meeting = self._on(8, 'team_meeting')
        item = self._add(meeting, owner=self.employee.id).data
        self.employee.profile.albanian_tl = self.other_lm
        self.employee.profile.save()
        self.assertEqual(self._add(meeting, owner=self.employee.id).status_code, 400)
        # The owner who was already there stays when another field is saved.
        body = {'revision': 0, 'owner': self.employee.id, 'text': 'New text'}
        self.assertEqual(self._item_call(item['id'], body).status_code, 200)

    def test_an_item_is_carried_until_it_is_closed(self):
        first, second, third = self._on(1), self._on(8), self._on(15)
        opened = self._add(first, text='opened').data
        self._add(first, text='ongoing', status='ongoing').data
        self._add(third, text='later')
        self.assertEqual(self._listed(second), ['opened', 'ongoing'])
        closed = self._item_call(opened['id'], {'revision': 0, 'meeting': second.pk}, 'close/')
        self.assertEqual(closed.status_code, 200, closed.data)
        self.assertEqual(
            (closed.data['status'], closed.data['closed_in'], closed.data['closed_on'], closed.data['revision']),
            ('closed', second.pk, '2026-12-15', 1))
        self.assertEqual(self._listed(second), ['opened', 'ongoing'])
        self.assertEqual(self._listed(third), ['ongoing', 'later'])
        self.assertEqual(self._listed(self._on(8, 'team_meeting')), [])
        # The earlier meeting keeps what was agreed there; only the later item is not its own.
        self.assertEqual(self._listed(self._on(1)), ['opened', 'ongoing'])

    def test_a_carried_item_says_when_it_was_opened(self):
        first, second = self._on(1), self._on(8)
        self._add(first)
        listed = self._call(self.lm, 'get', f'{self.LIVE}{second.pk}/').data['action_items']
        self.assertEqual([item['opened_on'] for item in listed], [date(2026, 12, 1)])

    def test_an_item_closed_outside_a_meeting_stays_where_it_was_open(self):
        first, today = self._on(1), self._on(15)
        item = self._add(first).data['id']
        self._item_call(item, {'revision': 0, 'meeting': None}, 'close/')
        self.assertEqual(self._listed(first), ['Order laptop'])
        self.assertEqual(self._listed(today), ['Order laptop'])
        MeetingActionItem.objects.update(closed_on=date(2026, 12, 8))
        self.assertEqual(self._listed(first), ['Order laptop'])
        self.assertEqual(self._listed(today), [])

    def test_an_earlier_meeting_entered_later_lists_nothing_newer(self):
        self._add(self._on(8))
        self.assertEqual(self._listed(self._on(2)), [])

    def test_only_close_closes_and_reopen_clears_both(self):
        meeting = self._on(8)
        item = self._add(meeting).data['id']
        self.assertEqual(self._item_call(item, {'revision': 0, 'status': 'closed'}).status_code, 400)
        self.assertEqual(self._item_call(item, {'revision': 0}, 'close/').status_code, 400)  # no meeting named
        self.assertEqual(self._item_call(item, {'revision': 0}, 'reopen/').status_code, 400)  # not closed
        self.assertEqual(self._item_call(item, {'revision': 0, 'meeting': meeting.pk}, 'close/').status_code, 200)
        self.assertEqual(self._item_call(item, {'revision': 1, 'meeting': meeting.pk}, 'close/').status_code, 400)
        self.assertEqual(self._item_call(item, {'revision': 1, 'status': 'open'}).status_code, 400)
        reopened = self._item_call(item, {'revision': 1}, 'reopen/').data
        self.assertEqual(
            (reopened['status'], reopened['closed_in'], reopened['closed_on'], reopened['revision']),
            ('open', None, None, 2))

    def test_an_item_closes_only_in_a_meeting_that_lists_it(self):
        item = self._add(self._on(8)).data['id']
        for meeting in (self._on(1), self._on(8, 'team_meeting')):
            self.assertEqual(
                self._item_call(item, {'revision': 0, 'meeting': meeting.pk}, 'close/').status_code, 400)
        self.assertEqual(
            self._item_call(item, {'revision': 0, 'meeting': self._meeting().pk}, 'close/').status_code, 404)

    def test_an_item_whose_person_is_gone_can_be_closed(self):
        item = self._add(self._on(8)).data['id']
        MeetingActionItem.objects.update(employee=None, opened_in=None)
        self.assertEqual([row['id'] for row in self._call(self.lm, 'get', self.ITEMS).data['results']], [item])
        closed = self._item_call(item, {'revision': 0, 'meeting': None}, 'close/')
        self.assertEqual((closed.status_code, closed.data['closed_on']), (200, '2026-12-15'), closed.data)

    def test_a_stale_save_changes_nothing(self):
        meeting = self._on(8)
        item = self._add(meeting).data['id']
        current = self._item_call(item, {'revision': 0, 'text': 'New', 'due_date': None}).data
        self.assertEqual((current['text'], current['revision']), ('New', 1))
        for door, body in (('', {'text': 'Old'}), ('close/', {'meeting': meeting.pk}), ('reopen/', {})):
            response = self._item_call(item, {'revision': 0, **body}, door)
            self.assertEqual((response.status_code, response.data['current']), (409, current), door)
            self.assertEqual(self._item_call(item, body, door).status_code, 400, door)  # no revision
        self.assertEqual(self._item_call(item, {'revision': 1, 'leader': self.staff.id}).status_code, 400)

    def test_nobody_else(self):
        meeting = self._on(8)
        item = self._add(meeting).data['id']
        for user in self._strangers():
            rows = self._call(user, 'get', self.ITEMS)
            self.assertTrue(rows.status_code == 403 or rows.data['results'] == [], user)
            self.assertIn(self._add(meeting, user).status_code, (403, 404), user)
            for door, body in (('', {'text': 'x'}), ('close/', {'meeting': meeting.pk}), ('reopen/', {})):
                response = self._item_call(item, {'revision': 0, **body}, door, user)
                self.assertIn(response.status_code, (403, 404), (user, door))
        self.assertEqual(MeetingActionItem.objects.get().revision, 0)

    def test_a_closed_year(self):
        meeting = self._on(8)
        item, done = self._add(meeting).data['id'], self._add(meeting).data['id']
        self._item_call(done, {'revision': 0, 'meeting': meeting.pk}, 'close/')
        self._close_year(2026)
        self.assertEqual(self._add(meeting).status_code, 400)
        self.assertEqual(self._item_call(item, {'revision': 0, 'meeting': meeting.pk}, 'close/').status_code, 400)
        self.assertEqual(self._item_call(done, {'revision': 1}, 'reopen/').status_code, 400)
        self.assertEqual(self._item_call(done, {'revision': 1, 'text': 'x'}).status_code, 400)
        self.assertEqual(self._item_call(item, {'revision': 0, 'text': 'Still open'}).status_code, 200)


class DeleteActionItemTests(ActionItemBase):
    """For a typing mistake nobody has read yet; everything else is closed instead."""

    def _delete(self, item, user=None):
        return self._call(user or self.lm, 'delete', f'{self.ITEMS}{item}/')

    def _refused(self, item, reason):
        response = self._delete(item)
        self.assertEqual(response.status_code, 409)
        self.assertIn(reason, response.data['detail'])
        self.assertTrue(MeetingActionItem.objects.filter(pk=item).exists())

    def _mark_shared(self, meeting):
        Meeting.objects.filter(pk=meeting.pk).update(shared_at=timezone.now())

    def test_an_item_nobody_has_read_is_deleted(self):
        for kind in ('one_on_one', 'team_meeting'):
            earlier, meeting = self._on(1, kind), self._on(8, kind)
            self._mark_shared(earlier)  # it does not list the item
            for status in ('open', 'ongoing'):
                item = self._add(meeting, status=status).data['id']
                self.assertEqual(self._delete(item).status_code, 204)
        self.assertEqual(MeetingActionItem.objects.count(), 0)

    def test_a_shared_meeting_that_lists_it_stands_in_the_way(self):
        for kind in ('one_on_one', 'team_meeting'):
            meeting, later = self._on(8, kind), self._on(9, kind)
            item = self._add(meeting).data['id']
            for shared in (meeting, later):
                self._mark_shared(shared)
                self._refused(item, 'shared')
                Meeting.objects.filter(pk=shared.pk).update(shared_at=None)
            self.assertEqual(self._delete(item).status_code, 204)

    def test_meetings_that_do_not_list_it_do_not_count(self):
        meeting = self._on(8)
        item = self._add(meeting).data['id']
        self._mark_shared(self._on(9, 'team_meeting'))
        self._meeting(occurred_on=date(2026, 12, 10))  # shared with the old form, which lists no items
        self.assertEqual(self._delete(item).status_code, 204)

    def test_a_closed_item(self):
        meeting = self._on(8)
        item = self._add(meeting).data['id']
        self._item_call(item, {'revision': 0, 'meeting': meeting.pk}, 'close/')
        self._refused(item, 'closed')

    def test_a_closed_year(self):
        item = self._add(self._on(8)).data['id']
        self._close_year(2026)
        self._refused(item, '2026 is closed')

    def test_what_can_no_longer_be_checked_is_kept(self):
        item = self._add(self._on(8)).data['id']
        for gone in ({'opened_in': None}, {'employee': None}):
            before = MeetingActionItem.objects.filter(pk=item).values(*gone).get()
            MeetingActionItem.objects.filter(pk=item).update(**gone)
            self._refused(item, 'no longer')
            MeetingActionItem.objects.filter(pk=item).update(
                **{f'{field}_id': value for field, value in before.items()})

    def test_nobody_else(self):
        item = self._add(self._on(8)).data['id']
        for user in self._strangers():
            self.assertIn(self._delete(item, user).status_code, (403, 404), user)
        for user in (self.staff, self.other_lm):
            self.assertEqual(self._delete(item, user).status_code, 404)
        self.assertTrue(MeetingActionItem.objects.filter(pk=item).exists())


class DiscardTests(ActionItemBase):
    def _delete(self, meeting, user=None, door=None):
        return self._call(user or self.lm, 'delete', f'{door or self.LIVE}{meeting.pk}/')

    def test_what_stands_in_the_way(self):
        old_door = f'{API}meetings/'
        rows = [
            (self._on(8), self.LIVE), (self._on(9, 'team_meeting'), self.LIVE),
            (self._meeting(shared_at=None), old_door)]
        for meeting, door in rows:
            Meeting.objects.filter(pk=meeting.pk).update(shared_at=timezone.now())
            shared = self._delete(meeting, door=door)
            self.assertEqual(shared.status_code, 409)
            self.assertIn('shared', shared.data['detail'])
            Meeting.objects.filter(pk=meeting.pk).update(shared_at=None)
        snapshot = ScorecardMonthSnapshot.objects.create(
            leader=self.lm, month=date(2026, 12, 1), computed_at=timezone.now())
        for meeting, door in rows:
            frozen = self._delete(meeting, door=door)
            self.assertEqual(frozen.status_code, 409)
            self.assertIn('December 2026', frozen.data['detail'])
        snapshot.delete()
        self._close_year(2026)
        for meeting, door in rows:
            closed = self._delete(meeting, door=door)
            self.assertEqual(closed.status_code, 409)
            self.assertIn('2026 is closed', closed.data['detail'])
        ClosedYear.objects.all().delete()
        clear_closed_year_cache()
        # Another leader's or month's snapshot changes nothing.
        for leader, month in ((self.other_lm, 12), (self.lm, 11)):
            ScorecardMonthSnapshot.objects.create(
                leader=leader, month=date(2026, month, 1), computed_at=timezone.now())
        for meeting, door in rows:
            self.assertEqual(self._delete(meeting, door=door).status_code, 204)
        self.assertEqual(Meeting.objects.count(), 0)

    def test_staff_follow_the_same_rule_on_old_rows(self):
        meeting = self._meeting('tl_sync')
        self.assertEqual(self._delete(meeting, self.staff, f'{API}meetings/').status_code, 409)

    def test_the_old_door_never_deletes_a_template_meeting(self):
        meeting = self._on(8)
        for user in (self.lm, self.staff):
            self.assertEqual(self._delete(meeting, user, f'{API}meetings/').status_code, 409)
        self.assertTrue(Meeting.objects.filter(pk=meeting.pk).exists())

    def test_only_the_author_discards(self):
        meeting = self._on(8)
        for user in self._strangers():
            self.assertIn(self._delete(meeting, user).status_code, (403, 404), user)
        self.assertEqual(self._delete(self._meeting(shared_at=None)).status_code, 404)

    def test_its_action_items(self):
        first, second, third = self._on(1), self._on(8), self._on(15)
        kept = self._add(first, text='from an earlier meeting').data['id']
        closed_here = self._add(first, text='closed here').data['id']
        self._item_call(closed_here, {'revision': 0, 'meeting': second.pk}, 'close/')
        self._add(second, text='opened here')
        both = self._add(second, text='opened and closed here').data['id']
        self._item_call(both, {'revision': 0, 'meeting': second.pk}, 'close/')
        later = self._add(second, text='closed in a later meeting').data['id']
        self._item_call(later, {'revision': 0, 'meeting': third.pk}, 'close/')
        self.assertEqual(self._delete(second).status_code, 204)
        self.assertEqual(
            list(MeetingActionItem.objects.values_list('id', 'status', 'opened_in', 'closed_in', 'closed_on', 'revision')),
            [(kept, 'open', first.pk, None, None, 0), (closed_here, 'open', first.pk, None, None, 2),
             (later, 'closed', None, third.pk, date(2026, 12, 15), 1)])

    def test_the_preview_names_what_a_discard_does(self):
        first, meeting, third = self._on(1), self._on(8), self._on(15)
        reopened = self._add(first, text='closed here').data['id']
        self._item_call(reopened, {'revision': 0, 'meeting': meeting.pk}, 'close/')
        self._add(meeting, text='opened here')
        url = f'{self.LIVE}{meeting.pk}/discard-preview/'
        self.assertEqual(
            self._call(self.lm, 'get', url).data,
            {'reason': None, 'deleted': ['opened here'], 'kept': [], 'reopened': ['closed here']})
        Meeting.objects.filter(pk=third.pk).update(shared_at=timezone.now())
        self.assertEqual(
            self._call(self.lm, 'get', url).data,
            {'reason': None, 'deleted': [], 'kept': ['opened here'], 'reopened': ['closed here']})
        self.assertEqual(MeetingActionItem.objects.count(), 2)
        self.assertIn('shared', self._call(self.lm, 'get', f'{self.LIVE}{third.pk}/discard-preview/').data['reason'])
        for user in self._strangers():
            self.assertIn(self._call(user, 'get', url).status_code, (403, 404), user)

    def test_an_item_that_a_shared_meeting_lists_is_kept(self):
        for kind in ('one_on_one', 'team_meeting'):
            earlier, first, between, shared = (self._on(day, kind) for day in (1, 8, 9, 10))
            item = self._add(first).data['id']
            done = self._add(first, text='opened and closed here').data['id']
            Meeting.objects.filter(pk=shared.pk).update(shared_at=timezone.now())
            self._item_call(done, {'revision': 0, 'meeting': first.pk}, 'close/')
            self.assertEqual(self._delete(first).status_code, 204)
            rows = MeetingActionItem.objects.filter(pk__in=(item, done)).order_by('pk')
            # The next meeting that lists it is now its first one: an earlier one must not start to.
            self.assertEqual(
                list(rows.values_list('status', 'opened_in', 'closed_in', 'revision')),
                [('open', between.pk, None, 1), ('open', between.pk, None, 3)])
            self.assertEqual(self._listed(earlier), [])
            self.assertEqual(len(self._listed(shared)), 2)
            # Again for the next one, and it still cannot be deleted by itself.
            self.assertEqual(self._delete(between).status_code, 204)
            self.assertEqual({row.opened_in_id for row in rows.all()}, {shared.pk})
            self.assertEqual(self._call(self.lm, 'delete', f'{self.ITEMS}{item}/').status_code, 409)

    def test_a_shared_meeting_that_does_not_list_the_item_does_not_keep_it(self):
        earlier, meeting = self._on(1), self._on(8)
        self._add(meeting)
        Meeting.objects.filter(pk__in=(earlier.pk, self._on(9, 'team_meeting').pk)).update(shared_at=timezone.now())
        self.assertEqual(self._delete(meeting).status_code, 204)
        self.assertEqual(MeetingActionItem.objects.count(), 0)

    def test_an_item_whose_person_is_gone_is_kept_when_a_shared_meeting_may_list_it(self):
        meeting, shared = self._on(8), self._on(9)
        item = self._add(meeting).data['id']
        Meeting.objects.filter(pk=shared.pk).update(shared_at=timezone.now())
        Meeting.objects.update(counterparty=None)
        MeetingActionItem.objects.update(employee=None)
        self.assertEqual(self._delete(meeting).status_code, 204)
        # Not given to `shared`: nobody can tell any more that it was about the same person.
        self.assertIsNone(MeetingActionItem.objects.get(pk=item).opened_in)



class LiveShareTests(ActionItemBase):
    def _share(self, meeting, revision, user=None):
        return self._call(
            user or self.lm, 'post', f'{self.LIVE}{meeting.pk}/share/',
            {'revision': revision, 'summary': 'TYPED', 'expected_reader_id': self.pm.pk})

    def _write(self, meeting, revision, **sections):
        return self._patch({'revision': revision, 'sections': sections}, url=f'{self.LIVE}{meeting.pk}/').data

    def _summary(self, user, kind):
        rows = self._call(user, 'get', f'{API}my-records/').data[kind]
        return rows[0]['summary'] if rows else None

    def test_an_empty_meeting_is_not_shared(self):
        meeting = self._on(8)
        self.assertEqual(self._share(meeting, 0).status_code, 400)
        squad = self._on(8, 'team_meeting')
        # Text under a topic that is not selected is not in the minutes.
        self._write(squad, 0, topic_knowledge=['Hidden'])
        # A title carried over from the last meeting is not something written either.
        TeamMeetingDetail.objects.filter(meeting=squad).update(topic_title='Ana: Backups')
        self.assertEqual(self._share(squad, 1).status_code, 400)
        meeting.refresh_from_db()
        self.assertIsNone(meeting.shared_at)
        self._add(meeting)
        self.assertEqual(self._share(meeting, 0).status_code, 200)  # an action item is enough

    def test_a_stale_share_and_a_closed_year(self):
        meeting = self._on(8)
        self._write(meeting, 0, workload=['Text'])
        self.assertEqual(self._share(meeting, 0).status_code, 409)
        self.assertEqual(self._share(meeting, None).status_code, 400)
        self._close_year(2026)
        self.assertEqual(self._share(meeting, 1).status_code, 400)
        meeting.refresh_from_db()
        self.assertEqual((meeting.shared_at, meeting.published_minutes), (None, None))

    def test_the_readers_of_a_one_on_one(self):
        meeting = self._on(8)
        self._write(meeting, 0, workload=['Too many calls'])
        self._add(meeting, escalate=True)
        self._call(self.lm, 'patch', f'{self.LIVE}{meeting.pk}/confidential/', {
            'revision': 0, 'key_signals': 'SECRET-MARK'})
        self.assertIsNone(self._summary(self.employee, 'one_on_ones'))
        shared = self._share(meeting, 1)
        self.assertEqual((shared.status_code, shared.data['edited_since_share']), (200, False))
        self.assertNotIn('published_minutes', shared.data)
        meeting.refresh_from_db()
        self.assertEqual(meeting.published_minutes, build_minutes(meeting))
        self.assertTrue(meeting.summary_open_to_participants)
        text = self._summary(self.employee, 'one_on_ones')
        self.assertIn('Order laptop', text)
        self.assertNotIn('Too many calls', text)  # tasks only (2026-12-29)
        for role, reader, expected in (('project_manager', self.pm, 200), ('hbpr', self.hbpr, 400)):
            response = self._call(self.lm, 'post', f'{API}meetings/{meeting.pk}/share-with/', {'role': role, 'expected_reader_id': reader.pk})
            self.assertEqual(response.status_code, expected, response.data)
        self.assertEqual(self._call(self.hbpr, 'get', f'{API}meetings/{meeting.pk}/').status_code, 404)
        pm = self._call(self.pm, 'get', f'{API}pm/records/meeting/{meeting.pk}/')
        self.assertIn('| for PM', pm.data['shared_summary'])
        self.assertNotIn('HBPR', pm.data['shared_summary'])
        self.assertNotIn('for PM', text)
        texts = template_texts('one_on_one')
        for response in (pm, self._call(self.employee, 'get', f'{API}my-records/')):
            self.assertIn('Order laptop', response.content.decode())
            for word in (texts['sections'][0]['hint'], texts['guide']['core'][0], 'SECRET-MARK', 'TYPED', 'published_minutes'):
                self.assertNotIn(word, response.content.decode())
        own = self._call(self.employee, 'get', f'{API}my-records/').content.decode()
        self.assertNotIn('escalat', own)
        self.assertNotIn('Too many calls', own)
        self.assertIn('Too many calls', pm.content.decode())

    def test_the_readers_of_a_squad_meeting(self):
        meeting = self._on(8, 'team_meeting')
        self._write(meeting, 0, priorities=['Migration'])
        self._add(meeting, escalate=True)
        self.assertEqual(self._share(meeting, 1).status_code, 200)
        text = self._summary(self.employee, 'team_meetings')
        self.assertIn('Migration', text)
        self._release(meeting)
        hbpr = self._call(self.hbpr, 'get', f'{API}meetings/{meeting.pk}/')
        self.assertEqual(hbpr.data['shared_summary'], text)
        for word in ('escalat', 'TYPED', 'published_minutes', 'partner_summary', 'for PM'):
            self.assertNotIn(word, hbpr.content.decode())

    def test_the_employee_never_reads_the_allocation(self):
        # Owner ruling Q5: "IDLE risk" is for the Line Manager, the PM and the HBPR.
        meeting = self._on(8)
        self._write(meeting, 0, workload=['Text'])
        self._patch({'revision': 1, 'details': {'allocation_status': 'idle_risk', 'pulse_workload': 5}},
                    url=f'{self.LIVE}{meeting.pk}/')
        self._share(meeting, 2)
        # Tasks only since 2026-12-29: no pulse either.
        self.assertNotRegex(self._call(self.employee, 'get', f'{API}my-records/').content.decode(), r'(?i)idle|allocation|pulse')
        self._call(self.lm, 'post', f'{API}meetings/{meeting.pk}/share-with/', {'role': 'project_manager', 'expected_reader_id': self.pm.pk})
        pm = self._call(self.pm, 'get', f'{API}pm/records/meeting/{meeting.pk}/')
        self.assertIn('Allocation: IDLE risk', pm.data['shared_summary'])

    def test_the_pm_reads_squad_minutes_with_the_squad_until_stopped(self):
        meeting = self._on(8, 'team_meeting')
        self._write(meeting, 0, priorities=['Migration'])
        self._add(meeting, escalate=True)
        doors = lambda: (  # noqa: E731
            self._call(self.pm, 'get', f'{API}pm/records/meeting/{meeting.pk}/'),
            self._call(self.pm, 'get', f'{API}pm/records/?search=migration'))
        share_with = lambda: self._call(  # noqa: E731
            self.lm, 'post', f'{API}meetings/{meeting.pk}/share-with/', {'role': 'project_manager', 'expected_reader_id': self.pm.pk})
        self.assertEqual(share_with().status_code, 400)  # never by hand
        self._share(meeting, 1)
        self.assertEqual(doors()[0].status_code, 404)  # not before the deadline
        self._release(meeting)
        detail, search = doors()
        self.assertEqual(search.data['results'][0]['shared_summary'], detail.data['shared_summary'])
        self.assertIn('Order laptop', detail.data['shared_summary'])
        self.assertIn('| for PM', detail.data['shared_summary'])
        # Never the live text.
        self._write(meeting, 1, priorities=['Unshared edit'])
        self.assertNotIn('Unshared edit', doors()[0].data['shared_summary'])
        self._call(self.lm, 'post', f'{API}meetings/{meeting.pk}/stop-sharing/', {'role': 'project_manager'})
        detail, search = doors()
        self.assertEqual((detail.status_code, search.data['count']), (404, 0))

    def test_an_edit_is_unseen_until_shared_again(self):
        meeting = self._on(8)
        self._write(meeting, 0, workload=['First text'])
        first = self._share(meeting, 1).data
        text = self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/minutes/').data['summary']
        self.assertTrue(self._write(meeting, 1, workload=['Second text'])['edited_since_share'])
        self.assertEqual(self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/minutes/').data['summary'], text)
        self.assertFalse(self._write(meeting, 2, workload=['First text'])['edited_since_share'])
        self._write(meeting, 3, workload=['Second text'])
        with patch('django.utils.timezone.now', return_value=timezone.now() + timedelta(hours=1)):
            second = self._share(meeting, 4).data
        self.assertIn('Second text', self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/minutes/').data['summary'])
        self.assertFalse(second['edited_since_share'])
        self.assertEqual(second['first_shared_at'], first['first_shared_at'])
        self.assertGreater(second['shared_at'], first['shared_at'])

    def test_a_retired_field_of_an_old_share_is_not_an_edit(self):
        # The call count left the screens (owner ruling 2026-12-27); old stored minutes still hold it.
        meeting = self._on(8)
        self._write(meeting, 0, workload=['Text'])
        self._share(meeting, 1)
        meeting.refresh_from_db()
        meeting.published_minutes['detail']['call_count'] = 7
        meeting.save(update_fields=['published_minutes'])
        live = self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/').data
        self.assertEqual((live['edited_since_share'], 'call_count' in live['details']), (False, False))
        answer = self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/minutes/')
        self.assertEqual(answer.status_code, 200)
        self.assertNotIn('number of calls', str(answer.data['minutes']))

    def test_the_shared_copy_keeps_its_headings(self):
        meeting = self._on(8)
        self._write(meeting, 0, workload=['Too many calls'])
        self._share(meeting, 1)
        meeting.refresh_from_db()
        text = as_text(meeting.published_minutes)
        self.assertIn('Workload, Standby & EPR Evidence', text)
        with patch.dict(definition_of('one_on_one').sections, workload='NEW HEADING'):
            meeting.refresh_from_db()
            self.assertEqual(as_text(meeting.published_minutes), text)
            self.assertNotIn('NEW HEADING', str(meeting.published_minutes))
            self.assertIn('NEW HEADING', as_text(build_minutes(meeting)))

    def test_sharing_again_keeps_an_item_closed_in_a_later_meeting(self):
        self._allow_old_entries()
        first, second = self._on(1), self._on(8)
        item = self._add(first).data['id']
        self._share(first, 0)
        self._item_call(item, {'revision': 0, 'meeting': second.pk}, 'close/')
        self._write(first, 0, workload=['Added later'])
        self.assertEqual(self._share(first, 1).status_code, 200)
        text = self._call(self.lm, 'get', f'{self.LIVE}{first.pk}/minutes/').data['summary']
        self.assertIn('Added later', text)
        self.assertIn('- Order laptop | Closed', text)

    def test_only_the_author_shares(self):
        meeting = self._on(8)
        self._write(meeting, 0, workload=['Text'])
        for user in self._strangers():
            self.assertIn(self._share(meeting, 1, user).status_code, (403, 404), user)

    def test_who_is_told(self):
        meeting = self._on(8, 'team_meeting')
        self._write(meeting, 0, priorities=['Migration'])
        one_on_one = self._on(8)
        self._write(one_on_one, 0, workload=['Text'])
        self.assertEqual(Notification.objects.count(), 0)
        self._share(meeting, 1)  # the squad only
        told = lambda: sorted(Notification.objects.values_list('user__username', flat=True))  # noqa: E731
        self.assertEqual(told(), ['mv_employee'])
        self._release(meeting)  # the HBPR and the paired Project Manager, at the deadline
        self.assertEqual(told(), ['mv_employee', 'mv_hbpr', 'mv_pm'])
        self._write(meeting, 1, priorities=['Other'])
        self._share(meeting, 2)
        self.assertEqual(told(), ['mv_employee', 'mv_hbpr', 'mv_pm'])
        self._share(one_on_one, 1)
        self.assertEqual(told(), ['mv_employee', 'mv_employee', 'mv_hbpr', 'mv_pm'])
        self.assertNotIn('Migration', str(list(Notification.objects.values())))
