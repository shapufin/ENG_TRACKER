"""
Signals for the Ticket KPI plugin.
Auto-computes MonthlyKPI when a TicketImportBatch is saved or deleted.
"""

from functools import partial

from django.db import transaction
from django.db.models.signals import m2m_changed, post_save, post_delete
from django.dispatch import receiver

from apps.overtime.models.core import OvertimeLog
from apps.standby.models import StandbyLog

from .link_matching import match_imported_batch, match_saved_log
from .models import KPIEvidence, TicketImportBatch


@receiver(post_save, sender=TicketImportBatch)
def compute_kpi_on_import(sender, instance, created, **kwargs):
    """Recompute MonthlyKPI when a batch is saved or updated.

    Deferred to transaction.on_commit so that callers which bulk_create
    NormalizedTicket rows after the batch save (e.g. TicketUploadViewSet)
    have their tickets visible to compute_monthly_kpi. Without this, the
    signal would compute KPIs on zero tickets and the viewset would have
    to recompute manually.
    """
    if kwargs.get('raw'):
        return
    # A partial save that touches none of the fields the KPI depends on (a
    # review stamp, say) must not recompute the whole month (audit B7).
    update_fields = kwargs.get('update_fields')
    if update_fields is not None and not {'user', 'month', 'is_overridden'} & set(update_fields):
        return
    from .analytics import compute_monthly_kpi

    def _compute():
        compute_monthly_kpi(instance.user, instance.month)

    # If we're inside a transaction, defer until commit so child rows exist.
    # If no transaction is open, on_commit runs the callback immediately.
    transaction.on_commit(_compute)


@receiver(post_delete, sender=TicketImportBatch)
def delete_kpi_on_batch_remove(sender, instance, **kwargs):
    """Delete MonthlyKPI when the last batch for a user/month is removed.

    Wrapped in ``transaction.atomic`` so two concurrent batch deletions for
    the same user/month cannot both pass the ``exists()`` check and race on
    the KPI delete (the delete itself is idempotent, but the atomic block
    prevents the redundant query).
    """
    if kwargs.get('raw'):
        return
    from .models import MonthlyKPI, TicketImportBatch
    with transaction.atomic():
        has_other = TicketImportBatch.objects.filter(
            user=instance.user, month=instance.month, is_overridden=False
        ).exists()
        if not has_other:
            MonthlyKPI.objects.filter(
                user=instance.user, month=instance.month
            ).delete()


@receiver(post_save, sender=TicketImportBatch)
def auto_match_links_on_batch_import(sender, instance, created, **kwargs):
    """Suggest pending links after a newly imported batch commits."""
    if kwargs.get('raw') or not created or instance.is_overridden:
        return

    transaction.on_commit(partial(match_imported_batch, instance.pk), using=kwargs.get('using'))


def auto_match_links_on_log_save(sender, instance, update_fields=None, **kwargs):
    """Find existing tickets when reference or match scope changes on a live log."""
    if kwargs.get('raw') or instance.is_deleted:
        return
    match_fields = {'evidence', 'date', 'user', 'user_id', 'is_deleted'}
    if sender is OvertimeLog:
        match_fields.update({'ticket_references', 'client', 'client_id'})
    if update_fields is not None and match_fields.isdisjoint(update_fields):
        return
    if instance.evidence or (sender is OvertimeLog and instance.ticket_references):
        transaction.on_commit(partial(match_saved_log, sender, instance.pk), using=kwargs.get('using'))


def auto_match_links_on_standby_clients(sender, instance, action, reverse, pk_set, using, **kwargs):
    if action != 'post_add' or not pk_set:
        return
    if reverse:
        for log_id in pk_set:
            transaction.on_commit(partial(match_saved_log, StandbyLog, log_id), using=using)
    elif instance.evidence:
        transaction.on_commit(partial(match_saved_log, StandbyLog, instance.pk), using=using)


def delete_evidence_file(sender, instance, **kwargs):
    """Django never deletes a FileField's file, so remove it once the delete commits."""
    name = instance.file.name
    if not name:
        return
    storage = instance.file.storage

    def remove_if_unused():
        # A restore can reuse this path for another row before commit.
        if not sender._base_manager.using(kwargs.get('using')).filter(file=name).exists():
            storage.delete(name)

    transaction.on_commit(remove_if_unused, using=kwargs.get('using'))


_RECEIVERS = (
    (post_save, compute_kpi_on_import, TicketImportBatch),
    (post_delete, delete_kpi_on_batch_remove, TicketImportBatch),
    (post_save, auto_match_links_on_batch_import, TicketImportBatch),
    (post_save, auto_match_links_on_log_save, OvertimeLog),
    (post_save, auto_match_links_on_log_save, StandbyLog),
    (m2m_changed, auto_match_links_on_standby_clients, StandbyLog.clients.through),
    (post_delete, delete_evidence_file, KPIEvidence),
)


def connect():
    """Connect each receiver, including after a plugin re-enable."""
    for signal, handler, sender in _RECEIVERS:
        signal.connect(handler, sender=sender)


def disconnect():
    for signal, handler, sender in _RECEIVERS:
        signal.disconnect(handler, sender=sender)
