from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core import signing
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.reports.models import ExportRenderTicket
from apps.users.services.user_deletion import user_delete_blockers
from core.plugins.housekeeping import prune_export_tickets
from core.plugins.scheduler import ScheduledJob, collect_all_jobs
from core.utils.export_token import (
    ExportTokenError,
    consume_export_ticket,
    delete_ticket_safe,
    mint_user_ticket,
)


class ExportTokenTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = get_user_model().objects.create(username='exporter')

    @override_settings(EXPORT_TICKET_MAX_AGE=12)
    def test_ticket_encodes_only_id_and_nonce_and_consumes_once(self):
        ticket, token = mint_user_ticket(self.user, 'report', {'object': 3})
        self.assertEqual(signing.loads(token, salt='core.export-render'), {
            'ticket_id': str(ticket.pk), 'nonce': ticket.nonce,
        })
        self.assertFalse(ticket.system)
        self.assertEqual(ticket.user, self.user)
        self.assertAlmostEqual((ticket.expires_at - ticket.created_at).total_seconds(), 12, delta=1)
        consumed = consume_export_ticket(token)
        self.assertEqual(consumed.params, {'object': 3})
        self.assertIsNotNone(consumed.consumed_at)
        with self.assertRaises(ExportTokenError):
            consume_export_ticket(token)

    def test_bad_signatures_and_payloads_leave_valid_ticket_unspent(self):
        ticket, token = mint_user_ticket(self.user, 'report', {})
        payload = {'ticket_id': str(ticket.pk), 'nonce': ticket.nonce}
        rejected = {
            'forged': ('A' if token[0] != 'A' else 'B') + token[1:],
            'wrong salt': signing.dumps(payload, salt='core.protected-download'),
            'extra keys': signing.dumps(dict(payload, system=True), salt='core.export-render'),
            'bad UUID': signing.dumps(dict(payload, ticket_id='invalid'), salt='core.export-render'),
            'wrong nonce': signing.dumps(dict(payload, nonce='wrong'), salt='core.export-render'),
            'payload type': signing.dumps([], salt='core.export-render'),
        }
        for reason, bad_token in rejected.items():
            with self.subTest(reason=reason), self.assertRaises(ExportTokenError):
                consume_export_ticket(bad_token)
        self.assertEqual(consume_export_ticket(token).pk, ticket.pk)

    def test_database_expiry_and_idempotent_cleanup(self):
        ticket, token = mint_user_ticket(self.user, 'report', {}, max_age=0)
        with self.assertRaises(ExportTokenError):
            consume_export_ticket(token)
        delete_ticket_safe(ticket.pk)
        delete_ticket_safe(ticket.pk)
        self.assertFalse(ExportRenderTicket.objects.exists())

    def test_constraints_require_exactly_one_ticket_owner_type(self):
        for system, user in ((True, self.user), (False, None)):
            with self.subTest(system=system), self.assertRaises(IntegrityError), transaction.atomic():
                ExportRenderTicket.objects.create(
                    user=user, system=system, expires_at=timezone.now(),
                )

    def test_daily_job_prunes_old_tickets_and_retains_recent_tickets(self):
        old, _ = mint_user_ticket(self.user, 'report', {})
        recent, _ = mint_user_ticket(self.user, 'report', {})
        ExportRenderTicket.objects.filter(pk=old.pk).update(
            created_at=timezone.now() - timedelta(days=1, seconds=1),
        )
        self.assertIn(ScheduledJob(
            'core.prune_export_tickets', 86400, 'core.plugins.housekeeping.prune_export_tickets',
        ), collect_all_jobs())
        prune_export_tickets()
        self.assertEqual(list(ExportRenderTicket.objects.values_list('pk', flat=True)), [recent.pk])

    def test_tickets_cascade_without_blocking_user_deletion(self):
        ticket, _ = mint_user_ticket(self.user, 'report', {})
        self.assertEqual(user_delete_blockers(self.user), {})
        self.user.delete()
        self.assertFalse(ExportRenderTicket.objects.filter(pk=ticket.pk).exists())
