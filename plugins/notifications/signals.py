import logging

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver

from apps.leave_management.models import LeaveRequest
from apps.overtime.models import OvertimeLog
from apps.standby.models import StandbyLog

from .models import Notification, NotificationEventTypeConfig, NotificationPreference
from .push_service import send_push_notification
from .types.base import REGISTRY
# Importing types triggers __init_subclass__ registration of all types.
from .types import own, period_finalized, pm, team  # noqa: F401

User = get_user_model()
logger = logging.getLogger(__name__)


# ============================================================================
# Shared helpers
# ============================================================================

def _preference_enabled(user, event_type, channel):
    registered = REGISTRY.get(event_type)
    if registered is not None and not registered.user_configurable:
        # Always-on types ignore stored preference rows entirely — the
        # preferences endpoint never offers them, so a leftover row (from
        # before the flag existed) must not suppress delivery.
        return registered.push_by_default if channel == 'push' else True
    preference = NotificationPreference.objects.filter(
        user=user, event_type=event_type
    ).first()
    if preference:
        return getattr(preference, f'{channel}_enabled', True)
    return registered.push_by_default if registered and channel == 'push' else True


def _team_recipients(user, owner_only=False):
    profile = getattr(user, 'profile', None)
    recipient_ids = set()
    if profile:
        recipient_ids.update(
            user_id for user_id in (profile.albanian_tl_id, profile.italian_tl_id) if user_id
        )
        # Team.team_leader is calendar-only (item 64): it confers no approval authority, so
        # an alert to it would disclose a request its holder cannot act on.
    if owner_only and profile:
        # Overtime and standby have one owner leader (item 82): alert only the one who can
        # list and decide the row, not a second linked leader who cannot see it.
        from apps.users.services.leader_ownership import leader_user_ids, owner_leader_id
        owner = owner_leader_id('pending', None, profile.albanian_tl_id, profile.italian_tl_id, leader_user_ids())
        recipient_ids = {owner} if owner else set()
    # A deactivated leader cannot read the alert, so it would only go unseen.
    return User.objects.filter(id__in=recipient_ids, is_active=True).distinct()


def _push_best_effort(user, title, message, link):
    try:
        send_push_notification(user, title, message, url=link)
    except Exception:
        # Push is best-effort and runs after commit: nothing may escape into
        # the request that already succeeded.
        logger.exception("Push delivery failed for user_id=%s", user.id)


def _create_notification(
    user,
    title,
    message,
    event_type,
    notification_type='info',
    link=None,
    dedupe_key=None,
    preference_key=None,
):
    """Deliver an event according to the recipient's saved preferences.

    ``preference_key`` is the key the user's preference row is stored under;
    it defaults to ``event_type`` but may be a group shared by several event
    types (the HBPR governance groups). The admin kill-switch stays per-event.
    """
    notification = None
    created = True
    pref_key = preference_key or event_type

    # Plugin-level kill-switch: a disabled notifications plugin emits nothing,
    # even when another plugin's dispatch reaches here directly. A missing row
    # stays open (default-open, like the admin kill-switch below).
    from apps.plugins.models import Plugin
    if Plugin.objects.filter(name='notifications', is_enabled=False).exists():
        return None

    # Admin kill-switch wins over per-user rows: a globally disabled type
    # emits nothing, even for users who never toggled it off themselves.
    if not NotificationEventTypeConfig.is_type_enabled(event_type):
        return None

    if _preference_enabled(user, pref_key, 'in_app'):
        defaults = {
            'title': title,
            'message': message,
            'notification_type': notification_type,
            'link': link,
        }
        if dedupe_key:
            notification, created = Notification.objects.get_or_create(
                user=user,
                dedupe_key=dedupe_key,
                defaults=defaults,
            )
        else:
            notification = Notification.objects.create(user=user, **defaults)

    # A deduped repeat (hourly lifecycle tick) must not re-push what the user
    # already received.
    if created and _preference_enabled(user, pref_key, 'push'):
        # PERF-08: push is HTTP to a third party; run it after the surrounding
        # transaction commits (and never if it rolls back) instead of inside the
        # request's DB transaction. In-app rows stay synchronous: they are the
        # source of truth and must roll back together with the event.
        transaction.on_commit(lambda: _push_best_effort(user, title, message, link))

    return notification


def _dispatch_status_change(instance, entity_type, own_notification):
    """A move back to pending is the owner's own edit of a decided record
    (the viewsets reset status on edit): the approver must act again, and the
    author needs no "is now pending" warning about their own action."""
    if instance.status == 'pending':
        team.TeamActionRequiredNotification().dispatch({
            'instance': instance,
            'entity_type': entity_type,
            'resubmitted': True,
        })
        if entity_type == 'leave':
            pm.LineManagerLeaveSubmittedNotification().dispatch({'instance': instance, 'resubmitted': True})
    else:
        own_notification().dispatch({'instance': instance})


# ============================================================================
# Leave Request — pre_save state tracker
# ============================================================================

@receiver(pre_save, sender=LeaveRequest, dispatch_uid='notifications.track_leave_request_state')
def track_leave_request_state(sender, instance, **kwargs):
    if kwargs.get('raw') or getattr(instance, '_skip_notifications', False):
        return
    if instance.pk:
        try:
            old = LeaveRequest.objects.get(pk=instance.pk)
            instance._old_status = old.status
            instance._old_values = {
                'start_date': old.start_date,
                'end_date': old.end_date,
                'request_type': old.request_type,
            }
        except LeaveRequest.DoesNotExist:
            instance._old_status = None
            instance._old_values = None
    else:
        instance._old_status = None
        instance._old_values = None


# ============================================================================
# Leave Request — post_save dispatcher
# ============================================================================

@receiver(post_save, sender=LeaveRequest, dispatch_uid='notifications.leave_request_notification')
def leave_request_notification(sender, instance, created, **kwargs):
    if kwargs.get('raw') or getattr(instance, '_skip_notifications', False):
        return
    # LeaveRequest.save() re-saves a new row with update_fields=['submitted_at'];
    # that bookkeeping save is not a user edit and must not dispatch.
    update_fields = kwargs.get('update_fields')
    if update_fields and set(update_fields) <= {'submitted_at'}:
        return
    if created:
        own.LeaveSubmittedNotification().dispatch({'instance': instance})
        team.TeamActionRequiredNotification().dispatch({
            'instance': instance,
            'entity_type': 'leave',
        })
        pm.LineManagerLeaveSubmittedNotification().dispatch({'instance': instance})
    else:
        old_status = getattr(instance, '_old_status', None)
        if old_status and old_status != instance.status:
            _dispatch_status_change(instance, 'leave', own.LeaveUpdatedNotification)

        old_values = getattr(instance, '_old_values', None)
        if old_values:
            changed_fields = []
            if old_values['start_date'] != instance.start_date:
                changed_fields.append('start_date')
            if old_values['end_date'] != instance.end_date:
                changed_fields.append('end_date')
            if old_values['request_type'] != instance.request_type:
                changed_fields.append('request_type')

            if changed_fields and old_status == instance.status:
                own.LeaveEditedNotification().dispatch({
                    'instance': instance,
                    'changed_fields': changed_fields,
                })


# ============================================================================
# Leave Request — post_delete dispatcher
# ============================================================================

@receiver(post_delete, sender=LeaveRequest, dispatch_uid='notifications.leave_request_deleted')
def leave_request_deleted(sender, instance, **kwargs):
    if getattr(instance, '_skip_notifications', False):
        return
    team.TeamLeaveDeletedNotification().dispatch({'instance': instance})
    if instance.status == 'pending':
        pm.LineManagerLeaveWithdrawnNotification().dispatch({'instance': instance})


# ============================================================================
# Overtime Log — pre_save state tracker
# ============================================================================

@receiver(pre_save, sender=OvertimeLog, dispatch_uid='notifications.track_overtime_state')
def track_overtime_state(sender, instance, **kwargs):
    if kwargs.get('raw') or getattr(instance, '_skip_notifications', False):
        return
    if instance.pk:
        try:
            old = OvertimeLog.objects.get(pk=instance.pk)
            instance._old_status = old.status
        except OvertimeLog.DoesNotExist:
            instance._old_status = None
    else:
        instance._old_status = None


# ============================================================================
# Overtime Log — post_save dispatcher
# ============================================================================

@receiver(post_save, sender=OvertimeLog, dispatch_uid='notifications.overtime_log_notification')
def overtime_log_notification(sender, instance, created, **kwargs):
    if kwargs.get('raw') or getattr(instance, '_skip_notifications', False):
        return
    if created:
        own.OvertimeSubmittedNotification().dispatch({'instance': instance})
        team.TeamActionRequiredNotification().dispatch({
            'instance': instance,
            'entity_type': 'overtime',
        })
    else:
        old_status = getattr(instance, '_old_status', None)
        if old_status and old_status != instance.status:
            _dispatch_status_change(instance, 'overtime', own.OvertimeUpdatedNotification)


@receiver(post_delete, sender=OvertimeLog, dispatch_uid='notifications.overtime_log_deleted')
def overtime_log_deleted(sender, instance, **kwargs):
    # Bulk deletes set _skip_notifications (like bulk approve/reject) so one
    # request does not fan out a notification per row.
    if instance.status == 'pending' and not getattr(instance, '_skip_notifications', False):
        team.TeamOvertimeDeletedNotification().dispatch({'instance': instance})


# ============================================================================
# Standby Log — pre_save state tracker
# ============================================================================

@receiver(pre_save, sender=StandbyLog, dispatch_uid='notifications.track_standby_state')
def track_standby_state(sender, instance, **kwargs):
    if kwargs.get('raw') or getattr(instance, '_skip_notifications', False):
        return
    if instance.pk:
        try:
            old = StandbyLog.objects.get(pk=instance.pk)
            instance._old_status = old.status
        except StandbyLog.DoesNotExist:
            instance._old_status = None
    else:
        instance._old_status = None


# ============================================================================
# Standby Log — post_save dispatcher
# ============================================================================

@receiver(post_save, sender=StandbyLog, dispatch_uid='notifications.standby_log_notification')
def standby_log_notification(sender, instance, created, **kwargs):
    if kwargs.get('raw') or getattr(instance, '_skip_notifications', False):
        return
    if created:
        own.StandbySubmittedNotification().dispatch({'instance': instance})
        team.TeamActionRequiredNotification().dispatch({
            'instance': instance,
            'entity_type': 'standby',
        })
    else:
        old_status = getattr(instance, '_old_status', None)
        if old_status and old_status != instance.status:
            _dispatch_status_change(instance, 'standby', own.StandbyUpdatedNotification)


@receiver(post_delete, sender=StandbyLog, dispatch_uid='notifications.standby_log_deleted')
def standby_log_deleted(sender, instance, **kwargs):
    if instance.status == 'pending' and not getattr(instance, '_skip_notifications', False):
        team.TeamStandbyDeletedNotification().dispatch({'instance': instance})


def connect():
    """Connect all notification signal handlers idempotently."""
    pre_save.connect(
        track_leave_request_state,
        sender=LeaveRequest,
        dispatch_uid='notifications.track_leave_request_state',
    )
    post_save.connect(
        leave_request_notification,
        sender=LeaveRequest,
        dispatch_uid='notifications.leave_request_notification',
    )
    post_delete.connect(
        leave_request_deleted,
        sender=LeaveRequest,
        dispatch_uid='notifications.leave_request_deleted',
    )
    pre_save.connect(
        track_overtime_state,
        sender=OvertimeLog,
        dispatch_uid='notifications.track_overtime_state',
    )
    post_save.connect(
        overtime_log_notification,
        sender=OvertimeLog,
        dispatch_uid='notifications.overtime_log_notification',
    )
    post_delete.connect(
        overtime_log_deleted,
        sender=OvertimeLog,
        dispatch_uid='notifications.overtime_log_deleted',
    )
    post_delete.connect(
        standby_log_deleted,
        sender=StandbyLog,
        dispatch_uid='notifications.standby_log_deleted',
    )
    pre_save.connect(
        track_standby_state,
        sender=StandbyLog,
        dispatch_uid='notifications.track_standby_state',
    )
    post_save.connect(
        standby_log_notification,
        sender=StandbyLog,
        dispatch_uid='notifications.standby_log_notification',
    )
