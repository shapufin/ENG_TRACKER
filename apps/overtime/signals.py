from django.db.models import ProtectedError

from .services.client_lifecycle import archive_retention_blockers, protected_record_counts


def block_client_delete_with_kept_records(sender, instance, **kwargs):
    """Keep recent archives and clients with protected links through ORM deletes."""
    current = sender._base_manager.using(kwargs['using']).select_for_update().filter(pk=instance.pk).first()
    if current is None:
        return
    blockers = archive_retention_blockers(current)
    if blockers:
        raise ProtectedError(blockers[0], [instance])
    counts = protected_record_counts(instance)
    if counts:
        raise ProtectedError(
            'Client still has records that must be kept: '
            + ', '.join(f'{name}={count}' for name, count in sorted(counts.items())),
            [instance],
        )
