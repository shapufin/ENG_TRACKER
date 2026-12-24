from rest_framework import viewsets, filters, status, permissions
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from django_filters.rest_framework import DjangoFilterBackend
from django.db.models import Count
from django.utils import timezone
from django.db.models.functions import TruncMonth
from django.db import transaction
from core.utils.row_lock import lock_person
from core.pagination import LargeResultsPagination
from core.mixins.cache import CacheInvalidationMixin
from core.mixins.permissions import (
    HbprBlockedMixin,
    HrOnlyBlockedMixin,
    SuperuserPermissionMixin,
    PersonalOnlyFilterMixin,
    BulkActionMixin,
    HRReadOnlyMixin,
    MonthlyLockMixin,
    has_team_leader_role,
    resolve_target_user,
)
from apps.leave_management.services.pm_privacy import leave_visibility
from .models import StandbyLog, StandbyPattern
try:
    from plugins.notifications.idempotency import IdempotentCreateMixin
except ImportError:
    class IdempotentCreateMixin:
        """No-op fallback when the notifications plugin is not installed."""
        pass
from .serializers import (
    StandbyLogSerializer,
    StandbyLogCreateSerializer,
    StandbyLogUpdateSerializer,
    StandbyLogApprovalSerializer,
    StandbyPatternSerializer,
)


class StandbyPatternViewSet(HbprBlockedMixin, HrOnlyBlockedMixin, CacheInvalidationMixin, SuperuserPermissionMixin, viewsets.ModelViewSet):
    """
    ViewSet for StandbyPattern model.
    
    Manages recurring standby patterns for automated scheduling.
    """
    queryset = StandbyPattern.objects.all().select_related('user', 'deleted_by')
    serializer_class = StandbyPatternSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ['user__username', 'name']
    filterset_fields = ['recurrence_type', 'is_active', 'user']

    def get_queryset(self):
        """A pattern is personal: only its owner (and staff) reaches it."""
        queryset = super().get_queryset()
        user = self.request.user
        if user.is_staff or user.is_superuser:
            return queryset
        return queryset.filter(user=user)

    def perform_create(self, serializer):
        """Set the user automatically on creation. Staff may target active users."""
        from plugins.audit_log.signals import log_action

        target_user, impersonated = resolve_target_user(
            self.request.user, self.request.data.get('user')
        )
        instance = serializer.save(user=target_user)
        if impersonated:
            log_action(
                self.request.user,
                'create_for_user',
                description=f'Created standby pattern for user_id={target_user.pk}',
                obj=instance,
            )
        self.invalidate_related_cache()
    
    def perform_update(self, serializer):
        """Override to add cache invalidation."""
        serializer.save()
        self.invalidate_related_cache()

    def perform_destroy(self, instance):
        """Override to add cache invalidation."""
        instance.delete()
        self.invalidate_related_cache()


class StandbyLogViewSet(HbprBlockedMixin, HrOnlyBlockedMixin, IdempotentCreateMixin, SuperuserPermissionMixin, HRReadOnlyMixin, PersonalOnlyFilterMixin, MonthlyLockMixin, BulkActionMixin, viewsets.ModelViewSet):
    """
    ViewSet for StandbyLog model.
    
    Provides CRUD operations and approval workflow for standby entries.
    Compatible with Analytics plugin (pending→scheduled, approved→completed).
    """
    # The team calendar shows who is on standby (work coverage), not pay data.
    calendar_peer_visible = True
    idempotency_endpoint = 'standby'
    # `admin_logs` documents HR read access and guards itself with
    # `has_hr_role`; the mixin must let pure HR reach it (SAFE_METHODS only).
    hr_read_actions = {'admin_logs'}
    allow_staff_global_view = False
    staff_global_view_actions = {'approve', 'reject', 'bulk_approve', 'bulk_reject', 'bulk_delete', 'team_pending', 'team_logs', 'admin_logs', 'export'}
    queryset = StandbyLog.objects.all().select_related('user', 'approved_by', 'pattern').prefetch_related('user__profile__team_memberships__team', 'user__profile__tech_assignments__tech', 'user__profile__tech_assignments__level')
    serializer_class = StandbyLogSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ['user__username', 'user__first_name', 'user__last_name', 'description', 'evidence']
    filterset_fields = ['status', 'date', 'pattern', 'user']
    pagination_class = LargeResultsPagination
    
    def get_queryset(self):
        """Personal page: only current user's logs unless workspace_ids provided."""
        if self.action in {'team_logs', 'team_pending', 'approve', 'reject', 'bulk_approve', 'bulk_reject', 'bulk_delete'}:
            return self.queryset

        return super().get_queryset()

    def _note_readers(self):
        """Whose standby notes a peer-calendar read may show; ``None`` means everyone's."""
        if not self._peers_visible_in_calendar():
            return None
        visibility = leave_visibility(self.request.user)
        # A Project Manager pairing is not a reason to read standby notes.
        return None if visibility is None else visibility[0] - visibility[1]

    def filter_queryset(self, queryset):
        readers = self._note_readers()
        if readers is not None and self.request.query_params.get('search') \
                and queryset.exclude(user_id__in=readers).exists():
            # The search may not reveal a hidden note either.
            self.search_fields = ['user__username', 'user__first_name', 'user__last_name']
        return super().filter_queryset(queryset)

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['note_readers'] = self._note_readers()
        return context

    def get_serializer_class(self):
        """Return appropriate serializer based on action."""
        if self.action == 'create':
            return StandbyLogCreateSerializer
        if self.action in ['update', 'partial_update']:
            return StandbyLogUpdateSerializer
        return StandbyLogSerializer
    
    def perform_create(self, serializer):
        """Set the user automatically on creation. Staff may target active users."""
        from rest_framework.exceptions import ValidationError
        from core.utils.time_overlap import find_overlapping_entry
        from plugins.audit_log.signals import log_action

        target_user, impersonated = resolve_target_user(
            self.request.user, self.request.data.get('user')
        )
        self._ensure_pattern_belongs_to(serializer.validated_data.get('pattern'), target_user.id)
        date = serializer.validated_data.get('date')
        start_time = serializer.validated_data.get('start_time')
        end_time = serializer.validated_data.get('end_time')
        with transaction.atomic():
            lock_person(target_user.pk)  # lock first, then check and write (audit M6)
            if date and start_time and end_time:
                overlap = find_overlapping_entry(
                    StandbyLog.objects.all(),
                    target_user.id, date, start_time, end_time,
                )
                if overlap:
                    raise ValidationError(
                        f'Time range overlaps an existing standby entry on {overlap.date} '
                        f'({overlap.start_time}–{overlap.end_time}).'
                    )
            if date and not (start_time and end_time):
                self._ensure_untimed_day_cap(target_user.id, date, serializer.validated_data['hours'])
            instance = serializer.save(user=target_user)
            # Attach M2M clients if provided — read from serializer.validated_data
            # which has been validated by validate_client_ids (existence check).
            # serializer.save() passes a copy to create(), so validated_data is intact.
            client_ids = serializer.validated_data.get('client_ids')
            if client_ids:
                instance.clients.set(client_ids)
        if impersonated:
            log_action(
                self.request.user,
                'create_for_user',
                description=f'Created standby entry for user_id={target_user.pk}',
                obj=instance,
            )
        self.invalidate_related_cache()

    @staticmethod
    def _ensure_untimed_day_cap(user_id, date, hours, exclude_pk=None):
        """Entries without times skip the overlap rule, so cap their hours per user and day at 24."""
        from django.db.models import Sum
        from rest_framework.exceptions import ValidationError

        others = (
            StandbyLog.objects.filter(user_id=user_id, date=date, start_time__isnull=True)
            .exclude(status='rejected')
            .exclude(pk=exclude_pk)
            .aggregate(total=Sum('hours'))['total']
            or 0
        )
        if others + hours > 24:
            raise ValidationError(
                {'hours': f'Standby entries without times cannot exceed 24 hours on {date} '
                          f'({others} already recorded).'}
            )

    @staticmethod
    def _ensure_pattern_belongs_to(pattern, user_id):
        from rest_framework.exceptions import ValidationError

        if pattern is not None and pattern.user_id != user_id:
            raise ValidationError({'pattern': 'This standby pattern belongs to another user.'})

    @staticmethod
    def _ensure_not_in_finalized_payroll(instance):
        try:
            from plugins.payroll.models import PayrollRunEntry
        except ImportError:
            return
        if PayrollRunEntry.objects.filter(
            source_kind='standby', source_id=instance.pk, status='finalized',
        ).exists():
            from rest_framework.exceptions import ValidationError
            raise ValidationError(
                'This standby entry belongs to finalized payroll and cannot be changed.'
            )

    def check_object_permissions(self, request, obj):
        super().check_object_permissions(request, obj)
        if (
            self.action in {'update', 'partial_update', 'make_full_day'}
            and obj.user_id != request.user.id
            and not (request.user.is_staff or request.user.is_superuser)
        ):
            raise PermissionDenied("Team leaders cannot edit a team member's standby entry.")

    @transaction.atomic
    def perform_update(self, serializer):
        """Reset status to pending if record was approved and is being modified."""
        from rest_framework.exceptions import ValidationError
        from core.utils.time_overlap import find_overlapping_entry

        obj = self.get_object()
        # Person lock, then the row lock, as overtime does (audit 2026-11-17 M9, and the
        # 2026-11-16 L5 fix that only reached overtime): no concurrent create can pass the
        # overlap check and no payroll finalize can slip in before the save.
        lock_person(obj.user_id)
        StandbyLog.objects.select_for_update().get(pk=obj.pk)
        self._ensure_not_in_finalized_payroll(obj)
        self._ensure_pattern_belongs_to(serializer.validated_data.get('pattern'), obj.user_id)
        date = serializer.validated_data.get('date', obj.date)
        start_time = serializer.validated_data.get('start_time', obj.start_time)
        end_time = serializer.validated_data.get('end_time', obj.end_time)
        if date and start_time and end_time:
            overlap = find_overlapping_entry(
                StandbyLog.objects.all(),
                obj.user_id, date, start_time, end_time,
                exclude_pk=obj.pk,
            )
            if overlap:
                raise ValidationError(
                    f'Time range overlaps an existing standby entry on {overlap.date} '
                    f'({overlap.start_time}–{overlap.end_time}).'
                )
        if date and not (start_time and end_time):
            self._ensure_untimed_day_cap(
                obj.user_id, date, serializer.validated_data['hours'], exclude_pk=obj.pk,
            )
        reassign = {'requested_processing_period': None} if date != obj.date else {}
        if obj.status in ('approved', 'rejected'):  # an edit of a decided entry resubmits it (F8)
            # A resubmission restarts the SLA clock; the old deadline is not the TL's fault.
            instance = serializer.save(
                status='pending', approved_by=None, approved_at=None, rejection_reason='',
                submitted_at=timezone.now(), **reassign,
            )
        else:
            instance = serializer.save(**reassign)
        # Update M2M clients if provided — read from serializer.validated_data
        # which has been validated by validate_client_ids (existence check).
        client_ids = serializer.validated_data.get('client_ids')
        if client_ids is not None:
            instance.clients.set(client_ids)
        self.invalidate_related_cache()

    def _ensure_may_merge(self, user, block):
        """A merge edits one block and removes the others, so both lock rules apply."""
        self._assert_year_open(block)
        locked_period = self._is_approval_period_locked(block) or self._is_month_locked(block)
        removal_locked = not user.is_superuser and not self._is_pending(block)
        edit_locked = not (user.is_staff or user.is_superuser)
        if locked_period and (removal_locked or edit_locked):
            raise PermissionDenied('This day is in a finalized or past period and cannot be changed.')

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def make_full_day(self, request, pk=None):
        """Turn the day's standby blocks into one 00:00-00:00 (24h) block.

        Stretching the blocks instead would not do: each rounds up to whole
        hours on its own, so two of them can add up to 25.
        """
        from datetime import date as date_type, time
        from rest_framework.exceptions import ValidationError
        from core.utils.time_overlap import find_overlapping_entry

        target = self.get_object()
        if target.status == 'rejected':
            raise ValidationError('A rejected entry cannot be made into a full day.')
        lock_person(target.user_id)
        blocks = list(
            StandbyLog.objects.select_for_update()
            .filter(user_id=target.user_id, date=target.date)
            .exclude(status='rejected')
            .order_by('start_time', 'pk')
        )
        midnight = time(0)
        if len(blocks) == 1 and blocks[0].start_time == blocks[0].end_time == midnight:
            raise ValidationError('This day is already 24 hours.')
        for block in blocks:
            self._ensure_may_merge(request.user, block)
            self._ensure_not_in_finalized_payroll(block)
            times = block.start_time, block.end_time
            if all(t is not None for t in times) and midnight != times[1] <= times[0]:
                raise ValidationError(
                    'A block on this day runs past midnight. Edit it to end at 00:00 first.'
                )

        # The latest processing period wins, so late hours never move to an earlier month.
        keeper = max(blocks, key=lambda b: b.requested_processing_period or date_type.min)
        others = [b for b in blocks if b.pk != keeper.pk]
        overlap = find_overlapping_entry(
            StandbyLog.objects.exclude(pk__in=[b.pk for b in blocks]),
            target.user_id, target.date, midnight, midnight,
        )
        if overlap:
            raise ValidationError(
                f'Time range overlaps an existing standby entry on {overlap.date} '
                f'({overlap.start_time}–{overlap.end_time}).'
            )
        try:
            from plugins.payroll.models import PayrollRunEntry
        except ImportError:
            PayrollRunEntry = None
        if others and PayrollRunEntry is not None and PayrollRunEntry.objects.filter(
            source_kind='standby', source_id__in=[b.pk for b in others],
        ).exists():
            raise ValidationError(
                'A block on this day is in a payroll run. Remove it from the run first.'
            )

        def joined(field):
            return '; '.join(dict.fromkeys(filter(None, (getattr(b, field) for b in blocks))))

        keeper.description, keeper.evidence = joined('description'), joined('evidence')
        client_ids = {c for b in blocks for c in b.clients.values_list('pk', flat=True)}
        if any(b.status != 'pending' for b in blocks):  # changed decided hours are resubmitted
            keeper.status, keeper.approved_by, keeper.approved_at = 'pending', None, None
            keeper.rejection_reason, keeper.submitted_at = '', timezone.now()
        for block in others:
            block._skip_notifications = True
            block.delete()
        keeper.start_time = keeper.end_time = midnight
        keeper.save()
        keeper.clients.set(client_ids)
        self.invalidate_related_cache()
        return Response(StandbyLogSerializer(keeper).data)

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
            locked = StandbyLog.objects.select_for_update().get(pk=instance.pk)
            self._ensure_not_in_finalized_payroll(locked)
            try:
                from plugins.payroll.models import PayrollRunEntry
            except ImportError:
                PayrollRunEntry = None
            if PayrollRunEntry is not None and PayrollRunEntry.objects.filter(
                source_kind='standby', source_id=locked.pk
            ).exists():
                from rest_framework.exceptions import ValidationError
                raise ValidationError(
                    'Cannot delete this standby entry — it is referenced by a '
                    'payroll run. Remove it from the payroll run first.'
                )
            user = self.request.user
            pk = locked.pk
            record_date = getattr(locked, 'date', None)
            was_locked_period = (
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
                        f'Superuser deleted StandbyLog id={pk} from a locked '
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
            source_kind='standby', source_id__in=scoped_ids, status='finalized',
        ).exists():
            from rest_framework.exceptions import ValidationError
            raise ValidationError(
                'One or more standby entries belong to finalized payroll and cannot be deleted.'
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

    @action(detail=False, methods=['get', 'post'])
    def export(self, request):
        """Stream the full filtered standby log queryset as CSV.

        Bypasses pagination entirely — the entire filtered set is streamed
        via ``StreamingHttpResponse`` + ``queryset.iterator()``. Filter
        parity with the list endpoint is preserved via
        ``self.filter_queryset(self.get_queryset())`` so all row-level
        scoping (PersonalOnlyFilterMixin, search, filterset) applies.

        CSV column shape is frozen: User, Date, Day, Start Time, End Time, Total
        Hours, Type, Status, Description, Evidence. One row per stored segment,
        by date (newest first) and user, in ``core.utils.shift_order`` order.

        User column uses ``user.get_full_name()`` to match
        ``StandbyLogSerializer.user_name`` (source='user.get_full_name').
        Hours are serialized to match ``String(Number(l.hours))`` from the
        frontend rowMapper: ``StandbyLogSerializer`` returns the raw
        DecimalField as a string (e.g. "1.50"), and the frontend converts
        via ``Number()`` then ``String()`` — stripping trailing zeros and
        rendering whole numbers without a decimal point.
        """
        import csv
        from core.utils.csv_safe import csv_safe
        from core.utils.shift_order import STANDBY_TYPE_LABEL, clock, standby_order_by
        import io
        from django.http import StreamingHttpResponse

        queryset = self.filter_queryset(self.get_queryset()).select_related('user')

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

        def _format_hours(value) -> str:
            """Match JS ``String(Number(value))`` behavior."""
            if value is None:
                return '0'
            hours = float(value)
            return str(int(hours)) if hours == int(hours) else str(hours)

        def csv_generator():
            # UTF-8 BOM for Excel compatibility (non-ASCII usernames).
            yield '\ufeff'
            buffer = io.StringIO()
            writer = csv.writer(buffer)
            writer.writerow([
                'User', 'Date', 'Day', 'Start Time', 'End Time', 'Total Hours', 'Type', 'Status',
                'Description', 'Evidence',
            ])
            yield buffer.getvalue()
            buffer.seek(0)
            buffer.truncate()
            ordered = queryset.order_by('-date', 'user_id', *standby_order_by(), 'id')
            for sb in ordered.iterator(chunk_size=1000):
                writer.writerow([csv_safe(v) for v in (
                    (sb.user.get_full_name() or sb.user.username) if sb.user else '',
                    sb.date.strftime('%d/%m/%Y') if sb.date else '',
                    sb.date.strftime('%A') if sb.date else '',
                    clock(sb.start_time),
                    clock(sb.end_time),
                    _format_hours(sb.hours),
                    STANDBY_TYPE_LABEL,
                    sb.status,
                    sb.description or '',
                    sb.evidence or '',
                )])
                yield buffer.getvalue()
                buffer.seek(0)
                buffer.truncate()

        response = StreamingHttpResponse(csv_generator(), content_type='text/csv')
        response['Content-Disposition'] = 'attachment; filename="standby_logs.csv"'
        return response

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        """
        Approve a standby entry.
        """
        log = self.get_object()
        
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
        Reject a standby entry.
        """
        log = self.get_object()
        
        if not self._can_approve(request.user, log):
            return Response(
                {'error': 'You do not have permission to reject this entry.'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        serializer = StandbyLogApprovalSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        rejection_reason = serializer.validated_data.get('rejection_reason', '')
        self.perform_reject(log, request.user, rejection_reason)
        
        serializer = self.get_serializer(log)
        return Response(serializer.data)
    
    @action(detail=False, methods=['get'])
    def summary(self, request):
        """
        Get standby summary for the current user or team.
        """
        from django.db.models import Sum

        queryset = self.get_queryset()

        summary = {
            'total_hours': queryset.aggregate(total=Sum('hours'))['total'] or 0,
            'total_entries': queryset.count(),
            'approved_hours': queryset.filter(status='approved').aggregate(total=Sum('hours'))['total'] or 0,
            'pending_hours': queryset.filter(status='pending').aggregate(total=Sum('hours'))['total'] or 0,
            'rejected_hours': queryset.filter(status='rejected').aggregate(total=Sum('hours'))['total'] or 0,
        }

        return Response(summary)

    @action(detail=False, methods=['get'])
    def team_pending(self, request):
        """
        Get pending standby logs for TL's team members.
        Only accessible by team leaders and above.
        """
        user = request.user

        if not (user.is_staff or user.is_superuser or (has_team_leader_role(user))):
            return Response(
                {'error': 'Only team leaders can access this endpoint.'},
                status=status.HTTP_403_FORBIDDEN
            )

        queryset = StandbyLog.objects.all().select_related('user', 'approved_by', 'pattern').prefetch_related('user__profile__team_memberships__team', 'user__profile__tech_assignments__tech', 'user__profile__tech_assignments__level', 'clients').filter(status='pending')

        try:
            queryset = self._filter_owned_by_leader(queryset, user)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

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
        Return months that contain pending standby logs for the TL's team.
        Used by the approval dashboard to jump to months with pending items.
        Returns: [{ "month": "2026-01-01", "count": 5 }, ...] sorted ascending.
        """
        user = request.user
        if not (user.is_staff or user.is_superuser or (has_team_leader_role(user))):
            return Response(
                {'error': 'Only team leaders can access this endpoint.'},
                status=status.HTTP_403_FORBIDDEN
            )

        queryset = StandbyLog.objects.filter(status='pending')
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

    @action(detail=False, methods=['get'])
    def team_logs(self, request):
        """
        Get standby entries for the requester's team.
        Team members gain read-only visibility; staff/HR/TLs retain broader scopes.
        """
        user = request.user

        if not (user.is_staff or user.is_superuser or (has_team_leader_role(user))):
            return Response(
                {'error': 'Only team leaders can access this endpoint.'},
                status=status.HTTP_403_FORBIDDEN
            )

        queryset = StandbyLog.objects.all().select_related('user', 'approved_by', 'pattern').prefetch_related('user__profile__team_memberships__team', 'user__profile__tech_assignments__tech', 'user__profile__tech_assignments__level', 'clients')

        queryset = self._filter_owned_by_leader(queryset, user)

        from core.utils.admin_logs import optional_iso_date

        status_filter = request.query_params.get('status')
        date_filter = optional_iso_date(request.query_params, 'date')

        if status_filter:
            queryset = queryset.filter(status=status_filter)
        if date_filter:
            queryset = queryset.filter(date=date_filter)

        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)

        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def admin_logs(self, request):
        """
        Get all standby logs in the system.
        Accessible by staff/superusers and HR (read-only GET, matching the
        /admin/standby-logs page guard: SuperuserRoute admits staff admins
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

        queryset = StandbyLog.objects.all().select_related('user', 'approved_by', 'pattern').prefetch_related('user__profile__team_memberships__team', 'user__profile__tech_assignments__tech', 'user__profile__tech_assignments__level', 'clients')

        # Apply filters from query params
        from core.utils.admin_logs import filter_admin_logs, optional_iso_date, status_counts

        status_filter = request.query_params.get('status')
        date_filter = optional_iso_date(request.query_params, 'date')

        if date_filter:
            queryset = queryset.filter(date=date_filter)


        queryset = filter_admin_logs(queryset, request.query_params, ['user__username', 'user__first_name', 'user__last_name', 'description', 'evidence'])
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
