"""Tests for automatic Standby turn classification on imported KPI tickets."""
import io
from datetime import date, datetime, time

import openpyxl
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.overtime.models.core import Client
from apps.standby.models.core import StandbyLog
from plugins.ticket_kpi.models import ExportProfile, NormalizedTicket
from plugins.ticket_kpi.viewsets import TicketKPIDashboardViewSet, TicketUploadViewSet

User = get_user_model()
factory = APIRequestFactory()

HEADERS = ['Numero', 'Stato', 'Breve descrizione', 'Creato']


def servicenow_xlsx(rows):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(HEADERS)
    for r in rows:
        ws.append(list(r))
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


class StandbyMatchingTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user(username='sb_user', password='x')
        cls.other_user = User.objects.create_user(username='sb_other', password='x')
        cls.client_a = Client.objects.create(name='Client A', code='CA')
        cls.client_b = Client.objects.create(name='Client B', code='CB')
        cls.user.profile.clients.add(cls.client_a, cls.client_b)
        cls.sn_profile = ExportProfile.objects.get(name='ServiceNow Default')

    def _import(self, rows, client_ids=None, month='2026-11-01'):
        cids = client_ids if client_ids is not None else [self.client_a.id]
        req = factory.post(
            '/x/',
            {
                'file': SimpleUploadedFile('sb.xlsx', servicenow_xlsx(rows)),
                'profile_id': self.sn_profile.id,
                'month': month,
                'client_ids': ','.join(str(c) for c in cids),
            },
            format='multipart',
        )
        force_authenticate(req, self.user)
        return TicketUploadViewSet.as_view({'post': 'import_batch'})(req)

    def test_approved_same_day_and_overnight_standby_boundaries(self):
        # Overnight shift: 2026-11-15 22:00 -> 2026-11-16 06:00 (exclusive at 06:00)
        overnight = StandbyLog.objects.create(
            user=self.user, date=date(2026, 11, 15),
            start_time=time(22, 0), end_time=time(6, 0),
            hours=8, status='approved',
        )
        overnight.clients.add(self.client_a)

        # Pending shift must NOT match
        pending = StandbyLog.objects.create(
            user=self.user, date=date(2026, 11, 17),
            start_time=time(18, 0), end_time=time(23, 0),
            hours=5, status='pending',
        )
        pending.clients.add(self.client_a)

        # Shift for a different client must NOT match when batch selects client_a
        other_client_log = StandbyLog.objects.create(
            user=self.user, date=date(2026, 11, 18),
            start_time=time(18, 0), end_time=time(23, 0),
            hours=5, status='approved',
        )
        other_client_log.clients.add(self.client_b)

        res = self._import([
            ('T_START', 'Chiuso', 'Inclusive start', datetime(2026, 11, 15, 22, 0, 0)),
            ('T_NIGHT', 'Chiuso', 'Overnight 03:39', datetime(2026, 11, 16, 3, 39, 48)),
            ('T_MIDNIGHT_TXT', 'Chiuso', 'Explicit midnight', '2026-11-16 00:00:00'),
            ('T_END', 'Chiuso', 'Exclusive end', datetime(2026, 11, 16, 6, 0, 0)),
            ('T_PEND', 'Chiuso', 'Pending shift', datetime(2026, 11, 17, 20, 0, 0)),
            ('T_OTHER_CL', 'Chiuso', 'Client B shift', datetime(2026, 11, 18, 20, 0, 0)),
            ('T_DATE_ONLY', 'Chiuso', 'Date only', '2026-11-16'),
            ('T_DATE_TXT', 'Chiuso', 'Text date no time', '16 Nov 2026'),
            ('T_EXCEL_DATE', 'Chiuso', 'Excel date cell', date(2026, 11, 16)),
        ])
        self.assertEqual(res.status_code, 201, res.data)

        by_id = {
            t.ticket_id: t.is_standby
            for t in NormalizedTicket.objects.filter(batch_id=res.data['batch_id'])
        }
        self.assertTrue(by_id['T_START'])
        self.assertTrue(by_id['T_NIGHT'])
        self.assertTrue(by_id['T_MIDNIGHT_TXT'])
        self.assertFalse(by_id['T_END'])
        self.assertFalse(by_id['T_PEND'])
        self.assertFalse(by_id['T_OTHER_CL'])
        self.assertIsNone(by_id['T_DATE_ONLY'])
        self.assertIsNone(by_id['T_DATE_TXT'])
        self.assertIsNone(by_id['T_EXCEL_DATE'])

        # Filter endpoint: is_standby=true / is_standby=false
        req_true = factory.get('/x/', {'month': '2026-11-01', 'is_standby': 'true'})
        force_authenticate(req_true, self.user)
        res_true = TicketKPIDashboardViewSet.as_view({'get': 'tickets'})(req_true)
        self.assertEqual(
            {r['ticket_id'] for r in res_true.data['results']},
            {'T_START', 'T_NIGHT', 'T_MIDNIGHT_TXT'},
        )

        req_false = factory.get('/x/', {'month': '2026-11-01', 'is_standby': 'false'})
        force_authenticate(req_false, self.user)
        res_false = TicketKPIDashboardViewSet.as_view({'get': 'tickets'})(req_false)
        self.assertEqual(
            {r['ticket_id'] for r in res_false.data['results']},
            {'T_END', 'T_PEND', 'T_OTHER_CL'},
        )
