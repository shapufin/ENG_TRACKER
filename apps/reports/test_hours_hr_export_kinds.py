"""``hours_log.report`` and ``hr.report``: same scope as the page they print, and the same figures as the CSV/JSON views."""

import csv
import io
from datetime import date, time
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient, APITestCase

from apps.dashboard.models.calendar import CalendarWorkspace
from apps.leave_management.models import LeaveRequest
from apps.overtime.models import Client, OvertimeLog
from apps.permissions.models import Role
from apps.permissions.services.role_service import assign_role
from apps.reports import export_kinds
from apps.reports.models import ExportRenderTicket
from apps.reports.test_export_render import capture_pdf_payload
from apps.standby.models import StandbyLog
from apps.users.models import Team

User = get_user_model()
JUNE = {'date_from': '2026-06-01', 'date_to': '2026-06-30'}
HR_JUNE = {'start_date': '2026-06-01', 'end_date': '2026-06-30'}


def _user(name, roles=(), **kwargs):
    user = User.objects.create_user(username=name, password='x', **kwargs)
    for code in roles:
        assign_role(user, code)
    user.profile.refresh_from_db()
    return user


@override_settings(PDF_RENDER_ORIGIN='http://print.internal:8080')
class HoursHrExportBase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        for code in ('employee', 'italian_tl', 'albanian_tl', 'hr', 'hbpr'):
            Role.objects.get_or_create(code=code, defaults={'name': code})
        cls.admin = User.objects.create_superuser(username='hh_admin', email='a@t.com', password='x')
        cls.tl = _user('hh_tl', ['italian_tl'], first_name='Mara', last_name='Lead')
        cls.hr_pure = _user('hh_hr', ['hr'])
        cls.hr_multi = _user('hh_hrtl', ['hr', 'italian_tl'])
        cls.hbpr = _user('hh_hbpr', ['hbpr'])
        cls.ana = _user('hh_ana', ['employee'], first_name='Ana', last_name='Test')
        cls.bora = _user('hh_bora', ['employee'], first_name='Bora', last_name='Test')
        for person in (cls.ana, cls.bora):
            person.profile.italian_tl = cls.tl
            person.profile.save()
        cls.client_obj = Client.objects.create(name='Acme', code='ACM')
        june = date(2026, 6, 1)

        def ot(user, day, start, end, hours, status='approved'):
            return OvertimeLog.objects.create(
                user=user, client=cls.client_obj, date=day, start_time=start, end_time=end, hours=hours,
                description='x', status=status, requested_processing_period=june)

        ot(cls.ana, date(2026, 6, 8), time(18), time(20), 2)
        ot(cls.ana, date(2026, 6, 9), time(18), time(19), 1, 'pending')
        ot(cls.bora, date(2026, 6, 10), time(18), time(21), 3)
        ot(cls.tl, date(2026, 6, 11), time(18), time(19), 1)
        ot(cls.ana, date(2026, 7, 1), time(18), time(19), 1)  # outside the window
        for user, hours in ((cls.ana, 4), (cls.bora, 5)):
            StandbyLog.objects.create(
                user=user, date=date(2026, 6, 12), start_time=time(9), end_time=time(9 + hours), hours=hours,
                status='approved')
        # Crosses the month edge: 29 May (Fri) to 2 Jun (Tue) has two business days inside June.
        LeaveRequest.objects.create(
            user=cls.ana, request_type='sick', start_date=date(2026, 5, 29), end_date=date(2026, 6, 2),
            status='approved')
        LeaveRequest.objects.create(
            user=cls.bora, request_type='sick', start_date=date(2026, 6, 15), end_date=date(2026, 6, 16),
            status='approved')

    def render(self, user, kind, params):
        client = APIClient()
        client.force_authenticate(user)
        with capture_pdf_payload(self) as payload:
            response = client.post('/api/exports/pdf/', {'kind': kind, 'params': params}, format='json')
        return response, payload

    def hours(self, viewer, source, **extra):
        response, payload = self.render(viewer, 'hours_log.report', {'source': source, **JUNE, **extra})
        self.assertEqual(response.status_code, 200, getattr(response, 'data', response.content[:200]))
        return payload

    @staticmethod
    def people(payload, column=0):
        return {row[column] for row in payload['rows']}


class HoursLogScopeTests(HoursHrExportBase):
    def test_employee_reads_only_own_rows_on_every_source(self):
        ot = self.hours(self.ana, 'overtime')
        self.assertEqual(self.people(ot), {'hh_ana'})
        self.assertEqual(ot['totals'], {'rows': 2, 'total': '3', 'approved': '2', 'pending': '1'})
        self.assertEqual(self.people(self.hours(self.ana, 'standby')), {'Ana Test'})
        self.assertEqual(self.people(self.hours(self.ana, 'leave'), 1), {'Ana Test'})

    def test_employee_cannot_widen_scope_with_user_or_workspace_filters(self):
        payload = self.hours(self.ana, 'overtime', user=self.bora.id)
        self.assertEqual(payload['rows'], [])

    def test_leader_gets_the_page_scope_not_other_peoples_rows(self):
        # The Overtime, Standby and Leave pages are personal even for leaders; team data has its own pages.
        for source, column in (('overtime', 0), ('leave', 1)):
            with self.subTest(source=source):
                rows = self.people(self.hours(self.tl, source), column)
                self.assertTrue(rows <= {'hh_tl', 'Mara Lead'}, rows)

    def test_workspace_ids_never_widen_leave_scope(self):
        # Ana and Bora really share a public workspace; Bora's June leave must still stay out of Ana's export.
        team = Team.objects.create(name='Shared Team', code='SHT')
        for person in (self.ana, self.bora):
            person.profile.teams.add(team)
        workspace = CalendarWorkspace.objects.create(name='Shared WS', code='shared-ws', team=team, is_public=True)
        for viewer, names in ((self.ana, {'Ana Test'}), (self.tl, set())):
            with self.subTest(viewer=viewer.username):
                payload = self.hours(viewer, 'leave', workspace_ids=[workspace.id])
                self.assertEqual(self.people(payload, 1), names)

    def test_staff_and_multi_role_hr_read_the_company(self):
        for viewer in (self.admin, self.hr_multi):
            with self.subTest(viewer=viewer.username):
                self.assertEqual(self.people(self.hours(viewer, 'overtime')), {'hh_ana', 'hh_bora', 'hh_tl'})
                self.assertEqual(self.people(self.hours(viewer, 'standby')), {'Ana Test', 'Bora Test'})

    def test_staff_reads_every_leave_request_overlapping_the_window(self):
        payload = self.hours(self.admin, 'leave')
        self.assertEqual(sorted(row[1] for row in payload['rows']), ['Ana Test', 'Bora Test'])

    def test_pure_hr_and_hbpr_are_refused_like_the_page(self):
        for viewer in (self.hr_pure, self.hbpr):
            client = APIClient()
            client.force_authenticate(viewer)
            response = client.post('/api/exports/pdf/', {
                'kind': 'hours_log.report', 'params': {'source': 'overtime', **JUNE}}, format='json')
            self.assertEqual(response.status_code, 403, viewer.username)
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_status_and_user_filters_apply(self):
        payload = self.hours(self.admin, 'overtime', status='pending')
        self.assertEqual([row[0] for row in payload['rows']], ['hh_ana'])
        payload = self.hours(self.admin, 'standby', user=self.bora.id)
        self.assertEqual(self.people(payload), {'Bora Test'})
        self.assertEqual(payload['filters'], [{'label': 'Person', 'value': 'Bora Test'}])

    def test_invalid_params_are_400(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        for params in (
            {'source': 'payroll', **JUNE}, {'source': 'overtime'}, {'source': 'overtime', 'date_from': '2026-06-30', 'date_to': '2026-06-01'},
            {'source': 'overtime', **JUNE, 'status': 'bogus'}, {'source': 'overtime', **JUNE, 'workspace_ids': 'a'},
        ):
            with self.subTest(params=params):
                response = client.post('/api/exports/pdf/', {'kind': 'hours_log.report', 'params': params}, format='json')
                self.assertEqual(response.status_code, 400)

    def test_more_than_5000_rows_is_400_narrow_the_range(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        with patch.object(export_kinds, 'ROW_CAP', 3):
            response = client.post('/api/exports/pdf/', {
                'kind': 'hours_log.report', 'params': {'source': 'overtime', **JUNE}}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertIn('Narrow the date range', str(response.data))
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_exactly_the_cap_still_renders(self):
        with patch.object(export_kinds, 'ROW_CAP', 4):
            self.assertEqual(self.hours(self.admin, 'overtime')['totals']['rows'], 4)


class HoursLogFigureTests(HoursHrExportBase):
    def test_overtime_rows_and_total_equal_the_csv_export(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        response = client.get('/api/overtime/logs/export/', JUNE)
        text = b''.join(response.streaming_content).decode('utf-8-sig')
        csv_rows = list(csv.reader(io.StringIO(text)))
        payload = self.hours(self.admin, 'overtime')
        self.assertEqual(payload['columns'], csv_rows[0])
        self.assertEqual(payload['rows'], csv_rows[1:])
        self.assertEqual(float(payload['totals']['total']), sum(float(row[5]) for row in csv_rows[1:]))

    def test_standby_rows_and_total_equal_the_csv_export(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        response = client.get('/api/standby/logs/export/', JUNE)
        text = b''.join(response.streaming_content).decode('utf-8-sig')
        csv_rows = list(csv.reader(io.StringIO(text)))
        payload = self.hours(self.admin, 'standby')
        self.assertEqual(payload['columns'], csv_rows[0])
        self.assertEqual(payload['rows'], csv_rows[1:])
        self.assertEqual(payload['totals']['total'], '9')

    def test_leave_clips_a_boundary_request_to_its_days_in_the_window(self):
        payload = self.hours(self.admin, 'leave')
        by_name = {row[1]: row for row in payload['rows']}
        self.assertEqual(by_name['Ana Test'][3:6], ['2026-05-29', '2026-06-02', '2'])
        self.assertEqual(by_name['Bora Test'][5], '2')
        self.assertEqual(payload['totals'], {'rows': 2, 'total': '4', 'approved': '4', 'pending': '0'})
        self.assertEqual(payload['unit'], 'days')

    def test_leave_total_equals_the_summary_report(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        summary = client.get('/api/reports/summary/', {**HR_JUNE, 'report_type': 'leave'}).json()
        payload = self.hours(self.admin, 'leave')
        self.assertEqual(float(payload['totals']['total']), float(summary['leave']['total_days']))


class HrReportTests(HoursHrExportBase):
    def hr(self, user, **extra):
        return self.render(user, 'hr.report', {**HR_JUNE, **extra})

    def test_payload_equals_the_views_the_page_reads(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        response, payload = self.hr(self.admin)
        self.assertEqual(response.status_code, 200)
        summary = client.get('/api/reports/summary/', {**HR_JUNE, 'report_type': 'combined'}).json()
        self.assertEqual(payload['summary'], summary)
        self.assertEqual(payload['insights'], client.get('/api/reports/insights/', HR_JUNE).json())
        self.assertEqual(payload['top_leaders'], client.get('/api/reports/top-team-leaders/', HR_JUNE).json())
        self.assertEqual(payload['summary']['overtime']['total_hours'], 7)
        self.assertEqual(payload['summary']['leave']['total_days'], 4)
        self.assertEqual(sum(row['days'] for row in payload['leave']['rows']), payload['summary']['leave']['total_days'])

    def test_trend_covers_six_months_ending_at_the_window(self):
        _, payload = self.hr(self.admin)
        months = [row['time_unit'][:7] for row in payload['trend']['overtime']]
        self.assertEqual(months, ['2026-06'])
        self.assertTrue(all('2026-01' <= month <= '2026-06' for month in months))
        self.assertEqual(export_kinds._trend_start(date(2026, 6, 30)), date(2026, 1, 1))
        self.assertEqual(export_kinds._trend_start(date(2026, 2, 28)), date(2025, 9, 1))

    def test_filters_narrow_the_payload_and_are_listed(self):
        _, payload = self.hr(self.admin, italian_tl_ids=[self.tl.id])
        self.assertEqual(payload['summary']['overtime']['total_entries'], 3)
        self.assertEqual(payload['filters'], [{'label': 'Manager', 'value': 'Mara Lead'}])

    def test_several_leaders_in_one_filter_are_refused(self):
        response, _ = self.hr(self.admin, italian_tl_ids=[self.tl.id, self.admin.id])
        self.assertEqual(response.status_code, 400)

    def test_hbpr_is_refused_at_mint_and_at_fetch(self):
        response, _ = self.hr(self.hbpr)
        self.assertEqual(response.status_code, 403)
        self.assertFalse(ExportRenderTicket.objects.exists())
        self.assertFalse(export_kinds._check_hr(self.hbpr, {}))

    def test_hr_leaders_and_employees_each_get_the_scope_the_report_views_give_them(self):
        client = APIClient()
        for viewer in (self.hr_pure, self.hr_multi, self.tl, self.ana):
            with self.subTest(viewer=viewer.username):
                client.force_authenticate(viewer)
                response, payload = self.hr(viewer)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(payload['summary'], client.get(
                    '/api/reports/summary/', {**HR_JUNE, 'report_type': 'combined'}).json())
                self.assertEqual(payload['top_leaders'], client.get(
                    '/api/reports/top-team-leaders/', HR_JUNE).json())
        self.assertEqual(self.hr(self.ana)[1]['summary']['overtime']['total_hours'], 3)

    def test_a_leader_gets_only_the_scope_the_report_views_give_a_leader(self):
        client = APIClient()
        client.force_authenticate(self.tl)
        _, payload = self.hr(self.tl)
        self.assertEqual(payload['summary'], client.get(
            '/api/reports/summary/', {**HR_JUNE, 'report_type': 'combined'}).json())


class FilterLabelScopeTests(HoursHrExportBase):
    """A filter label must not turn an id into a name the viewer cannot otherwise see."""

    def labels(self, viewer, kind, **extra):
        base = HR_JUNE if kind == 'hr.report' else {**JUNE, 'source': 'overtime'}
        response, payload = self.render(viewer, kind, {**base, **extra})
        self.assertEqual(response.status_code, 200, getattr(response, 'data', payload))
        return {row['label']: row['value'] for row in payload['filters']}

    def test_person_label_only_for_a_visible_person(self):
        self.assertNotIn('Person', self.labels(self.ana, 'hours_log.report', user=self.bora.id))
        self.assertEqual(self.labels(self.ana, 'hours_log.report', user=self.ana.id)['Person'], 'Ana Test')

    def test_leader_labels_only_for_leaders_of_visible_rows(self):
        other = _user('hh_other', ['italian_tl'], first_name='Hidden', last_name='Name')
        team = Team.objects.create(name='Hidden Team')
        for viewer in (self.ana, self.tl):
            with self.subTest(viewer=viewer.username):
                for key, value in (('italian_tl_ids', [other.id]), ('albanian_tl_ids', [other.id]),
                                   ('team_ids', [team.id])):
                    self.assertEqual(self.labels(viewer, 'hr.report', **{key: value}), {}, key)
        self.assertEqual(self.labels(self.ana, 'hr.report', italian_tl_ids=[self.tl.id]), {'Manager': 'Mara Lead'})
        self.assertEqual(self.labels(self.admin, 'hr.report', italian_tl_ids=[other.id]), {'Manager': 'Hidden Name'})


    def test_label_lookup_does_not_grow_with_the_number_of_ids(self):
        def queries(count):
            ids = list(range(900000, 900000 + count))
            with CaptureQueriesContext(connection) as captured:
                self.labels(self.ana, 'hr.report', team_ids=ids)
            return len(captured)

        queries(1)  # warm the per-process caches
        self.assertEqual(queries(1), queries(40))

    def test_workspace_label_only_where_the_filter_applies(self):
        workspace = CalendarWorkspace.objects.create(name='Ops', code='ops-ws')
        for source, named in (('leave', False), ('overtime', True)):
            with self.subTest(source=source):
                payload = self.hours(self.admin, source, workspace_ids=[workspace.id])
                self.assertEqual('Workspaces' in {row['label'] for row in payload['filters']}, named)


class HoursLeaveMaskingTests(HoursHrExportBase):
    """The leave table masks like the leave list, even if its scope is ever widened."""

    def test_a_colleagues_leave_shows_no_type_or_reason(self):
        LeaveRequest.objects.filter(user=self.bora).update(reason='private note')
        rows = LeaveRequest.objects.filter(user__in=[self.ana, self.bora]).order_by('user__username')
        params = {'date_from': '2026-06-01', 'date_to': '2026-06-30'}
        for viewer, expected in ((self.ana, [('sick', ''), ('leave', '')]),
                                 (self.hr_pure, [('sick', ''), ('sick', 'private note')])):
            with self.subTest(viewer=viewer.username):
                _, table, _ = export_kinds._leave_table(rows, params, viewer)
                self.assertEqual([(row[2].split()[0].lower(), row[7]) for row in table], expected)


class HrReportTeamOnlyTests(HoursHrExportBase):
    """``team_only`` narrows a leader who also holds HR, in every section of the report."""

    def test_team_only_report_covers_the_team_only(self):
        lead = _user('hh_lmhr', ['albanian_tl', 'hr'], first_name='Lina', last_name='Manager')
        self.ana.profile.albanian_tl = lead
        self.ana.profile.save()
        _, company = self.render(lead, 'hr.report', HR_JUNE)
        response, team = self.render(lead, 'hr.report', {**HR_JUNE, 'team_only': True})
        self.assertEqual(response.status_code, 200)
        self.assertEqual({row['employee'] for row in company['leave']['rows']}, {'Ana Test', 'Bora Test'})
        self.assertEqual({row['employee'] for row in team['leave']['rows']}, {'Ana Test'})
        self.assertEqual(team['summary']['overtime']['total_hours'], 3)
        self.assertEqual(sum(row['total_hours'] for row in team['trend']['overtime']), 3)
        self.assertEqual(team['summary']['standby']['total_hours'], 4)
        self.assertEqual(team['insights']['standby_hours'], 4.0)
        self.assertEqual(sum(row['total_hours'] for row in team['top_leaders']), 2 + 4)
