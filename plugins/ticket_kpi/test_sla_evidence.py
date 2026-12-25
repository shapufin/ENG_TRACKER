"""SLA breach is recorded only from evidence in the file, never guessed.

True/False only when a mapped (or unmistakably named) column says so; otherwise None.
Synthetic data only.
"""
import pandas as pd
from datetime import date
from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase

from plugins.ticket_kpi.mapping_engine import ColumnMapper
from plugins.ticket_kpi.models import MonthlyKPI, NormalizedTicket, TicketImportBatch

BASE_MAPPING = {
    'ticket_id': 'Number', 'title': 'Short description', 'status': 'State',
    'created_at': 'Opened', 'resolved_at': 'Resolved',
}


def run(extra, mapping=None, transforms=None, opened='2026-03-06 17:00', resolved='2026-03-09 09:00', compute_sla=True):
    """One ticket through the engine; ``extra`` is an ordered {header: value} of SLA-ish columns."""
    row = {'Number': 'INC1', 'Short description': 't', 'State': 'Resolved', 'Opened': opened, 'Resolved': resolved}
    row.update(extra)
    df = pd.DataFrame([row])
    records, errors, _ = ColumnMapper().process_file(
        df, {**BASE_MAPPING, **(mapping or {})}, transforms or {}, compute_sla=compute_sla)
    assert not errors, errors
    return records[0].get('sla_breached')


class NoEvidenceNoVerdictTests(SimpleTestCase):
    databases = {'default'}
    def test_informational_sla_column_is_not_a_breach(self):
        for header, value in (('SLA Tier', 'Standard'), ('SLA Plan', 'Gold'), ('SLA Target', '4h'),
                              ('SLA Category', 'Tier 1'), ('SLA Priority', 'P1')):
            self.assertIsNone(run({header: value}), header)

    def test_friday_to_monday_without_a_column_stays_unknown(self):
        self.assertIsNone(run({}))  # 64 calendar hours, 2 working hours

    def test_a_slow_low_priority_ticket_without_a_column_stays_unknown(self):
        self.assertIsNone(run({'Priority': 'P4'}, opened='2026-03-02 09:00', resolved='2026-03-05 09:00'))

    def test_compute_sla_off_records_nothing(self):
        self.assertIsNone(run({'SLA Breached': 'Yes'}, compute_sla=False))


class ImplicitColumnTests(SimpleTestCase):
    databases = {'default'}
    def test_order_does_not_matter(self):
        self.assertIs(run({'SLA Priority': 'P1', 'SLA Breached': 'No'}), False)
        self.assertIs(run({'SLA Breached': 'No', 'SLA Priority': 'P1'}), False)

    def test_sla_breached_yes_is_a_breach(self):
        self.assertIs(run({'SLA Breached': 'Yes'}), True)

    def test_positive_headers_invert(self):
        self.assertIs(run({'Made SLA': 'Yes'}), False)
        self.assertIs(run({'Made SLA': 'No'}), True)
        self.assertIs(run({'SLA Met': 'true'}), False)


class ExplicitColumnTests(SimpleTestCase):
    databases = {'default'}
    def mapped(self, header, value, **kw):
        return run({header: value}, mapping={'sla_breached': header}, **kw)

    def test_the_mapped_column_is_read(self):
        self.assertIs(self.mapped('Breached', 'Yes'), True)
        self.assertIs(self.mapped('Breached', 'No'), False)
        self.assertIs(self.mapped('Overdue', 'True'), True)
        self.assertIs(self.mapped('Within Target', 'Yes'), False)
        self.assertIs(self.mapped('Within Target', 'No'), True)

    def test_the_mapped_column_beats_an_earlier_sla_column(self):
        self.assertIs(run({'SLA Breached': 'Yes', 'Overdue': 'No'}, mapping={'sla_breached': 'Overdue'}), False)

    def test_not_met_means_breached(self):
        self.assertIs(self.mapped('SLA Not Met', 'Yes'), True)
        self.assertIs(self.mapped('SLA Not Met', 'No'), False)

    def test_unambiguous_words_need_no_polarity(self):
        self.assertIs(self.mapped('SLA Status', 'Breached'), True)
        self.assertIs(self.mapped('SLA Status', 'Met'), False)
        self.assertIs(self.mapped('SLA Status', 'Within SLA'), False)

    def test_an_unknown_value_is_unknown_never_breached(self):
        self.assertIsNone(self.mapped('SLA Status', 'Standard'))
        self.assertIsNone(self.mapped('SLA Status', ''))

    def test_a_yes_no_in_a_header_without_polarity_is_unknown(self):
        self.assertIsNone(self.mapped('SLA Flag', 'Yes'))

    def test_a_value_transform_decides_the_polarity(self):
        t = {'sla_breached': {'yes': 'met', 'no': 'breached'}}
        self.assertIs(self.mapped('SLA Flag', 'Yes', transforms=t), False)
        self.assertIs(self.mapped('SLA Flag', 'No', transforms=t), True)

    def test_a_header_with_other_words_is_not_polarity(self):
        # "Token" contains "ok", "Metric" contains "met": whole words only.
        self.assertIsNone(self.mapped('SLA Metric', 'Yes'))
        self.assertIsNone(self.mapped('SLA Token', 'Yes'))


class ItalianServiceNowExportTests(SimpleTestCase):
    databases = {'default'}
    def test_italian_columns_compute_resolution_from_business_duration_and_sla(self):
        df = pd.DataFrame([
            {
                'Numero': 'INC0111510',
                'Priorità': 'Media',
                'CI interessato': 'Sistemi Linux Produzione',
                'Stato': 'Chiuso',
                'Breve descrizione': 'CR_ALARM',
                'Assegnato a': 'Utenza1 Engineering Infra',
                'Operatore': 'Enri Demnushi',
                'Tipo di compito': 'Incidente',
                'Creato': '2026-11-16 03:39:48',
                'Aggiornato': '2026-11-22 03:17:51',
                'Durata del business': 0,
            },
            {
                'Numero': 'INC0111511',
                'Priorità': 'Alta',
                'CI interessato': 'Sistemi Linux Produzione',
                'Stato': 'Chiuso',
                'Breve descrizione': 'Slow incident',
                'Assegnato a': 'Utenza1 Engineering Infra',
                'Operatore': 'Enri Demnushi',
                'Tipo di compito': 'Incidente',
                'Creato': '2026-11-16 04:00:00',
                'Aggiornato': '2026-11-16 14:00:00',
                'Durata del business': 36000,  # 10 hours (> 8h SLA)
            },
        ])
        records, errors, resolved = ColumnMapper().process_file(
            df, field_mapping=None, value_transforms=None, compute_sla=True,
        )
        self.assertEqual(errors, [])
        self.assertEqual(resolved['ticket_id'], 'Numero')
        self.assertEqual(resolved['business_duration'], 'Durata del business')
        self.assertEqual(resolved['ticket_type'], 'Tipo di compito')

        self.assertEqual(records[0]['status'], 'closed')
        self.assertEqual(records[0]['priority'], 'medium')
        self.assertEqual(records[0]['time_to_resolution_hours'], 0.0)
        self.assertIs(records[0]['sla_breached'], False)

        self.assertEqual(records[1]['priority'], 'high')
        self.assertEqual(records[1]['time_to_resolution_hours'], 10.0)
        self.assertIs(records[1]['sla_breached'], True)


class BackfillFromRawCommandTests(TestCase):
    def test_recompute_kpis_backfill_from_raw_updates_tickets_and_monthly_kpi(self):
        user = User.objects.create_user(username='it_user', password='pw')
        batch = TicketImportBatch.objects.create(
            user=user,
            month=date(2026, 11, 1),
            record_count=1,
            uploaded_by=user,
        )
        ticket = NormalizedTicket.objects.create(
            batch=batch,
            ticket_id='INC0111510',
            title='CR_ALARM',
            status='Chiuso',
            raw_data={
                'Numero': 'INC0111510',
                'Stato': 'Chiuso',
                'Tipo di compito': 'Incidente',
                'Durata del business': '3600',
            },
        )
        call_command('recompute_kpis', '--user-id', str(user.id), '--backfill-from-raw', '--compute-sla')
        ticket.refresh_from_db()
        self.assertEqual(ticket.status, 'closed')
        self.assertEqual(ticket.business_duration_seconds, 3600)
        self.assertEqual(ticket.time_to_resolution_hours, 1.0)
        self.assertIs(ticket.sla_breached, False)

        kpi = MonthlyKPI.objects.get(user=user, month=date(2026, 11, 1))
        self.assertEqual(kpi.total_tickets, 1)
        self.assertEqual(kpi.closed_tickets, 1)
        self.assertEqual(kpi.avg_resolution_hours, 1.0)
        self.assertEqual(kpi.sla_compliance_pct, 100.0)
