"""One squad meeting of a leader with all their direct reports (owner ruling, 2026-12-27).

Teams serve the calendar and play no part here. Old per-team meetings keep their team and its rule.
"""
from datetime import date

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.users.models import Team, TeamMembership
from plugins.notifications.models import Notification
from plugins.tl_scorecard import export_kinds
from plugins.tl_scorecard.meeting_access import minutes_audience
from plugins.tl_scorecard.meeting_live import squad_readers
from plugins.tl_scorecard.models import Meeting, MeetingActionItem, MeetingShare, TeamMeetingDetail
from plugins.tl_scorecard.test_meeting_live import DAY, LiveBase
from plugins.tl_scorecard.test_meeting_visibility import API


class SquadBase(LiveBase):
    """``employee`` is in the leader's team; ``teamless`` reports to them and is in no team."""

    def setUp(self):
        super().setUp()
        self.teamless = self._user('sq_teamless', 'employee', albanian_tl=self.lm)

    def _squad(self, user=None, **body):
        return self._start(user, **{'meeting_type': 'team_meeting', **body})

    def _squad_meeting(self, **body):
        response = self._squad(**body)
        self.assertEqual(response.status_code, 201, response.data)
        return Meeting.objects.get(pk=response.data['id'])

    def _rows(self, data):
        return {row['user']: (row['role'], row['attended']) for row in data['attendees']}


class SquadStartTests(SquadBase):
    def test_every_direct_report_is_listed_and_the_pm_as_a_guest(self):
        outsider = self._user('sq_outsider', 'employee', albanian_tl=self.other_lm)
        TeamMembership.objects.create(user_profile=outsider.profile, team=self.team)
        response = self._squad()
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(self._rows(response.data), {
            self.employee.pk: ('member', None), self.teamless.pk: ('member', None),
            self.pm.pk: ('project_manager', None), self.hbpr.pk: ('hrbp', None)})
        self.assertEqual((response.data['team'], response.data['header']['team']), (None, None))

    def test_a_second_start_opens_it_and_the_database_keeps_one_a_day(self):
        first = self._squad_meeting()
        again = self._squad()
        self.assertEqual((again.status_code, again.data['id']), (200, first.pk))
        with self.assertRaises(IntegrityError), transaction.atomic():
            Meeting.objects.create(
                meeting_type='team_meeting', organizer=self.lm, occurred_on=first.occurred_on, template_version=1)

    def test_no_team_is_chosen_and_a_direct_report_is_needed(self):
        self.assertEqual(self._squad(team=self.team.pk).status_code, 400)
        for user in (self.employee, self.teamless):
            user.profile.albanian_tl = None
            user.profile.save()
        self.assertEqual(self._squad().status_code, 400)
        options = self._call(self.lm, 'get', f'{self.LIVE}start-options/').data
        self.assertEqual(options['has_squad_members'], False)
        self.assertNotIn('teams', options)
        self.assertEqual(Meeting.objects.count(), 0)

    def test_somebody_who_joined_after_the_start_can_be_added(self):
        meeting = self._squad_meeting()
        url = f'{self.LIVE}{meeting.pk}/'
        joined = self._user('sq_joined', 'employee', albanian_tl=self.lm)
        guests = {row['user']: row['role'] for row in self._call(self.lm, 'get', url).data['guests']}
        self.assertEqual(guests, {
            self.hbpr.pk: 'hrbp', self.pm.pk: 'project_manager', joined.pk: 'member'})
        saved = self._call(self.lm, 'patch', url, {
            'revision': 0, 'attendance': [{'user': joined.pk, 'attended': True}]})
        self.assertEqual(saved.status_code, 200, saved.data)
        self.assertEqual(self._rows(saved.data)[joined.pk], ('member', True))

    def test_the_old_form_makes_no_squad_meeting(self):
        for body in ({'team': self.team.pk}, {}):
            response = self._call(self.lm, 'post', f'{API}meetings/', {
                'meeting_type': 'team_meeting', 'occurred_on': DAY.isoformat(), **body})
            self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(Meeting.objects.count(), 0)

    def test_the_planned_topic_follows_the_latest_squad_meeting_of_any_team(self):
        old = Meeting.objects.create(
            meeting_type='team_meeting', organizer=self.lm, team=self.team, occurred_on=date(2026, 12, 1),
            template_version=1)
        TeamMeetingDetail.objects.create(meeting=old, next_topic='Backups')
        self.assertEqual(self._squad().data['details']['topic_title'], 'Backups')


class SquadItemBase(SquadBase):
    ITEMS = f'{API}action-items/'

    def _old(self, team, day=1):
        meeting = Meeting.objects.create(
            meeting_type='team_meeting', organizer=self.lm, team=team, occurred_on=date(2026, 12, day),
            template_version=1)
        TeamMeetingDetail.objects.create(meeting=meeting)
        return meeting

    def _item(self, meeting, text, **extra):
        return MeetingActionItem.objects.create(**{
            'leader': self.lm, 'opened_in': meeting, 'team': meeting.team, 'for_squad': True, 'text': text, **extra})

    def _listed(self, meeting):
        data = self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/').data
        return [item['text'] for item in data['action_items']]


class SquadItemTests(SquadItemBase):
    def test_the_squad_carries_the_open_items_of_every_old_team(self):
        other = Team.objects.create(name='Squad W', code='MVW', team_leader=self.lm)
        first, second = self._old(self.team), self._old(other, 2)
        self._item(first, 'of V')
        self._item(second, 'of W')
        meeting = self._squad_meeting()
        self.assertEqual(self._listed(meeting), ['of V', 'of W'])
        # An old meeting lists only its own team's.
        self.assertEqual(self._listed(first), ['of V'])
        self.assertEqual(self._listed(second), ['of W'])

    def test_a_one_on_one_item_of_an_erased_employee_never_enters_the_squad(self):
        one = Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.lm, occurred_on=date(2026, 12, 1), template_version=1)
        MeetingActionItem.objects.create(leader=self.lm, opened_in=one, text='private')
        self.assertEqual(self._listed(self._squad_meeting()), [])

    def test_an_item_of_the_squad_is_created_closed_and_guarded(self):
        meeting = self._squad_meeting()
        added = self._call(self.lm, 'post', self.ITEMS, {
            'meeting': meeting.pk, 'text': 'new', 'owner': self.teamless.pk})
        self.assertEqual(added.status_code, 201, added.data)
        item = MeetingActionItem.objects.get()
        self.assertEqual((item.for_squad, item.team_id, item.employee_id), (True, None, None))
        self.assertEqual(self._call(self.lm, 'post', self.ITEMS, {
            'meeting': meeting.pk, 'text': 'x', 'owner': self.other_lm.pk}).status_code, 400)
        old = self._old(self.team)
        carried = self._item(old, 'carried')
        closed = self._call(self.lm, 'post', f'{self.ITEMS}{carried.pk}/close/', {
            'revision': 0, 'meeting': meeting.pk})
        self.assertEqual(closed.status_code, 200, closed.data)
        overview = self._call(self.lm, 'get', f'{self.LIVE}overview/').data
        self.assertEqual(overview['meetings'][str(meeting.pk)]['open_actions'], 1)
        self.assertEqual(overview['meetings'][str(old.pk)]['open_actions'], 0)

    def test_a_shared_squad_meeting_keeps_an_old_item_from_being_deleted(self):
        carried = self._item(self._old(self.team), 'carried')
        meeting = self._squad_meeting()
        Meeting.objects.filter(pk=meeting.pk).update(shared_at=timezone.now())
        self.assertEqual(self._call(self.lm, 'delete', f'{self.ITEMS}{carried.pk}/').status_code, 409)

    def test_discarding_keeps_an_item_a_shared_squad_meeting_lists(self):
        old = self._old(self.team)
        carried = self._item(old, 'carried')
        meeting = self._squad_meeting()
        Meeting.objects.filter(pk=meeting.pk).update(shared_at=timezone.now())
        self.assertEqual(self._call(self.lm, 'delete', f'{self.LIVE}{old.pk}/').status_code, 204)
        carried.refresh_from_db()
        self.assertEqual(carried.opened_in_id, meeting.pk)


class SquadReaderTests(SquadItemBase):
    """A squad without a team is read by who was listed as a member and still reports to the leader."""

    def _shared(self):
        meeting = self._squad_meeting()
        url = f'{self.LIVE}{meeting.pk}/'
        self._call(self.lm, 'patch', url, {'revision': 0, 'sections': {'priorities': ['Migration']}})
        shared = self._call(self.lm, 'post', f'{url}share/', {'revision': 1, 'expected_reader_id': self.pm.pk})
        self.assertEqual(shared.status_code, 200, shared.data)
        meeting.refresh_from_db()
        return meeting

    def _records(self, user):
        return [row['id'] for row in self._call(user, 'get', f'{API}my-records/').data['team_meetings']]

    def _told(self):
        return set(Notification.objects.filter(title='Squad meeting minutes shared').values_list(
            'user_id', flat=True))

    def test_the_listed_members_read_and_are_told_and_a_new_report_is_neither(self):
        later = self._user('sq_later', 'employee', albanian_tl=self.other_lm)
        with self.captureOnCommitCallbacks(execute=True):
            meeting = self._shared()
        joined = self._user('sq_joined', 'employee', albanian_tl=self.lm)
        for user in (self.employee, self.teamless):
            self.assertEqual(self._records(user), [meeting.pk])
            self.assertIsNotNone(minutes_audience(user, meeting))
        self.assertEqual(self._told(), {self.employee.pk, self.teamless.pk})
        self.assertEqual({user.pk for user in squad_readers(meeting)}, self._told())
        for user in (joined, later, self.pm):
            self.assertEqual(self._records(user), [])
        for user in (joined, later):
            self.assertIsNone(minutes_audience(user, meeting))
        self.assertIsNone(minutes_audience(self.pm, meeting))  # not before the deadline
        self._release(meeting)
        meeting.refresh_from_db()
        self.assertEqual(minutes_audience(self.pm, meeting), 'partner')

    def test_who_left_the_leader_reads_no_more(self):
        meeting = self._shared()
        self.teamless.profile.albanian_tl = self.other_lm
        self.teamless.profile.save()
        self.assertEqual(self._records(self.teamless), [])
        self.assertEqual({user.pk for user in squad_readers(meeting)}, {self.employee.pk})

    def test_an_old_team_meeting_keeps_its_membership_rule(self):
        old = self._old(self.team)
        Meeting.objects.filter(pk=old.pk).update(shared_at=timezone.now(), summary_open_to_participants=True)
        self.assertEqual(self._records(self.employee), [old.pk])
        self.assertEqual(self._records(self.teamless), [])

    def test_the_pdf_is_named_without_a_team(self):
        meeting = self._shared()
        payload = export_kinds._minutes_payload(self.lm, {'meeting': meeting.pk})
        self.assertEqual(payload['subject'], 'Squad meeting')


class SquadPmTotalsTests(SquadItemBase):
    def _published(self, meeting, *items):
        Meeting.objects.filter(pk=meeting.pk).update(
            shared_at=timezone.now(), partner_summary='text', published_minutes={
                'version': 1, 'meeting_type': 'team_meeting', 'date': meeting.occurred_on.isoformat(), 'header': {},
                'detail': {}, 'attendance': [], 'sections': [], 'revision': 1, 'action_items': [
                    {'text': text, 'owner': '', 'due_date': None, 'status': 'open', 'escalate': False}
                    for text in items]})
        MeetingShare.objects.create(meeting=meeting, reader=self.pm, shared_by=self.lm, role='project_manager')

    def test_one_squad_per_leader_counts_a_carried_item_once(self):
        other = Team.objects.create(name='Squad W', code='MVW', team_leader=self.lm)
        self._published(self._old(self.team, 1), 'a')
        self._published(self._old(other, 2), 'b')
        totals = lambda: self._call(self.pm, 'get', f'{API}pm/meeting-totals/').data['open_actions']  # noqa: E731
        self.assertEqual(totals(), 2)
        self._published(self._squad_meeting(), 'a', 'b')
        self.assertEqual(totals(), 2)
