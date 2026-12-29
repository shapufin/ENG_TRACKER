"""Scorecard events → notifications (HBPR oversight and TL decision feedback).

Connected from ``TLScorecardPlugin.ready()`` only when the notifications plugin
is importable; nothing here runs, or is imported, without it.
"""
from django.db import transaction
from django.db.models.signals import post_save

from apps.users.models.hbpr import HbprAlbanianTlAssignment

from .models import (
    Absence,
    EPRCycle,
    EPRStageRecord,
    HbprGovernanceEvidence,
    IdleFlag,
    Meeting,
    MeetingShare,
    PIPRecord,
    PromotionFlag,
    ReviewDelivery,
)

_UID = 'tl_scorecard.notify'


def _notify(notification_cls, **context):
    # After commit, so a rolled-back write never notifies anyone.
    transaction.on_commit(lambda: notification_cls().dispatch(context))


def _skip(instance, kwargs):
    return bool(kwargs.get('raw') or getattr(instance, '_skip_notifications', False))


def _old(instance):
    """Tracked values as of load/last save (see ``TrackedFieldsMixin``), or {}."""
    return getattr(instance, '_old_fields', None) or {}


def _changed(instance, *fields):
    """True when an existing row changed any of ``fields`` since it was loaded."""
    old = _old(instance)
    return any(f in old and old[f] != getattr(instance, f) for f in fields)


def _on_meeting_saved(sender, instance, created, **kwargs):
    from . import notification_types as types
    if _skip(instance, kwargs):
        return
    # Governance meetings only: a one-on-one never reaches the HBPR.
    old = _old(instance)
    if instance.template_version:
        # Starting and autosaving say nothing: there is something to read at the first share.
        # A report released by time reaches the HBPR at its deadline, not when the squad gets it.
        told = 'finalised_at' if instance.release_due_at else 'first_shared_at'
        tell_hbpr = getattr(instance, told) is not None and old.get(told) is None
    else:
        tell_hbpr = created or _changed(instance, 'occurred_on', 'shared_summary')
    if tell_hbpr and instance.meeting_type != 'one_on_one':
        _notify(types.HbprMeetingChanged, instance=instance)
    first_share = instance.shared_at is not None and old.get('shared_at') is None
    if first_share and instance.counterparty_id:
        cls = types.ManagerMeetingShared if instance.meeting_type == 'tl_sync' else types.RecordShared
        _notify(cls, instance=instance)
    opened = instance.summary_open_to_participants and not old.get('summary_open_to_participants')
    if opened and instance.meeting_type == 'team_meeting':
        _notify(types.SquadMeetingShared, instance=instance)


def _on_meeting_share_saved(sender, instance, created, **kwargs):
    from . import notification_types as types
    if not created or instance.role != 'project_manager' or _skip(instance, kwargs):
        return
    pk = instance.pk

    def _dispatch():
        # Read the final state: a share stopped inside the same transaction tells nobody.
        share = MeetingShare.objects.filter(pk=pk, stopped_at__isnull=True).first()
        if share is not None:
            types.OneOnOneSharedWithPm().dispatch({'instance': share})

    transaction.on_commit(_dispatch)


def _on_pip_saved(sender, instance, created, **kwargs):
    from . import notification_types as types
    if _skip(instance, kwargs):
        return
    old_fields = _old(instance)
    old = old_fields.get('status')
    was_pending = old in ('draft', 'active') and old_fields.get('approved_at') is None
    if created and instance.status == 'draft':
        _notify(types.PipAwaitingApproval, instance=instance)
    elif was_pending and (instance.approved_at is not None or instance.status == 'cancelled'):
        outcome = 'approved' if instance.approved_at is not None else 'returned'
        _notify(types.PipDecided, instance=instance, outcome=outcome)
        if outcome == 'approved':
            _notify(types.PipStarted, instance=instance)
    elif old == 'active' and old_fields.get('approved_at') is not None and instance.status in ('completed', 'cancelled'):
        _notify(types.PipClosed, instance=instance)


def _on_promotion_saved(sender, instance, created, **kwargs):
    from . import notification_types as types
    if _skip(instance, kwargs):
        return
    if created:
        _notify(types.PromotionNominated, instance=instance)
    elif _old(instance).get('status') == 'nominated' and instance.status != 'nominated':
        _notify(types.PromotionDecided, instance=instance)


def _flag_receiver(kind):
    def receiver(sender, instance, created, **kwargs):
        from . import notification_types as types
        if created and not _skip(instance, kwargs):
            _notify(types.FlagRaised, instance=instance, kind=kind)
    return receiver


_raise_idle = _flag_receiver('idle')
_raise_absence = _flag_receiver('absence')


def _on_idle_saved(sender, instance, created, **kwargs):
    from . import notification_types as types
    _raise_idle(sender, instance, created, **kwargs)
    if (
        not created and not _skip(instance, kwargs)
        and instance.status == 'resolved' and _changed(instance, 'status')
    ):
        _notify(types.FlagResolved, instance=instance, kind='idle')


def _on_absence_saved(sender, instance, created, **kwargs):
    from . import notification_types as types
    _raise_absence(sender, instance, created, **kwargs)
    if (
        not created and not _skip(instance, kwargs)
        and instance.addressed_on is not None and _changed(instance, 'addressed_on')
    ):
        _notify(types.FlagResolved, instance=instance, kind='absence')


_EPR_STAGES = ('goal_setting_completed_at', 'mid_year_completed_at', 'final_review_completed_at')


def _on_epr_saved(sender, instance, created, **kwargs):
    from . import notification_types as types
    old = _old(instance)
    if created or _skip(instance, kwargs):
        return
    for stage in _EPR_STAGES:
        if stage in old and old[stage] is None and getattr(instance, stage) is not None:
            _notify(types.EprStageCompleted, instance=instance, stage=stage)


def _on_epr_stage_record_saved(sender, instance, created, **kwargs):
    """Tell the employee when a stage summary reaches them — on creation
    with the share flag set, or on a correction that flips it on."""
    from . import notification_types as types
    if _skip(instance, kwargs):
        return
    if not instance.shared_with_employee:
        return
    if not (created or _changed(instance, 'shared_with_employee')):
        return
    pk = instance.pk

    def _dispatch():
        # The captured instance may be stale: read the row's final state so a
        # share that was undone (or deleted) inside the same transaction
        # notifies nobody.
        record = EPRStageRecord.objects.select_related('cycle').filter(pk=pk).first()
        if record is not None and record.shared_with_employee:
            types.EprStageShared().dispatch({'instance': record})

    transaction.on_commit(_dispatch)


def _on_assignment_saved(sender, instance, created, **kwargs):
    from . import notification_types as types
    if _skip(instance, kwargs):
        return
    if created:
        _notify(types.HbprAssignmentChanged, instance=instance, outcome='assigned')
    else:
        old = _old(instance)
        if 'effective_to' in old and old['effective_to'] is None and instance.effective_to is not None:
            _notify(types.HbprAssignmentChanged, instance=instance, outcome='ended')


def _on_hbpr_evidence_saved(sender, instance, created, **kwargs):
    """Tell the assigned HBPR when the Line Manager records governance evidence."""
    from . import notification_types as types
    if _skip(instance, kwargs):
        return
    edited = not created and _changed(
        instance, 'occurred_on', 'shared_summary', 'action_items', 'reference_url',
        'status', 'cancel_reason')
    if not (created or edited):
        return
    cls = (
        types.HbprCadenceEvidenceRecorded
        if instance.kind == 'cadence_meeting' else types.HbprEprEvidenceRecorded
    )
    _notify(cls, instance=instance, edited=edited)


def _on_review_delivered(sender, instance, created, **kwargs):
    from . import notification_types as types
    if created and not _skip(instance, kwargs):
        _notify(types.HbprReviewDelivered, instance=instance)


# (signal, sender, handler, uid suffix) — the single list connect/disconnect share.
_RECEIVERS = (
    (post_save, EPRCycle, _on_epr_saved, 'epr'),
    (post_save, EPRStageRecord, _on_epr_stage_record_saved, 'epr_stage_record'),
    (post_save, HbprAlbanianTlAssignment, _on_assignment_saved, 'assignment'),
    (post_save, Meeting, _on_meeting_saved, 'meeting'),
    (post_save, MeetingShare, _on_meeting_share_saved, 'meeting_share'),
    (post_save, PIPRecord, _on_pip_saved, 'pip'),
    (post_save, PromotionFlag, _on_promotion_saved, 'promotion'),
    (post_save, IdleFlag, _on_idle_saved, 'idle'),
    (post_save, Absence, _on_absence_saved, 'absence'),
    (post_save, HbprGovernanceEvidence, _on_hbpr_evidence_saved, 'hbpr_evidence'),
    (post_save, ReviewDelivery, _on_review_delivered, 'review_delivery'),
)


def connect():
    # Registers the types as a side effect of importing them; the explicit write
    # below restores them when the module was already imported before a disconnect.
    from plugins.notifications.types.base import REGISTRY

    from . import notification_types
    for cls in notification_types.ALL_TYPES:
        REGISTRY[cls.event_type] = cls
    for signal, sender, handler, suffix in _RECEIVERS:
        signal.connect(handler, sender=sender, dispatch_uid=f'{_UID}.{suffix}', weak=False)


def disconnect():
    from plugins.notifications.types.base import unregister_event_types

    from . import notification_types
    unregister_event_types(*(cls.event_type for cls in notification_types.ALL_TYPES))
    for signal, sender, _handler, suffix in _RECEIVERS:
        signal.disconnect(sender=sender, dispatch_uid=f'{_UID}.{suffix}')
