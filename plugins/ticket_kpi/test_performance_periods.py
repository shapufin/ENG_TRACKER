from datetime import date
from tempfile import TemporaryDirectory

import pandas as pd
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.dashboard.models.calendar import PublicHoliday
from apps.overtime.models.core import Client, OvertimeLog
from apps.standby.models import StandbyLog
from core.utils.timezone_local import business_tz
from plugins.ticket_kpi.mapping_engine import ColumnMapper
from plugins.ticket_kpi.models import (
    ExportProfile,
    NormalizedTicket,
    TicketImportBatch,
    TicketOvertimeLink,
    TicketStandbyLink,
)
from plugins.ticket_kpi.plugin import TicketKPIPlugin
from plugins.ticket_kpi.viewsets import (
    TicketKPIDashboardViewSet,
    TicketStandbyLinkViewSet,
    TicketUploadViewSet,
)


def map_ticket(duration=28800, *, ticket_id='INC123', mapping=None, extra=None, profile=None, tag_standby=False):
    row = {'Number': ticket_id, 'Business duration': duration, **(extra or {})}
    records, errors, _ = ColumnMapper(profile).process_file(
        pd.DataFrame([row]),
        {'ticket_id': 'Number', 'business_duration': 'Business duration', **(mapping or {})},
        compute_sla=True,
        tag_standby=tag_standby,
    )
    assert not errors, errors
    return records[0]


class DurationSLATests(SimpleTestCase):
    def test_seconds_and_elapsed_formats(self):
        for duration in (28800, 28800.0, '28800', '28800s', '8:00', '08:00:00', '28801', '8:00:01', '25:00'):
            with self.subTest(duration=duration):
                record = map_ticket(duration)
                seconds = {'28801': 28801, '8:00:01': 28801, '25:00': 90000}.get(duration, 28800)
                self.assertEqual(record['business_duration_seconds'], seconds)
                self.assertIs(record['sla_breached'], seconds > 28800)

    def test_only_verified_incidents_and_valid_evidence(self):
        self.assertIsNone(map_ticket(28801, ticket_id='REQ123').get('sla_breached'))
        self.assertIsNone(map_ticket(28801, mapping={'ticket_type': 'Type'}).get('sla_breached'))
        for invalid in ('garbage', '-1', 'inf', '8:99', '4000000000', True):
            with self.subTest(invalid=invalid):
                self.assertIsNone(map_ticket(invalid).get('sla_breached'))
        self.assertIsNone(map_ticket(28801, mapping={'sla_breached': 'Verdict'}).get('sla_breached'))
        self.assertIsNone(map_ticket(28801, extra={'SLA Breached': ''}).get('sla_breached'))
        self.assertIs(map_ticket(28801, extra={'SLA Breached': 'No'})['sla_breached'], False)

    def test_minutes_profiles_and_exact_mapped_type(self):
        profile = ExportProfile(business_duration_unit='minutes')
        for duration, seconds, verdict in ((480, 28800, False), (481, 28860, True), ('28801s', 28801, True)):
            with self.subTest(duration=duration):
                row = map_ticket(duration, ticket_id='123', profile=profile,
                                 mapping={'ticket_type': 'Type'}, extra={'Type': ' inc '})
                self.assertEqual(row['business_duration_seconds'], seconds)
                self.assertIs(row['sla_breached'], verdict)
        row = map_ticket(481, profile=profile, mapping={'ticket_type': 'Type'}, extra={'Type': 'INCIDENT'})
        self.assertIsNone(row.get('sla_breached'))

    def test_legacy_field_mapping_leaves_unmapped_duration_out_of_sla(self):
        profile = ExportProfile(compute_sla=True)
        rows, errors, _ = ColumnMapper(profile).process_file(
            pd.DataFrame([{'Number': 'INC123', 'Business duration': 28801}]),
            {'ticket_id': 'Number'},
            compute_sla=profile.compute_sla,
        )
        self.assertEqual(errors, [])
        self.assertIsNone(rows[0].get('sla_breached'))


class HolidayTagTests(TestCase):
    def test_naive_opened_at_uses_business_wall_clock(self):
        PublicHoliday.objects.create(name='Public holiday', date=date(2026, 11, 28))
        for opened, expected_date, reasons in (
            ('2026-07-01 17:59:00', date(2026, 7, 1), []),
            ('2026-07-01 18:00:00', date(2026, 7, 1), ['after_hours']),
            ('2026-11-28 23:30:00', date(2026, 11, 28), ['holiday', 'after_hours']),
        ):
            with self.subTest(opened=opened):
                result = map_ticket(mapping={'opened_at': 'Opened'}, extra={'Opened': opened}, tag_standby=True)
                local_opened = timezone.localtime(result['opened_at'], business_tz())
                self.assertEqual(local_opened.date(), expected_date)
                self.assertEqual(local_opened.time().isoformat(), opened.split()[1])
                self.assertEqual(result['standby_reasons'], reasons)
                self.assertIs(result['standby_tagged'], bool(reasons))

    def test_holiday_and_after_hours_use_opened_tirane_date_and_time(self):
        PublicHoliday.objects.create(name='Public holiday', date=date(2026, 7, 2))
        for opened, reasons in (
            ('2026-07-02T15:59:59Z', ['holiday']),
            ('2026-07-02T16:00:00Z', ['holiday', 'after_hours']),
            ('2026-07-01T16:00:00Z', ['after_hours']),
            ('2026-07-01T22:00:00Z', ['holiday']),
            ('2026-07-01T15:59:59Z', []),
        ):
            with self.subTest(opened=opened):
                result = map_ticket(mapping={'opened_at': 'Opened'}, extra={'Opened': opened}, tag_standby=True)
                self.assertEqual(result['standby_reasons'], reasons)
                self.assertIs(result['standby_tagged'], bool(reasons))


class DashboardYearTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.member = User.objects.create_user(username='period-member')
        cls.other = User.objects.create_user(username='period-outsider')
        for month, hours, verdicts, overridden in (
            (date(2026, 1, 1), [2], [False], False),
            (date(2026, 12, 1), [10, 10, 10, None], [True, True, True, None], False),
            (date(2026, 2, 1), [100], [True], True),
            (date(2025, 12, 1), [100], [True], False),
        ):
            batch = TicketImportBatch.objects.create(user=cls.member, month=month, is_overridden=overridden)
            NormalizedTicket.objects.bulk_create([
                NormalizedTicket(batch=batch, time_to_resolution_hours=value, sla_breached=verdict,
                                 category='Support', status='closed')
                for value, verdict in zip(hours, verdicts, strict=True)
            ])

    def get(self, action, user=None, **params):
        request = APIRequestFactory().get('/', {'year': '2026', **params})
        force_authenticate(request, user=user or self.member)
        return TicketKPIDashboardViewSet.as_view({'get': action})(request)

    def test_year_summary_uses_ticket_weighted_metrics_and_active_batches(self):
        response = self.get('monthly_summary')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['total_tickets'], 5)
        self.assertEqual(response.data['avg_resolution_hours'], 8)
        self.assertEqual(response.data['p50_resolution_hours'], 10)
        self.assertEqual(response.data['sla_compliance_pct'], 25)
        self.assertEqual(len(response.data['monthly_breakdown']), 12)

    def test_year_categories_and_trend(self):
        categories = self.get('categories')
        self.assertEqual(categories.status_code, 200)
        self.assertEqual(categories.data['by_category'], {'Support': 5})
        self.assertEqual(len(categories.data['monthly_breakdown']), 12)
        self.assertEqual(self.get('categories', status_group='open').data['by_category'], {})
        trend = self.get('trend')
        self.assertEqual(trend.status_code, 200)
        self.assertEqual([row['total_tickets'] for row in trend.data], [1] + [0] * 10 + [4])
        self.assertIsNone(trend.data[1]['sla_compliance_pct'])
        self.assertIsNone(trend.data[1]['avg_resolution_hours'])

    def test_year_obeys_existing_access_scope(self):
        for action in ('monthly_summary', 'categories', 'trend'):
            with self.subTest(action=action):
                self.assertEqual(self.get(action, self.other, user_id=self.member.pk).status_code, 403)


class BidirectionalLinkTests(TestCase):
    def setUp(self):
        TicketKPIPlugin().ready()
        self.member = User.objects.create_user(username='matching-member')
        self.client_record = Client.objects.create(name='Matching client', code='MATCH')
        self.day = date(2026, 7, 10)

    def import_tickets(self):
        batch = TicketImportBatch.objects.create(user=self.member, month=self.day.replace(day=1))
        batch.clients.add(self.client_record)
        NormalizedTicket.objects.bulk_create([NormalizedTicket(batch=batch, ticket_id='INC100')])

    def create_logs(self, reference='INC100'):
        overtime = OvertimeLog.objects.create(
            user=self.member, date=self.day, hours=1, client=self.client_record, ticket_references=[reference],
        )
        standby = StandbyLog.objects.create(user=self.member, date=self.day, hours=1, evidence=reference)
        standby.clients.add(self.client_record)
        return overtime, standby

    def assert_links(self):
        for link_model in (TicketOvertimeLink, TicketStandbyLink):
            link = link_model.objects.get()
            self.assertEqual((link.link_method, link.review_status), ('auto', 'pending'))

    def test_log_first(self):
        with self.captureOnCommitCallbacks(execute=True):
            self.create_logs()
        with self.captureOnCommitCallbacks(execute=True):
            self.import_tickets()
        self.assert_links()

    def test_import_first_and_reference_updates_preserve_reviews(self):
        with self.captureOnCommitCallbacks(execute=True):
            self.import_tickets()
        with self.captureOnCommitCallbacks(execute=True):
            overtime, standby = self.create_logs('INC999')
        self.assertFalse(TicketOvertimeLink.objects.exists())
        with self.captureOnCommitCallbacks(execute=True):
            overtime.ticket_references = ['INC100']
            overtime.save(update_fields=['ticket_references'])
            standby.evidence = 'INC100'
            standby.save(update_fields=['evidence'])
        self.assert_links()
        TicketStandbyLink.objects.update(review_status='rejected')
        TicketOvertimeLink.objects.update(link_method='manual', review_status='confirmed')
        with self.captureOnCommitCallbacks(execute=True):
            overtime.save(update_fields=['ticket_references'])
            standby.save(update_fields=['evidence'])
        self.assertEqual(TicketStandbyLink.objects.get().review_status, 'rejected')
        overtime_link = TicketOvertimeLink.objects.get()
        self.assertEqual((overtime_link.link_method, overtime_link.review_status), ('manual', 'confirmed'))

    def test_import_first_matches_on_log_creation(self):
        with self.captureOnCommitCallbacks(execute=True):
            self.import_tickets()
        with self.captureOnCommitCallbacks(execute=True):
            self.create_logs()
        self.assert_links()

    def test_upload_persists_normalized_evidence_and_matches_both_log_types(self):
        with self.captureOnCommitCallbacks(execute=True):
            self.create_logs()
        self.member.profile.clients.add(self.client_record)
        PublicHoliday.objects.create(name='Public holiday', date=self.day)
        profile = ExportProfile.objects.create(
            name='Incident duration', is_global=True, compute_sla=True,
            field_mapping={'ticket_id': 'Number', 'opened_at': 'Opened', 'business_duration': 'Business duration'},
        )
        upload = SimpleUploadedFile(
            'tickets.csv',
            b'Number,Opened,Business duration\nINC100,2026-07-10T16:00:00Z,28801\n',
            content_type='text/csv',
        )
        request = APIRequestFactory().post('/', {
            'file': upload, 'profile_id': profile.pk, 'month': '2026-07-01',
            'client_ids': str(self.client_record.pk),
        }, format='multipart')
        force_authenticate(request, user=self.member)
        with TemporaryDirectory() as media, self.settings(MEDIA_ROOT=media):
            with self.captureOnCommitCallbacks(execute=True):
                response = TicketUploadViewSet.as_view({'post': 'import_batch'})(request)
        self.assertEqual(response.status_code, 201, response.data)
        ticket = NormalizedTicket.objects.get()
        self.assertEqual(ticket.business_duration_seconds, 28801)
        self.assertEqual(ticket.standby_reasons, ['holiday', 'after_hours'])
        self.assertIs(ticket.sla_breached, True)
        self.assert_links()

    def test_standby_review_scope_and_approval_are_independent(self):
        with self.captureOnCommitCallbacks(execute=True):
            self.import_tickets()
        with self.captureOnCommitCallbacks(execute=True):
            _, standby = self.create_logs()
        link = TicketStandbyLink.objects.get()
        outsider = User.objects.create_user(username='matching-outsider')
        admin = User.objects.create_user(username='matching-admin', is_staff=True)
        factory = APIRequestFactory()
        list_view = TicketStandbyLinkViewSet.as_view({'get': 'standby_links'})
        for user, count in ((self.member, 1), (outsider, 0)):
            request = factory.get('/', {'standby_log_id': standby.pk})
            force_authenticate(request, user=user)
            response = list_view(request)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(response.data['results']), count)
        review = TicketStandbyLinkViewSet.as_view({'post': 'review'})
        for user, status_code in ((self.member, 403), (admin, 200)):
            request = factory.post('/', {'decision': 'confirmed'}, format='json')
            force_authenticate(request, user=user)
            self.assertEqual(review(request, pk=link.pk).status_code, status_code)
        standby.refresh_from_db()
        link.refresh_from_db()
        self.assertEqual(standby.status, 'pending')
        self.assertEqual(link.review_status, 'confirmed')
