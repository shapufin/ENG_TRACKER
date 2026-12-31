"""Regression tests for report leave day aggregation and exports."""

from datetime import date
import io
from unittest.mock import patch

import openpyxl
from django.contrib.auth.models import User
from django.http import StreamingHttpResponse
from django.test import RequestFactory, TestCase
from django.test.utils import CaptureQueriesContext
from django.db import connection
from rest_framework.test import APIClient
from rest_framework import status

from apps.leave_management.models import LeaveRequest, count_business_days
from apps.overtime.models import Client, OvertimeLog
from apps.standby.models import StandbyLog
from apps.users.models import Team, TeamMembership
from apps.reports.models.core import AuditLog
from apps.reports.services.export_service import export_service
from apps.reports.viewsets import CanViewReports


def _streaming_body(response) -> str:
    """Materialize a StreamingHttpResponse body as text.

    The Django test client does not buffer streaming responses into
    ``response.content``; callers must join ``streaming_content`` manually.
    """
    if isinstance(response, StreamingHttpResponse):
        return b"".join(response.streaming_content).decode("utf-8")
    return response.content.decode("utf-8")


class CanViewReportsPermissionTests(TestCase):
    """The control_room lookup must fail closed, never silently grant access.

    A plain user (no staff/HR/TL/cr_admin role) falls through to the
    control_room ``get_access_for_user`` check. That import/call is wrapped
    in a try/except purely to support the plugin being disabled/removed
    (matches the ``except ImportError: pass`` pattern used everywhere else
    control_room is optionally imported, e.g. core/mixins/permissions.py).
    A real bug in ``get_access_for_user`` must not be swallowed into a
    silent "grant access" — that would be a fail-open authorization bug.
    """

    def setUp(self):
        self.factory = RequestFactory()
        self.user = User.objects.create_user(username="plain", password="x")
        self.permission = CanViewReports()
        self.request = self.factory.get("/api/reports/")
        self.request.user = self.user

    def test_control_room_plugin_missing_grants_access(self):
        with patch(
            "plugins.control_room.services.scope_service.get_access_for_user",
            side_effect=ImportError,
        ):
            self.assertTrue(self.permission.has_permission(self.request, None))

    def test_unexpected_error_does_not_silently_grant_access(self):
        with patch(
            "plugins.control_room.services.scope_service.get_access_for_user",
            side_effect=RuntimeError("boom"),
        ):
            with self.assertRaises(RuntimeError):
                self.permission.has_permission(self.request, None)


class ReportLeaveBusinessDaysTests(TestCase):
    """Detailed/Excel leave totals must use business days, not calendar span."""

    def setUp(self):
        self.client = APIClient()
        self.staff = User.objects.create_user(
            username='report-staff', password='testpass', is_staff=True,
        )
        self.employee = User.objects.create_user(
            username='report-emp', password='testpass',
        )
        # Fri–Mon range: 4 calendar days, 2 business days.
        self.start = date(2026, 7, 24)
        self.end = date(2026, 7, 27)
        self.expected = count_business_days(self.start, self.end)
        self.assertEqual(self.expected, 2)

        LeaveRequest.objects.create(
            user=self.employee,
            request_type='vacation',
            start_date=self.start,
            end_date=self.end,
            status='approved',
            reason='weekend-spanning',
        )

    def test_summary_report_uses_business_days(self):
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/summary/',
            {
                'start_date': '2026-07-01',
                'end_date': '2026-07-31',
                'report_type': 'leave',
            },
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        leave = response.data.get('leave') or response.data
        total_days = leave.get('total_days') if isinstance(leave, dict) else None
        if total_days is None and isinstance(response.data, dict):
            total_days = response.data.get('total_days')
        self.assertEqual(total_days, self.expected)

    def test_detailed_user_report_uses_business_days(self):
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/detailed/',
            {
                'start_date': '2026-07-01',
                'end_date': '2026-07-31',
                'report_type': 'leave',
                'group_by': 'user',
            },
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        users = response.data.get('users', [])
        self.assertEqual(len(users), 1)
        self.assertEqual(users[0]['leave']['total_days'], self.expected)
        self.assertEqual(users[0]['leave']['approved_days'], self.expected)

    def test_detailed_month_report_uses_business_days(self):
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/detailed/',
            {
                'start_date': '2026-07-01',
                'end_date': '2026-07-31',
                'report_type': 'leave',
                'group_by': 'month',
            },
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        leave_rows = response.data.get('leave', [])
        self.assertEqual(len(leave_rows), 1)
        self.assertEqual(leave_rows[0]['total_days'], self.expected)


class TopTeamLeadersQueryTests(TestCase):
    """Primary-team resolution must be deterministic and query-bounded."""

    def setUp(self):
        self.client = APIClient()
        self.staff = User.objects.create_user(
            username='ranking-staff', password='testpass', is_staff=True,
        )
        self.tl = User.objects.create_user(username='ranking-tl', password='testpass')
        self.member = User.objects.create_user(username='ranking-member', password='testpass')
        self.member.profile.italian_tl = self.tl
        self.member.profile.save(update_fields=['italian_tl'])
        self.client_model = Client.objects.create(name='Ranking Client', code='RANK')
        self.team_a = Team.objects.create(name='Primary Team', code='PRI', team_leader=self.tl)
        self.team_b = Team.objects.create(name='Secondary Team', code='SEC')
        TeamMembership.objects.create(
            user_profile=self.tl.profile, team=self.team_a, is_primary_team=True,
        )
        TeamMembership.objects.create(
            user_profile=self.tl.profile, team=self.team_b, is_primary_team=False,
        )
        OvertimeLog.objects.create(
            user=self.member,
            client=self.client_model,
            date=date(2026, 7, 20),
            hours=4,
            status='approved',
        )

    def test_top_team_leaders_returns_primary_team(self):
        self.client.force_authenticate(user=self.staff)
        response = self.client.get('/api/reports/top-team-leaders/')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data[0]['team_name'], self.team_a.name)

    def test_top_team_leaders_query_count_does_not_scale_per_ranked_user(self):
        self.client.force_authenticate(user=self.staff)
        with CaptureQueriesContext(connection) as queries:
            response = self.client.get('/api/reports/top-team-leaders/')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertLessEqual(len(queries), 12)


class LeaveExportTests(TestCase):
    """Leave export must not 500 on valid LeaveRequest fields.

    Regression: export_leave_to_excel referenced ``leave_type`` and
    ``description`` which do not exist on ``LeaveRequest`` (actual fields are
    ``request_type`` and ``reason``). The AttributeError was caught and
    returned as a 500.
    """

    def setUp(self):
        self.client = APIClient()
        self.staff = User.objects.create_user(
            username='export-staff', password='testpass', is_staff=True,
        )
        self.employee = User.objects.create_user(
            username='export-emp', password='testpass',
            first_name='Export', last_name='User',
        )
        LeaveRequest.objects.create(
            user=self.employee,
            request_type='vacation',
            start_date=date(2026, 5, 1),
            end_date=date(2026, 5, 5),
            status='approved',
            reason='Summer break',
        )

    def test_export_leave_endpoint_returns_200(self):
        """The /reports/export-leave/ endpoint must not 500."""
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/export-leave/',
            {'start_date': '2026-05-01', 'end_date': '2026-07-01'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        self.assertEqual(
            response['Content-Type'],
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )

    def test_export_leave_service_produces_valid_xlsx(self):
        """The export service must produce a readable .xlsx byte stream."""
        leave_qs = LeaveRequest.objects.filter(status='approved')
        result = export_service.export_leave_to_excel(leave_qs)
        self.assertIsInstance(result, bytes)
        self.assertGreater(len(result), 0)
        # Verify it's a valid zip-based xlsx (PK header)
        self.assertEqual(result[:2], b'PK')


class AuditLogPageSizeTests(TestCase):
    def test_the_requested_page_size_is_honoured(self):
        staff = User.objects.create_user(username='audit-page', password='testpass', is_staff=True)
        AuditLog.objects.bulk_create(
            [AuditLog(user=staff, action='CREATE', model_name='overtimelog') for _ in range(60)]
        )
        client = APIClient()
        client.force_authenticate(staff)
        response = client.get('/api/reports/audit-logs/', {'page_size': 100})
        self.assertGreaterEqual(len(response.data['results']), 60)


class AuditLogExportTests(TestCase):
    """The /reports/audit-logs/export/ endpoint must return CSV.

    Regression: the route previously 404'd because AuditLogViewSet had no
    ``export`` action; DRF resolved ``/export/`` as a retrieve with pk="export".
    """

    def setUp(self):
        self.client = APIClient()
        self.staff = User.objects.create_user(
            username='audit-staff', password='testpass', is_staff=True,
        )
        self.employee = User.objects.create_user(
            username='audit-emp', password='testpass',
        )
        self.other = User.objects.create_user(
            username='audit-other', password='testpass',
        )
        self.log_emp = AuditLog.objects.create(
            user=self.employee,
            action='CREATE',
            model_name='overtimelog',
            object_id='1',
            object_repr='OT #1',
            new_values={'hours': 4},
        )
        self.log_other = AuditLog.objects.create(
            user=self.other,
            action='DELETE',
            model_name='leaverequest',
            object_id='2',
            object_repr='Leave #2',
        )

    def test_export_returns_csv(self):
        self.client.force_authenticate(user=self.staff)
        response = self.client.get('/api/reports/audit-logs/export/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response['Content-Type'], 'text/csv')
        body = _streaming_body(response)
        self.assertIn('User', body.split('\r\n')[0])
        self.assertIn('audit-emp', body)
        self.assertIn('audit-other', body)

    def test_export_respects_action_filter(self):
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/audit-logs/export/', {'action': 'DELETE'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = _streaming_body(response)
        self.assertIn('audit-other', body)
        self.assertNotIn('audit-emp', body)

    def test_non_staff_sees_only_own_logs(self):
        self.client.force_authenticate(user=self.employee)
        response = self.client.get('/api/reports/audit-logs/export/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = _streaming_body(response)
        self.assertIn('audit-emp', body)
        self.assertNotIn('audit-other', body)

    def test_export_streams_large_dataset(self):
        """StreamingHttpResponse must yield every row, not truncate.

        Regression guard: the previous ``HttpResponse`` implementation
        buffered the entire body in memory; the streaming generator must
        yield all rows without dropping any at chunk boundaries.
        """
        from django.utils import timezone
        # Bulk-create 1500 audit logs (well above the 1000-row chunk_size
        # used by ``queryset.iterator(chunk_size=1000)``).
        logs = [
            AuditLog(
                user=self.employee,
                action='UPDATE',
                model_name='overtimelog',
                object_id=str(i),
                object_repr=f'OT #{i}',
                timestamp=timezone.now(),
            )
            for i in range(1500)
        ]
        AuditLog.objects.bulk_create(logs)
        self.client.force_authenticate(user=self.staff)
        response = self.client.get('/api/reports/audit-logs/export/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = _streaming_body(response)
        # Header + 1500 bulk-created + 2 setUp logs = 1503 lines.
        lines = [ln for ln in body.split('\r\n') if ln]
        self.assertEqual(len(lines), 1503, 'expected header + 1502 data rows')


class AuditLogStatsTests(TestCase):
    """The /reports/audit-logs/stats/ endpoint aggregates over the full
    filtered queryset, not the page-limited ``results`` array.

    Regression: ``useAuditLogs`` previously computed stats client-side
    from ``logsData.results`` (page_size=100). The stats cards therefore
    reflected only the first 100 rows of the filtered set.
    """

    def setUp(self):
        self.client = APIClient()
        self.staff = User.objects.create_user(
            username='stats-staff', password='testpass', is_staff=True,
        )
        self.user_a = User.objects.create_user(
            username='stats-a', password='testpass',
        )
        self.user_b = User.objects.create_user(
            username='stats-b', password='testpass',
        )
        self.user_c = User.objects.create_user(
            username='stats-c', password='testpass',
        )

    def _create_logs(self, user, action, count, **extra):
        from django.utils import timezone
        defaults = dict(
            model_name='overtimelog',
            object_id='1',
            object_repr='OT #1',
            timestamp=timezone.now(),
        )
        defaults.update(extra)
        AuditLog.objects.bulk_create([
            AuditLog(user=user, action=action, **defaults) for _ in range(count)
        ])

    def test_stats_returns_full_filtered_set(self):
        """200 logs → total_logs == 200 (not capped at 100)."""
        self._create_logs(self.user_a, 'CREATE', 200)
        self.client.force_authenticate(user=self.staff)
        response = self.client.get('/api/reports/audit-logs/stats/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total_logs'], 200)

    def test_stats_respects_action_filter(self):
        self._create_logs(self.user_a, 'DELETE', 5)
        self._create_logs(self.user_a, 'CREATE', 10)
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/audit-logs/stats/', {'action': 'DELETE'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total_logs'], 5)
        self.assertEqual(response.data['failed_actions'], 5)

    def test_stats_unique_users(self):
        self._create_logs(self.user_a, 'CREATE', 10)
        self._create_logs(self.user_b, 'CREATE', 10)
        self._create_logs(self.user_c, 'CREATE', 10)
        self.client.force_authenticate(user=self.staff)
        response = self.client.get('/api/reports/audit-logs/stats/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['unique_users'], 3)

    def test_stats_success_rate(self):
        """100 total, 5 DELETE/REJECT → success_rate == 95.0."""
        self._create_logs(self.user_a, 'CREATE', 95)
        self._create_logs(self.user_a, 'DELETE', 5)
        self.client.force_authenticate(user=self.staff)
        response = self.client.get('/api/reports/audit-logs/stats/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total_logs'], 100)
        self.assertEqual(response.data['failed_actions'], 5)
        self.assertEqual(response.data['success_rate'], 95.0)

    def test_stats_empty_queryset(self):
        """No logs match filter → total_logs == 0, success_rate == 100."""
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/audit-logs/stats/', {'action': 'DELETE'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total_logs'], 0)
        self.assertEqual(response.data['success_rate'], 100)

    def test_stats_counts_bulk_reject_as_failed(self):
        """BULK_REJECT must be counted as a failed action (not just DELETE/REJECT)."""
        self._create_logs(self.user_a, 'CREATE', 90)
        self._create_logs(self.user_a, 'REJECT', 3)
        self._create_logs(self.user_a, 'BULK_REJECT', 7)
        self.client.force_authenticate(user=self.staff)
        response = self.client.get('/api/reports/audit-logs/stats/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total_logs'], 100)
        self.assertEqual(response.data['failed_actions'], 10)  # 3 REJECT + 7 BULK_REJECT


class MixedTeamLeaderExportTests(TestCase):
    """Exports must not crash when TL groups mix None and integer IDs.

    Regression: ``sorted(tl_groups.items())`` raised TypeError on Python 3
    when keys contained both ``None`` (unassigned) and integer TL IDs.
    """

    def setUp(self):
        self.tl = User.objects.create_user(username='mix-tl', password='testpass')
        self.assigned = User.objects.create_user(
            username='mix-assigned', password='testpass',
        )
        self.unassigned = User.objects.create_user(
            username='mix-unassigned', password='testpass',
        )
        self.assigned.profile.italian_tl = self.tl
        self.assigned.profile.save(update_fields=['italian_tl'])
        self.client_model = Client.objects.create(name='Mix Client', code='MIX')
        OvertimeLog.objects.create(
            user=self.assigned,
            client=self.client_model,
            date=date(2026, 6, 1),
            hours=4,
            status='approved',
        )
        OvertimeLog.objects.create(
            user=self.unassigned,
            client=self.client_model,
            date=date(2026, 6, 2),
            hours=3,
            status='approved',
        )
        LeaveRequest.objects.create(
            user=self.assigned,
            request_type='vacation',
            start_date=date(2026, 6, 10),
            end_date=date(2026, 6, 12),
            status='approved',
            reason='mix',
        )
        LeaveRequest.objects.create(
            user=self.unassigned,
            request_type='vacation',
            start_date=date(2026, 6, 15),
            end_date=date(2026, 6, 17),
            status='approved',
            reason='mix',
        )

    def test_ot_standby_export_with_mixed_tl_assignment(self):
        ot_qs = OvertimeLog.objects.filter(status='approved')
        sb_qs = OvertimeLog.objects.none()
        result = export_service.export_ot_standby_to_excel(ot_qs, sb_qs)
        self.assertIsInstance(result, bytes)
        self.assertEqual(result[:2], b'PK')


class ExportPendingStatusTests(TestCase):
    """The /reports/export-ot-standby/?status=pending endpoint must export
    pending records (not approved) so HR can review the pending backlog."""

    def setUp(self):
        self.client = APIClient()
        self.staff = User.objects.create_user(
            username='pending-staff', password='testpass', is_staff=True,
        )
        self.employee = User.objects.create_user(
            username='pending-emp', password='testpass',
            first_name='Pending', last_name='Worker',
        )
        self.client_model = Client.objects.create(name='Pending Client', code='PND')
        # One approved + one pending OT record on the same date.
        OvertimeLog.objects.create(
            user=self.employee, client=self.client_model,
            date=date(2026, 7, 10), hours=4, status='approved',
        )
        OvertimeLog.objects.create(
            user=self.employee, client=self.client_model,
            date=date(2026, 7, 11), hours=6, status='pending',
        )

    def test_default_export_returns_approved_only(self):
        """Default (no status param) exports approved records only."""
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-07-01', 'end_date': '2026-07-31'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        ws = wb.active
        # Find the Status column (L) values in data rows.
        statuses = [ws.cell(row=r, column=12).value for r in range(2, ws.max_row + 1)]
        statuses = [s for s in statuses if s]
        self.assertTrue(all(s == 'Approved' for s in statuses), f'expected only Approved, got {statuses}')

    def test_pending_export_returns_pending_only(self):
        """status=pending exports pending records only."""
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-07-01', 'end_date': '2026-07-31', 'status': 'pending'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        ws = wb.active
        statuses = [ws.cell(row=r, column=12).value for r in range(2, ws.max_row + 1)]
        statuses = [s for s in statuses if s]
        self.assertTrue(statuses, 'expected at least one pending row')
        self.assertTrue(all(s == 'Pending' for s in statuses), f'expected only Pending, got {statuses}')
        # Filename should include _pending suffix.
        self.assertIn('_pending', response['Content-Disposition'])

    def test_leave_export_with_mixed_tl_assignment(self):
        leave_qs = LeaveRequest.objects.filter(status='approved')
        result = export_service.export_leave_to_excel(leave_qs)
        self.assertIsInstance(result, bytes)
        self.assertEqual(result[:2], b'PK')


class ExportGroupingAndStylingTests(TestCase):
    """OT/Standby and Leave exports must group records by user (not interleave
    them across dates) and color-code the OT/Standby Type column.

    Regression: records were sorted ``(date, username)``, so a given user's
    records were scattered across the sheet. The Type column showed
    "Extra hours"/"On Call Service" with no visual distinction.
    """

    def setUp(self):
        import openpyxl
        self.openpyxl = openpyxl
        # Two users with interleaved dates so date-first sort would mix them.
        self.alpha = User.objects.create_user(
            username='alpha-emp', password='testpass',
            first_name='Alpha', last_name='Employee',
        )
        self.beta = User.objects.create_user(
            username='beta-emp', password='testpass',
            first_name='Beta', last_name='Employee',
        )
        self.client_model = Client.objects.create(name='Grouping Client', code='GRP')
        # Alpha: OT on July 6, SB on July 8, OT on July 9.
        # Beta: OT on July 7.
        # Date-first order would interleave both users AND categories:
        #   Alpha(7/6 OT), Beta(7/7 OT), Alpha(7/8 SB), Alpha(7/9 OT).
        # User+category order must be:
        #   Alpha(7/6 OT), Alpha(7/9 OT), Alpha(7/8 SB), Beta(7/7 OT).
        OvertimeLog.objects.create(
            user=self.alpha, client=self.client_model,
            date=date(2026, 7, 6), hours=4, status='approved',
        )
        OvertimeLog.objects.create(
            user=self.beta, client=self.client_model,
            date=date(2026, 7, 7), hours=3, status='approved',
        )
        from apps.standby.models import StandbyLog
        StandbyLog.objects.create(
            user=self.alpha, date=date(2026, 7, 8), hours=2, status='approved',
        )
        OvertimeLog.objects.create(
            user=self.alpha, client=self.client_model,
            date=date(2026, 7, 9), hours=5, status='approved',
        )
        # Leave: Alpha starts July 10, Beta starts July 9 — date-first would
        # put Beta before Alpha; user-first must keep Alpha before Beta.
        LeaveRequest.objects.create(
            user=self.alpha, request_type='vacation',
            start_date=date(2026, 7, 10), end_date=date(2026, 7, 10),
            status='approved', reason='a',
        )
        LeaveRequest.objects.create(
            user=self.beta, request_type='vacation',
            start_date=date(2026, 7, 9), end_date=date(2026, 7, 9),
            status='approved', reason='b',
        )

    def _load_wb(self, data):
        import io
        return self.openpyxl.load_workbook(io.BytesIO(data))

    def test_leave_export_carries_employee_code_but_ot_standby_does_not(self):
        """Leave keeps Code as its last column (positional consumers); the
        OT/standby export has no Code column; a user without one gets an
        empty cell."""
        from apps.standby.models import StandbyLog
        self.alpha.profile.code = 'EMP-A1'
        self.alpha.profile.save()
        ot_ws = self._load_wb(export_service.export_ot_standby_to_excel(
            OvertimeLog.objects.filter(status='approved'),
            StandbyLog.objects.filter(status='approved'),
        )).active
        headers = [c.value for c in ot_ws[1]]
        self.assertNotIn('Code', headers)
        self.assertEqual(headers[-1], 'Status')
        leave_ws = self._load_wb(export_service.export_leave_to_excel(
            LeaveRequest.objects.filter(status='approved'),
        )).active
        self.assertEqual(leave_ws.cell(row=1, column=leave_ws.max_column).value, 'Code')
        leave_codes = {leave_ws.cell(row=r, column=1).value: leave_ws.cell(row=r, column=leave_ws.max_column).value
                       for r in range(2, leave_ws.max_row + 1)}
        self.assertEqual(leave_codes['Alpha Employee'], 'EMP-A1')

    def test_ot_standby_records_grouped_by_user_then_category(self):
        """Within a TL sheet, each user's records are contiguous AND within a
        user the categories are contiguous (all Extra hours, then all On Call
        Service) — sorted by (user, type, date)."""
        ot_qs = OvertimeLog.objects.filter(status='approved')
        from apps.standby.models import StandbyLog
        sb_qs = StandbyLog.objects.filter(status='approved')
        wb = self._load_wb(export_service.export_ot_standby_to_excel(ot_qs, sb_qs))
        ws = wb.active
        # Collect (name, type) pairs in row order.
        rows = [
            (ws.cell(row=r, column=1).value, ws.cell(row=r, column=7).value)
            for r in range(2, ws.max_row + 1)
        ]
        rows = [(n, t) for n, t in rows if n]
        names = [n for n, _ in rows]
        # Alpha has 3 records (2 OT + 1 SB), Beta has 1 (OT).
        alpha_indices = [i for i, n in enumerate(names) if n.startswith('Alpha')]
        beta_indices = [i for i, n in enumerate(names) if n.startswith('Beta')]
        self.assertEqual(len(alpha_indices), 3)
        self.assertEqual(len(beta_indices), 1)
        # Alpha's 3 rows must be contiguous (grouped), not separated by Beta.
        self.assertEqual(alpha_indices[-1] - alpha_indices[0], 2)
        # Beta comes after Alpha (alphabetical username order).
        self.assertGreater(beta_indices[0], alpha_indices[-1])
        # Within Alpha, both OT (Extra hours) rows must come before the SB
        # (On Call Service) row — categories contiguous, not interleaved.
        alpha_types = [t for n, t in rows if n.startswith('Alpha')]
        self.assertEqual(
            alpha_types,
            ['Extra hours', 'Extra hours', 'On Call Service'],
            'Alpha categories must be grouped: all OT, then all SB',
        )
        # And the OT dates within Alpha must be ascending (7/6 before 7/9).
        alpha_ot_dates = [
            ws.cell(row=r, column=2).value
            for r in range(2, ws.max_row + 1)
            if ws.cell(row=r, column=1).value
            and ws.cell(row=r, column=1).value.startswith('Alpha')
            and ws.cell(row=r, column=7).value == 'Extra hours'
        ]
        self.assertEqual(alpha_ot_dates, ['06/07/2026', '09/07/2026'])

    def test_ot_standby_type_cells_color_coded(self):
        """The Type column (G) has a distinct fill per category."""
        from apps.reports.services.export_service import OT_TYPE_COLOR, SB_TYPE_COLOR
        ot_qs = OvertimeLog.objects.filter(status='approved')
        from apps.standby.models import StandbyLog
        sb_qs = StandbyLog.objects.filter(status='approved')
        wb = self._load_wb(export_service.export_ot_standby_to_excel(ot_qs, sb_qs))
        ws = wb.active
        ot_fills, sb_fills = set(), set()
        for r in range(2, ws.max_row + 1):
            type_cell = ws.cell(row=r, column=7)
            fill = type_cell.fill.fgColor.rgb if type_cell.fill and type_cell.fill.fgColor else None
            if type_cell.value == 'Extra hours':
                ot_fills.add(fill)
            elif type_cell.value == 'On Call Service':
                sb_fills.add(fill)
        # Both categories present with non-default fills.
        self.assertTrue(ot_fills, 'no Extra hours rows found')
        self.assertTrue(sb_fills, 'no On Call Service rows found')
        # openpyxl returns ARGB like '00BDD7EE' for solid fills; check the
        # configured hex appears and the two categories differ.
        self.assertTrue(any(OT_TYPE_COLOR in (f or '') for f in ot_fills))
        self.assertTrue(any(SB_TYPE_COLOR in (f or '') for f in sb_fills))
        self.assertNotEqual(ot_fills, sb_fills)

    def test_leave_records_grouped_by_user(self):
        """Leave records are sorted by user, then start date."""
        leave_qs = LeaveRequest.objects.filter(status='approved')
        wb = self._load_wb(export_service.export_leave_to_excel(leave_qs))
        ws = wb.active
        names = [ws.cell(row=r, column=1).value for r in range(2, ws.max_row + 1)]
        names = [n for n in names if n]
        # Alpha (username alpha-emp) must come before Beta despite Beta's
        # earlier start date.
        self.assertEqual(names, ['Alpha Employee', 'Beta Employee'])


class ExportVisibilityTests(TestCase):
    """Export endpoints must scope querysets by the caller's visibility.

    Regression: ExportOTStandbyView and ExportLeaveView built their own
    querysets without applying _apply_visibility_constraints (unlike
    UnifiedReportFilter used by ExportExcelView). A team leader or regular
    employee could export ALL records, not just their own/team's.
    """

    def setUp(self):
        from apps.users.models import UserProfile
        self.client = APIClient()
        self.staff = User.objects.create_user(
            username='vis-staff', password='testpass', is_staff=True,
        )
        self.tl = User.objects.create_user(
            username='vis-tl', password='testpass',
            first_name='Team', last_name='Leader',
        )
        # Profile auto-created via signal; update it.
        self.tl_profile = UserProfile.objects.get(user=self.tl)
        self.emp_a = User.objects.create_user(
            username='vis-emp-a', password='testpass',
            first_name='EmpA', last_name='User',
        )
        self.emp_b = User.objects.create_user(
            username='vis-emp-b', password='testpass',
            first_name='EmpB', last_name='User',
        )
        prof_a = UserProfile.objects.get(user=self.emp_a)
        prof_a.italian_tl = self.tl
        prof_a.save(update_fields=['italian_tl'])
        # emp_b profile: no TL assignment (NOT on TL's team)
        self.client_model = Client.objects.create(name='Vis Client', code='VIS')
        # OT for emp_a (on TL's team) and emp_b (NOT on TL's team)
        OvertimeLog.objects.create(
            user=self.emp_a, client=self.client_model,
            date=date(2026, 7, 10), hours=4, status='approved',
        )
        OvertimeLog.objects.create(
            user=self.emp_b, client=self.client_model,
            date=date(2026, 7, 11), hours=6, status='approved',
        )
        # Leave for emp_a and emp_b
        LeaveRequest.objects.create(
            user=self.emp_a, request_type='vacation',
            start_date=date(2026, 7, 1), end_date=date(2026, 7, 3),
            status='approved', reason='A leave',
        )
        LeaveRequest.objects.create(
            user=self.emp_b, request_type='vacation',
            start_date=date(2026, 7, 5), end_date=date(2026, 7, 7),
            status='approved', reason='B leave',
        )

    def test_tl_export_ot_standby_excludes_non_team(self):
        """TL must not see emp_b's records in OT/standby export."""
        self.client.force_authenticate(user=self.tl)
        response = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-07-01', 'end_date': '2026-07-31'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        ws = wb.active
        # Column 1 = Name (full name), column 2 = Date
        names = [ws.cell(row=r, column=1).value for r in range(2, ws.max_row + 1)]
        names = [n for n in names if n]
        self.assertIn('EmpA User', names)
        self.assertNotIn('EmpB User', names,
                         'TL export leaked non-team member records')

    def test_tl_export_leave_excludes_non_team(self):
        """TL must not see emp_b's records in leave export."""
        self.client.force_authenticate(user=self.tl)
        response = self.client.get(
            '/api/reports/export-leave/',
            {'start_date': '2026-07-01', 'end_date': '2026-07-31'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        ws = wb.active
        # Leave export columns: User (col 1), Username (col 2) — check both
        names = [ws.cell(row=r, column=c).value
                 for r in range(2, ws.max_row + 1)
                 for c in range(1, 3)]
        names_str = ' '.join(str(n) for n in names if n)
        self.assertIn('EmpA', names_str)
        self.assertNotIn('EmpB', names_str,
                         'TL leave export leaked non-team member records')

    def test_employee_export_ot_standby_only_own(self):
        """Regular employee must only see their own records."""
        self.client.force_authenticate(user=self.emp_a)
        response = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-07-01', 'end_date': '2026-07-31'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        ws = wb.active
        names = [ws.cell(row=r, column=1).value for r in range(2, ws.max_row + 1)]
        names = [n for n in names if n]
        self.assertEqual(names, ['EmpA User'])

    def test_export_populates_evidence_from_ticket_references(self):
        """Ticket-type OT entries populate Evidence + Reference Code from ticket_references."""
        OvertimeLog.objects.create(
            user=self.emp_a, client=self.client_model,
            date=date(2026, 7, 12), hours=3, status='approved',
            evidence_type='ticket',
            ticket_references=['INC-100', 'INC-200'],
        )
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-07-01', 'end_date': '2026-07-31'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        # Export groups by Manager into separate sheets; check all sheets
        all_evidence = []
        all_ref_codes = []
        for ws in wb.worksheets:
            for r in range(2, ws.max_row + 1):
                all_evidence.append(ws.cell(row=r, column=10).value)
                all_ref_codes.append(ws.cell(row=r, column=11).value)
        self.assertIn('INC-100, INC-200', all_evidence)
        self.assertIn('INC-100, INC-200', all_ref_codes)

    def test_export_preserves_existing_ticket_values(self):
        """Structured refs do not overwrite existing evidence or reference code."""
        OvertimeLog.objects.create(
            user=self.emp_a, client=self.client_model,
            date=date(2026, 7, 13), hours=2, status='approved',
            evidence_type='ticket',
            evidence='Legacy ticket context',
            reference_code='Legacy-REF',
            ticket_references=['INC-300'],
        )
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-07-01', 'end_date': '2026-07-31'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        all_values = [
            ws.cell(row=r, column=c).value
            for ws in wb.worksheets
            for r in range(2, ws.max_row + 1)
            for c in (10, 11)
        ]
        self.assertIn('Legacy ticket context', all_values)
        self.assertIn('Legacy-REF', all_values)


class PayrollPeriodExportTests(TestCase):
    """date_mode=processing_period exports OT/standby by requested_processing_period
    (not work date) and excludes the carryover columns. Used for HR-to-Payroll reports
    so carried-over entries appear in the settlement month, not the work-date month."""

    def setUp(self):
        self.client = APIClient()
        self.staff = User.objects.create_user(
            username='payroll-staff', password='testpass', is_staff=True,
        )
        self.employee = User.objects.create_user(
            username='payroll-emp', password='testpass',
            first_name='Payroll', last_name='Worker',
        )
        self.client_model = Client.objects.create(name='Payroll Client', code='PAY')
        # Regular May entry (work date May, processing period May)
        OvertimeLog.objects.create(
            user=self.employee, client=self.client_model,
            date=date(2026, 5, 15), hours=4, status='approved',
        )
        # Carried-over May entry (work date May, processing period June)
        carried = OvertimeLog.objects.create(
            user=self.employee, client=self.client_model,
            date=date(2026, 5, 30), hours=2, status='approved',
        )
        carried.requested_processing_period = date(2026, 6, 1)
        carried.save(update_fields=['requested_processing_period'])

    def test_work_date_mode_excludes_carryover_from_june(self):
        """Default (work_date) June export excludes May-dated carryover."""
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-06-01', 'end_date': '2026-06-30'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        ws = wb.active
        dates = [ws.cell(row=r, column=2).value for r in range(2, ws.max_row + 1)]
        dates = [d for d in dates if d]
        self.assertEqual(dates, [], 'work-date June export should have no rows')

    def test_processing_period_mode_includes_carryover_in_june(self):
        """processing_period June export includes May-dated carryover entries."""
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-06-01', 'end_date': '2026-06-30',
             'date_mode': 'processing_period'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        ws = wb.active
        # Column B = work date
        dates = [ws.cell(row=r, column=2).value for r in range(2, ws.max_row + 1)]
        dates = [d for d in dates if d]
        self.assertEqual(len(dates), 1, 'should have exactly the carryover row')
        # Work date is May 30 (30/05/2026)
        self.assertIn('30/05/2026', dates[0])
        # Filename should include _payroll suffix
        self.assertIn('_payroll', response['Content-Disposition'])

    def test_processing_period_mode_mid_month_start_includes_that_month(self):
        """A mid-month start date still covers its whole processing month:
        periods are stored as the first of the month, so 15 May must include
        the May period (not compare 1 May against 15 May and drop it)."""
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-05-15', 'end_date': '2026-05-31',
             'date_mode': 'processing_period'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        ws = wb.active
        dates = [ws.cell(row=r, column=2).value for r in range(2, ws.max_row + 1)]
        dates = [d for d in dates if d]
        self.assertEqual(len(dates), 1, 'May period must include the 15/05 entry')
        self.assertIn('15/05/2026', dates[0])

    def test_processing_period_mode_excludes_carryover_from_may(self):
        """processing_period May export excludes entries carried to June."""
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-05-01', 'end_date': '2026-05-31',
             'date_mode': 'processing_period'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        ws = wb.active
        dates = [ws.cell(row=r, column=2).value for r in range(2, ws.max_row + 1)]
        dates = [d for d in dates if d]
        # Only the regular May entry (15/05/2026), not the carryover (30/05 carried to June)
        self.assertEqual(len(dates), 1)
        self.assertIn('15/05/2026', dates[0])

    def test_export_has_no_carryover_or_settlement_columns(self):
        """Neither mode shows Processing Period / Carried Over / Payroll
        settlement / Code columns."""
        self.client.force_authenticate(user=self.staff)
        for mode in ('work_date', 'processing_period'):
            response = self.client.get(
                '/api/reports/export-ot-standby/',
                {'start_date': '2026-05-01', 'end_date': '2026-06-30', 'date_mode': mode},
            )
            self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
            ws = openpyxl.load_workbook(io.BytesIO(response.content)).active
            headers = [c.value for c in ws[1]]
            for removed in ('Processing Period', 'Carried Over', 'Payroll settlement', 'Code'):
                self.assertNotIn(removed, headers, mode)
            self.assertEqual(headers[-1], 'Status')

    def test_processing_period_mode_uses_resolved_settlement_period_for_finalized_carryover(self):
        """Entries carried over via target_finalized keep requested_processing_period in the
        earlier finalized month while resolved_settlement_period moves to the paid month.
        processing_period export must include them in the settlement month and exclude them
        from the requested month for both OvertimeLog and StandbyLog."""
        ot_carried = OvertimeLog.objects.create(
            user=self.employee, client=self.client_model,
            date=date(2026, 10, 28), hours=3, status='approved',
        )
        ot_carried.requested_processing_period = date(2026, 10, 1)
        ot_carried.resolved_settlement_period = date(2026, 11, 1)
        ot_carried.save(update_fields=['requested_processing_period', 'resolved_settlement_period'])

        sb_carried = StandbyLog.objects.create(
            user=self.employee,
            date=date(2026, 10, 29), hours=8, status='approved',
        )
        sb_carried.requested_processing_period = date(2026, 10, 1)
        sb_carried.resolved_settlement_period = date(2026, 11, 1)
        sb_carried.save(update_fields=['requested_processing_period', 'resolved_settlement_period'])

        self.client.force_authenticate(user=self.staff)

        nov_resp = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-11-01', 'end_date': '2026-11-30',
             'date_mode': 'processing_period'},
        )
        self.assertEqual(nov_resp.status_code, status.HTTP_200_OK, nov_resp.content)
        nov_ws = openpyxl.load_workbook(io.BytesIO(nov_resp.content)).active
        nov_dates = [nov_ws.cell(row=r, column=2).value for r in range(2, nov_ws.max_row + 1)]
        nov_dates = [d for d in nov_dates if d]
        self.assertEqual(len(nov_dates), 2)
        self.assertTrue(any('28/10/2026' in d for d in nov_dates))
        self.assertTrue(any('29/10/2026' in d for d in nov_dates))

        oct_resp = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-10-01', 'end_date': '2026-10-31',
             'date_mode': 'processing_period'},
        )
        self.assertEqual(oct_resp.status_code, status.HTTP_200_OK, oct_resp.content)
        oct_ws = openpyxl.load_workbook(io.BytesIO(oct_resp.content)).active
        oct_dates = [oct_ws.cell(row=r, column=2).value for r in range(2, oct_ws.max_row + 1)]
        oct_dates = [d for d in oct_dates if d]
        self.assertEqual(oct_dates, [])

    def _export_dates(self, **params):
        self.client.force_authenticate(user=self.staff)
        query = {'date_mode': 'processing_period', **params}
        response = self.client.get('/api/reports/export-ot-standby/', query)
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        ws = openpyxl.load_workbook(io.BytesIO(response.content)).active
        return [
            d for d in (ws.cell(row=r, column=2).value for r in range(2, ws.max_row + 1))
            if d
        ]

    def test_processing_period_mode_carries_over_when_requested_month_is_finalized_before_next_run_finalizes(self):
        """When October is finalized, unresolved entries with requested=Oct must
        appear in November (and not October) both before November's run exists
        and while November's run is still in draft."""
        from plugins.payroll.models import PayrollLine, PayrollRuleSet, PayrollRun, PayrollRunEntry

        rule_set = PayrollRuleSet.objects.create(
            code='TEST_2026', name='Test 2026', effective_from=date(2026, 1, 1), is_active=True,
        )
        PayrollRun.objects.create(
            year=2026, month=10, status='finalized', rule_set=rule_set, created_by=self.staff,
        )

        settled_oct = OvertimeLog.objects.create(
            user=self.employee, client=self.client_model,
            date=date(2026, 10, 10), hours=2, status='approved',
        )
        settled_oct.requested_processing_period = date(2026, 10, 1)
        settled_oct.resolved_settlement_period = date(2026, 10, 1)
        settled_oct.save(update_fields=['requested_processing_period', 'resolved_settlement_period'])

        ot_pending_nov = OvertimeLog.objects.create(
            user=self.employee, client=self.client_model,
            date=date(2026, 10, 28), hours=3, status='approved',
        )
        ot_pending_nov.requested_processing_period = date(2026, 10, 1)
        ot_pending_nov.save(update_fields=['requested_processing_period'])

        sb_pending_nov = StandbyLog.objects.create(
            user=self.employee,
            date=date(2026, 10, 29), hours=8, status='approved',
        )
        sb_pending_nov.requested_processing_period = date(2026, 10, 1)
        sb_pending_nov.save(update_fields=['requested_processing_period'])

        # 1. Before November run exists
        nov_dates = self._export_dates(start_date='2026-11-01', end_date='2026-11-30')
        self.assertEqual(len(nov_dates), 2)
        self.assertTrue(any('28/10/2026' in d for d in nov_dates))
        self.assertTrue(any('29/10/2026' in d for d in nov_dates))

        oct_dates = self._export_dates(start_date='2026-10-01', end_date='2026-10-31')
        self.assertEqual(len(oct_dates), 1)
        self.assertIn('10/10/2026', oct_dates[0])

        # 2. With November run in draft
        nov_run = PayrollRun.objects.create(
            year=2026, month=11, status='draft', rule_set=rule_set, created_by=self.staff,
        )
        nov_line = PayrollLine.objects.create(run=nov_run, user=self.employee)
        for kind, log in (('overtime', ot_pending_nov), ('standby', sb_pending_nov)):
            PayrollRunEntry.objects.create(
                run=nov_run, line=nov_line, source_kind=kind, source_id=log.id,
                user=self.employee, work_date=log.date,
                requested_period=date(2026, 10, 1), resolved_period=date(2026, 11, 1),
                hours=log.hours, status='draft', resolution_reason='target_finalized',
            )

        nov_draft_dates = self._export_dates(start_date='2026-11-01', end_date='2026-11-30')
        self.assertEqual(len(nov_draft_dates), 2)
        self.assertTrue(any('28/10/2026' in d for d in nov_draft_dates))
        self.assertTrue(any('29/10/2026' in d for d in nov_draft_dates))

        oct_draft_dates = self._export_dates(start_date='2026-10-01', end_date='2026-10-31')
        self.assertEqual(len(oct_draft_dates), 1)
        self.assertIn('10/10/2026', oct_draft_dates[0])

    def test_processing_period_mode_start_only_and_end_only_filters(self):
        """Start-only and end-only date bounds filter processing_period exports cleanly."""
        start_only = self._export_dates(start_date='2026-06-01')
        self.assertEqual(len(start_only), 1)
        self.assertIn('30/05/2026', start_only[0])

        end_only = self._export_dates(end_date='2026-05-31')
        self.assertEqual(len(end_only), 1)
        self.assertIn('15/05/2026', end_only[0])


class PayrollSettlementColumnTests(TestCase):
    """The settlement lookup behind paid-block bundling stays one query."""

    def setUp(self):
        self.client = APIClient()
        self.staff = User.objects.create_user(
            username='settle-staff', password='testpass', is_staff=True,
        )
        self.employee = User.objects.create_user(
            username='settle-emp', password='testpass', first_name='Settle',
        )
        self.client_model = Client.objects.create(name='Settle Client', code='SET')

    def _ot(self, day, **kwargs):
        kwargs.setdefault('status', 'approved')
        return OvertimeLog.objects.create(
            user=self.employee, client=self.client_model,
            date=date(2026, 7, day), hours=2, **kwargs,
        )

    def _export(self, **params):
        self.client.force_authenticate(user=self.staff)
        query = {'start_date': '2026-07-01', 'end_date': '2026-07-31'}
        query.update(params)
        response = self.client.get('/api/reports/export-ot-standby/', query)
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        return openpyxl.load_workbook(io.BytesIO(response.content)).active

    def test_settlement_lookup_is_one_query_for_one_and_five_records(self):
        self._ot(1)

        def count_queries():
            self.client.force_authenticate(user=self.staff)
            with CaptureQueriesContext(connection) as ctx:
                response = self.client.get(
                    '/api/reports/export-ot-standby/',
                    {'start_date': '2026-07-01', 'end_date': '2026-07-31'},
                )
            self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
            return len(ctx.captured_queries)

        queries_for_one = count_queries()
        for day in range(2, 6):
            self._ot(day)
        self.assertEqual(count_queries(), queries_for_one)

    def test_tl_export_processing_period_mode_is_team_scoped(self):
        from apps.users.models import UserProfile
        tl = User.objects.create_user(
            username='settle-tl', password='testpass', first_name='Lead',
        )
        tl_profile = UserProfile.objects.get(user=tl)
        tl_profile.is_italian_tl_role = True
        member = User.objects.create_user(
            username='settle-member', password='testpass', first_name='Member',
        )
        member_profile = UserProfile.objects.get(user=member)
        member_profile.italian_tl = tl
        member_profile.save(update_fields=['italian_tl'])
        outsider = User.objects.create_user(
            username='settle-outsider', password='testpass', first_name='Outsider',
        )
        for user in (member, outsider):
            log = OvertimeLog.objects.create(
                user=user, client=self.client_model,
                date=date(2026, 7, 10), hours=2, status='approved',
            )
            OvertimeLog.objects.filter(pk=log.pk).update(
                requested_processing_period=date(2026, 7, 1),
            )
        self.client.force_authenticate(user=tl)
        response = self.client.get(
            '/api/reports/export-ot-standby/',
            {'start_date': '2026-07-01', 'end_date': '2026-07-31',
             'date_mode': 'processing_period'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        names = [
            ws.cell(row=r, column=1).value
            for ws in wb.worksheets
            for r in range(2, ws.max_row + 1)
        ]
        self.assertIn('Member', names)
        self.assertNotIn('Outsider', names)



class ExportExcelCombinedColumnsTests(TestCase):
    """The Reports page sends ``report_type=combined`` without ``group_by_tl``."""

    def test_the_ungrouped_combined_sheet_has_every_figure_column(self):
        admin = User.objects.create_superuser('combined_admin', 'c@example.com', 'pw')
        self.client.force_login(admin)
        response = self.client.get('/api/reports/export-excel/', {'report_type': 'combined'})
        self.assertEqual(response.status_code, 200)
        sheet = openpyxl.load_workbook(io.BytesIO(response.content))['Combined']
        headers = [cell.value for cell in sheet[1]]
        for expected in ('OT Total Hours', 'SB Total Hours', 'Leave Total Days'):
            self.assertIn(expected, headers)
        self.assertEqual(len(headers), len([cell.value for cell in sheet[2]]))


class ExportExcelFilterValidationTests(TestCase):
    """SEC-15: a malformed filter is a 400 for the client, not a 500."""

    def setUp(self):
        self.admin = User.objects.create_user(username='xl_admin', password='x', is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_bad_date_returns_400(self):
        response = self.client.get('/api/reports/export-excel/', {'start_date': 'not-a-date'})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('start_date', response.data)

    def test_valid_filter_still_exports(self):
        response = self.client.get('/api/reports/export-excel/', {'start_date': '2026-01-01'})
        self.assertEqual(response.status_code, status.HTTP_200_OK)


class ExportTeamFilterTests(TestCase):
    """The HR page offers a Team filter, so every export must honour it.

    Regression: ExportOTStandbyView and ExportLeaveView read italian/albanian TL and
    workspace ids but ignored team_ids, so an export for one team contained everyone.
    """

    def setUp(self):
        self.client = APIClient()
        self.staff = User.objects.create_user(
            username='team-filter-staff', password='testpass', is_staff=True,
        )
        self.in_team = User.objects.create_user(
            username='tf-in', password='testpass', first_name='Inside', last_name='Member',
        )
        self.out_team = User.objects.create_user(
            username='tf-out', password='testpass', first_name='Outside', last_name='Member',
        )
        self.team = Team.objects.create(name='Filter Team', code='FLT')
        self.other_team = Team.objects.create(name='Other Team', code='OTH')
        TeamMembership.objects.create(
            user_profile=self.in_team.profile, team=self.team, is_primary_team=True,
        )
        TeamMembership.objects.create(
            user_profile=self.out_team.profile, team=self.other_team, is_primary_team=True,
        )
        client_model = Client.objects.create(name='Filter Client', code='FLC')
        for user, day in ((self.in_team, 10), (self.out_team, 11)):
            OvertimeLog.objects.create(
                user=user, client=client_model, date=date(2026, 7, day), hours=4, status='approved',
            )
        for user, start in ((self.in_team, 1), (self.out_team, 5)):
            LeaveRequest.objects.create(
                user=user, request_type='vacation', start_date=date(2026, 7, start),
                end_date=date(2026, 7, start + 2), status='approved', reason='team filter',
            )
        self.client.force_authenticate(user=self.staff)

    def _text(self, url, **params):
        response = self.client.get(
            url, {'start_date': '2026-07-01', 'end_date': '2026-07-31', **params},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        return ' '.join(
            str(cell.value)
            for ws in wb.worksheets
            for row in ws.iter_rows()
            for cell in row
            if cell.value is not None
        )

    def test_ot_standby_export_is_limited_to_selected_team(self):
        text = self._text('/api/reports/export-ot-standby/', team_ids=str(self.team.id))
        self.assertIn('Inside Member', text)
        self.assertNotIn('Outside Member', text)

    def test_leave_export_is_limited_to_selected_team(self):
        text = self._text('/api/reports/export-leave/', team_ids=str(self.team.id))
        self.assertIn('Inside', text)
        self.assertNotIn('Outside', text)

    def test_export_without_team_ids_still_includes_everyone(self):
        text = self._text('/api/reports/export-ot-standby/')
        self.assertIn('Inside Member', text)
        self.assertIn('Outside Member', text)

    def test_export_accepts_several_team_ids(self):
        both = f'{self.team.id},{self.other_team.id}'
        text = self._text('/api/reports/export-ot-standby/', team_ids=both)
        self.assertIn('Inside Member', text)
        self.assertIn('Outside Member', text)

    def test_export_handles_non_integer_tokens_gracefully(self):
        # Should gracefully ignore invalid tokens and not crash with 500
        response_ot = self.client.get(
            '/api/reports/export-ot-standby/',
            {'italian_tl_ids': '1,invalid,', 'albanian_tl_ids': 'bad', 'workspace_ids': 'none'},
        )
        self.assertEqual(response_ot.status_code, status.HTTP_200_OK)
        response_leave = self.client.get(
            '/api/reports/export-leave/',
            {'italian_tl_ids': 'foo,bar', 'workspace_ids': '1:2'},
        )
        self.assertEqual(response_leave.status_code, status.HTTP_200_OK)


class ExportLinkRemovalAndConsistencyTests(TestCase):
    """Exports stay accurate when users have no Line Manager or are unlinked,
    and match UnifiedReportFilter on soft-deletes, inactive users, workspaces, and team_ids.
    """

    def setUp(self):
        from apps.dashboard.models.calendar import CalendarWorkspace
        from apps.users.models import UserProfile

        self.client = APIClient()
        self.staff = User.objects.create_user(
            username='cons-staff', password='testpass', is_staff=True,
        )
        self.lm = User.objects.create_user(
            username='cons-lm', password='testpass', first_name='Line', last_name='Manager',
        )
        lm_profile = UserProfile.objects.get(user=self.lm)
        lm_profile.is_albanian_tl_role = True

        self.emp = User.objects.create_user(
            username='cons-emp', password='testpass', first_name='Linked', last_name='Worker',
        )
        self.emp.profile.albanian_tl = self.lm
        self.emp.profile.save(update_fields=['albanian_tl'])

        self.inactive_emp = User.objects.create_user(
            username='cons-inactive', password='testpass',
            first_name='Inactive', last_name='Worker', is_active=False,
        )
        self.team = Team.objects.create(name='Consistency Team', code='CON', team_leader=self.lm)
        TeamMembership.objects.create(
            user_profile=self.emp.profile, team=self.team, is_primary_team=True,
        )
        self.workspace = CalendarWorkspace.objects.create(
            name='Cons WS', code='CWS', team=self.team, is_public=False,
        )

        self.client_model = Client.objects.create(name='Cons Client', code='CNS')
        OvertimeLog.objects.create(
            user=self.emp, client=self.client_model,
            date=date(2026, 7, 10), hours=4, status='approved',
        )
        self.deleted_ot = OvertimeLog.objects.create(
            user=self.emp, client=self.client_model,
            date=date(2026, 7, 11), hours=8, status='approved', is_deleted=True,
        )
        OvertimeLog.objects.create(
            user=self.inactive_emp, client=self.client_model,
            date=date(2026, 7, 12), hours=6, status='approved',
        )
        LeaveRequest.objects.create(
            user=self.emp, request_type='vacation',
            start_date=date(2026, 7, 20), end_date=date(2026, 7, 21),
            status='approved', reason='Valid leave',
        )
        LeaveRequest.objects.create(
            user=self.emp, request_type='vacation',
            start_date=date(2026, 7, 22), end_date=date(2026, 7, 23),
            status='approved', reason='Deleted leave', is_deleted=True,
        )

    def _workbook_text(self, response):
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        wb = openpyxl.load_workbook(io.BytesIO(response.content))
        return wb, ' '.join(
            str(cell.value)
            for ws in wb.worksheets
            for row in ws.iter_rows()
            for cell in row
            if cell.value is not None
        )

    def test_removing_line_manager_link_excludes_user_from_lm_exports_while_hr_keeps_them(self):
        # Before unlinking, LM sees emp even across export endpoints.
        self.client.force_authenticate(user=self.lm)
        _, text_before = self._workbook_text(
            self.client.get('/api/reports/export-ot-standby/', {'start_date': '2026-07-01', 'end_date': '2026-07-31'})
        )
        self.assertIn('Linked Worker', text_before)

        # Remove Line Manager link (emp stays in the calendar Team led by LM).
        self.emp.profile.albanian_tl = None
        self.emp.profile.save(update_fields=['albanian_tl'])

        # LM exports now exclude emp (returns valid 200 workbook without them).
        for url in ('/api/reports/export-ot-standby/', '/api/reports/export-leave/', '/api/reports/export-excel/'):
            _, lm_text = self._workbook_text(
                self.client.get(url, {'start_date': '2026-07-01', 'end_date': '2026-07-31'})
            )
            self.assertNotIn('Linked Worker', lm_text, url)

        # Staff/HR exports still include the unlinked user cleanly under No Team Leader / No Manager.
        self.client.force_authenticate(user=self.staff)
        wb_ot, staff_ot_text = self._workbook_text(
            self.client.get('/api/reports/export-ot-standby/', {'start_date': '2026-07-01', 'end_date': '2026-07-31'})
        )
        self.assertIn('Linked Worker', staff_ot_text)
        self.assertIn('No Team Leader', wb_ot.sheetnames)

        wb_xl, staff_xl_text = self._workbook_text(
            self.client.get(
                '/api/reports/export-excel/',
                {'start_date': '2026-07-01', 'end_date': '2026-07-31', 'group_by_tl': 'true'},
            )
        )
        self.assertIn('Linked Worker', staff_xl_text)
        self.assertEqual(wb_xl.sheetnames[0], 'No Manager')

    def test_standalone_exports_exclude_soft_deleted_and_inactive_and_honor_team_workspace(self):
        self.client.force_authenticate(user=self.staff)
        _, ot_text = self._workbook_text(
            self.client.get(
                '/api/reports/export-ot-standby/',
                {'start_date': '2026-07-01', 'end_date': '2026-07-31', 'workspace_ids': str(self.workspace.id)},
            )
        )
        self.assertIn('Linked Worker', ot_text)
        self.assertNotIn('Inactive Worker', ot_text)
        self.assertNotIn('11/07/2026', ot_text)

        _, leave_text = self._workbook_text(
            self.client.get(
                '/api/reports/export-leave/',
                {'start_date': '2026-07-01', 'end_date': '2026-07-31', 'workspace_ids': str(self.workspace.id)},
            )
        )
        self.assertIn('Valid leave', leave_text)
        self.assertNotIn('Deleted leave', leave_text)

    def test_detailed_report_honors_team_ids_filter(self):
        other_emp = User.objects.create_user(
            username='cons-other', password='testpass', first_name='Other', last_name='Worker',
        )
        other_team = Team.objects.create(name='Other Cons Team', code='OCT')
        TeamMembership.objects.create(
            user_profile=other_emp.profile, team=other_team, is_primary_team=True,
        )
        OvertimeLog.objects.create(
            user=other_emp, client=self.client_model,
            date=date(2026, 7, 15), hours=3, status='approved',
        )

        self.client.force_authenticate(user=self.staff)
        resp = self.client.get(
            '/api/reports/detailed/',
            {'start_date': '2026-07-01', 'end_date': '2026-07-31', 'team_ids': str(self.team.id)},
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK, resp.data)
        usernames = [row['username'] for row in resp.data['users']]
        self.assertEqual(usernames, ['cons-emp'])
