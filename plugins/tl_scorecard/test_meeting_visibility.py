"""Who reads which text of a meeting, through every door (LM meetings refactor, phase 1).

``MeetingReadersPinTests`` is the table of today's readers. A step that changes a reader
changes the matching cells here first, sees them fail, and only then changes the code.
"""
import csv
import io
from importlib import import_module
from datetime import date, timedelta
from unittest.mock import patch

from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.db import IntegrityError, connection, transaction
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from openpyxl import load_workbook
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role
from apps.users.models import Team, TeamMembership
from apps.users.models.hbpr import HbprAlbanianTlAssignment
from apps.users.services.pm_assignments import assign_pm, end_pm_assignment
from apps.users.services.user_deletion import user_delete_blockers
from core.utils.clock_testing import pin_clock
from plugins.tl_scorecard.meeting_access import (
    active_share_ids,
    can_read_shared_meeting,
)
from plugins.tl_scorecard.models import Meeting, MeetingShare

User = get_user_model()
API = '/api/plugins/tl_scorecard/'
MEETINGS = f'{API}meetings/'
# Each meeting has its own date, so a row is recognised in every format, Excel included.
DATES = {'one_on_one': '2026-12-08', 'team_meeting': '2026-12-09', 'tl_sync': '2026-12-10'}
FIELDS = {'N': 'notes', 'S': 'shared_summary', 'P': 'pm_note'}


def marker(meeting_type, letter):
    return f'{meeting_type}-{FIELDS[letter]}-marker'.replace('_', '')


class MeetingReadersBase(TestCase):
    def setUp(self):
        cache.clear()
        call_command('seed_plugin_permissions', verbosity=0)
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.staff = User.objects.create_user(username='mv_staff', password='pw', is_staff=True)
        self.pm = self._user('mv_pm', 'project_manager')
        self.hbpr = self._user('mv_hbpr', 'hbpr')
        self.manager = self._user('mv_manager', 'italian_tl')
        self.lm = self._user('mv_lm', 'albanian_tl')
        self.other_lm = self._user('mv_other_lm', 'albanian_tl')
        self.employee = self._user('mv_employee', 'employee', albanian_tl=self.lm)
        self.team = Team.objects.create(name='Squad V', code='MVA', team_leader=self.lm)
        TeamMembership.objects.create(user_profile=self.employee.profile, team=self.team, is_primary_team=True)
        self.pairing = assign_pm(
            project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 1), actor=self.staff,
        )
        self.assignment = HbprAlbanianTlAssignment.objects.create(
            hbpr=self.hbpr, albanian_tl=self.lm, effective_from=date(2026, 12, 1),
        )

    def _user(self, username, role, **links):
        user = User.objects.create_user(username=username, password='pw')
        assign_role(user, role)
        for field, value in links.items():
            setattr(user.profile, field, value)
        user.profile.save()
        return user

    def _meeting(self, meeting_type='one_on_one', **extra):
        target = {
            'one_on_one': {'counterparty': self.employee},
            'team_meeting': {'team': self.team},
            'tl_sync': {'counterparty': self.manager},
        }[meeting_type]
        return Meeting.objects.create(**{
            'meeting_type': meeting_type, 'organizer': self.lm, 'occurred_on': DATES[meeting_type],
            'shared_at': timezone.now(), 'summary_open_to_participants': True, **target,
            **{field: marker(meeting_type, letter) for letter, field in FIELDS.items()}, **extra,
        })

    def _get(self, user, path, **params):
        api = APIClient()
        api.force_authenticate(user)
        return api.get(path, params)


class MeetingReadersPinTests(MeetingReadersBase):
    """A cell is ``{meeting type: letters}``: the rows the reader gets and the texts in them
    (N notes, S shared summary, P note for the PM). ``None`` means the door is closed (403)."""

    ALL = {'one_on_one': 'NSP', 'team_meeting': 'NSP', 'tl_sync': 'NSP'}
    ALL_BUT_NOTES = {'one_on_one': 'SP', 'team_meeting': 'SP', 'tl_sync': 'SP'}
    HBPR = {'team_meeting': 'S', 'tl_sync': 'S'}
    # A 1-on-1 is absent until its Line Manager shares it (owner ruling Q1).
    PM = {'team_meeting': 'P', 'tl_sync': 'SP'}
    PM_SHARED = {'one_on_one': 'SP', **PM}
    READERS = ('lm', 'other_lm', 'employee', 'hbpr', 'pm', 'staff')
    TABLE = {
        #                 lm             other_lm employee                                  hbpr  pm    staff
        'list':          (ALL,           {},      None,                                     HBPR, None, ALL),
        'detail':        (ALL,           {},      None,                                     HBPR, None, ALL),
        'q':             (ALL,           {},      None,                                     HBPR, None, ALL),
        'csv':           (ALL_BUT_NOTES, {},      None,                                     HBPR, None, ALL_BUT_NOTES),
        'my_records':    ({},            {},      {'one_on_one': '', 'team_meeting': 'S'}, None, {},   {}),  # an old 1-on-1 gives the employee no text (2026-12-29)
        'hbpr_records':  (None,          None,    None,                                     HBPR, None, None),
        'pm_records':    (None,          None,    None,                                     None, PM,   None),
        'pm_search':     (None,          None,    None,                                     None, PM,   None),
        'pm_detail':     (None,          None,    None,                                     None, PM,   None),
        'pm_export':     (None,          None,    None,                                     None, PM,   None),
        'pm_overview':   (None,          None,    None,                                     None, 2,    None),
    }

    def setUp(self):
        super().setUp()
        self.meetings = {kind: self._meeting(kind) for kind in DATES}

    def _open(self, user, path, **params):
        response = self._get(user, path, **params)
        self.assertIn(response.status_code, (200, 403, 404), path)
        return response

    def _cell(self, rows):
        """``rows`` as ``{type: letters}``. Every row must be one of the three meetings."""
        cell = {}
        for row in rows:
            kinds = [kind for kind, day in DATES.items() if day in str(row)]
            self.assertEqual(len(kinds), 1, row)
            self.assertNotIn(kinds[0], cell)
            cell[kinds[0]] = ''.join(
                letter for letter in FIELDS
                if any(marker(kind, letter) in str(row) for kind in DATES)
            )
        return cell

    @staticmethod
    def _rows(response):
        return [
            {key: str(value) for key, value in row.items()}
            for row in (response.data['results'] if 'results' in response.data else response.data)
        ]

    def _read_rows(self, user, path, **params):
        response = self._open(user, path, **params)
        return None if response.status_code == 403 else self._cell(self._rows(response))

    def _read_details(self, user, url):
        cell = {}
        for kind, meeting in self.meetings.items():
            response = self._open(user, url.format(meeting.pk))
            if response.status_code == 403:
                return None
            if response.status_code == 200:
                cell |= self._cell([{key: str(value) for key, value in response.data.items()}])
        return cell

    def _read_search(self, user, path, param):
        """The letters of the texts whose words find the row."""
        cell = {}
        for kind in DATES:
            for letter in FIELDS:
                response = self._open(user, path, **{param: marker(kind, letter)})
                if response.status_code == 403:
                    return None
                found = self._cell(self._rows(response))
                self.assertLessEqual(set(found), {kind})
                if found:
                    cell[kind] = cell.get(kind, '') + letter
        return cell

    def door_list(self, user):
        return self._read_rows(user, MEETINGS)

    def door_detail(self, user):
        return self._read_details(user, MEETINGS + '{}/')

    def door_q(self, user):
        return self._read_search(user, MEETINGS, 'q')

    def door_csv(self, user):
        response = self._open(user, MEETINGS, file_format='csv')
        if response.status_code == 403:
            return None
        return self._cell(csv.DictReader(io.StringIO(response.content.decode('utf-8-sig'))))

    def door_my_records(self, user):
        response = self._open(user, f'{API}my-records/')
        if response.status_code == 403:
            return None
        data = response.data
        return self._cell([
            {key: str(value) for key, value in row.items()}
            for row in [*data['one_on_ones'], *data['team_meetings'], *data['manager_syncs']]
        ])

    def door_hbpr_records(self, user):
        return self._read_rows(user, f'{API}hbpr/records/', kind='meetings')

    def door_pm_records(self, user):
        return self._read_rows(user, f'{API}pm/records/')

    def door_pm_search(self, user):
        return self._read_search(user, f'{API}pm/records/', 'search')

    def door_pm_detail(self, user):
        return self._read_details(user, API + 'pm/records/meeting/{}/')

    def door_pm_export(self, user):
        response = self._open(user, f'{API}pm/records/export/')
        if response.status_code == 403:
            return None
        sheet = load_workbook(io.BytesIO(response.content)).active
        return self._cell(list(sheet.iter_rows(min_row=2, values_only=True)))

    def door_pm_overview(self, user):
        response = self._open(user, f'{API}pm/overview/')
        return None if response.status_code == 403 else response.data['total_records']

    def test_every_reader_gets_exactly_these_texts_through_every_door(self):
        for door, cells in self.TABLE.items():
            for reader, expected in zip(self.READERS, cells, strict=True):
                with self.subTest(door=door, reader=reader):
                    self.assertEqual(getattr(self, f'door_{door}')(getattr(self, reader)), expected)

    PM_DOORS = ('pm_records', 'pm_search', 'pm_detail', 'pm_export')

    def _assert_pm_doors(self, expected):
        for door in self.PM_DOORS:
            with self.subTest(door=door):
                self.assertEqual(getattr(self, f'door_{door}')(self.pm), expected)
        self.assertEqual(self.door_pm_overview(self.pm), len(expected))

    def test_the_pm_reads_a_one_on_one_only_while_it_is_shared(self):
        share = MeetingShare.objects.create(
            meeting=self.meetings['one_on_one'], reader=self.pm, shared_by=self.lm, role='project_manager')
        self._assert_pm_doors(self.PM_SHARED)
        share.stopped_at = timezone.now()
        share.save(update_fields=['stopped_at'])
        self._assert_pm_doors(self.PM)

    def test_the_pm_reads_squad_minutes_only_while_they_are_shared_by_hand(self):
        # Owner ruling 2026-12-24 (Q2). The note for the PM keeps its own rule.
        MeetingShare.objects.create(
            meeting=self.meetings['team_meeting'], reader=self.pm, shared_by=self.lm, role='project_manager')
        self._assert_pm_doors({**self.PM, 'team_meeting': 'SP'})
        Meeting.objects.filter(pk=self.meetings['team_meeting'].pk).update(shared_at=None)
        self._assert_pm_doors(self.PM)
        Meeting.objects.filter(pk=self.meetings['team_meeting'].pk).update(shared_at=timezone.now(), pm_note='')
        self._assert_pm_doors({**self.PM, 'team_meeting': 'S'})
        # Without a note nothing else lists it, so this pins `shared_at` itself.
        Meeting.objects.filter(pk=self.meetings['team_meeting'].pk).update(shared_at=None)
        self._assert_pm_doors({key: seen for key, seen in self.PM.items() if key != 'team_meeting'})
        end_pm_assignment(self.pairing, effective_to=date(2026, 12, 13), actor=self.staff)
        self._assert_pm_doors({})

    def test_a_share_opens_nothing_the_employee_has_not_received(self):
        MeetingShare.objects.create(
            meeting=self.meetings['one_on_one'], reader=self.pm, shared_by=self.lm, role='project_manager')
        Meeting.objects.filter(pk=self.meetings['one_on_one'].pk).update(shared_at=None)
        self._assert_pm_doors(self.PM)
        self.assertNotIn('one_on_one', self.door_my_records(self.employee))

    def test_a_share_with_the_hbpr_or_a_former_pm_opens_nothing_for_the_pm(self):
        for reader, role in ((self.hbpr, 'hbpr'), (self.staff, 'project_manager')):
            MeetingShare.objects.create(
                meeting=self.meetings['one_on_one'], reader=reader, shared_by=self.lm, role=role)
        self._assert_pm_doors(self.PM)


class RetiredFieldTextTests(MeetingReadersBase):
    """A copy shared before the call count was retired still has it in its stored texts."""

    RETIRED = 'Approximate number of calls: 7'
    TYPED = 'Approximate number of calls: 3, typed by the Line Manager'

    def test_pre_upgrade_call_count_absent_from_text_search_and_export(self):
        published = {
            'version': 1, 'meeting_type': 'one_on_one', 'date': DATES['one_on_one'], 'header': {},
            'detail': {'call_count': 7, 'pulse_workload': 4}, 'attendance': [],
            'sections': [{'key': 'workload', 'heading': 'Workload', 'bullets': [self.TYPED]}],
            'action_items': [], 'revision': 1,
        }
        text = f'Summary\n{self.RETIRED}\n\nWorkload\n- {self.TYPED}'
        meeting = Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.lm, counterparty=self.employee,
            occurred_on=DATES['one_on_one'], template_version=1, shared_at=timezone.now(),
            summary_open_to_participants=True, published_minutes=published,
            shared_summary=text, partner_summary=text)
        MeetingShare.objects.create(meeting=meeting, reader=self.pm, shared_by=self.lm, role='project_manager')

        export = self._get(self.pm, f'{API}pm/records/export/')
        texts = {
            'list': self._get(self.lm, MEETINGS).data,
            'detail': self._get(self.lm, f'{MEETINGS}{meeting.pk}/').data,
            'csv': self._get(self.lm, MEETINGS, file_format='csv').content.decode('utf-8-sig'),
            'author': self._get(self.lm, f'{API}live-meetings/{meeting.pk}/minutes/').data,
            'pm_list': self._get(self.pm, f'{API}pm/records/').data,
            'pm_search': self._get(self.pm, f'{API}pm/records/', search='typed by').data,
            'pm_detail': self._get(self.pm, f'{API}pm/records/meeting/{meeting.pk}/').data,
            'pm_export': list(load_workbook(io.BytesIO(export.content)).active.iter_rows(values_only=True)),
        }
        for door, body in texts.items():
            self.assertIn(self.TYPED, str(body), door)
            self.assertNotIn(self.RETIRED, str(body), door)
        own = str(self._get(self.employee, f'{API}my-records/').data)
        self.assertNotIn(self.TYPED, own)
        self.assertNotIn(self.RETIRED, own)
        found = self._get(self.pm, f'{API}pm/records/', search='number of calls: 7')
        self.assertEqual(found.data['count'], 0)
        meeting.refresh_from_db()
        self.assertEqual((meeting.shared_summary, meeting.partner_summary), (text, text))


class MeetingShareTests(MeetingReadersBase):
    def _share(self, meeting, reader, role='project_manager', **extra):
        return MeetingShare.objects.create(meeting=meeting, reader=reader, shared_by=self.lm, role=role, **extra)

    def test_a_meeting_has_one_active_share_per_role(self):
        meeting = self._meeting()
        first = self._share(meeting, self.pm)
        self.assertIsNotNone(first.shared_at)
        self._share(meeting, self.hbpr, 'hbpr')
        successor = self._user('mv_pm_2', 'project_manager')
        with self.assertRaises(IntegrityError), transaction.atomic():
            self._share(meeting, successor)

        first.stopped_at = timezone.now()
        first.save(update_fields=['stopped_at'])
        self._share(meeting, successor)
        self.assertEqual(MeetingShare.objects.filter(meeting=meeting, role='project_manager').count(), 2)

    def test_a_meeting_starts_without_shares(self):
        self._meeting()
        self.assertFalse(MeetingShare.objects.exists())

    def test_a_share_never_blocks_or_dies_with_its_reader(self):
        reader = User.objects.create_user(username='mv_leaver', password='pw')
        share = self._share(self._meeting(), reader)
        self.assertEqual(user_delete_blockers(reader), {})
        reader.delete()
        share.refresh_from_db()
        self.assertIsNone(share.reader_id)

    def test_shares_go_with_their_meeting(self):
        # The yearly purge and a superuser erase both remove meetings this way.
        self._share(self._meeting(), self.pm)
        Meeting.objects.all().delete()
        self.assertFalse(MeetingShare.objects.exists())


class SharedOneOnOneRuleTests(MeetingReadersBase):
    """A share opens a 1-on-1 only while reader, Line Manager and employee still belong together."""

    ROLES = ('project_manager', 'hbpr')

    def setUp(self):
        super().setUp()
        self.meeting = self._meeting()
        self.readers = {'project_manager': self.pm, 'hbpr': self.hbpr}

    def _share(self, role, reader=None, meeting=None):
        return MeetingShare.objects.create(
            meeting=meeting or self.meeting, reader=reader or self.readers[role], shared_by=self.lm, role=role)

    def _share_both(self):
        return [self._share(role) for role in self.ROLES]

    def _can_read(self, user, meeting=None):
        meeting = Meeting.objects.get(pk=(meeting or self.meeting).pk)
        user = User.objects.get(pk=user.pk)  # the HBPR scope is remembered on the user object
        return can_read_shared_meeting(user, meeting)

    def _assert_readers(self, *roles):
        for role in self.ROLES:
            with self.subTest(role=role):
                self.assertEqual(self._can_read(self.readers[role]), role in roles)

    def test_not_shared(self):
        self._assert_readers()

    def test_shared(self):
        self._share_both()
        self._assert_readers('project_manager')

    def test_a_share_row_for_the_hbpr_opens_nothing(self):
        # Owner ruling 2026-12-27: a 1-on-1 is never for the HBPR, whatever the data says.
        self._share('hbpr')
        self._assert_readers()

    def test_a_person_with_both_roles_reads_only_through_the_shared_one(self):
        assign_role(self.pm, 'hbpr')
        self._share('hbpr', reader=self.pm)
        self.assertFalse(self._can_read(self.pm))  # paired as PM, but the share is not for the PM

    def test_stopped(self):
        for share in self._share_both():
            share.stopped_at = timezone.now()
            share.save(update_fields=['stopped_at'])
        self._assert_readers()

    def test_not_yet_given_to_the_employee(self):
        self._share_both()
        Meeting.objects.filter(pk=self.meeting.pk).update(shared_at=None)
        self._assert_readers()

    def test_pairing_ended_and_successor(self):
        self._share_both()
        end_pm_assignment(self.pairing, effective_to=date(2026, 12, 13), actor=self.staff)
        self.assignment.effective_to = date(2026, 12, 13)
        self.assignment.save()
        self._assert_readers()

        new_pm = self._user('mv_new_pm', 'project_manager')
        new_hbpr = self._user('mv_new_hbpr', 'hbpr')
        assign_pm(project_manager=new_pm, line_manager=self.lm, effective_from=date(2026, 12, 14), actor=self.staff)
        HbprAlbanianTlAssignment.objects.create(
            hbpr=new_hbpr, albanian_tl=self.lm, effective_from=date(2026, 12, 14))
        for successor in (new_pm, new_hbpr):
            self.assertFalse(self._can_read(successor))
        self._assert_readers()

    def test_employee_moved_to_another_line_manager_of_the_same_reader(self):
        self._share_both()
        assign_pm(project_manager=self.pm, line_manager=self.other_lm, effective_from=date(2026, 12, 1),
                  actor=self.staff)
        HbprAlbanianTlAssignment.objects.create(
            hbpr=self.hbpr, albanian_tl=self.other_lm, effective_from=date(2026, 12, 1))
        self._assert_readers('project_manager')
        self.employee.profile.albanian_tl = self.other_lm
        self.employee.profile.save()
        self._assert_readers()

    def test_only_one_on_ones_and_squad_meetings_for_the_pm_can_be_opened(self):
        for kind in ('team_meeting', 'tl_sync'):
            meeting = self._meeting(kind)
            for role in self.ROLES:
                self._share(role, meeting=meeting)
                with self.subTest(kind=kind, role=role):
                    self.assertEqual(
                        self._can_read(self.readers[role], meeting), (kind, role) == ('team_meeting', 'project_manager'))

    def test_staff_get_no_bypass(self):
        self._share('project_manager', reader=self.staff)
        self._share('hbpr', reader=self.staff)
        self.assertFalse(self._can_read(self.staff))

    def test_active_share_ids(self):
        self._share('project_manager')
        ids = active_share_ids(self.pm.pk, 'project_manager')
        self.assertEqual(list(Meeting.objects.filter(pk__in=ids)), [self.meeting])
        self.assertFalse(active_share_ids(self.pm.pk, 'hbpr').exists())
        self.assertFalse(active_share_ids(self.other_lm.pk, 'project_manager').exists())

    def test_a_share_whose_reader_was_deleted_belongs_to_nobody(self):
        self._share('project_manager')
        MeetingShare.objects.update(reader=None)
        self.assertFalse(active_share_ids(None, 'project_manager').exists())


class MeetingShareApiTests(MeetingReadersBase):
    """The Line Manager's share and stop-sharing actions (plan step 1.4)."""

    def setUp(self):
        super().setUp()
        self.meeting = self._meeting()

    def _call(self, user, action, meeting=None, role=None, expected_reader_id=None):
        api = APIClient()
        api.force_authenticate(User.objects.get(pk=user.pk))
        url = f'{MEETINGS}{(meeting or self.meeting).pk}/{action}/'
        if role is None:
            return api.get(url)
        reader = {'project_manager': self.pm, 'hbpr': self.hbpr}.get(role) if isinstance(role, str) else None
        return api.post(url, {
            'role': role, 'expected_reader_id': expected_reader_id or (reader.pk if reader else None),
        }, format='json')

    def test_readers_names_who_is_paired_and_when_they_can_read(self):
        data = self._call(self.lm, 'readers').data
        self.assertEqual(data['active_grant_roles'], [])
        self.assertNotIn('hbpr', data)
        self.assertEqual(data['project_manager']['name'], self.pm.get_full_name() or self.pm.username)
        self.assertIsNone(data['project_manager']['shared_at'])
        shared = self._call(self.lm, 'share-with', role='project_manager')
        self.assertEqual(shared.status_code, 200, shared.data)
        self.assertIsNotNone(shared.data['project_manager']['shared_at'])

    def test_a_one_on_one_is_never_shared_with_the_hbpr(self):
        response = self._call(self.lm, 'share-with', role='hbpr')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(MeetingShare.objects.exists())

    def test_an_old_hbpr_grant_is_not_reported_and_can_still_be_stopped(self):
        MeetingShare.objects.create(meeting=self.meeting, reader=self.hbpr, shared_by=self.lm, role='hbpr')
        data = self._call(self.lm, 'readers').data
        self.assertEqual(data['active_grant_roles'], [])
        self.assertNotIn('hbpr', data)
        response = self._call(self.lm, 'stop-sharing', role='hbpr')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(MeetingShare.objects.filter(stopped_at__isnull=True).exists())

    def test_share_rejects_a_different_recipient(self):
        response = self._call(
            self.lm, 'share-with', role='project_manager', expected_reader_id=self.hbpr.pk,
        )
        self.assertEqual(response.status_code, 409)
        self.assertFalse(MeetingShare.objects.exists())

    def test_closed_year_blocks_new_shares_but_allows_revocation(self):
        self.assertEqual(self._call(self.lm, 'share-with', role='project_manager').status_code, 200)
        with patch('plugins.tl_scorecard.meeting_live.is_year_closed', return_value=True):
            self.assertTrue(self._call(self.lm, 'readers').data['sharing_blocked_reason'])
            self.assertEqual(self._call(self.lm, 'share-with', role='project_manager').status_code, 400)
            self.assertEqual(self._call(self.lm, 'stop-sharing', role='project_manager').status_code, 200)
        self.assertFalse(MeetingShare.objects.filter(stopped_at__isnull=True).exists())

    def test_closed_year_refuses_a_new_meeting_for_everyone(self):
        body = {'meeting_type': 'one_on_one', 'counterparty': self.employee.pk, 'occurred_on': DATES['one_on_one']}
        for user in (self.lm, self.staff):
            with self.subTest(user=user.username), patch(
                'plugins.tl_scorecard.meeting_live.is_year_closed', return_value=True,
            ):
                api = APIClient()
                api.force_authenticate(user)
                before = Meeting.objects.count()
                response = api.post(MEETINGS, body, format='json')
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(Meeting.objects.count(), before)

    def test_legacy_date_edits_respect_both_reporting_years(self):
        api = APIClient()
        api.force_authenticate(self.lm)
        url = f'{MEETINGS}{self.meeting.pk}/'
        self.meeting.refresh_from_db()
        original = self.meeting.occurred_on
        proposed = original.replace(year=original.year - 1)
        for closed_year in (original.year, proposed.year):
            with self.subTest(closed_year=closed_year), patch(
                'plugins.tl_scorecard.meeting_live.is_year_closed',
                side_effect=lambda year: year == closed_year,
            ):
                response = api.patch(url, {'occurred_on': proposed.isoformat()}, format='json')
                self.assertEqual(response.status_code, 400, response.data)
                self.meeting.refresh_from_db()
                self.assertEqual(self.meeting.occurred_on, original)

    def test_squad_minutes_are_shared_with_the_pm_only(self):
        squad = self._meeting('team_meeting')
        data = self._call(self.lm, 'share-with', meeting=squad, role='project_manager').data
        self.assertIsNotNone(data['project_manager']['shared_at'])
        self.assertNotIn('hbpr', data)
        data = self._call(self.lm, 'stop-sharing', meeting=squad, role='project_manager').data
        self.assertIsNone(data['project_manager']['shared_at'])

    def test_readers_is_null_when_nobody_is_paired(self):
        self.pairing.delete()
        self.assertIsNone(self._call(self.lm, 'readers').data['project_manager'])
        self.assertEqual(
            self._call(self.lm, 'share-with', role='project_manager').status_code, 400)

    def test_sharing_twice_keeps_one_row_and_stopping_twice_is_fine(self):
        for _ in range(2):
            self.assertEqual(self._call(self.lm, 'share-with', role='project_manager').status_code, 200)
        self.assertEqual(MeetingShare.objects.filter(stopped_at__isnull=True).count(), 1)
        for _ in range(2):
            response = self._call(self.lm, 'stop-sharing', role='project_manager')
            self.assertEqual(response.status_code, 200)
            self.assertIsNone(response.data['project_manager']['shared_at'])
        self.assertFalse(MeetingShare.objects.filter(stopped_at__isnull=True).exists())

    def test_a_successor_takes_over_the_one_active_share(self):
        stale = MeetingShare.objects.create(
            meeting=self.meeting, reader=self.staff, shared_by=self.lm, role='project_manager')
        self.assertEqual(self._call(self.lm, 'share-with', role='project_manager').status_code, 200)
        stale.refresh_from_db()
        self.assertIsNotNone(stale.stopped_at)
        self.assertEqual(
            MeetingShare.objects.get(stopped_at__isnull=True).reader_id, self.pm.pk)

    def test_only_the_organizer_may_use_the_actions(self):
        # An HBPR is read-only, so their writes are refused before the meeting is looked up.
        for user, read, write in ((self.staff, 403, 403), (self.other_lm, 404, 404), (self.hbpr, 404, 403)):
            with self.subTest(user=user.username):
                self.assertEqual(self._call(user, 'readers').status_code, read)
                for action in ('share-with', 'stop-sharing'):
                    self.assertEqual(self._call(user, action, role='hbpr').status_code, write)
        self.assertFalse(MeetingShare.objects.exists())

    def test_refusals(self):
        self.assertEqual(self._call(self.lm, 'share-with', role='employee').status_code, 400)
        # The HBPR is never a hand-share reader; a Manager meeting is not shared this way at all.
        for meeting_type, role in (
                ('team_meeting', 'hbpr'), ('tl_sync', 'hbpr'), ('tl_sync', 'project_manager')):
            meeting = self._meeting(meeting_type)
            self.assertEqual(
                self._call(self.lm, 'share-with', meeting=meeting, role=role).status_code, 400)
        unsent = self._meeting(shared_at=None)
        self.assertEqual(
            self._call(self.lm, 'share-with', meeting=unsent, role='project_manager').status_code, 409)
        self.assertFalse(MeetingShare.objects.exists())

    def test_nobody_is_offered_a_share_they_could_not_open(self):
        # The pairing still stands, but this employee is not (or no longer) in the team.
        def moved():
            self.employee.profile.albanian_tl = self.other_lm
            self.employee.profile.save()

        def deactivated():
            User.objects.filter(pk=self.employee.pk).update(is_active=False)

        for change in (moved, deactivated):
            with self.subTest(change=change.__name__), transaction.atomic():
                change()
                self.assertEqual(
                    self._call(self.lm, 'readers').data, {
                        'project_manager': None,
                        'active_grant_roles': [], 'sharing_blocked_reason': None,
                    })
                for role in ('project_manager', 'hbpr'):
                    self.assertEqual(self._call(self.lm, 'share-with', role=role).status_code, 400)
                self.assertFalse(MeetingShare.objects.exists())
                transaction.set_rollback(True)
            self.employee = User.objects.get(pk=self.employee.pk)

    def test_an_old_share_can_be_stopped_when_nobody_is_paired_any_more(self):
        self._call(self.lm, 'share-with', role='project_manager')
        self.pairing.delete()
        self.assertEqual(self._call(self.lm, 'readers').data['active_grant_roles'], ['project_manager'])
        response = self._call(self.lm, 'stop-sharing', role='project_manager')
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.data['project_manager'])
        self.assertFalse(MeetingShare.objects.filter(stopped_at__isnull=True).exists())

    def test_a_malformed_role_is_a_400(self):
        for role in ([], {}, 7, ''):
            for action in ('share-with', 'stop-sharing'):
                with self.subTest(role=role, action=action):
                    self.assertEqual(self._call(self.lm, action, role=role).status_code, 400)

    def test_the_conditions_are_checked_on_the_locked_row(self):
        for change, expected in (
            (lambda rows: rows.update(shared_at=None), 409),
            (lambda rows: rows.update(counterparty=None), 400),
            (lambda rows: rows.delete(), 404),
        ):
            stale = Meeting.objects.get(pk=self.meeting.pk)
            change(Meeting.objects.filter(pk=self.meeting.pk))
            with self.subTest(expected=expected), patch(
                'plugins.tl_scorecard.viewsets.records.MeetingViewSet.get_object', return_value=stale,
            ):
                self.assertEqual(
                    self._call(self.lm, 'share-with', role='project_manager').status_code, expected)
            self.assertFalse(MeetingShare.objects.exists())
            self.meeting = self._meeting()


class HbprHasNoOneOnOneDoorTests(MeetingReadersBase):
    """Owner ruling 2026-12-27: a share row left for the HBPR opens no door."""

    def test_a_left_over_share_opens_nothing(self):
        meeting = self._meeting()
        MeetingShare.objects.create(meeting=meeting, reader=self.hbpr, shared_by=self.lm, role='hbpr')
        self.assertFalse(can_read_shared_meeting(self.hbpr, meeting))
        for path in (f'{API}shared-one-on-ones/', f'{API}shared-one-on-ones/{meeting.pk}/',
                     f'{MEETINGS}{meeting.pk}/'):
            with self.subTest(path=path):
                self.assertEqual(self._get(self.hbpr, path).status_code, 404)


class RevokeHbprSharesMigrationTests(MeetingReadersBase):
    def test_only_active_hbpr_shares_of_one_on_ones_are_stopped(self):
        migration = import_module('plugins.tl_scorecard.migrations.0022_revoke_hbpr_one_on_one_shares')
        earlier = timezone.now() - timedelta(days=3)

        def share(meeting, role, **extra):
            reader = self.hbpr if role == 'hbpr' else self.pm
            return MeetingShare.objects.create(
                meeting=meeting, reader=reader, shared_by=self.lm, role=role, **extra)

        one_on_one = self._meeting()
        old = share(one_on_one, 'hbpr', stopped_at=earlier)
        active = share(one_on_one, 'hbpr')
        pm = share(one_on_one, 'project_manager')
        squad = share(self._meeting('team_meeting'), 'hbpr')
        migration.revoke(django_apps, None)
        for row in (old, active, pm, squad):
            row.refresh_from_db()
        self.assertEqual(old.stopped_at, earlier)
        self.assertIsNotNone(active.stopped_at)
        self.assertIsNone(pm.stopped_at)
        self.assertIsNone(squad.stopped_at)
        self.assertEqual(MeetingShare.objects.count(), 4)


class MeetingListPayloadTests(MeetingReadersBase):
    """The list leaves the minutes and sections in the database: no row shows them."""
    UNUSED = ('"header"', '"sections"', '"published_minutes"', '"partner_summary"')

    def _read(self, **params):
        with CaptureQueriesContext(connection) as captured:
            response = self._get(self.lm, MEETINGS, **params)
        self.assertEqual(response.status_code, 200)
        return [query['sql'] for query in captured if '"tl_scorecard_meetings"' in query['sql']], len(captured)

    def test_unused_text_is_not_read_and_no_row_is_read_again(self):
        self._meeting(sections={'workload': ['Busy']}, published_minutes={'a': 1}, partner_summary='P')
        for params in ({}, {'file_format': 'csv'}):
            with self.subTest(params=params):
                self._read(**params)  # fills the caches
                meetings, few = self._read(**params)
                self.assertFalse([name for sql in meetings for name in self.UNUSED if name in sql])
                for kind in ('team_meeting', 'tl_sync', 'one_on_one'):
                    self._meeting(kind)
                self.assertEqual(self._read(**params)[1], few)
