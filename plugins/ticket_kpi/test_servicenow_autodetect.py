"""Tests for dynamic ServiceNow column auto-detection, Italian exports, and business duration."""
import io
from datetime import date, datetime

import openpyxl
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.overtime.models.core import Client
from plugins.ticket_kpi.mapping_engine import ColumnMapper
from plugins.ticket_kpi.models import ExportProfile, MonthlyKPI, TicketImportBatch
from plugins.ticket_kpi.status_groups import status_group
from plugins.ticket_kpi.viewsets import ExportProfileViewSet, TicketKPIDashboardViewSet, TicketUploadViewSet

User = get_user_model()
factory = APIRequestFactory()

ITALIAN_HEADERS = [
    'Numero', 'Priorità', 'CI interessato', 'Stato', 'Breve descrizione',
    'Assegnato a', 'Operatore', 'Tipo di compito', 'Creato', 'Aggiornato',
    'Durata del business',
]


def italian_servicenow_bytes(rows=None, headers=None):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Page 1'
    ws.append(headers or ITALIAN_HEADERS)
    sample_rows = rows or [
        ('INC0111510', 'Media', 'Sistemi Linux Produzione', 'Chiuso', 'JVM heap > 90%',
         'Utenza1 Engineering Infra', 'Test Operator', 'Incidente',
         datetime(2026, 11, 16, 3, 39, 48), datetime(2026, 11, 22, 3, 17, 51), 557),
        ('CHG0067531', 'Moderate', 'Sistemi Linux Produzione', 'Chiusa', 'Configurazione rete',
         'Utenza1 Engineering Infra', 'Test Operator', 'Richiesta di cambiamento',
         datetime(2026, 11, 10, 10, 0, 0), datetime(2026, 11, 10, 12, 0, 0), ''),
        ('CTASK0117661', 'Alta', 'Sistemi Linux Produzione', 'Annullato', 'Cambio nginx',
         'Utenza1 Engineering CR', 'Mario Rossi', 'Compito di cambiamento',
         datetime(2026, 11, 5, 9, 0, 0), datetime(2026, 11, 6, 9, 0, 0), 3755),
        ('INC0103027', 'Bassa', 'Sistemi Linux Produzione', 'Rigettato', 'Verifica accesso',
         'Utenza1 Engineering Infra', 'Test Operator', 'Incidente',
         datetime(2026, 11, 2, 8, 0, 0), datetime(2026, 11, 3, 8, 0, 0), 28800),
    ]
    for r in sample_rows:
        ws.append(list(r))
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


class ItalianServiceNowMapperTests(TestCase):
    def test_auto_detect_italian_headers_and_accent_folding(self):
        mapper = ColumnMapper()
        detected = mapper.auto_detect_columns(ITALIAN_HEADERS)
        self.assertEqual(detected['ticket_id'], 'Numero')
        self.assertEqual(detected['priority'], 'Priorità')
        self.assertEqual(detected['status'], 'Stato')
        self.assertEqual(detected['title'], 'Breve descrizione')
        self.assertEqual(detected['assignee'], 'Operatore')
        # 'Tipo di compito' is the ticket type; 'CI interessato' is the affected item (category).
        self.assertEqual(detected['ticket_type'], 'Tipo di compito')
        self.assertEqual(detected['category'], 'CI interessato')
        self.assertEqual(detected['created_at'], 'Creato')
        self.assertEqual(detected['business_duration'], 'Durata del business')
        self.assertNotIn('resolved_at', detected)

    def test_assegnato_a_used_when_operatore_absent(self):
        mapper = ColumnMapper()
        cols = [c for c in ITALIAN_HEADERS if c != 'Operatore']
        detected = mapper.auto_detect_columns(cols)
        self.assertEqual(detected['assignee'], 'Assegnato a')

    def test_true_closure_header_detected_alongside_aggiornato(self):
        mapper = ColumnMapper()
        detected = mapper.auto_detect_columns(ITALIAN_HEADERS + ['Risolto'])
        self.assertEqual(detected['resolved_at'], 'Risolto')

    def test_priorita_wins_over_impatto_and_urgenza(self):
        mapper = ColumnMapper()
        cols = ['Numero', 'Priorità', 'Impatto', 'Urgenza', 'Stato', 'Breve descrizione', 'Creato']
        detected = mapper.auto_detect_columns(cols)
        self.assertEqual(detected['priority'], 'Priorità')

    def test_italian_status_groups_and_priority_transforms(self):
        self.assertEqual(status_group('Chiuso'), 'closed')
        self.assertEqual(status_group('Chiusa'), 'closed')
        self.assertEqual(status_group('Annullato'), 'cancelled')
        self.assertEqual(status_group('Rigettato'), 'cancelled')
        self.assertEqual(status_group('In corso'), 'open')

        mapper = ColumnMapper()
        self.assertEqual(mapper._transform_value('priority', 'Alta', {}), 'high')
        self.assertEqual(mapper._transform_value('priority', 'Media', {}), 'medium')
        self.assertEqual(mapper._transform_value('priority', 'Bassa', {}), 'low')
        self.assertEqual(mapper._transform_value('status', 'Chiusa', {}), 'closed')
        self.assertEqual(mapper._transform_value('status', 'Rigettato', {}), 'cancelled')


class ItalianServiceNowUploadFlowTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user(username='sn_user', password='x')
        cls.client_obj = Client.objects.create(name='SIAE', code='SIAE')
        cls.user.profile.clients.add(cls.client_obj)
        cls.sn_profile = ExportProfile.objects.get(name='ServiceNow Default')

    def _post(self, view_cls, action, data, pk=None):
        req = factory.post('/x/', data, format='multipart')
        force_authenticate(req, self.user)
        view = view_cls.as_view({'post': action})
        return view(req, pk=pk) if pk is not None else view(req)

    def test_analyze_suggests_servicenow_default_and_month_for_italian_export(self):
        res = self._post(
            TicketUploadViewSet,
            'analyze',
            {'file': SimpleUploadedFile('SIAE.xlsx', italian_servicenow_bytes())},
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['suggested_profile']['id'], self.sn_profile.id)
        self.assertEqual(res.data['suggested_month'], '2026-11-01')
        self.assertEqual(res.data['suggested_mapping']['assignee'], 'Operatore')
        self.assertEqual(res.data['suggested_mapping']['business_duration'], 'Durata del business')
        self.assertNotIn('profile_hints', res.data)

    def test_analyze_unrelated_file_has_no_suggested_profile(self):
        wb = openpyxl.Workbook()
        wb.active.append(['Foo', 'Bar', 'Baz'])
        wb.active.append(['1', '2', '3'])
        buf = io.BytesIO()
        wb.save(buf)
        res = self._post(
            TicketUploadViewSet,
            'analyze',
            {'file': SimpleUploadedFile('random.xlsx', buf.getvalue())},
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertNotIn('suggested_profile', res.data)

    def test_preview_and_import_italian_export_with_servicenow_default(self):
        payload = {
            'file': SimpleUploadedFile('SIAE.xlsx', italian_servicenow_bytes()),
            'profile_id': self.sn_profile.id,
            'month': '2026-11-01',
            'client_ids': str(self.client_obj.id),
        }
        prev = self._post(TicketUploadViewSet, 'preview', payload)
        self.assertEqual(prev.status_code, 200, prev.data)
        self.assertEqual(prev.data['unmapped_statuses'], [])
        self.assertEqual(prev.data['effective_field_mapping']['ticket_id'], 'Numero')
        self.assertEqual(prev.data['preview_rows'][0]['business_duration'], '557.0')

        payload['file'] = SimpleUploadedFile('SIAE.xlsx', italian_servicenow_bytes())
        imp = self._post(TicketUploadViewSet, 'import_batch', payload)
        self.assertEqual(imp.status_code, 201, imp.data)

        batch = TicketImportBatch.objects.get(user=self.user, month=date(2026, 11, 1))
        self.assertEqual(batch.detected_field_map['business_duration'], 'Durata del business')
        self.assertEqual(batch.detected_columns, ITALIAN_HEADERS)

        kpi = MonthlyKPI.objects.get(user=self.user, month=date(2026, 11, 1))
        self.assertEqual((kpi.total_tickets, kpi.closed_tickets, kpi.open_tickets), (4, 2, 0))

        # ServiceNow Default's English saved mapping must remain untouched
        self.sn_profile.refresh_from_db()
        self.assertEqual(self.sn_profile.field_mapping['ticket_id'], 'Number')

        # Tickets list exposes business_duration_column and keeps header in available_fields
        req = factory.get('/x/', {'month': '2026-11-01'})
        force_authenticate(req, self.user)
        tickets_res = TicketKPIDashboardViewSet.as_view({'get': 'tickets'})(req)
        self.assertEqual(tickets_res.status_code, 200, tickets_res.data)
        self.assertIn('Durata del business', tickets_res.data['available_fields'])
        self.assertEqual(
            tickets_res.data['results'][0]['business_duration_column'],
            'Durata del business',
        )

    def test_test_mapping_uses_effective_autodetect(self):
        admin = User.objects.create_user(username='sn_admin', password='x', is_staff=True)
        req = factory.post(
            '/x/',
            {'file': SimpleUploadedFile('SIAE.xlsx', italian_servicenow_bytes())},
            format='multipart',
        )
        force_authenticate(req, admin)
        res = ExportProfileViewSet.as_view({'post': 'test_mapping'})(req, pk=self.sn_profile.id)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['effective_field_mapping']['ticket_id'], 'Numero')
        self.assertEqual(res.data['preview_rows'][0]['business_duration'], '557.0')
