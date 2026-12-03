"""Rules for what must survive a client delete, and what an archived client may receive
(plans A1-A2, client archive)."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db.models import CASCADE, PROTECT, Max
from django.utils import timezone

from core.services.lifecycle import record_lifecycle_event
from core.services.related_records import relation_counts


# Reverse M2M links a delete may drop: user assignments are cleared when a
# client is archived, so they never need to block anything.
DELETABLE_LINKS = frozenset({'assigned_users'})


def protected_record_counts(client):
    """``{accessor: count}`` of the records that block deleting ``client``.

    Walks the reverse relations instead of naming apps or plugins, so a plugin
    that links to ``Client`` later (ticket_kpi does today) is covered without core
    importing it. A FK counts only when it is PROTECT; an M2M link always counts
    (Django cannot PROTECT an auto through table) unless it is in ``DELETABLE_LINKS``.
    """
    def blocks(rel):
        if rel.many_to_many:
            return rel.get_accessor_name() not in DELETABLE_LINKS
        return rel.one_to_many and rel.on_delete is PROTECT

    return relation_counts(client, blocks)


def archived_client_error(clients):
    """Message naming the inactive clients in ``clients``, or ``None`` when all are active.

    Callers pass only the clients being *added* to a record, so editing an old
    record that already points at an archived client is never blocked.
    """
    names = [client.name for client in clients if not client.is_active]
    if not names:
        return None
    return f'Cannot add records to archived client(s): {", ".join(names)}.'


def ensure_client_active(client):
    """Raise a (Django) ``ValidationError`` when ``client`` is archived.

    DRF turns it into a 400 inside ``validate_<field>`` methods.
    """
    message = archived_client_error([client])
    if message:
        raise ValidationError(message)


def cascade_record_counts(client):
    """``{accessor: count}`` of the records a delete would silently take with it
    (reverse CASCADE FKs, today the onboarding folders and documents)."""
    return relation_counts(client, lambda rel: rel.one_to_many and rel.on_delete is CASCADE)


def last_activity(client):
    """Latest overtime or standby date recorded for ``client``, or ``None``."""
    dates = [
        getattr(client, accessor).aggregate(latest=Max('date'))['latest']
        for accessor in ('overtime_logs', 'standby_logs')
    ]
    dates = [d for d in dates if d]
    return max(dates) if dates else None


RESTORE_WINDOW_DAYS = 365


def archive_retention_blockers(client, now=None):
    """Reasons an archived client is still inside the restore window (empty = past it)."""
    if client.is_active:
        return []
    now = now or timezone.now()
    if client.archived_at is None:
        return ['Client archive date is missing; it cannot be deleted until the archive is reviewed.']
    eligible = client.archived_at + timedelta(days=RESTORE_WINDOW_DAYS)
    if now < eligible:
        return [
            f'Client was archived less than {RESTORE_WINDOW_DAYS} days ago '
            f'(eligible {eligible:%Y-%m-%d}).'
        ]
    return []


def delete_blockers(client):
    """Human-readable reasons ``client`` cannot be hard-deleted yet (empty = it can)."""
    blockers = []
    if client.is_active:
        blockers.append('Client must be archived before it can be deleted.')
    blockers.extend(archive_retention_blockers(client))
    for name, count in protected_record_counts(client).items():
        blockers.append(f'Client still has records that must be kept: {name} ({count}).')
    for name, count in cascade_record_counts(client).items():
        blockers.append(f'Client still has onboarding data to purge first: {name} ({count}).')
    return blockers


def archive_client(client):
    """Deactivate ``client`` and unassign every user. Returns how many users were
    unassigned. Records and ticket-KPI links are deliberately left untouched:
    an export profile with no clients means "unrestricted", so clearing its link
    would widen access."""
    unassigned_ids = sorted(set(client.assigned_users.values_list('user_id', flat=True)))
    client.archived_assignee_ids = unassigned_ids
    client.archived_at = timezone.now()
    client.assigned_users.clear()
    client.is_active = False
    client.save(update_fields=[
        'is_active', 'archived_at', 'archived_assignee_ids', 'updated_at',
    ])
    return len(unassigned_ids)


def restore_candidates(client):
    """Active users from the archive snapshot, for the admin restore review."""
    if client.archived_assignee_ids is None:
        return False, []
    User = get_user_model()
    users = User.objects.filter(
        pk__in=client.archived_assignee_ids, is_active=True,
    ).order_by('username')
    return True, [
        {
            'id': user.pk,
            'username': user.username,
            'full_name': user.get_full_name() or user.username,
        }
        for user in users
    ]


def unarchive_client(client, restore_user_ids=None):
    """Reactivate ``client`` and restore only selected former assignees.

    Returns the sorted user IDs that were re-assigned. Raises ``ValueError`` for an
    ID outside the archive snapshot or an account that is no longer active.
    """
    from apps.users.models import UserProfile

    selected = sorted({int(user_id) for user_id in (restore_user_ids or [])})
    restored = []
    if selected:
        snapshot = client.archived_assignee_ids
        if snapshot is None:
            raise ValueError(
                'This client was archived before assignment snapshots existed; '
                'assign users manually after restoring it.'
            )
        snapshot_ids = {int(user_id) for user_id in snapshot}
        outside = sorted(set(selected) - snapshot_ids)
        if outside:
            raise ValueError('Cannot restore users who were not assigned to this client when it was archived.')
        User = get_user_model()
        active_ids = set(User.objects.filter(pk__in=selected, is_active=True).values_list('id', flat=True))
        inactive = sorted(set(selected) - active_ids)
        if inactive:
            raise ValueError('Cannot restore inactive or missing user accounts.')
        for user_id in selected:
            profile, _created = UserProfile.objects.get_or_create(user_id=user_id)
            profile.clients.add(client)
        restored = selected
    client.is_active = True
    client.archived_at = None
    client.archived_assignee_ids = None
    client.save(update_fields=[
        'is_active', 'archived_at', 'archived_assignee_ids', 'updated_at',
    ])
    return restored


def record_client_event(request, client, action, operation, old=None, new=None, extra=None):
    """Write a client lifecycle event to the core audit log.

    ``action`` must be one of ``AuditLog.ACTION_CHOICES``; ``operation`` names the
    lifecycle step in ``extra_data``. A failed audit write never blocks the action.
    """
    record_lifecycle_event(request, client, 'client', action, operation, old=old, new=new, extra=extra)
