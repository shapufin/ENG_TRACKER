"""Tests for multi-month / full-year ticket export splitting and skipping."""
import io
from datetime import date, datetime
from unittest.mock import patch

import openpyxl
from django.contrib.auth import get_user_model
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.overtime.models.core import Client
from plugins.ticket_kpi.models import ExportProfile, MonthlyKPI, TicketImportBatch
from plugins.ticket_kpi.viewsets import TicketUploadViewSet

User = get_user_model()
factory = APIRequestFactory()

HEADERS = [
    'Numero', 'Priorità', 'Stato', 'Breve descrizione',
    'Operatore', 'Tipo di compito', 'Creato', 'Durata del business',
]


def multi_month_xlsx(rows):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Page 1'
    ws.append(HEADERS)
    for r in rows:
        ws.append(list(r))
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


class MultiMonthImportTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user(username='mm_user', password='x')
        cls.admin = User.objects.create_user(username='mm_admin', password='x', is_staff=True)
        cls.client_obj = Client.objects.create(name='MM', code='MM')
        cls.user.profile.clients.add(cls.client_obj)
        cls.sn_profile = ExportProfile.objects.get(name='ServiceNow Default')

    def _post(self, action, data, user=None):
        req = factory.post('/x/', data, format='multipart')
        force_authenticate(req, user or self.user)
        return TicketUploadViewSet.as_view({'post': action})(req)

    def _sample_bytes(self):
        return multi_month_xlsx([
            ('INC1', 'Media', 'Chiuso', 'Oct ticket', 'Test Op', 'Incidente',
             datetime(2026, 10, 15, 10, 0, 0), 300),
            ('INC2', 'Alta', 'Chiuso', 'Nov ticket 1', 'Test Op', 'Incidente',
             datetime(2026, 11, 1, 9, 0, 0), 600),
            ('INC3', 'Bassa', 'Annullato', 'Nov ticket 2', 'Test Op', 'Incidente',
             datetime(2026, 11, 20, 14, 0, 0), 0),
            ('INC4', 'Media', 'Chiuso', 'Missing date ticket', 'Test Op', 'Incidente',
             '', 120),
        ])

    def test_analyze_returns_detected_months_and_unassigned_count(self):
        res = self._post('analyze', {'file': SimpleUploadedFile('year.xlsx', self._sample_bytes())})
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['suggested_month'], '2026-11-01')
        self.assertEqual(res.data['detected_months'], [
            {'month': '2026-10-01', 'row_count': 1},
            {'month': '2026-11-01', 'row_count': 2},
        ])
        self.assertEqual(res.data['unassigned_row_count'], 1)

    def test_preview_and_import_splits_months_and_skips_existing_and_reviewed(self):
        # Pre-seed an existing (unreviewed) batch for 2026-10-01
        TicketImportBatch.objects.create(
            user=self.user, month=date(2026, 10, 1), record_count=5,
        )

        prev = self._post('preview', {
            'file': SimpleUploadedFile('year.xlsx', self._sample_bytes()),
            'profile_id': self.sn_profile.id,
        })
        self.assertEqual(prev.status_code, 200, prev.data)
        self.assertEqual(prev.data['import_mode'], 'multi')
        self.assertEqual(prev.data['unassigned_row_count'], 1)
        self.assertEqual(prev.data['months'], [
            {'month': '2026-10-01', 'row_count': 1, 'status': 'existing'},
            {'month': '2026-11-01', 'row_count': 2, 'status': 'ready'},
        ])

        # Multi-month rejects override=true
        bad = self._post('import_batch', {
            'file': SimpleUploadedFile('year.xlsx', self._sample_bytes()),
            'profile_id': self.sn_profile.id,
            'override': 'true',
            'client_ids': str(self.client_obj.id),
        })
        self.assertEqual(bad.status_code, 400)

        imp = self._post('import_batch', {
            'file': SimpleUploadedFile('year.xlsx', self._sample_bytes()),
            'profile_id': self.sn_profile.id,
            'client_ids': str(self.client_obj.id),
        })
        self.assertEqual(imp.status_code, 201, imp.data)
        self.assertEqual(imp.data['import_mode'], 'multi')
        self.assertEqual(len(imp.data['imported_months']), 1)
        self.assertEqual(imp.data['imported_months'][0]['month'], '2026-11-01')
        self.assertEqual(imp.data['imported_months'][0]['record_count'], 2)
        self.assertEqual(imp.data['skipped_months'], [
            {'month': '2026-10-01', 'row_count': 1, 'reason': 'existing'},
        ])

        nov_batch = TicketImportBatch.objects.get(user=self.user, month=date(2026, 11, 1))
        self.assertEqual(
            list(nov_batch.tickets.order_by('row_index').values_list('ticket_id', 'row_index')),
            [('INC2', 2), ('INC3', 3)],
        )
        nov_kpi = MonthlyKPI.objects.get(user=self.user, month=date(2026, 11, 1))
        self.assertEqual((nov_kpi.total_tickets, nov_kpi.closed_tickets), (2, 1))

        # Re-importing same file skips all months and returns HTTP 200
        imp2 = self._post('import_batch', {
            'file': SimpleUploadedFile('year.xlsx', self._sample_bytes()),
            'profile_id': self.sn_profile.id,
            'client_ids': str(self.client_obj.id),
        })
        self.assertEqual(imp2.status_code, 200, imp2.data)
        self.assertEqual(imp2.data['imported_months'], [])
        self.assertEqual(len(imp2.data['skipped_months']), 2)

    def test_offset_aware_timestamp_groups_in_business_timezone(self):
        # 2026-10-31T23:30:00Z is 2026-11-01 00:30 CET (Europe/Tirane)
        raw = multi_month_xlsx([
            ('INC_OCT', 'Media', 'Chiuso', 'Oct', 'Test Op', 'Incidente', '2026-10-15T10:00:00Z', 60),
            ('INC_NOV', 'Media', 'Chiuso', 'Midnight UTC', 'Test Op', 'Incidente', '2026-10-31T23:30:00Z', 60),
        ])
        imp = self._post('import_batch', {
            'file': SimpleUploadedFile('tz.xlsx', raw),
            'profile_id': self.sn_profile.id,
            'client_ids': str(self.client_obj.id),
        })
        self.assertEqual(imp.status_code, 201, imp.data)
        self.assertEqual([m['month'] for m in imp.data['imported_months']], ['2026-10-01', '2026-11-01'])

        oct_batch = TicketImportBatch.objects.get(user=self.user, month=date(2026, 10, 1))
        nov_batch = TicketImportBatch.objects.get(user=self.user, month=date(2026, 11, 1))
        # Both batches share one stored file
        self.assertEqual(oct_batch.raw_file.name, nov_batch.raw_file.name)
        self.addCleanup(lambda: default_storage.delete(oct_batch.raw_file.name))

    def test_multi_month_rollback_cleans_up_saved_file(self):
        raw = multi_month_xlsx([
            ('INC1', 'Media', 'Chiuso', 'Oct', 'Test Op', 'Incidente', datetime(2026, 10, 10, 9, 0), 60),
            ('INC2', 'Media', 'Chiuso', 'Nov', 'Test Op', 'Incidente', datetime(2026, 11, 10, 9, 0), 60),
        ])
        with patch('plugins.ticket_kpi.viewsets.compute_monthly_kpi', side_effect=[None, RuntimeError('boom')]):
            with self.assertRaises(RuntimeError):
                self._post('import_batch', {
                    'file': SimpleUploadedFile('rollback_test.xlsx', raw),
                    'profile_id': self.sn_profile.id,
                    'client_ids': str(self.client_obj.id),
                })
        self.assertFalse(TicketImportBatch.objects.filter(user=self.user).exists())
