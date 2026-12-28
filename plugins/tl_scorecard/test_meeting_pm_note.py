"""Who reads what a Line Manager writes about a meeting (owner ruling 2026-12-22).

- ``pm_note``: organizer, staff and the currently paired Project Manager, nobody else.
- ``shared_summary``: the other side of the meeting. A squad summary is for the squad,
  so the Project Manager gets the note instead, never the summary.
"""
from datetime import date
from io import BytesIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone
from openpyxl import load_workbook
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role
from apps.users.models import Team, TeamMembership
from apps.users.models.hbpr import HbprAlbanianTlAssignment
from apps.users.services.pm_assignments import assign_pm, end_pm_assignment
from core.utils.clock_testing import pin_clock
from plugins.tl_scorecard import signals
from plugins.tl_scorecard.models import Meeting, MeetingAttendee, MeetingShare

User = get_user_model()
MEETINGS = '/api/plugins/tl_scorecard/meetings/'
PM_RECORDS = '/api/plugins/tl_scorecard/pm/records/'
MY_RECORDS = '/api/plugins/tl_scorecard/my-records/'
NOTE = 'NOTE FOR THE PM'
SQUAD = 'SQUAD SUMMARY'


def _mk(username, *roles, team=None, **links):
    user = User.objects.create_user(username=username, password='pw')
    for role in roles:
        assign_role(user, role)
    for field, value in links.items():
        setattr(user.profile, field, value)
    if links:
        user.profile.save(update_fields=list(links))
    if team is not None:
        TeamMembership.objects.create(user_profile=user.profile, team=team, is_primary_team=True)
    return user


class MeetingNoteTests(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        # ready() connects these only when the dev database has the plugin enabled; CI has none.
        signals.connect()

    def setUp(self):
        cache.clear()
        call_command('seed_plugin_permissions', verbosity=0)
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.admin = User.objects.create_user(username='mn_admin', password='pw', is_staff=True)
        self.pm = _mk('mn_pm', 'project_manager')
        self.other_pm = _mk('mn_other_pm', 'project_manager')
        self.manager = _mk('mn_manager', 'italian_tl')
        self.lm = _mk('mn_lm', 'albanian_tl')
        self.other_lm = _mk('mn_other_lm', 'albanian_tl')
        self.team = Team.objects.create(name='Squad A', code='MNA', team_leader=self.lm)
        self.member = _mk('mn_member', 'employee', team=self.team, albanian_tl=self.lm)
        # Same calendar team, different leader: must not read this leader's squad notes.
        self.neighbour = _mk('mn_neighbour', 'employee', team=self.team, albanian_tl=self.other_lm)
        self.pairing = assign_pm(
            project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 1), actor=self.admin,
        )

    def _api(self, user):
        api = APIClient()
        api.force_authenticate(user)
        return api

    def _meeting(self, meeting_type='team_meeting', **extra):
        defaults = {
            'organizer': self.lm, 'occurred_on': date(2026, 12, 10), 'pm_note': NOTE,
            'shared_summary': SQUAD, 'shared_at': timezone.now(), 'summary_open_to_participants': True,
            'notes': 'PRIVATE NOTES',
        }
        if meeting_type == 'team_meeting':
            defaults['team'] = self.team
        return Meeting.objects.create(meeting_type=meeting_type, **{**defaults, **extra})

    # --- writing -----------------------------------------------------------

    def test_saving_the_note_is_enough_for_the_pm_to_read_it(self):
        meeting = self._meeting(pm_note='', shared_summary='', shared_at=None)
        url = f'{MEETINGS}{meeting.id}/'
        response = self._api(self.lm).patch(url, {'pm_note': f'  {NOTE} '}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['pm_note'], NOTE)
        rows = self._api(self.pm).get(PM_RECORDS, {'type': 'meeting'}).data['results']
        self.assertEqual([(row['pm_note'], row['team_name']) for row in rows], [(NOTE, 'Squad A')])

        self._api(self.lm).patch(url, {'pm_note': ''}, format='json')
        self.assertEqual(self._api(self.pm).get(PM_RECORDS, {'type': 'meeting'}).data['count'], 0)

    def test_a_line_manager_without_a_pm_cannot_write_one(self):
        response = self._api(self.other_lm).post(MEETINGS, {
            'meeting_type': 'one_on_one', 'counterparty': self.member.id, 'occurred_on': '2026-12-10', 'pm_note': NOTE,
        }, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertIn('pm_note', response.data)

    def test_the_form_can_ask_who_reads_the_note(self):
        url = f'{MEETINGS}project-manager/'
        self.assertEqual(self._api(self.lm).get(url).data, {'name': 'mn_pm'})
        self.assertEqual(self._api(self.other_lm).get(url).data, {'name': None})
        self.assertEqual(self._api(self.member).get(url).status_code, 403)

    def test_editing_an_old_meeting_after_the_pairing_ended_still_works(self):
        meeting = self._meeting()
        end_pm_assignment(self.pairing, effective_to=date(2026, 12, 14), actor=self.admin)
        response = self._api(self.lm).patch(
            f'{MEETINGS}{meeting.id}/', {'notes': 'changed', 'pm_note': NOTE}, format='json')
        self.assertEqual(response.status_code, 200, response.data)

    # --- the PM ------------------------------------------------------------

    def test_the_pm_reads_the_note_but_never_the_squad_summary(self):
        meeting = self._meeting()
        api = self._api(self.pm)
        for response in (
            api.get(PM_RECORDS), api.get(PM_RECORDS, {'search': 'note for the pm'}),
            api.get(f'{PM_RECORDS}meeting/{meeting.id}/'),
        ):
            self.assertEqual(response.status_code, 200)
            self.assertIn(NOTE, str(response.data))
            self.assertNotIn(SQUAD, str(response.data))
            self.assertNotIn('PRIVATE NOTES', str(response.data))
        # Searching for words of the squad summary must not reveal that they exist.
        self.assertEqual(api.get(PM_RECORDS, {'search': SQUAD}).data['count'], 0)

    def test_a_squad_meeting_without_a_note_stays_hidden_even_if_its_team_is_deleted(self):
        meeting = self._meeting(pm_note='')
        api = self._api(self.pm)
        self.assertEqual(api.get(PM_RECORDS).data['count'], 0)
        Meeting.objects.filter(pk=meeting.pk).update(team=None)
        self.assertEqual(api.get(PM_RECORDS).data['count'], 0)
        self.assertEqual(api.get(f'{PM_RECORDS}meeting/{meeting.id}/').status_code, 404)

    def test_one_on_one_and_manager_sync_show_the_summary_and_the_note(self):
        meeting = self._meeting('one_on_one', counterparty=self.member)
        self._meeting('tl_sync', counterparty=self.manager)
        self.assertEqual(self._api(self.pm).get(PM_RECORDS).data['count'], 1)  # the 1-on-1 is not shared yet
        MeetingShare.objects.create(meeting=meeting, reader=self.pm, shared_by=self.lm, role='project_manager')
        rows = self._api(self.pm).get(PM_RECORDS).data['results']
        self.assertEqual([(row['shared_summary'], row['pm_note']) for row in rows], [(SQUAD, NOTE)] * 2)

    def test_one_status_for_a_meeting_in_list_search_detail_and_workbook(self):
        def share(meeting):
            MeetingShare.objects.create(meeting=meeting, reader=self.pm, shared_by=self.lm, role='project_manager')

        cases = [
            # The squad minutes exist but were not shared with this PM: the status must not say so.
            ('Note only', self._meeting()),
            ('Note and minutes', self._meeting()),
            ('Minutes only', self._meeting('one_on_one', counterparty=self.member, pm_note='')),
            ('Minutes only', self._meeting('tl_sync', counterparty=self.manager, pm_note='')),
            ('No shared content', self._meeting('tl_sync', counterparty=self.manager, pm_note='', shared_at=None)),
        ]
        share(cases[1][1])
        share(cases[2][1])
        api = self._api(self.pm)
        expected = {meeting.id: label for label, meeting in cases}

        def labels(**params):
            rows = api.get(PM_RECORDS, {'type': 'meeting', **params}).data['results']
            return {row['record_id']: row['status_label'] for row in rows}

        self.assertEqual(labels(), expected)
        self.assertEqual(labels(search='mn_lm'), expected)
        for label in set(expected.values()):
            with self.subTest(label=label):
                self.assertEqual(labels(search=label), {pk: text for pk, text in expected.items() if text == label})
        for pk, label in expected.items():
            self.assertEqual(api.get(f'{PM_RECORDS}meeting/{pk}/').data['status_label'], label)
        for params in ({}, {'search': 'mn_lm'}):
            response = api.get(f'{PM_RECORDS}export/', {'type': 'meeting', **params})
            header, *rows = load_workbook(BytesIO(response.content))['Records'].values
            self.assertEqual(
                sorted(row[header.index('Status')] for row in rows), sorted(expected.values()))

    def test_another_pm_and_a_former_pm_read_nothing(self):
        self._meeting()
        self.assertEqual(self._api(self.other_pm).get(PM_RECORDS).data['count'], 0)
        end_pm_assignment(self.pairing, effective_to=date(2026, 12, 14), actor=self.admin)
        self.assertEqual(self._api(self.pm).get(PM_RECORDS).data['count'], 0)

    # --- everyone else -----------------------------------------------------

    def test_an_hbpr_and_an_attendee_never_get_the_note(self):
        hbpr = _mk('mn_hbpr', 'hbpr')
        HbprAlbanianTlAssignment.objects.create(hbpr=hbpr, albanian_tl=self.lm, effective_from=date(2026, 12, 1))
        meeting = self._meeting()
        MeetingAttendee.objects.create(meeting=meeting, user=hbpr, role='hrbp')
        api = self._api(hbpr)
        listing = api.get(MEETINGS)
        self.assertEqual(listing.status_code, 200)
        self.assertIn(SQUAD, str(listing.data))  # proves the HBPR does read this meeting
        self.assertNotIn(NOTE, str(listing.data))
        self.assertNotIn(NOTE, str(api.get(f'{MEETINGS}{meeting.id}/').data))
        self.assertNotIn(NOTE, api.get(MEETINGS, {'file_format': 'csv'}).content.decode('utf-8-sig'))
        found = api.get(MEETINGS, {'q': NOTE})
        self.assertNotIn(SQUAD, str(found.data))

    def test_the_organizer_and_staff_read_the_note(self):
        meeting = self._meeting()
        for user in (self.lm, self.admin):
            self.assertEqual(self._api(user).get(f'{MEETINGS}{meeting.id}/').data['pm_note'], NOTE)

    def test_the_squad_reads_its_summary_and_never_the_note(self):
        self._meeting()
        data = self._api(self.member).get(MY_RECORDS).data
        self.assertEqual([(m['summary'], m['team_name']) for m in data['team_meetings']], [(SQUAD, 'Squad A')])
        self.assertNotIn(NOTE, str(data))
        self.assertNotIn('PRIVATE NOTES', str(data))
        self.assertEqual(self._api(self.neighbour).get(MY_RECORDS).data['team_meetings'], [])

    def test_the_manager_reads_a_sync_summary_and_never_the_note(self):
        self._meeting('tl_sync', counterparty=self.manager)
        data = self._api(self.manager).get(MY_RECORDS).data
        self.assertEqual([m['summary'] for m in data['manager_syncs']], [SQUAD])
        self.assertNotIn(NOTE, str(data))
        self.assertEqual(self._api(self.member).get(MY_RECORDS).data['manager_syncs'], [])

    def test_summaries_shared_before_this_release_stay_closed_until_shared_again(self):
        squad = self._meeting(summary_open_to_participants=False)
        self._meeting('tl_sync', counterparty=self.manager, summary_open_to_participants=False)
        self.assertEqual(self._api(self.member).get(MY_RECORDS).data['team_meetings'], [])
        self.assertEqual(self._api(self.manager).get(MY_RECORDS).data['manager_syncs'], [])
        self._api(self.lm).post(f'{MEETINGS}{squad.id}/share/', {
            'summary': 'Shared again', 'expected_reader_id': self.pm.pk}, format='json')
        shared = self._api(self.member).get(MY_RECORDS).data['team_meetings']
        self.assertEqual([m['summary'] for m in shared], ['Shared again'])

    def test_editing_only_the_note_does_not_alert_the_hbpr(self):
        meeting = self._meeting()
        with patch('plugins.tl_scorecard.signals._notify') as notify:
            url = f'{MEETINGS}{meeting.id}/'
            response = self._api(self.lm).patch(url, {'pm_note': 'New text'}, format='json')
            self.assertEqual((response.status_code, response.data['pm_note']), (200, 'New text'))
            notify.assert_not_called()
            self._api(self.lm).patch(url, {'occurred_on': '2026-12-09'}, format='json')
            notify.assert_called_once()  # a real change still does
