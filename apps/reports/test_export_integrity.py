"""Cross-check: every export and overview agrees with the source tables, on one realistic month of dummy data.

The data is built to hit the edges: an overnight shift, entries sharing a paid hour, a month-end entry, an entry on
the next month's first day, rejected and pending rows, a half day, sick leave and a leave crossing the month boundary.
"""
import io
from datetime import date, datetime, time, timedelta
from datetime import timezone as dt_timezone
from decimal import Decimal
from unittest import mock

import openpyxl
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.leave_management.models import LeaveRequest
from apps.overtime.models import Client, OvertimeLog
from apps.standby.models import StandbyLog
from apps.users.models import UserProfile
from core.utils.clock_testing import pin_clock

# Outcome depends on "today" (closed year, cutoff, rollover, rolling window): pin the
# app clock to a day the fixtures were written for (review 2026-12-15 F-9-02).
CLOCK_TODAY = date(2026, 12, 15)

User = get_user_model()
JUNE = ('2026-06-01', '2026-06-30')


def _workbook(response):
    assert response.status_code == 200, getattr(response, 'content', b'')[:300]
    return openpyxl.load_workbook(io.BytesIO(response.content), data_only=True)


def _sheet_rows(wb):
    """{sheet title: [row tuples]} without the header row."""
    return {ws.title: [tuple(c.value for c in row) for row in ws.iter_rows(min_row=2)] for ws in wb.worksheets}


class ExportIntegrityBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser(username='ei_admin', email='a@t.com', password='x')
        cls.mgr = User.objects.create_user(username='ei_mgr', password='x', first_name='Mara', last_name='Manager')
        UserProfile.objects.get_or_create(user=cls.mgr)
        cls.client_obj = Client.objects.create(name='Acme', code='ACM')
        cls.people = {}
        for name in ('ana', 'bora'):
            user = User.objects.create_user(username=f'ei_{name}', password='x', first_name=name.title(), last_name='Test')
            profile, _ = UserProfile.objects.get_or_create(user=user)
            profile.italian_tl = cls.mgr
            profile.save()
            cls.people[name] = user
        cls._seed()

    @classmethod
    def _ot(cls, user, day, start, end, status='approved', hours=None, period=None):
        entry = OvertimeLog.objects.create(
            user=user, client=cls.client_obj, date=day, start_time=start, end_time=end,
            hours=hours if hours is not None else 1, description='x', status=status,
            requested_processing_period=period or day.replace(day=1),
        )
        return entry

    @classmethod
    def _seed(cls):
        ana, bora = cls.people['ana'], cls.people['bora']
        # Overtime: two entries sharing one paid hour, an overnight shift, a month-end entry.
        cls._ot(ana, date(2026, 6, 3), time(19, 0), time(19, 30))
        cls._ot(ana, date(2026, 6, 3), time(19, 30), time(20, 0))
        cls._ot(ana, date(2026, 6, 5), time(23, 0), time(1, 0))
        cls._ot(bora, date(2026, 6, 30), time(19, 0), time(21, 0))
        cls._ot(bora, date(2026, 6, 10), time(19, 0), time(21, 0), status='pending')
        cls._ot(bora, date(2026, 6, 11), time(19, 0), time(22, 0), status='rejected')
        cls._ot(bora, date(2026, 7, 1), time(19, 0), time(21, 0))  # next month, must stay out of June
        # Standby: a weekly-generator style night split at midnight.
        for day, start, end in ((date(2026, 6, 8), time(18, 0), time(0, 0)), (date(2026, 6, 9), time(0, 0), time(9, 0)),
                                (date(2026, 6, 9), time(18, 0), time(0, 0))):
            StandbyLog.objects.create(
                user=ana, date=day, start_time=start, end_time=end, hours=Decimal('6') if end == time(0, 0) else Decimal('9'),
                status='approved', description='x', requested_processing_period=date(2026, 6, 1),
            )
        # Leave: full week, half day, sick, a request crossing into July, pending and rejected ones.
        def leave(user, start, end, status='approved', kind='vacation', half=None):
            return LeaveRequest.objects.create(
                user=user, request_type=kind, start_date=start, end_date=end, status=status,
                is_half_day=bool(half), half_day_period=half, reason='r',
            )
        leave(ana, date(2026, 6, 8), date(2026, 6, 12))
        leave(ana, date(2026, 6, 15), date(2026, 6, 15), half='morning')
        leave(bora, date(2026, 6, 16), date(2026, 6, 17), kind='sick')
        leave(bora, date(2026, 6, 29), date(2026, 7, 3))  # crosses the month boundary
        leave(ana, date(2026, 6, 22), date(2026, 6, 23), status='pending')
        leave(bora, date(2026, 6, 24), date(2026, 6, 24), status='rejected')

    def setUp(self):
        self.api = APIClient()
        self.api.force_authenticate(user=self.admin)


def _leave_rows(api, start, end):
    response = api.get('/api/reports/export-leave/', {'start_date': start, 'end_date': end})
    return [row for rows in _sheet_rows(_workbook(response)).values() for row in rows]


class LeaveExportIntegrityTests(ExportIntegrityBase):
    def test_recovery_holiday_export_uses_the_display_label(self):
        recovery_date = date(2026, 6, 18)
        LeaveRequest.objects.bulk_create([
            LeaveRequest(
                user=self.people['ana'],
                request_type='recovery_holiday',
                start_date=recovery_date,
                end_date=recovery_date,
                status='approved',
                days_counted=1,
                reason='Worked a public holiday',
            ),
        ])

        rows = _leave_rows(self.api, '2026-06-01', '2026-06-30')
        recovery = next(row for row in rows if row[4].startswith('Recovery'))

        self.assertEqual(recovery[4], 'Recovery Holiday')

    def test_a_leave_crossing_the_month_boundary_is_in_both_months_and_its_days_add_up(self):
        june = [r for r in _leave_rows(self.api, '2026-06-01', '2026-06-30') if r[0] == 'Bora Test' and r[4].startswith('Vacation')]
        july = [r for r in _leave_rows(self.api, '2026-07-01', '2026-07-31') if r[0] == 'Bora Test']
        self.assertEqual(len(june), 1, 'the crossing request is missing from June')
        self.assertEqual(len(july), 1, 'the crossing request is missing from July')
        total = LeaveRequest.objects.get(user=self.people['bora'], start_date=date(2026, 6, 29)).days_counted
        self.assertEqual(june[0][3] + july[0][3], float(total))          # 2 + 3 = 5, nothing counted twice
        self.assertIn('days in this period', june[0][4])                  # and the row says why it is partial

    def test_leave_inside_the_period_is_unchanged_and_only_approved_leave_is_listed(self):
        rows = _leave_rows(self.api, '2026-06-01', '2026-06-30')
        names = sorted((r[0], r[3]) for r in rows)
        self.assertIn(('Ana Test', 5.0), names)
        self.assertIn(('Ana Test', 0.5), names)
        self.assertIn(('Bora Test', 2.0), names)
        self.assertEqual(sum(1 for r in rows if r[5] != 'Approved'), 0)
        full = [r for r in rows if r[0] == 'Ana Test' and r[3] == 5.0][0]
        self.assertNotIn('days in this period', full[4])

    def test_the_whole_year_export_lists_each_request_once_with_its_full_days(self):
        rows = _leave_rows(self.api, '2026-01-01', '2026-12-31')
        self.assertEqual(len(rows), LeaveRequest.objects.filter(status='approved').count())
        self.assertEqual(
            sum(r[3] for r in rows), float(sum(Decimal(row.days_counted) for row in LeaveRequest.objects.filter(status='approved'))),
        )


class OverviewIntegrityTests(ExportIntegrityBase):
    """The summary and the per-user detail must equal what the source rows add up to for the same window."""

    def _get(self, name):
        response = self.api.get(f'/api/reports/{name}/', {'start_date': JUNE[0], 'end_date': JUNE[1]})
        self.assertEqual(response.status_code, 200)
        return response.data

    def test_summary_hours_equal_the_source_rows(self):
        data = self._get('summary')
        june = OvertimeLog.objects.filter(date__gte=date(2026, 6, 1), date__lte=date(2026, 6, 30))
        self.assertEqual(Decimal(str(data['overtime']['total_hours'])), sum(o.hours for o in june))
        self.assertEqual(
            Decimal(str(data['overtime']['approved_hours'])), sum(o.hours for o in june.filter(status='approved')),
        )
        self.assertEqual(data['overtime']['total_entries'], june.count())
        self.assertEqual(data['overtime']['pending_count'], june.filter(status='pending').count())
        standby = StandbyLog.objects.filter(date__gte=date(2026, 6, 1), date__lte=date(2026, 6, 30))
        self.assertEqual(Decimal(str(data['standby']['total_hours'])), sum(s.hours for s in standby))

    def test_summary_leave_counts_a_boundary_request_for_its_days_inside_the_month(self):
        leave = self._get('summary')['leave']
        self.assertEqual(leave['total_requests'], 6)           # all June-overlapping requests, incl. the crossing one
        self.assertEqual(float(leave['approved_days']), 9.5)    # 5 + 0.5 + 2 sick + 2 (29-30 Jun of the crossing one)
        self.assertEqual(float(leave['total_days']), 12.5)      # + 2 pending + 1 rejected

    def test_detailed_per_user_agrees_with_the_summary(self):
        users = {u['username']: u for u in self._get('detailed')['users']}
        summary = self._get('summary')
        ot_total = sum(Decimal(str(u['overtime']['total_hours'])) for u in users.values())
        self.assertEqual(ot_total, Decimal(str(summary['overtime']['total_hours'])))
        days = sum(float(u['leave']['approved_days']) for u in users.values())
        self.assertEqual(days, float(summary['leave']['approved_days']))
        self.assertEqual(float(users['ei_bora']['leave']['approved_days']), 4.0)   # 2 sick + 2 of the crossing request


def _csv_rows(api, url):
    import csv
    response = api.get(url)
    assert response.status_code == 200, response.status_code
    text = b''.join(response.streaming_content).decode('utf-8-sig')
    return list(csv.DictReader(io.StringIO(text)))


class CsvExportIntegrityTests(ExportIntegrityBase):
    def _as(self, name):
        api = APIClient()
        api.force_authenticate(user=self.people[name])
        return api

    def test_overtime_csv_lists_every_own_entry_with_its_paid_hours_and_status(self):
        rows = _csv_rows(self._as('bora'), '/api/overtime/logs/export/?ignore_date_filter=true')
        source = OvertimeLog.objects.filter(user=self.people['bora'])
        self.assertEqual(len(rows), source.count())                       # pending, rejected and next-month rows too
        self.assertEqual(sorted(r['Status'] for r in rows), sorted(o.status for o in source))
        self.assertEqual(sum(Decimal(r['Total Hours']) for r in rows), sum(o.hours for o in source))

    def test_overtime_csv_never_contains_someone_elses_entries(self):
        rows = _csv_rows(self._as('ana'), '/api/overtime/logs/export/?ignore_date_filter=true')
        self.assertEqual({r['User'] for r in rows}, {'ei_ana'})
        self.assertEqual(sum(Decimal(r['Total Hours']) for r in rows), Decimal('3'))   # shared paid hour counted once

    def test_the_csv_has_exactly_the_rows_of_the_list_with_the_same_filters(self):
        api = self._as('bora')
        listed = api.get('/api/overtime/logs/?ignore_date_filter=true&page_size=500').data
        listed = listed['results'] if isinstance(listed, dict) else listed
        rows = _csv_rows(api, '/api/overtime/logs/export/?ignore_date_filter=true')
        self.assertEqual(len(rows), len(listed))
        self.assertEqual(sorted(r['Status'] for r in rows), sorted(o['status'] for o in listed))

    def test_standby_csv_lists_every_segment_without_losing_hours(self):
        # Documented rule (workflow-invariants item 63): every stored segment is one row in files.
        rows = _csv_rows(self._as('ana'), '/api/standby/logs/export/?ignore_date_filter=true')
        source = StandbyLog.objects.filter(user=self.people['ana'])
        self.assertEqual(len(rows), source.count())
        self.assertEqual(sum(Decimal(r['Total Hours']) for r in rows), sum(s.hours for s in source))   # 6 + 9 + 6 = 21


class DashboardIntegrityTests(ExportIntegrityBase):
    def setUp(self):
        super().setUp()
        self.addCleanup(pin_clock(CLOCK_TODAY))

    def _widget(self, name):
        response = self.api.get(f'/api/dashboard/widgets/{name}/')
        self.assertEqual(response.status_code, 200)
        return response.data

    def test_global_stats_equal_the_source_tables(self):
        data = self._widget('global_stats')
        approved_ot = OvertimeLog.objects.filter(status='approved')
        self.assertEqual(Decimal(str(data['total_overtime_hours'])), sum(o.hours for o in approved_ot))
        for status in ('pending', 'approved', 'rejected'):
            self.assertEqual(data[f'{status}_overtime'], OvertimeLog.objects.filter(status=status).count(), status)
            self.assertEqual(data[f'{status}_leaves'], LeaveRequest.objects.filter(status=status).count(), status)
        self.assertEqual(
            Decimal(str(data['total_standby_hours'])), sum(s.hours for s in StandbyLog.objects.filter(status='approved')),
        )

    def test_the_monthly_trend_matches_the_source_and_splits_a_boundary_leave_by_month(self):
        data = self._widget('admin_trends')
        at = {month: i for i, month in enumerate(data['months'])}
        june, july = at['2026-06'], at['2026-07']
        self.assertEqual(data['hours']['overtime'][june], 5.0)    # ana 3 (shared hour once) + bora 2, approved only
        self.assertEqual(data['hours']['overtime'][july], 2.0)
        self.assertEqual(data['hours']['standby'][june], 21.0)
        self.assertEqual(data['hours']['pending_overtime'][june], 2.0)
        self.assertEqual(data['leave_days']['vacation'][june], 7.5)   # 5 + 0.5 + 2 (29-30 Jun of the crossing request)
        self.assertEqual(data['leave_days']['vacation'][july], 3.0)   # 1-3 Jul of the same request
        self.assertEqual(data['leave_days']['sick'][june], 2.0)
        total = data['leave_days']['vacation'][june] + data['leave_days']['vacation'][july]
        self.assertEqual(total, 7.5 + 3.0)
        self.assertEqual(total, 5 + 0.5 + float(LeaveRequest.objects.get(start_date=date(2026, 6, 29)).days_counted))

    def test_the_overview_pending_backlog_counts_only_pending_rows(self):
        backlog = self._widget('admin_overview')['pending_backlog']
        self.assertEqual(backlog['overtime']['count'], OvertimeLog.objects.filter(status='pending').count())
        self.assertEqual(backlog['overtime']['hours'], float(sum(o.hours for o in OvertimeLog.objects.filter(status='pending'))))
        self.assertEqual(backlog['leave']['count'], LeaveRequest.objects.filter(status='pending').count())
        self.assertEqual(backlog['leave']['days'], float(sum(Decimal(row.days_counted) for row in LeaveRequest.objects.filter(status="pending"))))


class LeaderDashboardIntegrityTests(ExportIntegrityBase):
    """The Line Manager's trend and comparison equal the source tables by submission date."""

    NOW = datetime(2026, 6, 15, 10, 0, tzinfo=dt_timezone.utc)

    @classmethod
    def _seed(cls):
        super()._seed()
        # Spread the submissions 10 days apart, back into April.
        for model in (OvertimeLog, StandbyLog, LeaveRequest):
            for i, pk in enumerate(model.objects.order_by('pk').values_list('pk', flat=True)):
                model.objects.filter(pk=pk).update(submitted_at=cls.NOW - timedelta(days=1 + i * 10 % 70))

    def setUp(self):
        patcher = mock.patch('django.utils.timezone.now', return_value=self.NOW)
        patcher.start()
        self.addCleanup(patcher.stop)
        today = mock.patch('apps.dashboard.viewsets.business_today', return_value=self.NOW.date())
        today.start()
        self.addCleanup(today.stop)
        self.api = APIClient()
        self.api.force_authenticate(user=self.mgr)

    def test_the_trend_adds_up_to_every_pending_source_row(self):
        trend = self.api.get('/api/dashboard/widgets/pending_trend/').data
        pending = sum(m.objects.filter(status='pending').count() for m in (OvertimeLog, StandbyLog, LeaveRequest))
        self.assertGreater(pending, 0)
        self.assertEqual(sum(p['count'] for p in trend), pending)

    def test_requests_received_equal_the_rows_submitted_in_each_month(self):
        data = self.api.get('/api/dashboard/widgets/monthly_comparison/').data
        for key, month in (('current_month', 6), ('previous_month', 5)):
            for name, model in (('overtime', OvertimeLog), ('standby', StandbyLog), ('leave', LeaveRequest)):
                expected = model.objects.filter(submitted_at__year=2026, submitted_at__month=month).count()
                self.assertEqual(data[key]['data'][name], expected, (key, name))


class LeaveSeriesIntegrityTests(ExportIntegrityBase):
    """Month-by-month leave series must add up to the summary and split a boundary request by month."""
    WINDOW = {'start_date': '2026-06-01', 'end_date': '2026-07-31'}

    def test_the_monthly_series_splits_a_boundary_leave_and_adds_up_to_the_summary(self):
        series = self.api.get('/api/reports/detailed/', {**self.WINDOW, 'group_by': 'month', 'report_type': 'leave'}).data
        by_month = {str(row['time_unit'])[:7]: row['total_days'] for row in series['leave']}
        summary = self.api.get('/api/reports/summary/', {**self.WINDOW, 'report_type': 'leave'}).data['leave']
        self.assertEqual(by_month['2026-06'], 12.5)   # 5 + 0.5 + 2 sick + 2 pending + 1 rejected + 2 (29-30 Jun)
        self.assertEqual(by_month['2026-07'], 3.0)    # 1-3 Jul of the crossing request
        self.assertEqual(sum(by_month.values()), float(summary['total_days']))

    def test_the_excel_overview_monthly_sheet_agrees(self):
        response = self.api.get('/api/reports/export-excel/', {**self.WINDOW, 'report_type': 'leave'})
        wb = _workbook(response)
        rows = [r for ws in wb.worksheets for r in ws.iter_rows(values_only=True) if r and r[0] == 'Leave']
        by_month = {str(r[1])[:7]: r[2] for r in rows}
        self.assertEqual(by_month.get('2026-06'), 12.5)
        self.assertEqual(by_month.get('2026-07'), 3.0)


class AnalyticsExportIntegrityTests(ExportIntegrityBase):
    """The analytics export agrees with the source rows and with itself, whichever sheet or format you read."""
    URL = '/api/plugins/analytics/metrics/export/'
    JUNE_Q = {'date_from': '2026-06-01', 'date_to': '2026-06-30'}

    def _csv(self, **extra):
        import csv
        r = self.api.get(self.URL, {'export_format': 'csv', **self.JUNE_Q, **extra})
        self.assertEqual(r.status_code, 200)
        return {row['Username']: row for row in csv.DictReader(io.StringIO(r.content.decode('utf-8-sig')))}

    def _sheets(self, **extra):
        r = self.api.get(self.URL, {'export_format': 'excel', **self.JUNE_Q, **extra})
        return _sheet_rows(_workbook(r))

    def test_leave_is_selected_by_the_days_taken_not_by_when_it_was_requested(self):
        rows = self._csv()
        # ana: 5 + 0.5 approved + 2 pending; bora: 2 sick + the 2 June days of the crossing request (rejected 1 is excluded)
        self.assertEqual((float(rows['ei_ana']['Leave Days']), int(rows['ei_ana']['Leave Count'])), (7.5, 3))
        self.assertEqual((float(rows['ei_bora']['Leave Days']), int(rows['ei_bora']['Leave Count'])), (4.0, 2))

    def test_rejected_rows_are_not_counted_unless_asked_for(self):
        rows = self._csv()
        self.assertEqual(float(rows['ei_bora']['OT Hours']), 4.0)       # 2 approved + 2 pending, the rejected 3 is out
        approved = self._csv(status='approved')
        self.assertEqual(float(approved['ei_bora']['OT Hours']), 2.0)
        self.assertEqual(float(approved['ei_ana']['OT Hours']), 3.0)    # shared paid hour counted once
        self.assertEqual(float(approved['ei_ana']['Standby Hours']), 21.0)

    def test_the_sheets_of_one_workbook_agree_with_each_other(self):
        sheets = self._sheets(status='approved')
        user_sheet = sheets['User Breakdown']
        daily = sheets['Daily Summary']
        self.assertAlmostEqual(sum(r[3] for r in user_sheet), sum(r[2] for r in daily), places=6)       # OT hours
        self.assertAlmostEqual(sum(r[4] for r in user_sheet), sum(r[3] for r in daily), places=6)       # standby hours
        self.assertAlmostEqual(sum(r[5] for r in user_sheet), sum(r[1] for r in daily), places=6)       # leave days
        raw = sheets['Raw Records']
        self.assertAlmostEqual(sum(r[5] or 0 for r in raw if r[3] == 'Overtime'), sum(r[3] for r in user_sheet), places=6)
        self.assertAlmostEqual(sum(r[6] or 0 for r in raw if r[3] == 'Leave'), sum(r[5] for r in user_sheet), places=6)

    def test_a_half_day_is_half_a_day_and_a_holiday_is_not_a_leave_day(self):
        from apps.dashboard.models.calendar import PublicHoliday
        PublicHoliday.objects.bulk_create([PublicHoliday(name='H', date=date(2026, 6, 10))])   # inside ana's 8-12 June week
        daily = {r[0].date(): r[1] for r in self._sheets(status='approved')['Daily Summary']}
        self.assertEqual(daily[date(2026, 6, 15)], 0.5)                  # ana's half day
        self.assertEqual(daily[date(2026, 6, 10)], 0)                    # a public holiday takes no leave day
        self.assertEqual(daily[date(2026, 6, 8)], 1)

    def test_detailed_user_report_pending_excludes_rejected(self):
        response = self.api.get(
            '/api/reports/detailed/',
            {'start_date': '2026-06-01', 'end_date': '2026-06-30', 'report_type': 'combined', 'group_by': 'user'},
        )
        self.assertEqual(response.status_code, 200)
        by_user = {u['username']: u for u in response.data['users']}
        bora = by_user['ei_bora']
        # bora in June: 2h approved + 2h pending + 3h rejected -> pending_hours must be 2, not 5
        self.assertEqual(float(bora['overtime']['approved_hours']), 2.0)
        self.assertEqual(float(bora['overtime']['pending_hours']), 2.0)
        ana = by_user['ei_ana']
        self.assertEqual(float(ana['leave']['pending_days']), 2.0)


class ControlCharacterExportTests(ExportIntegrityBase):
    """Text pasted from Word carries 0x0B line breaks; one such row must not fail everybody's export."""

    TEXT = 'first line\x0bsecond line'

    def test_a_description_with_a_control_character_still_exports(self):
        OvertimeLog.objects.filter(user=self.people['ana']).update(description=self.TEXT)
        StandbyLog.objects.filter(user=self.people['ana']).update(description=self.TEXT)
        response = self.api.get('/api/reports/export-ot-standby/', {'start_date': JUNE[0], 'end_date': JUNE[1]})
        self.assertTrue(_sheet_rows(_workbook(response)))

    def test_a_leave_reason_with_a_control_character_still_exports(self):
        LeaveRequest.objects.filter(user=self.people['ana']).update(reason=self.TEXT)
        self.assertTrue(_leave_rows(self.api, *JUNE))
