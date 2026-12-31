"""
Overtime app viewsets.
"""

from rest_framework import viewsets, filters, status, permissions
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from drf_spectacular.utils import OpenApiParameter, extend_schema
from django_filters.rest_framework import DjangoFilterBackend
from django.db import transaction
from core.utils import parse_restore_user_ids
from core.utils.row_lock import lock_person
from django.db.models import Count, ProtectedError
from django.db.models.functions import TruncMonth
from django.utils import timezone
from core.pagination import LargeResultsPagination
from core.mixins.cache import CacheInvalidationMixin
from core.mixins.permissions import (
    HbprBlockedMixin,
    HrOnlyBlockedMixin,
    IsSuperuser,
    SuperuserPermissionMixin,
    PersonalOnlyFilterMixin,
    BulkActionMixin,
    HRReadOnlyMixin,
    MonthlyLockMixin,
    has_team_leader_role,
    resolve_target_user,
)
from .models import Client, OvertimeLog
from .services.client_lifecycle import (
    archive_client,
    cascade_record_counts,
    delete_blockers,
    last_activity,
    protected_record_counts,
    record_client_event,
    restore_candidates,
    unarchive_client,
)
try:
    from plugins.notifications.idempotency import IdempotentCreateMixin
except ImportError:
    class IdempotentCreateMixin:
        """No-op fallback when the notifications plugin is not installed."""
        pass
from .serializers import (
    ClientSerializer,
    OvertimeLogSerializer,
    OvertimeLogCreateSerializer,
    OvertimeApprovalSerializer,
    OvertimeSummarySerializer,
)


class ClientViewSet(CacheInvalidationMixin, SuperuserPermissionMixin, viewsets.ModelViewSet):
    """
    ViewSet for Client model.

    Non-admin users only see clients assigned to their profile
    (``user.profile.clients``). Staff/superusers see all clients for
    administrative management. Users with no clients assigned see an empty
    list rather than the full catalog — this prevents data leakage when the
    client catalog grows large.
    """
    queryset = Client.objects.all()
    serializer_class = ClientSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ['name', 'code']
    filterset_fields = ['is_active']
    lookup_field = 'pk'

    def get_queryset(self):
        """Scope to the user's assigned clients unless they are staff/superuser."""
        user = self.request.user
        if user.is_staff or user.is_superuser:
            queryset = Client.objects.all()
            if self.action in {'archive', 'unarchive', 'destroy'}:
                queryset = queryset.select_for_update()
            return queryset
        profile = getattr(user, 'profile', None)
        if profile is None:
            return Client.objects.none()
        return profile.clients.all()

    def get_permissions(self):
        # Already handled by SuperuserPermissionMixin for superusers
        if self.action in ['create', 'update', 'partial_update']:
            return [permissions.IsAdminUser()]
        # Lifecycle actions are superuser-only; a new action would otherwise
        # default to IsAuthenticated.
        if self.action in ['destroy', 'archive', 'unarchive', 'lifecycle']:
            return [IsSuperuser()]
        return super().get_permissions()

    def perform_create(self, serializer):
        """Override to add cache invalidation."""
        serializer.save()
        self.invalidate_related_cache()

    def perform_update(self, serializer):
        """Override to add cache invalidation."""
        serializer.save()
        self.invalidate_related_cache()

    def perform_destroy(self, instance):
        """Override to add cache invalidation."""
        instance.delete()
        self.invalidate_related_cache()

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        # Checked up front instead of catching ProtectedError: a delete that fails
        # inside Django's atomic block poisons any transaction the caller is in.
        # A plain Response, not an APIException: DRF would turn the counts into strings.
        instance = self.get_object()
        blockers = delete_blockers(instance)
        if blockers:
            return Response(
                {
                    'detail': 'This client cannot be deleted. Archive it instead, '
                              'and delete it only when it has no records.',
                    'blockers': blockers,
                    'counts': protected_record_counts(instance),
                    'cascade_counts': cascade_record_counts(instance),
                },
                status=status.HTTP_409_CONFLICT,
            )
        try:
            # Nested atomic = savepoint: a ProtectedError raised by the
            # pre_delete retention guard rolls back the delete AND the audit
            # row written just before it, leaving this transaction usable
            # for the 409 below. The event is recorded first because delete()
            # clears instance.pk.
            with transaction.atomic():
                record_client_event(
                    request, instance, 'DELETE', 'delete',
                    old={'code': instance.code, 'name': instance.name},
                )
                self.perform_destroy(instance)
        except ProtectedError:
            return Response(
                {
                    'detail': 'This client cannot be deleted. Archive it instead, '
                              'and delete it only when it has no records.',
                    'blockers': delete_blockers(instance),
                },
                status=status.HTTP_409_CONFLICT,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def archive(self, request, pk=None):
        """Retire a client: hidden from pickers and users, records kept."""
        client = self.get_object()
        if not client.is_active:
            return Response({'detail': 'Client is already archived.'}, status=status.HTTP_409_CONFLICT)
        with transaction.atomic():
            unassigned = archive_client(client)
            record_client_event(
                request, client, 'UPDATE', 'archive',
                old={'is_active': True}, new={'is_active': False},
                extra={'users_unassigned': unassigned},
            )
        self.invalidate_related_cache()
        return Response({'id': client.pk, 'is_active': False, 'users_unassigned': unassigned})

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def unarchive(self, request, pk=None):
        """Reactivate a client and restore only the selected former assignees."""
        client = self.get_object()
        if client.is_active:
            return Response({'detail': 'Client is not archived.'}, status=status.HTTP_409_CONFLICT)
        restore_ids = parse_restore_user_ids(request)
        try:
            with transaction.atomic():
                restored = unarchive_client(client, restore_ids)
                record_client_event(
                    request, client, 'UPDATE', 'unarchive',
                    old={'is_active': False}, new={'is_active': True},
                    extra={
                        'restore_user_ids': restored,
                        'restored_assignments': len(restored),
                    },
                )
        except ValueError as exc:
            raise ValidationError({'restore_user_ids': str(exc)})
        self.invalidate_related_cache()
        return Response({'id': client.pk, 'is_active': True, 'restored_user_ids': restored})

    @action(detail=True, methods=['get'])
    def lifecycle(self, request, pk=None):
        """What archiving, purging or deleting this client would touch."""
        client = self.get_object()
        blockers = delete_blockers(client)
        activity = last_activity(client)
        available, candidates = restore_candidates(client)
        return Response({
            'is_active': client.is_active,
            'archived_at': client.archived_at.isoformat() if client.archived_at else None,
            'assigned_users': client.assigned_users.count(),
            'counts': protected_record_counts(client),
            'cascade_counts': cascade_record_counts(client),
            'last_activity': activity.isoformat() if activity else None,
            'can_delete': not blockers,
            'blockers': blockers,
            'restore_candidates_available': available,
            'restore_candidates': candidates,
        })

    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def available(self, request):
        """Return all active clients for the self-assignment picker.

        Unlike the default ``get_queryset`` (which scopes to the user's
        assigned clients for non-staff), this action exposes the full active
        catalog so a user can pick which clients they work for in Settings.
        Inactive clients are excluded.
        """
        qs = Client.objects.filter(is_active=True).order_by('name')
        serializer = self.get_serializer(qs, many=True)
        return Response(serializer.data)


class OvertimeLogViewSet(HbprBlockedMixin, HrOnlyBlockedMixin, IdempotentCreateMixin, SuperuserPermissionMixin, HRReadOnlyMixin, PersonalOnlyFilterMixin, MonthlyLockMixin, BulkActionMixin, viewsets.ModelViewSet):
    """
    ViewSet for OvertimeLog model.

    Provides CRUD operations and approval workflow for overtime entries.
    """
    idempotency_endpoint = 'overtime'
    # `admin_logs` documents HR read access and guards itself with
    # `has_hr_role`; the mixin must let pure HR reach it (SAFE_METHODS only).
    hr_read_actions = {'admin_logs'}
    allow_staff_global_view = False
    staff_global_view_actions = {'approve', 'reject', 'bulk_approve', 'bulk_reject', 'bulk_delete', 'export'}
    queryset = OvertimeLog.objects.all().select_related('user', 'client', 'approved_by').prefetch_related('user__profile__team_memberships__team', 'user__profile__tech_assignments__tech', 'user__profile__tech_assignments__level')
    serializer_class = OvertimeLogSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ['user__username', 'user__first_name', 'user__last_name', 'client__name', 'description', 'reference_code']
    filterset_fields = ['status', 'client', 'date', 'user']
    pagination_class = LargeResultsPagination

    def get_queryset(self):
        """Personal page: only current user's logs unless workspace_ids provided.
        Team endpoints handle their own scoping.
        """
        if self.action in {'team_logs', 'team_pending', 'approve', 'reject', 'bulk_approve', 'bulk_reject', 'bulk_delete'}:
            return self.queryset

        return super().get_queryset()

    def get_serializer_class(self):
        """Return appropriate serializer based on action."""
        if self.action == 'create':
            return OvertimeLogCreateSerializer
        return OvertimeLogSerializer

    def perform_create(self, serializer):
        """Set the user automatically on creation. Staff may target active users."""
        from rest_framework.exceptions import ValidationError
        from core.utils.time_overlap import ensure_untimed_day_cap, find_overlapping_entry
        from plugins.audit_log.signals import log_action

        target_user, impersonated = resolve_target_user(
            self.request.user, self.request.data.get('user')
        )
        date = serializer.validated_data.get('date')
        start_time = serializer.validated_data.get('start_time')
        end_time = serializer.validated_data.get('end_time')
        with transaction.atomic():
            lock_person(target_user.pk)  # lock first, then check and write (audit M6)
            if date and start_time and end_time:
                overlap = find_overlapping_entry(
                    OvertimeLog.objects.all(),
                    target_user.id, date, start_time, end_time,
                )
                if overlap:
                    raise ValidationError(
                        f'Time range overlaps an existing overtime entry on {overlap.date} '
                        f'({overlap.start_time}–{overlap.end_time}).'
                    )
            elif date:
                ensure_untimed_day_cap(
                    OvertimeLog.objects.all(), 'Overtime', target_user.id, date,
                    serializer.validated_data['hours'],
                )
            instance = serializer.save(user=target_user)
        if impersonated:
            log_action(
                self.request.user,
                'create_for_user',
                description=f'Created overtime entry for user_id={target_user.pk}',
                obj=instance,
            )
        self.invalidate_related_cache()

    @staticmethod
    def _ensure_not_in_finalized_payroll(instance):
        try:
            from plugins.payroll.models import PayrollRunEntry
        except ImportError:
            return
        if PayrollRunEntry.objects.filter(
            source_kind='overtime', source_id=instance.pk, status='finalized',
        ).exists():
            from rest_framework.exceptions import ValidationError
            raise ValidationError(
                'This overtime entry belongs to finalized payroll and cannot be changed.'
            )

    def check_object_permissions(self, request, obj):
        super().check_object_permissions(request, obj)
        if (
            self.action in {'update', 'partial_update'}
            and obj.user_id != request.user.id
            and not (request.user.is_staff or request.user.is_superuser)
        ):
            raise PermissionDenied("Team leaders cannot edit a team member's overtime entry.")

    @transaction.atomic
    def perform_update(self, serializer):
        """Reset status to pending if record was approved and is being modified."""
        from rest_framework.exceptions import ValidationError
        from core.utils.time_overlap import ensure_untimed_day_cap, find_overlapping_entry

        obj = self.get_object()
        # Person lock first, as on create (audit 2026-11-17 M9), so a concurrent create or
        # edit of the same person cannot pass the overlap check at the same time.
        lock_person(obj.user_id)
        # Same row lock as delete (audit L5): a payroll finalize cannot slip in between the check and the save.
        # Work on the locked row: a decision may have landed since it was first read.
        obj = serializer.instance = OvertimeLog.objects.select_for_update().get(pk=obj.pk)
        self._ensure_not_in_finalized_payroll(obj)
        date = serializer.validated_data.get('date', obj.date)
        start_time = serializer.validated_data.get('start_time', obj.start_time)
        end_time = serializer.validated_data.get('end_time', obj.end_time)
        if date and start_time and end_time:
            overlap = find_overlapping_entry(
                OvertimeLog.objects.all(),
                obj.user_id, date, start_time, end_time,
                exclude_pk=obj.pk,
            )
            if overlap:
                raise ValidationError(
                    f'Time range overlaps an existing overtime entry on {overlap.date} '
                    f'({overlap.start_time}–{overlap.end_time}).'
                )
        elif date:  # every untimed edit: a rejected entry going back to pending counts again
            ensure_untimed_day_cap(
                OvertimeLog.objects.all(), 'Overtime', obj.user_id, date, obj.hours, exclude_pk=obj.pk,
            )
        reassign = {'requested_processing_period': None} if date != obj.date else {}
        if obj.status in ('approved', 'rejected'):  # an edit of a decided entry resubmits it (F8)
            # A resubmission restarts the SLA clock; the old deadline is not the TL's fault.
            serializer.save(
                status='pending', approved_by=None, approved_at=None, rejection_reason='',
                submitted_at=timezone.now(), **reassign,
            )
        else:
            serializer.save(**reassign)
        self.invalidate_related_cache()

    def perform_destroy(self, instance):
        """Block deletion if referenced by a PayrollRunEntry.

        Pending records are generally safe to delete because payroll defaults
        to only_approved_entries=True. However, if an admin sets
        only_approved_entries=False, pending records can be included in draft
        payroll runs. Deleting such a record would crash finalization
        (DoesNotExist) or corrupt finalized history (dangling source_id).

        The payroll import is guarded so core OT/standby deletion still works
        if the payroll plugin is ever uninstalled.

        Superuser deletes of non-pending records in a locked (past month or
        TL-closed approval period) are audit-logged for accountability.
        """
        from django.db import transaction

        with transaction.atomic():
            locked = OvertimeLog.objects.select_for_update().get(pk=instance.pk)
            self._ensure_not_in_finalized_payroll(locked)
            try:
                from plugins.payroll.models import PayrollRunEntry
            except ImportError:
                PayrollRunEntry = None
            if PayrollRunEntry is not None and PayrollRunEntry.objects.filter(
                source_kind='overtime', source_id=locked.pk
            ).exists():
                from rest_framework.exceptions import ValidationError
                raise ValidationError(
                    'Cannot delete this overtime entry — it is referenced by a '
                    'payroll run. Remove it from the payroll run first.'
                )
            user = self.request.user
            pk = locked.pk
            record_date = getattr(locked, 'date', None)
            was_locked_period = user.is_superuser and (
                not self._is_pending(locked)
                and (self._is_approval_period_locked(locked) or self._is_month_locked(locked))
            )
            locked._skip_notifications = getattr(instance, '_skip_notifications', False)
            locked.delete()
        self.invalidate_related_cache()
        if was_locked_period and user.is_superuser:
            try:
                from plugins.audit_log.signals import log_action
                log_action(
                    user,
                    'superuser_override_delete',
                    description=(
                        f'Superuser deleted OvertimeLog id={pk} from a locked '
                        f'period (date={record_date}).'
                    ),
                )
            except ImportError:
                pass

    @action(detail=False, methods=['post'])
    def bulk_delete(self, request):
        from core.mixins.permissions import parse_bulk_ids
        ids = parse_bulk_ids(request.data.get('ids'))
        try:
            from plugins.payroll.models import PayrollRunEntry
        except ImportError:
            return super().bulk_delete(request)
        scoped_ids = list(self.get_queryset().filter(id__in=ids).values_list('id', flat=True))
        if scoped_ids and PayrollRunEntry.objects.filter(
            source_kind='overtime', source_id__in=scoped_ids, status='finalized',
        ).exists():
            from rest_framework.exceptions import ValidationError
            raise ValidationError(
                'One or more overtime entries belong to finalized payroll and cannot be deleted.'
            )
        return super().bulk_delete(request)

    def perform_approve(self, obj, user):
        """Approve once while serializing concurrent transitions."""
        from django.db import transaction

        with transaction.atomic():
            locked = type(obj).objects.select_for_update().get(pk=obj.pk)
            self._ensure_not_in_finalized_payroll(locked)
            if locked.status != 'pending':
                from rest_framework.exceptions import ValidationError
                raise ValidationError(f'Only pending entries can be approved (current status: {locked.status}).')
            locked._skip_notifications = getattr(obj, '_skip_notifications', False)
            super().perform_approve(locked, user)
        obj.refresh_from_db()
        self.invalidate_related_cache()

    def perform_reject(self, obj, user, reason):
        """Reject once while serializing concurrent transitions."""
        from django.db import transaction

        with transaction.atomic():
            locked = type(obj).objects.select_for_update().get(pk=obj.pk)
            self._ensure_not_in_finalized_payroll(locked)
            if locked.status != 'pending':
                from rest_framework.exceptions import ValidationError
                raise ValidationError(f'Only pending entries can be rejected (current status: {locked.status}).')
            locked._skip_notifications = getattr(obj, '_skip_notifications', False)
            super().perform_reject(locked, user, reason)
        obj.refresh_from_db()
        self.invalidate_related_cache()

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        """
        Approve an overtime entry.
        """
        log = self.get_object()

        # Check if user can approve
        if not self._can_approve(request.user, log):
            return Response(
                {'error': 'You do not have permission to approve this entry.'},
                status=status.HTTP_403_FORBIDDEN
            )

        self.perform_approve(log, request.user)

        serializer = self.get_serializer(log)
        return Response(serializer.data)

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        """
        Reject an overtime entry.
        """
        log = self.get_object()

        # Check if user can reject
        if not self._can_approve(request.user, log):
            return Response(
                {'error': 'You do not have permission to reject this entry.'},
                status=status.HTTP_403_FORBIDDEN
            )

        serializer = OvertimeApprovalSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        rejection_reason = serializer.validated_data.get('rejection_reason', '')
        self.perform_reject(log, request.user, rejection_reason)

        serializer = self.get_serializer(log)
        return Response(serializer.data)

    @staticmethod
    def _carried_in_hours(user):
        """The user's own hours worked in an earlier month but processed this month.

        The summary is dated by work date, so these hours are outside it; the card
        shows them next to the total so nobody is surprised by the payroll figure.
        """
        from django.db.models import Sum
        from core.utils.timezone_local import business_today
        month = business_today().replace(day=1)
        carried = OvertimeLog.objects.filter(
            user=user, requested_processing_period=month, date__lt=month,
        ).exclude(status='rejected')
        return carried.aggregate(total=Sum('hours'))['total'] or 0

    @extend_schema(parameters=[OpenApiParameter(
        'user', int, description="Only this person's entries, within what the caller may see.",
    )])
    @action(detail=False, methods=['get'])
    def summary(self, request):
        """
        Get overtime summary for the current user or team.
        """
        from django.db.models import Sum

        queryset = self.filter_queryset(self.get_queryset())

        summary = {
            # Rejected hours are never worked time (item 87); they have their own figure.
            'total_hours': queryset.exclude(status='rejected').aggregate(total=Sum('hours'))['total'] or 0,
            'total_entries': queryset.count(),
            'approved_hours': queryset.filter(status='approved').aggregate(total=Sum('hours'))['total'] or 0,
            'pending_hours': queryset.filter(status='pending').aggregate(total=Sum('hours'))['total'] or 0,
            'rejected_hours': queryset.filter(status='rejected').aggregate(total=Sum('hours'))['total'] or 0,
            'carried_hours': self._carried_in_hours(request.user),
        }

        serializer = OvertimeSummarySerializer(data=summary)
        serializer.is_valid()

        return Response(serializer.data)

    @action(detail=False, methods=['get'])
    def preview(self, request):
        """What an entry would be paid, for the form's "Hours (auto-calculated)".

        Takes ``date``, ``start_time``, ``end_time`` and optionally ``exclude``
        (the entry being edited) and ``user`` (staff only). Counts the user's
        other entries on that day, so a second entry in the same hour shows its
        share of it. Nothing is saved.
        """
        from django.utils.dateparse import parse_date, parse_time
        from .paid_blocks import preview_share

        params = request.query_params
        work_date = parse_date(params.get('date', ''))
        start = parse_time(params.get('start_time', ''))
        end = parse_time(params.get('end_time', ''))
        if not (work_date and start and end):
            return Response(
                {'error': 'date, start_time and end_time are required (YYYY-MM-DD, HH:MM).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        exclude = params.get('exclude', '')
        target_user, _ = resolve_target_user(request.user, params.get('user'))
        hours, window_start, window_end = preview_share(
            target_user.id, work_date, start, end,
            exclude_pk=int(exclude) if exclude.isdigit() else None,
        )
        return Response({
            'hours': float(hours),
            'paid_window_start': window_start.isoformat(),
            'paid_window_end': window_end.isoformat(),
        })

    @action(detail=False, methods=['get', 'post'])
    def export(self, request):
        """Stream the full filtered overtime log queryset as CSV.

        Bypasses pagination entirely — the entire filtered set is streamed
        via ``StreamingHttpResponse`` + ``queryset.iterator()``. Filter
        parity with the list endpoint is preserved via
        ``self.filter_queryset(self.get_queryset())`` so all row-level
        scoping (PersonalOnlyFilterMixin, search, filterset) applies.

        CSV column shape is frozen: User, Date, Day, Start Time, End Time, Total
        Hours, Type, Client, Status, Evidence Type, Evidence, Reference Code,
        Description. Rows run by date (newest first), user, then start time.

        Hours are the entry's paid share: whole numbers without a decimal
        point, fractions (entries sharing a paid hour) kept.
        """
        from core.utils.csv_safe import csv_response
        from core.utils.hours import format_hours
        from core.utils.shift_order import OVERTIME_TYPE_LABEL, clock
        from django.db.models import F

        queryset = self.filter_queryset(self.get_queryset()).select_related('user', 'client').order_by(
            '-date', 'user_id', F('start_time').asc(nulls_first=True), 'id')

        if request.method == 'POST':
            raw_ids = request.data.get('ids') if hasattr(request.data, 'get') else None
            if not isinstance(raw_ids, list) or not raw_ids or any(
                isinstance(x, bool) or not isinstance(x, int) or x <= 0 or x > 2**63 - 1
                for x in raw_ids
            ):
                return Response({'detail': 'Invalid ids parameter.'}, status=status.HTTP_400_BAD_REQUEST)
            parsed_ids = list(dict.fromkeys(raw_ids))
            if len(parsed_ids) > 1000:
                return Response(
                    {'detail': 'Too many ids requested (max 1000).'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            queryset = queryset.filter(pk__in=parsed_ids)
        else:
            ids_param = request.query_params.get('ids')
            if ids_param is not None:
                raw_tokens = [part.strip() for part in ids_param.split(',')]
                if not raw_tokens or any(
                    not (tok.isascii() and tok.isdigit() and len(tok) <= 19)
                    or int(tok) <= 0
                    or int(tok) > 2**63 - 1
                    for tok in raw_tokens
                ):
                    return Response({'detail': 'Invalid ids parameter.'}, status=status.HTTP_400_BAD_REQUEST)
                parsed_ids = list(dict.fromkeys(int(tok) for tok in raw_tokens))
                if len(parsed_ids) > 1000:
                    return Response(
                        {'detail': 'Too many ids requested (max 1000).'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                queryset = queryset.filter(pk__in=parsed_ids)

        header = [
            'User', 'Date', 'Day', 'Start Time', 'End Time', 'Total Hours', 'Type', 'Client',
            'Status', 'Evidence Type', 'Evidence', 'Reference Code', 'Description',
        ]

        def rows():
            for ot in queryset.iterator(chunk_size=1000):
                if ot.evidence_type == 'ticket' and ot.ticket_references:
                    refs = ', '.join(ot.ticket_references)
                    evidence_col = ot.evidence or refs
                    ref_code_col = ot.reference_code or refs
                else:
                    evidence_col = ot.evidence or ''
                    ref_code_col = ot.reference_code or ''
                yield (
                    ot.user.username if ot.user else '',
                    ot.date.strftime('%d/%m/%Y') if ot.date else '',
                    ot.date.strftime('%A') if ot.date else '',
                    clock(ot.start_time),
                    clock(ot.end_time),
                    format_hours(ot.hours),
                    OVERTIME_TYPE_LABEL,
                    ot.client.name if ot.client else '',
                    ot.status,
                    ot.evidence_type or '',
                    evidence_col,
                    ref_code_col,
                    ot.description or '',
                )

        return csv_response('overtime_logs.csv', header, rows())

    @action(detail=False, methods=['get'])
    def team_logs(self, request):
        """
        Get overtime entries for the requester's team.
        Team members gain read-only visibility; staff/HR/TLs retain broader scopes.
        """
        user = request.user

        if not (user.is_staff or user.is_superuser or (has_team_leader_role(user))):
            return Response(
                {'error': 'Only team leaders can access this endpoint.'},
                status=status.HTTP_403_FORBIDDEN
            )

        # workspace_ids is optional for team_logs; when omitted, all team members' entries are returned
        queryset = OvertimeLog.objects.all().select_related('user', 'client', 'approved_by').prefetch_related('user__profile__team_memberships__team', 'user__profile__tech_assignments__tech', 'user__profile__tech_assignments__level')

        queryset = self._filter_owned_by_leader(queryset, user)

        # Apply filters from query params (using DjangoFilterBackend logic manually for actions)
        status_filter = request.query_params.get('status')
        client_filter = request.query_params.get('client')
        from core.utils.admin_logs import optional_iso_date

        date_filter = optional_iso_date(request.query_params, 'date')

        if status_filter:
            queryset = queryset.filter(status=status_filter)
        if client_filter:
            queryset = queryset.filter(client_id=client_filter)
        if date_filter:
            queryset = queryset.filter(date=date_filter)

        # Handle pagination
        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)

        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'])
    def team_pending(self, request):
        """
        Get pending overtime entries for TL's team members.
        Only accessible by team leaders and above.
        """
        user = request.user

        # Check if user is TL or above
        if not (user.is_staff or user.is_superuser or (has_team_leader_role(user))):
            return Response(
                {'error': 'Only team leaders can access this endpoint.'},
                status=status.HTTP_403_FORBIDDEN
            )

        # workspace_ids is optional for team_pending; when omitted, all team members' pending entries are returned
        # Get base queryset
        queryset = OvertimeLog.objects.all().select_related('user', 'client', 'approved_by').prefetch_related('user__profile__team_memberships__team', 'user__profile__tech_assignments__tech', 'user__profile__tech_assignments__level').filter(status='pending')

        try:
            queryset = self._filter_owned_by_leader(queryset, user)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        # Apply additional filters from query params
        from core.utils.admin_logs import optional_iso_date

        date_from = optional_iso_date(request.query_params, 'date_from')
        date_to = optional_iso_date(request.query_params, 'date_to')

        if date_from:
            queryset = queryset.filter(date__gte=date_from)
        if date_to:
            queryset = queryset.filter(date__lte=date_to)

        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'])
    def team_pending_months(self, request):
        """
        Return months that contain pending overtime entries for the TL's team.
        Used by the approval dashboard to jump to months with pending items.
        Returns: [{ "month": "2026-01-01", "count": 5 }, ...] sorted ascending.
        """
        user = request.user
        if not (user.is_staff or user.is_superuser or (has_team_leader_role(user))):
            return Response(
                {'error': 'Only team leaders can access this endpoint.'},
                status=status.HTTP_403_FORBIDDEN
            )

        queryset = OvertimeLog.objects.filter(status='pending')
        try:
            queryset = self._filter_owned_by_leader(queryset, user)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        months = (
            queryset
            .annotate(month=TruncMonth('date'))
            .values('month')
            .annotate(count=Count('id'))
            .order_by('month')
        )
        return Response([
            {'month': m['month'].isoformat(), 'count': m['count']}
            for m in months
        ])

    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def admin_logs(self, request):
        """
        Get all overtime logs in the system.
        Accessible by staff/superusers and HR (read-only GET, matching the
        /admin/overtime-logs page guard: SuperuserRoute admits staff admins
        and HR). Bypasses personal privacy filters enforced on the standard
        list endpoint.
        """
        from core.mixins.permissions import has_hr_role

        user = request.user
        if not (user.is_superuser or user.is_staff or has_hr_role(user)):
            return Response(
                {'error': 'Only staff admins or HR can access this endpoint.'},
                status=status.HTTP_403_FORBIDDEN
            )

        queryset = OvertimeLog.objects.all().select_related('user', 'client', 'approved_by').prefetch_related('user__profile__team_memberships__team', 'user__profile__tech_assignments__tech', 'user__profile__tech_assignments__level')

        # Apply filters from query params (same as team_logs)
        status_filter = request.query_params.get('status')
        client_filter = request.query_params.get('client')
        from core.utils.admin_logs import optional_iso_date

        date_filter = optional_iso_date(request.query_params, 'date')

        if client_filter:
            queryset = queryset.filter(client_id=client_filter)
        if date_filter:
            queryset = queryset.filter(date=date_filter)

        from core.utils.admin_logs import filter_admin_logs, status_counts

        queryset = filter_admin_logs(queryset, request.query_params, ['user__username', 'user__first_name', 'user__last_name', 'description', 'client__name', 'reference_code'])
        counts = status_counts(queryset)
        if status_filter:
            queryset = queryset.filter(status=status_filter)

        # Handle pagination
        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            response = self.get_paginated_response(serializer.data)
            response.data['status_counts'] = counts
            return response

        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)
