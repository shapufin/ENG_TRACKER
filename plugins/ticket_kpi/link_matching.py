from calendar import monthrange
from collections import defaultdict

from apps.overtime.models.core import OvertimeLog
from apps.standby.models import StandbyLog

from .models import NormalizedTicket, TicketImportBatch, TicketOvertimeLink, TicketStandbyLink
from .utils.ticket_match import evidence_tokens, normalize_ticket_id


def log_client_ids(log):
    if isinstance(log, OvertimeLog):
        return {log.client_id}
    return {client.id for client in log.clients.all()}


def _match(batch, batch_clients, tickets_by_reference, log):
    if batch_clients and log_client_ids(log).isdisjoint(batch_clients):
        return
    if isinstance(log, OvertimeLog):
        link_model, log_field = TicketOvertimeLink, 'overtime_log_id'
        references = {normalize_ticket_id(ref) for ref in log.ticket_references or []}
    else:
        link_model, log_field = TicketStandbyLink, 'standby_log_id'
        references = set()
    references = references or set(evidence_tokens(log.evidence))
    for reference in references:
        for ticket_id in tickets_by_reference.get(reference, ()):
            link_model.objects.get_or_create(
                **{log_field: log.pk},
                normalized_ticket_id=ticket_id,
                defaults={
                    'linked_by_id': batch.user_id,
                    'link_method': 'auto',
                    'review_status': 'pending',
                },
            )


def _ticket_index(batch):
    tickets = defaultdict(list)
    for pk, ticket_id in NormalizedTicket.objects.filter(batch=batch).order_by().values_list('pk', 'ticket_id'):
        reference = normalize_ticket_id(ticket_id)
        if reference:
            tickets[reference].append(pk)
    return tickets


def match_imported_batch(batch_id):
    batch = TicketImportBatch.objects.filter(pk=batch_id, is_overridden=False).first()
    if batch is None:
        return
    tickets_by_reference = _ticket_index(batch)
    if not tickets_by_reference:
        return
    batch_clients = set(batch.clients.values_list('pk', flat=True))
    last_day = monthrange(batch.month.year, batch.month.month)[1]
    scope = {
        'user_id': batch.user_id, 'is_deleted': False,
        'date__range': (batch.month, batch.month.replace(day=last_day)),
    }
    for log in OvertimeLog.objects.filter(**scope).exclude(evidence='', ticket_references=[]):
        _match(batch, batch_clients, tickets_by_reference, log)
    for log in StandbyLog.objects.filter(**scope).exclude(evidence='').prefetch_related('clients'):
        _match(batch, batch_clients, tickets_by_reference, log)


def match_saved_log(log_model, log_id):
    logs = log_model.objects.filter(pk=log_id, is_deleted=False)
    if log_model is StandbyLog:
        logs = logs.prefetch_related('clients')
    log = logs.first()
    if log is None:
        return
    batch = TicketImportBatch.objects.filter(
        user_id=log.user_id, month=log.date.replace(day=1), is_overridden=False,
    ).first()
    if batch is None:
        return
    batch_clients = set(batch.clients.values_list('pk', flat=True))
    _match(batch, batch_clients, _ticket_index(batch), log)
