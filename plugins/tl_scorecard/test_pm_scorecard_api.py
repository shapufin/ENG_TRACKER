from datetime import date
from io import BytesIO
from threading import Thread
from unittest import skipUnless
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import connection, connections, transaction
from django.test import TestCase, TransactionTestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from openpyxl import load_workbook
from rest_framework.test import APIClient

from apps.permissions.models import Role
from apps.permissions.services.role_service import assign_role
from apps.plugins.models import Plugin
from apps.users.models import Team
from apps.users.services.pm_assignments import assign_pm
from apps.users.services.pm_scope import get_pm_scope
from core.utils.clock_testing import pin_clock
from plugins.tl_scorecard.models import (
    Absence,
    EPRCycle,
    IdleFlag,
    Meeting,
    MeetingAttendee,
    MeetingShare,
    PIPRecord,
    PromotionFlag,
    ReviewDelivery,
)
from plugins.tl_scorecard.viewsets_pm import _load_lm_users, _matches_filters, _serialize_records_for_scope

User = get_user_model()


def _mk(username, *roles, **kwargs):
    user = User.objects.create_user(
        username=username, email=f'{username}@example.com', password='pw', **kwargs
    )
    for role in roles:
        assign_role(user, role)
    return user


class PmScorecardApiTests(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.api = APIClient()
        self.admin = _mk('pms_admin', is_staff=True)
        self.pm = _mk('pms_pm', 'project_manager')
        self.lm = _mk('pms_lm', 'albanian_tl')
        self.other_lm = _mk('pms_other_lm', 'albanian_tl')
        self.emp = _mk('pms_emp', 'employee')
        self.other_emp = _mk('pms_other_emp', 'employee')
        self.emp.profile.albanian_tl = self.lm
        self.emp.profile.save(update_fields=['albanian_tl'])
        self.other_emp.profile.albanian_tl = self.other_lm
        self.other_emp.profile.save(update_fields=['albanian_tl'])
        assign_pm(project_manager=self.pm, line_manager=self.lm, effective_from=date(2026, 12, 1), actor=self.admin)

        self.private_meeting = Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.lm, counterparty=self.emp,
            occurred_on=date(2026, 12, 10), notes='TOP SECRET 1-ON-1 NOTE',
            reference_url='https://private.example.com/secret', shared_at=timezone.now(),
        )
        MeetingAttendee.objects.create(meeting=self.private_meeting, user=self.emp, notes='ATTENDEE SECRET')
        self.shared_meeting = Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.lm, counterparty=self.emp,
            occurred_on=date(2026, 12, 11), notes='PRIVATE ORGANIZER NOTE',
            shared_summary='Agreed Q1 focus areas', shared_at=timezone.now(),
        )
        # A PM reads a 1-on-1 only while it is shared with them (owner ruling Q1).
        for meeting in (self.private_meeting, self.shared_meeting):
            MeetingShare.objects.create(
                meeting=meeting, reader=self.pm, shared_by=self.lm, role='project_manager')
        self.idle = IdleFlag.objects.create(
            employee=self.emp, flagged_by=self.lm, flagged_on=date(2026, 12, 5),
            status='open', productivity_task='Documentation backlog', notes='PRIVATE IDLE NOTE',
        )
        self.absence = Absence.objects.create(
            employee=self.emp, flagged_by=self.lm, absence_date=date(2026, 12, 6),
            reason='Medical clinic', notes='PRIVATE ABSENCE NOTE',
        )
        self.review = ReviewDelivery.objects.create(
            leader=self.lm, period='2026-12', recipient='Ops Lead',
            delivered_on=date(2026, 12, 7), notes='PRIVATE REVIEW NOTE',
        )
        self.pip = PIPRecord.objects.create(
            employee=self.emp, tl=self.lm, status='draft', start_date=date(2026, 12, 8),
            shared_notes='Clear 30-day goals', notes='PRIVATE PIP EVIDENCE',
            reference_url='https://private.example.com/pip',
        )
        self.promo = PromotionFlag.objects.create(
            employee=self.emp, nominated_by=self.lm, nominated_on=date(2026, 12, 9),
            status='nominated', decision_note='Strong delivery', notes='PRIVATE PROMO NOTE',
        )
        # EPR must never appear in PM governance records.
        EPRCycle.objects.create(user=self.emp, year=2026)
        # Foreign LM record must never appear.
        IdleFlag.objects.create(
            employee=self.other_emp, flagged_by=self.other_lm, flagged_on=date(2026, 12, 5),
            status='open', notes='FOREIGN SECRET',
        )

    def test_non_pm_denied(self):
        for user in (self.emp, self.lm, self.admin):
            self.api.force_authenticate(user)
            self.assertEqual(self.api.get('/api/plugins/tl_scorecard/pm/overview/').status_code, 403)
            self.assertEqual(self.api.get('/api/plugins/tl_scorecard/pm/records/').status_code, 403)

    def test_overview_counts_signals_accurately(self):
        self.api.force_authenticate(self.pm)
        res = self.api.get('/api/plugins/tl_scorecard/pm/overview/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['signals']['pips_awaiting_approval'], 1)
        row = next(r for r in res.data['line_managers'] if r['id'] == self.lm.id)
        # Same split as the Records status filter: awaiting is never also active.
        self.assertEqual(row['awaiting_pip_count'], 1)
        self.assertEqual(row['active_pip_count'], 0)
        self.assertEqual(res.data['signals']['unaddressed_absences'], 1)
        self.assertEqual(res.data['signals']['idle_this_month'], 1)

    def test_idle_signal_counts_members_not_flags(self):
        for day in (7, 8):
            IdleFlag.objects.create(employee=self.emp, flagged_by=self.lm, flagged_on=date(2026, 12, day), status='open')
        self.api.force_authenticate(self.pm)
        res = self.api.get('/api/plugins/tl_scorecard/pm/overview/')
        self.assertEqual(res.data['signals']['idle_this_month'], 1)
        self.assertEqual(res.data['line_managers'][0]['open_idle_count'], 3)
        self.assertEqual([lm['id'] for lm in res.data['line_managers']], [self.lm.id])

    def test_records_exclude_epr_foreign_rows_and_all_private_notes(self):
        self.api.force_authenticate(self.pm)
        res = self.api.get('/api/plugins/tl_scorecard/pm/records/?page_size=50')
        self.assertEqual(res.status_code, 200)
        payload = str(res.data)
        for secret in (
            'TOP SECRET 1-ON-1 NOTE',
            'ATTENDEE SECRET',
            'PRIVATE ORGANIZER NOTE',
            'PRIVATE IDLE NOTE',
            'PRIVATE ABSENCE NOTE',
            'Medical clinic',
            'PRIVATE REVIEW NOTE',
            'PRIVATE PIP EVIDENCE',
            'PRIVATE PROMO NOTE',
            'FOREIGN SECRET',
            'private.example.com',
        ):
            self.assertNotIn(secret, payload)

        kinds = {r['kind'] for r in res.data['results']}
        self.assertEqual(kinds, {'meeting', 'idle', 'absence', 'review', 'pip', 'promotion'})
        self.assertEqual(len(res.data['results']), 7)

        by_id = {r['id']: r for r in res.data['results']}
        self.assertIsNone(by_id[f'meeting-{self.private_meeting.id}']['shared_summary'])
        self.assertEqual(by_id[f'meeting-{self.shared_meeting.id}']['shared_summary'], 'Agreed Q1 focus areas')
        self.assertEqual(by_id[f'pip-{self.pip.id}']['shared_summary'], 'Clear 30-day goals')
        self.assertEqual(by_id[f'pip-{self.pip.id}']['status'], 'awaiting_approval')

    def test_promotion_decision_note_is_never_sent_searched_or_exported(self):
        self.api.force_authenticate(self.pm)
        url = '/api/plugins/tl_scorecard/pm/records/'
        rows = self.api.get(url, {'type': 'promotion'}).data['results']
        self.assertEqual(len(rows), 1)
        self.assertIsNone(rows[0]['shared_summary'])
        detail = self.api.get(f"{url}promotion/{rows[0]['record_id']}/")
        self.assertEqual(detail.status_code, 200)
        self.assertNotIn('Strong delivery', str(detail.data))
        self.assertNotIn('Strong delivery', str(self.api.get(url).data))
        self.assertEqual(self.api.get(url, {'search': 'Strong delivery'}).data['count'], 0)
        workbook = load_workbook(BytesIO(self.api.get(f'{url}export/').content), read_only=True)
        cells = [str(cell) for sheet in workbook for row in sheet.iter_rows(values_only=True) for cell in row]
        self.assertNotIn('Strong delivery', cells)

    def test_record_filters_and_unpaired_lm_404(self):
        self.api.force_authenticate(self.pm)
        filtered = self.api.get('/api/plugins/tl_scorecard/pm/records/?type=pip&status=awaiting_approval')
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual(filtered.data['count'], 1)
        self.assertEqual(
            self.api.get(f'/api/plugins/tl_scorecard/pm/records/?line_manager_id={self.other_lm.id}').status_code,
            404,
        )

    def test_records_disappear_after_employee_leaves_paired_team(self):
        self.emp.profile.albanian_tl = self.other_lm
        self.emp.profile.save(update_fields=['albanian_tl'])
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/?page_size=50')
        self.assertEqual(response.status_code, 200)
        self.assertNotIn(str(self.emp.username), str(response.data))
        for kind, record in (
            ('meeting', self.shared_meeting), ('idle', self.idle), ('absence', self.absence),
            ('pip', self.pip), ('promotion', self.promo),
        ):
            self.assertEqual(self.api.get(f'/api/plugins/tl_scorecard/pm/records/{kind}/{record.id}/').status_code, 404)
        overview = self.api.get('/api/plugins/tl_scorecard/pm/overview/')
        self.assertEqual(overview.data['signals']['pips_awaiting_approval'], 0)

    def test_disabled_plugin_denies_pm_endpoints(self):
        Plugin.objects.update_or_create(
            name='tl_scorecard', defaults={'verbose_name': 'TL Scorecard', 'version': '1', 'is_enabled': False}
        )
        self.api.force_authenticate(self.pm)
        for path in ('overview/', 'records/', f'records/pip/{self.pip.id}/'):
            self.assertEqual(self.api.get(f'/api/plugins/tl_scorecard/pm/{path}').status_code, 403)

    def test_record_detail_does_not_read_other_record_kinds(self):
        self.api.force_authenticate(self.pm)
        with CaptureQueriesContext(connection) as queries:
            response = self.api.get(f'/api/plugins/tl_scorecard/pm/records/pip/{self.pip.id}/')
        self.assertEqual(response.status_code, 200)
        sql = '\n'.join(query['sql'].lower() for query in queries)
        self.assertNotIn('tl_scorecard_meetings', sql)
        self.assertNotIn('tl_scorecard_idle_flags', sql)
        self.assertNotIn('tl_scorecard_absences', sql)
        self.assertNotIn('tl_scorecard_promotion_flags', sql)
        self.assertNotIn('tl_scorecard_review_deliveries', sql)
        self.assertNotIn('"tl_scorecard_pip_records"."notes"', sql)
        self.assertNotIn('"tl_scorecard_pip_records"."reference_url"', sql)
        self.assertNotIn('"auth_user"."password"', sql)

    def test_records_do_not_follow_employee_from_an_unpaired_leader(self):
        foreign_pip = PIPRecord.objects.create(
            employee=self.emp, tl=self.other_lm, status='draft', start_date=date(2026, 12, 9),
            shared_notes='OTHER LEADER PRIVATE HISTORY',
        )
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/?page_size=50')
        self.assertNotIn('OTHER LEADER PRIVATE HISTORY', str(response.data))
        self.assertEqual(self.api.get(f'/api/plugins/tl_scorecard/pm/records/pip/{foreign_pip.id}/').status_code, 404)
        overview = self.api.get('/api/plugins/tl_scorecard/pm/overview/')
        self.assertEqual(overview.data['signals']['pips_awaiting_approval'], 1)

    def test_records_exclude_linked_unpaired_line_managers(self):
        self.other_lm.profile.albanian_tl = self.lm
        self.other_lm.profile.save(update_fields=['albanian_tl'])
        record = PIPRecord.objects.create(
            employee=self.other_lm, tl=self.lm, status='draft', start_date=date(2026, 12, 9),
            shared_notes='LEADERSHIP RECORD',
        )
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/')
        self.assertNotIn('LEADERSHIP RECORD', str(response.data))
        self.assertEqual(self.api.get(f'/api/plugins/tl_scorecard/pm/records/pip/{record.id}/').status_code, 404)

    def test_deleted_one_on_one_counterparty_is_not_treated_as_team_meeting(self):
        meeting = Meeting.objects.create(
            meeting_type='one_on_one', organizer=self.lm, counterparty=None,
            occurred_on=date(2026, 12, 9), shared_summary='FORMER PERSON', shared_at=timezone.now(),
        )
        self.api.force_authenticate(self.pm)
        self.assertEqual(self.api.get(f'/api/plugins/tl_scorecard/pm/records/meeting/{meeting.id}/').status_code, 404)

    def test_team_meeting_filter_excludes_one_on_ones(self):
        Meeting.objects.create(
            meeting_type='team_meeting', organizer=self.lm, occurred_on=date(2026, 12, 9), pm_note='For the PM',
        )
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/?type=meeting&status=team_meeting')
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row['subtype'] for row in response.data['results']], ['team_meeting'])

    def test_unknown_meeting_status_is_rejected(self):
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/?type=meeting&status=unknown')
        self.assertEqual(response.status_code, 400)

    def test_one_on_one_does_not_expose_unrelated_team_or_onboarding_flag(self):
        foreign_team = Team.objects.create(name='UNRELATED TEAM', code='PM_FOREIGN')
        self.private_meeting.team = foreign_team
        self.private_meeting.onboarding_discussed = True
        self.private_meeting.save(update_fields=['team', 'onboarding_discussed'])
        self.api.force_authenticate(self.pm)
        response = self.api.get(f'/api/plugins/tl_scorecard/pm/records/meeting/{self.private_meeting.id}/')
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('UNRELATED TEAM', str(response.data))
        self.assertNotIn('onboarding_discussed', response.data['metadata'])

    def test_sync_exposes_paired_line_managers_manager_and_published_summary(self):
        manager = _mk('pms_manager', 'italian_tl', first_name='Mira', last_name='Manager')
        self.lm.profile.italian_tl = manager
        self.lm.profile.save(update_fields=['italian_tl'])
        meeting = Meeting.objects.create(
            meeting_type='tl_sync', organizer=self.lm, counterparty=manager,
            occurred_on=date(2026, 12, 9), shared_summary='Published sync', shared_at=timezone.now(),
        )
        self.api.force_authenticate(self.pm)
        response = self.api.get(f'/api/plugins/tl_scorecard/pm/records/meeting/{meeting.id}/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['person_name'], 'Mira Manager')
        self.assertEqual(response.data['shared_summary'], 'Published sync')
        self.assertIsNone(response.data['person_id'])
        listing = self.api.get('/api/plugins/tl_scorecard/pm/records/?type=meeting')
        sync = next(row for row in listing.data['results'] if row['id'] == f'meeting-{meeting.id}')
        self.assertIsNone(sync['person_id'])
        unrelated = Meeting.objects.create(
            meeting_type='tl_sync', organizer=self.lm, counterparty=self.other_emp,
            occurred_on=date(2026, 12, 9), shared_summary='Not a Manager', shared_at=timezone.now(),
        )
        self.assertEqual(self.api.get(f'/api/plugins/tl_scorecard/pm/records/meeting/{unrelated.id}/').status_code, 404)

    def test_sync_includes_manager_derived_from_reporting_links(self):
        manager = _mk('pms_derived_manager', first_name='Derived', last_name='Manager')
        self.lm.profile.italian_tl = manager
        self.lm.profile.save(update_fields=['italian_tl'])
        meeting = Meeting.objects.create(
            meeting_type='tl_sync', organizer=self.lm, counterparty=manager,
            occurred_on=date(2026, 12, 9), shared_summary='Published derived sync', shared_at=timezone.now(),
        )
        self.api.force_authenticate(self.pm)
        response = self.api.get(f'/api/plugins/tl_scorecard/pm/records/meeting/{meeting.id}/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['person_name'], 'Derived Manager')
        self.assertIsNone(response.data['person_id'])

    def test_external_manager_username_is_not_disclosed_or_searchable(self):
        manager = _mk('SECRET_MANAGER_LOGIN', 'italian_tl')
        meeting = Meeting.objects.create(
            meeting_type='tl_sync', organizer=self.lm, counterparty=manager,
            occurred_on=date(2026, 12, 9), shared_summary='Published sync', shared_at=timezone.now(),
        )
        self.api.force_authenticate(self.pm)
        detail = self.api.get(f'/api/plugins/tl_scorecard/pm/records/meeting/{meeting.id}/')
        self.assertEqual(detail.status_code, 200)
        self.assertNotIn(manager.username, str(detail.data))
        self.assertEqual(detail.data['person_name'], 'Manager')
        search = self.api.get('/api/plugins/tl_scorecard/pm/records/', {'search': manager.username})
        self.assertEqual(search.status_code, 200)
        self.assertEqual(search.data['count'], 0)

    def test_pip_filter_accepts_mockup_label(self):
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {
            'type': 'pip', 'status': 'Awaiting approval',
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row['id'] for row in response.data['results']], [f'pip-{self.pip.id}'])

    def test_paginated_pip_results_keep_total_order_and_filters(self):
        others = [
            PIPRecord.objects.create(employee=self.emp, tl=self.lm, status='draft', start_date=date(2026, 12, 8))
            for _ in range(2)
        ]
        expected = sorted([f'pip-{row.id}' for row in [self.pip, *others]], reverse=True)
        self.api.force_authenticate(self.pm)
        actual = []
        for page in range(1, 4):
            response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {
                'type': 'pip', 'status': 'awaiting_approval', 'line_manager_id': self.lm.id,
                'search': self.emp.username, 'page_size': 1, 'page': page,
            })
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data['count'], 3)
            actual.append(response.data['results'][0]['id'])
        self.assertEqual(actual, expected)

    def test_paginated_results_only_hydrate_the_requested_page(self):
        created = PIPRecord.objects.bulk_create([
            PIPRecord(employee=self.emp, tl=self.lm, status='draft', start_date=date(2026, 12, 8))
            for _ in range(50)
        ])
        self.api.force_authenticate(self.pm)
        hydrated = []
        original = PIPRecord.from_db.__func__

        def capture(cls, db, field_names, values):
            hydrated.append(1)
            return original(cls, db, field_names, values)

        with patch.object(PIPRecord, 'from_db', classmethod(capture)):
            response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {
                'type': 'pip', 'status': 'awaiting_approval', 'search': self.emp.username, 'page_size': 1,
            })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 51)
        self.assertEqual(len(response.data['results']), 1)
        self.assertEqual(response.data['results'][0]['id'], max(f'pip-{row.id}' for row in [self.pip, *created]))
        self.assertLessEqual(len(hydrated), 1)

    def test_search_supports_unicode_and_does_not_match_unpublished_summary(self):
        self.emp.first_name = 'ÉLIRA'
        self.emp.save(update_fields=['first_name'])
        self.private_meeting.shared_summary = 'NOT PUBLISHED SEARCH TOKEN'
        self.private_meeting.shared_at = None
        self.private_meeting.save(update_fields=['shared_summary', 'shared_at'])
        self.api.force_authenticate(self.pm)
        visible = self.api.get('/api/plugins/tl_scorecard/pm/records/', {'type': 'pip', 'search': 'élira'})
        self.assertEqual(visible.status_code, 200)
        self.assertEqual([row['id'] for row in visible.data['results']], [f'pip-{self.pip.id}'])
        restricted = self.api.get('/api/plugins/tl_scorecard/pm/records/', {
            'type': 'meeting', 'search': 'NOT PUBLISHED SEARCH TOKEN',
        })
        self.assertEqual(restricted.status_code, 200)
        self.assertEqual(restricted.data['count'], 0)
        for secret in ('PRIVATE PIP EVIDENCE', 'PRIVATE ORGANIZER NOTE', 'Medical clinic', 'private.example.com'):
            with self.subTest(secret=secret):
                response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {'search': secret})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data['count'], 0)
        across_fields = self.api.get('/api/plugins/tl_scorecard/pm/records/', {
            'type': 'pip', 'search': 'approval clear 30-day',
        })
        self.assertEqual([row['id'] for row in across_fields.data['results']], [f'pip-{self.pip.id}'])

    def test_search_uses_the_same_whitespace_trimming_as_display_names(self):
        self.emp.first_name = '\t\u00a0ÉLIRA\u00a0\t'
        self.emp.last_name = ''
        self.emp.save(update_fields=['first_name', 'last_name'])
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {
            'type': 'pip', 'search': 'élira élira',
        })
        self.assertEqual([row['id'] for row in response.data['results']], [f'pip-{self.pip.id}'])

    def test_search_uses_python_unicode_lower_and_literal_punctuation(self):
        self.emp.first_name = 'ΟΣ İ'
        self.emp.save(update_fields=['first_name'])
        self.pip.shared_notes = 'Rate 50%_complete'
        self.pip.save(update_fields=['shared_notes'])
        self.api.force_authenticate(self.pm)
        for search in ('ος i\u0307', '50%_complete'):
            with self.subTest(search=search):
                response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {'type': 'pip', 'search': search})
                self.assertEqual(response.status_code, 200)
                self.assertEqual([row['id'] for row in response.data['results']], [f'pip-{self.pip.id}'])

    def test_search_counts_and_pages_across_keyset_batches(self):
        scope = get_pm_scope(self.pm, on=date(2026, 12, 15))
        rows = _serialize_records_for_scope(scope, _load_lm_users(scope.line_manager_ids))
        expected = [row['id'] for row in rows if _matches_filters(
            row, lm_id=None, kind=None, status_filter=None, date_from=None, date_to=None, search='pms',
        )]
        self.api.force_authenticate(self.pm)
        with patch('plugins.tl_scorecard.viewsets_pm.SEARCH_KEY_BATCH_SIZE', 2), CaptureQueriesContext(connection) as queries:
            response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {
                'search': 'pms', 'page_size': 2, 'page': 2,
            })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], len(expected))
        self.assertEqual([row['id'] for row in response.data['results']], expected[2:4])
        self.assertEqual(sum('UNION ALL' in query['sql'].upper() for query in queries), 1)

    def test_search_projection_matches_all_serialized_fields(self):
        scope = get_pm_scope(self.pm, on=date(2026, 12, 15))
        rows = _serialize_records_for_scope(scope, _load_lm_users(scope.line_manager_ids))
        expected = [row for row in rows if _matches_filters(
            row, lm_id=None, kind=None, status_filter=None, date_from=None, date_to=None, search='pms',
        )]
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {'search': 'pms', 'page_size': 100})
        self.assertEqual(response.status_code, 200)
        # `facts` is added to meeting rows of a page only (test_pm_meeting_facts).
        self.assertEqual(
            [{key: value for key, value in row.items() if key != 'facts'} for row in response.data['results']],
            expected)

    def test_search_projects_each_shared_summary_only_once(self):
        self.api.force_authenticate(self.pm)
        with CaptureQueriesContext(connection) as queries:
            response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {'type': 'pip', 'search': 'pms'})
        self.assertEqual(response.status_code, 200)
        sql = '\n'.join(query['sql'].lower() for query in queries)
        self.assertEqual(sql.count('"tl_scorecard_pip_records"."shared_notes"'), 1)

    def test_sql_page_matches_existing_filter_and_order_contract(self):
        scope = get_pm_scope(self.pm, on=date(2026, 12, 15))
        rows = _serialize_records_for_scope(scope, _load_lm_users(scope.line_manager_ids))
        cases = [
            ({}, None, None, None, None, ''),
            ({'type': 'meeting', 'status': 'team_meeting'}, 'meeting', 'team_meeting', None, None, ''),
            ({'type': 'meeting', 'status': 'one_on_one'}, 'meeting', 'one_on_one', None, None, ''),
            ({'status': 'unaddressed'}, None, 'unaddressed', None, None, ''),
            ({'type': 'pip', 'status': 'awaiting_approval'}, 'pip', 'awaiting_approval', None, None, ''),
            ({'from': '2026-12-06', 'to': '2026-12-09'}, None, None, date(2026, 12, 6), date(2026, 12, 9), ''),
            ({'search': 'approval clear 30-day'}, None, None, None, None, 'approval clear 30-day'),
            ({'search': 'meeting'}, None, None, None, None, 'meeting'),
            ({'search': 'documentation backlog'}, None, None, None, None, 'documentation backlog'),
            ({'search': 'delivered to ops lead'}, None, None, None, None, 'delivered to ops lead'),
            ({'search': 'strong delivery'}, None, None, None, None, 'strong delivery'),
            ({'search': 'private absence note'}, None, None, None, None, 'private absence note'),
        ]
        self.api.force_authenticate(self.pm)
        for params, kind, status, date_from, date_to, search in cases:
            with self.subTest(params=params):
                expected = [row['id'] for row in rows if _matches_filters(
                    row, lm_id=None, kind=kind, status_filter=status, date_from=date_from, date_to=date_to, search=search,
                )]
                response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {**params, 'page_size': 100})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data['count'], len(expected))
                self.assertEqual([row['id'] for row in response.data['results']], expected)

    def test_records_for_pm_without_pairings_are_empty(self):
        empty_pm = _mk('pms_empty_pm', 'project_manager')
        self.api.force_authenticate(empty_pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 0)
        self.assertEqual(response.data['results'], [])

    def test_extremely_large_page_is_empty_without_database_offset_overflow(self):
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {'page': '9' * 100})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 7)
        self.assertEqual(response.data['results'], [])

    def test_same_day_cross_kind_pages_preserve_lexical_order(self):
        day = date(2026, 12, 8)
        for model, record, field in (
            (Meeting, self.private_meeting, 'occurred_on'), (Meeting, self.shared_meeting, 'occurred_on'),
            (IdleFlag, self.idle, 'flagged_on'), (Absence, self.absence, 'absence_date'),
            (ReviewDelivery, self.review, 'delivered_on'), (PromotionFlag, self.promo, 'nominated_on'),
        ):
            model.objects.filter(pk=record.pk).update(**{field: day})
        expected = sorted([
            f'meeting-{self.private_meeting.id}', f'meeting-{self.shared_meeting.id}', f'idle-{self.idle.id}',
            f'absence-{self.absence.id}', f'review-{self.review.id}', f'pip-{self.pip.id}', f'promotion-{self.promo.id}',
        ], reverse=True)
        self.api.force_authenticate(self.pm)
        actual = []
        for page in range(1, len(expected) + 1):
            response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {'page_size': 1, 'page': page})
            self.assertEqual(response.status_code, 200)
            actual.append(response.data['results'][0]['id'])
        self.assertEqual(actual, expected)

    def test_team_specific_meetings_are_hidden_even_for_a_paired_leader(self):
        team = Team.objects.create(name='Scoped team', code='PM_SCOPED', team_leader=self.lm)
        meeting = Meeting.objects.create(
            meeting_type='team_meeting', organizer=self.lm, team=team, occurred_on=date(2026, 12, 9),
            shared_summary='Team specific', shared_at=timezone.now(),
        )
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/?type=meeting')
        self.assertNotIn('Team specific', str(response.data))
        self.assertEqual(self.api.get(f'/api/plugins/tl_scorecard/pm/records/meeting/{meeting.id}/').status_code, 404)

    def test_in_progress_pip_filter_maps_to_active(self):
        active = PIPRecord.objects.create(
            employee=self.emp, tl=self.lm, status='active', start_date=date(2026, 12, 8), approved_at=timezone.now(),
        )
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/records/', {'type': 'pip', 'status': 'In progress'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row['id'] for row in response.data['results']], [f'pip-{active.id}'])

    def test_records_tab_and_its_workbook_leave_meetings_to_the_meetings_page(self):
        self.api.force_authenticate(self.pm)
        url = '/api/plugins/tl_scorecard/pm/records/'
        everything = self.api.get(url, {'page_size': 100}).data
        tab = self.api.get(url, {'page_size': 100, 'meetings': 'false'}).data
        meetings = [row for row in everything['results'] if row['kind'] == 'meeting']
        self.assertTrue(meetings)
        self.assertNotIn('meeting', {row['kind'] for row in tab['results']})
        self.assertEqual(tab['count'], everything['count'] - len(meetings))
        searched = self.api.get(url, {'meetings': 'false', 'search': 'a'}).data
        self.assertNotIn('meeting', {row['kind'] for row in searched['results']})
        sheet = load_workbook(BytesIO(self.api.get(f'{url}export/', {'meetings': 'false'}).content)).active
        self.assertEqual(sheet.max_row - 1, tab['count'])

    def test_overview_aggregates_without_fetching_governance_notes(self):
        self.api.force_authenticate(self.pm)
        with CaptureQueriesContext(connection) as queries:
            response = self.api.get('/api/plugins/tl_scorecard/pm/overview/')
        self.assertEqual(response.status_code, 200)
        sql = '\n'.join(query['sql'].lower() for query in queries)
        self.assertNotIn('"tl_scorecard_pip_records"."shared_notes"', sql)
        self.assertNotIn('"tl_scorecard_meetings"."shared_summary"', sql)

    def test_overview_counts_records_for_their_current_recorded_owner(self):
        assign_pm(project_manager=self.pm, line_manager=self.other_lm, effective_from=date(2026, 12, 1), actor=self.admin)
        PIPRecord.objects.create(employee=self.emp, tl=self.other_lm, status='draft', start_date=date(2026, 12, 8))
        self.api.force_authenticate(self.pm)
        response = self.api.get('/api/plugins/tl_scorecard/pm/overview/')
        self.assertEqual(response.status_code, 200)
        by_id = {row['id']: row for row in response.data['line_managers']}
        self.assertEqual(response.data['total_records'], 6)
        self.assertEqual(by_id[self.lm.id]['record_count'], 5)
        self.assertEqual(by_id[self.other_lm.id]['record_count'], 1)
        self.assertEqual(response.data['signals']['pips_awaiting_approval'], 1)


@skipUnless(connection.vendor == 'postgresql', 'Requires separate PostgreSQL connections and MVCC')
class PmSearchSnapshotPostgresTests(TransactionTestCase):
    def setUp(self):
        # An earlier TransactionTestCase flush removes the roles seeded by migrations.
        for code in ('project_manager', 'albanian_tl', 'employee'):
            Role.objects.get_or_create(code=code, defaults={'name': code})

    def test_search_keeps_one_statement_snapshot_across_fetches(self):
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        admin = _mk('pms_snapshot_admin', is_staff=True)
        pm = _mk('pms_snapshot_pm', 'project_manager')
        lm = _mk('pms_snapshot_lm', 'albanian_tl')
        employee = _mk('pms_snapshot_employee', 'employee')
        employee.profile.albanian_tl = lm
        employee.profile.save(update_fields=['albanian_tl'])
        assign_pm(project_manager=pm, line_manager=lm, effective_from=date(2026, 12, 1), actor=admin)
        first = PIPRecord.objects.create(employee=employee, tl=lm, status='draft',
                                         start_date=date(2026, 12, 10), shared_notes='snapshot first')
        second = PIPRecord.objects.create(employee=employee, tl=lm, status='draft',
                                          start_date=date(2026, 12, 9), shared_notes='snapshot second')
        errors = []

        def update_from_another_connection():
            try:
                with transaction.atomic():
                    with connections['default'].cursor() as cursor:
                        cursor.execute("SET LOCAL statement_timeout = '3s'")
                    PIPRecord.objects.filter(pk=second.pk).update(
                        start_date=date(2026, 12, 20), shared_notes='changed after first fetch',
                    )
            except Exception as exc:
                errors.append(exc)
            finally:
                connections['default'].close()

        database = connections['default']
        open_cursor = database.chunked_cursor

        class InterleavedCursor:
            def __init__(self, wrapped):
                self.wrapped = wrapped
                self.first_fetch = True

            def __getattr__(self, name):
                return getattr(self.wrapped, name)

            def fetchmany(self, size):
                batch = self.wrapped.fetchmany(size)
                if batch and self.first_fetch:
                    self.first_fetch = False
                    worker = Thread(target=update_from_another_connection, daemon=True)
                    worker.start()
                    worker.join(timeout=6)
                    if worker.is_alive():
                        raise AssertionError('Concurrent update did not finish')
                return batch

        api = APIClient()
        api.force_authenticate(pm)
        with transaction.atomic(), patch.dict(database.settings_dict, {'DISABLE_SERVER_SIDE_CURSORS': True}), \
             patch.object(database, 'chunked_cursor', side_effect=lambda: InterleavedCursor(open_cursor())), \
             patch('plugins.tl_scorecard.viewsets_pm.SEARCH_KEY_BATCH_SIZE', 1):
            response = api.get('/api/plugins/tl_scorecard/pm/records/', {
                'type': 'pip', 'search': 'snapshot', 'page_size': 10,
            })
        self.assertEqual(errors, [])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 2)
        self.assertEqual([row['id'] for row in response.data['results']], [f'pip-{first.id}', f'pip-{second.id}'])
        self.assertEqual(response.data['results'][1]['recorded_date'], '2026-12-09')
        self.assertEqual(response.data['results'][1]['shared_summary'], 'snapshot second')
