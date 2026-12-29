"""Event-logging endpoints: meetings, idle flags, review deliveries, absences, survey."""

from datetime import date

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Avg, Case, Count, F, Q, Sum, TextField, When
from django.utils import timezone
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from core.mixins.permissions import PluginPermissionMixin


from ..csv_export import CsvExportMixin
from ..meeting_access import (
    can_read_shared_meeting,
    confirmed_reader,
    give_squad_minutes,
    grant_to,
    paired_reader,
    pm_note_error,
)
from ..meeting_live import closed_year_error, discard_error, refuse_closed_year
from ..meeting_plans import check_manager
from ..meeting_types import MEETING_TYPES, definition_of
from ..names import display_name
from ..scope import scoreable_member_ids
from ..models import (
    Absence,
    EngagementSurveyResponse,
    IdleFlag,
    IdleStatusUpdate,
    Meeting,
    MeetingShare,
    ReviewDelivery,
    ScorecardMonthSnapshot,
)
from .. import meeting_release
from ..serializers import (
    AbsenceSerializer,
    EngagementSurveyResponseSerializer,
    IdleFlagSerializer,
    IdleStatusUpdateSerializer,
    MeetingSerializer,
    ReviewDeliverySerializer,
)
from core.mixins.permissions import is_staff_user
from core.mixins.viewer_scope import HbprScopedQuerysetMixin
from core.utils.row_lock import lock_person
from core.utils.timezone_local import business_today


class TemplateMeetingConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = 'This meeting is edited on its own page, not here.'
    default_code = 'template_meeting'


class MeetingViewSet(CsvExportMixin, HbprScopedQuerysetMixin, PluginPermissionMixin, viewsets.ModelViewSet):
    """1-on-1s, Manager syncs, and team meetings — a TL only ever manages
    their own (organizer=request.user); staff see everything."""
    plugin_name = 'tl_scorecard'
    serializer_class = MeetingSerializer
    csv_filename = 'meetings'
    csv_exclude = ('notes', 'template_version')

    hbpr_leader_field = 'organizer'
    hbpr_member_field = 'counterparty'
    hbpr_member_nullable = True
    # Employee one-on-ones are never part of the HBPR slice. The exclusion applies
    # to the HBPR branch only, so a TL who is also an HBPR still reads their own
    # one-on-ones via `own_q`.
    # Nor is a squad report before its deadline released it.
    hbpr_exclude = ~Q(meeting_type='one_on_one') & ~Q(release_due_at__isnull=False, finalised_at__isnull=True)

    search_fields = (
        'counterparty__first_name', 'counterparty__last_name', 'readable_summary',
    )
    private_search_fields = ('notes', 'pm_note')

    def base_queryset(self):
        meeting_release.release_due()
        meetings = Meeting.objects.select_related(
            'organizer', 'counterparty', 'recorded_by', 'team',
        ).prefetch_related('attendees__user')
        # What a search may match: nobody finds words in a copy they are not given.
        user = self.request.user
        readable = F('shared_summary')
        if not is_staff_user(user):
            readable = Case(
                When(Q(release_due_at__isnull=True) | Q(organizer=user), then=F('shared_summary')),
                default=F('final_summary'), output_field=TextField())
        meetings = meetings.annotate(readable_summary=readable)
        if self.action == 'list':
            # Large texts that MeetingSerializer never reads.
            meetings = meetings.defer('header', 'sections', 'published_minutes', 'partner_summary')
        return meetings

    def own_q(self, user):
        return Q(organizer=user)

    def get_object(self):
        meeting = super().get_object()
        # These writes know nothing of the revision, so they would overwrite live text.
        if meeting.template_version and self.action in ('update', 'partial_update', 'share', 'destroy'):
            raise TemplateMeetingConflict()
        return meeting

    def perform_create(self, serializer):
        refuse_closed_year(serializer.validated_data["occurred_on"])
        meeting_type = serializer.validated_data.get('meeting_type')
        counterparty = serializer.validated_data.get('counterparty')
        if meeting_type == 'team_meeting':
            # One squad per leader, with minutes; the old form only knew a meeting per team.
            raise ValidationError({'meeting_type': 'Start a squad meeting from its own page.'})
        if meeting_type in ('one_on_one', 'tl_sync') and counterparty is None:
            raise ValidationError({'counterparty': 'Required for 1-on-1 and TL-sync meetings.'})
        if not is_staff_user(self.request.user):
            if meeting_type == 'one_on_one' and counterparty.id not in scoreable_member_ids(self.request.user):
                raise ValidationError({'counterparty': 'You can only hold 1-on-1s with your own team members.'})
            if meeting_type == 'tl_sync':
                try:
                    check_manager(self.request.user, counterparty)
                except DjangoValidationError as exc:
                    raise ValidationError(exc.message_dict) from exc
        serializer.save(organizer=self.request.user, recorded_by=self.request.user)

    @transaction.atomic
    def perform_update(self, serializer):
        # The create-time checks (counterparty must be a team member, team
        # required, ...) depend on these three fields, so they are fixed after create.
        instance = self._locked(serializer.instance)
        refuse_closed_year(instance.occurred_on)
        proposed_date = serializer.validated_data.get('occurred_on', instance.occurred_on)
        if proposed_date != instance.occurred_on:
            refuse_closed_year(proposed_date)
        serializer.instance = instance
        for field in ('meeting_type', 'counterparty', 'team'):
            if field in serializer.validated_data and                     serializer.validated_data[field] != getattr(instance, field):
                raise ValidationError({field: 'This cannot change after the meeting is created.'})
        extra = {}
        if (instance.meeting_type == 'team_meeting' and instance.notes_published_at is None
                and (serializer.validated_data.get('notes') or '').strip()):
            extra['notes_published_at'] = timezone.now()
        serializer.save(**extra)

    def destroy(self, request, *args, **kwargs):
        # Read outside the transaction: reading releases what is due, which locks its leader.
        found = self.get_object()
        with transaction.atomic():
            meeting = self._locked(found)
            error = discard_error(meeting)
            if error:
                return Response({'detail': error}, status=status.HTTP_409_CONFLICT)
            meeting.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'])
    def share(self, request, pk=None):
        """Publish a summary for the other side: the employee, the Manager or the squad.

        `notes` and `pm_note` are never part of it. Squad minutes also reach the paired
        Project Manager, whom `expected_reader_id` must name (owner ruling, 2026-12-28)."""
        meeting = self.get_object()  # outside the transaction, as in `destroy`
        with transaction.atomic():
            lock_person(meeting.organizer_id)  # their pairing stays as it is until this is saved
            meeting = self._locked(meeting)
            refuse_closed_year(meeting.occurred_on)
            summary = (request.data.get('summary') or '').strip()
            if not summary:
                raise ValidationError({'summary': 'A summary is required.'})
            # Squad minutes reach the Project Manager with the squad; only who held them decides that.
            decides = meeting.meeting_type == 'team_meeting' and meeting.organizer_id == request.user.id
            reader = confirmed_reader(meeting, request.data.get('expected_reader_id')) if decides else None
            meeting.shared_summary = summary
            meeting.shared_at = timezone.now()
            meeting.summary_open_to_participants = True
            meeting.save(update_fields=['shared_summary', 'shared_at', 'summary_open_to_participants'])
            if decides:
                give_squad_minutes(meeting, reader)
            return Response(MeetingSerializer(meeting, context=self.get_serializer_context()).data)

    # --- Who reads the minutes, and sharing with the Project Manager by hand or stopping it ---

    def _own_shareable(self):
        meeting = self.get_object()
        # `get_object` lets staff through; only the Line Manager who held it may share.
        if meeting.organizer_id != self.request.user.id:
            raise PermissionDenied('Only the Line Manager who held this meeting can share it.')
        if meeting.meeting_type not in MEETING_TYPES:
            raise ValidationError({'role': 'A Manager meeting is not shared this way.'})
        return meeting

    @staticmethod
    def _locked(meeting):
        """The current row, held until the transaction ends: shares of one meeting queue up here."""
        locked = Meeting.objects.select_for_update().filter(pk=meeting.pk).first()
        if locked is None:
            raise NotFound()
        return locked

    def _requested_role(self):
        role = self.request.data.get('role')
        if role not in [code for code, _label in MeetingShare.ROLE_CHOICES]:
            raise ValidationError({'role': "Use 'project_manager' or 'hbpr'."})
        return role

    def _readers_response(self, meeting):
        roles = definition_of(meeting.meeting_type).hand_share_roles
        grants = {
            grant.role: grant for grant in MeetingShare.objects.filter(
                meeting=meeting, role__in=roles, stopped_at__isnull=True).order_by('shared_at', 'pk')
        }
        readers = {
            'sharing_blocked_reason': closed_year_error(meeting.occurred_on),
            'active_grant_roles': list(grants),
        }
        if definition_of(meeting.meeting_type).has_pm_note:
            # Not the same as reading the minutes: a note counts by the day of its meeting.
            readers['pm_note_error'] = pm_note_error(meeting.organizer, meeting.occurred_on)
        for role in roles:
            reader = paired_reader(meeting, role)
            if reader is None:
                readers[role] = None
                continue
            share = grants.get(role)
            readable = share is not None and share.reader_id == reader.pk and can_read_shared_meeting(reader, meeting)
            readers[role] = {
                'id': reader.pk,
                'name': display_name(reader),
                'shared_at': share.shared_at if readable else None,
            }
        return Response(readers)

    @action(detail=True, methods=['get'], pagination_class=None)
    def readers(self, request, pk=None):
        return self._readers_response(self._own_shareable())

    @action(detail=True, methods=['post'], url_path='share-with')
    def share_with(self, request, pk=None):
        meeting = self._own_shareable()
        role = self._requested_role()
        if role not in definition_of(meeting.meeting_type).hand_share_roles:
            # 'hbpr' stays a valid role only so that an old share can be stopped.
            raise ValidationError({'role': 'These minutes are shared with the Project Manager only.'})
        if meeting.release_due_at:
            raise ValidationError({'role': 'These minutes reach the Project Manager at their deadline.'})
        with transaction.atomic():
            lock_person(meeting.organizer_id)  # no pairing is written until the share is
            meeting = self._locked(meeting)
            refuse_closed_year(meeting.occurred_on)
            if meeting.meeting_type == 'one_on_one' and meeting.counterparty_id is None:
                raise ValidationError({'role': 'This meeting has no employee.'})
            if meeting.shared_at is None:
                first = definition_of(meeting.meeting_type).held_with
                return Response(
                    {'detail': f'Share the summary with the {first} first.'}, status=status.HTTP_409_CONFLICT)
            reader = paired_reader(meeting, role)
            if reader is None:
                raise ValidationError({'role': 'Nobody can receive this meeting in that role today.'})
            expected_reader = request.data.get('expected_reader_id')
            if type(expected_reader) is not int or expected_reader != reader.pk:
                return Response(
                    {'detail': 'The recipient must be confirmed again. Check who can receive these minutes.'},
                    status=status.HTTP_409_CONFLICT,
                )
            grant_to(meeting, reader)
        return self._readers_response(meeting)

    @action(detail=True, methods=['post'], url_path='stop-sharing')
    def stop_sharing(self, request, pk=None):
        meeting = self._own_shareable()
        role = self._requested_role()
        with transaction.atomic():
            meeting = self._locked(meeting)
            MeetingShare.objects.filter(
                meeting=meeting, role=role, stopped_at__isnull=True,
            ).update(stopped_at=timezone.now())
        return self._readers_response(meeting)

    @action(detail=False, methods=['get'], url_path='project-manager', pagination_class=None)
    def project_manager(self, request):
        """Who reads the caller's notes for their Project Manager, or null when unpaired."""
        from apps.users.services.pm_scope import current_pm_id

        pm = User.objects.filter(pk=current_pm_id(request.user)).first()
        return Response({'name': display_name(pm)})


class IdleFlagViewSet(CsvExportMixin, HbprScopedQuerysetMixin, PluginPermissionMixin, viewsets.ModelViewSet):
    plugin_name = 'tl_scorecard'
    serializer_class = IdleFlagSerializer
    csv_filename = 'idle-flags'

    hbpr_leader_field = 'flagged_by'
    hbpr_member_field = 'employee'

    search_fields = (
        'productivity_task', 'employee__first_name', 'employee__last_name',
    )
    private_search_fields = ('notes',)

    def base_queryset(self):
        return IdleFlag.objects.select_related('employee', 'flagged_by').prefetch_related(
            'status_updates__recorded_by')

    def own_q(self, user):
        return Q(flagged_by=user)

    def perform_create(self, serializer):
        employee = serializer.validated_data['employee']
        if not is_staff_user(self.request.user):
            team_member_ids = scoreable_member_ids(self.request.user)
            if employee.id not in team_member_ids:
                raise ValidationError({'employee': 'You can only flag your own team members as idle.'})
        serializer.save(flagged_by=self.request.user, recorded_by=self.request.user)

    def perform_update(self, serializer):
        employee = serializer.validated_data.get('employee')
        if employee and not is_staff_user(self.request.user):
            if employee.id not in scoreable_member_ids(self.request.user):
                raise ValidationError({'employee': 'You can only flag your own team members as idle.'})
        serializer.save()

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.status != 'open':
            return Response({'error': 'A resolved idle flag cannot be deleted.'}, status=status.HTTP_409_CONFLICT)
        self.perform_destroy(instance)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'])
    def resolve(self, request, pk=None):
        flag = self.get_object()
        if flag.status != 'open':
            return Response({'error': 'This idle flag is already resolved.'}, status=status.HTTP_409_CONFLICT)
        flag.status = 'resolved'
        flag.resolved_on = business_today()
        flag.save(update_fields=['status', 'resolved_on'])
        return Response(IdleFlagSerializer(flag, context=self.get_serializer_context()).data)


class IdleStatusUpdateViewSet(HbprScopedQuerysetMixin, PluginPermissionMixin, viewsets.ModelViewSet):
    """Weekly status log entries for an IdleFlag — write access scoped
    through the flag's own flagged_by, same pattern as the parent record."""
    plugin_name = 'tl_scorecard'
    serializer_class = IdleStatusUpdateSerializer

    hbpr_leader_field = 'flag__flagged_by'
    hbpr_member_field = 'flag__employee'

    def base_queryset(self):
        return IdleStatusUpdate.objects.select_related('flag', 'recorded_by')

    def own_q(self, user):
        return Q(flag__flagged_by=user)

    def perform_create(self, serializer):
        flag = serializer.validated_data['flag']
        if not is_staff_user(self.request.user) and flag.flagged_by_id != self.request.user.id:
            raise PermissionDenied("You can only log status updates on idle flags you raised.")
        # `validators = []` on the serializer disables the UniqueTogetherValidator
        # for (flag, week_of) too — same reason as EngagementSurveyResponseViewSet.
        try:
            serializer.save(recorded_by=self.request.user)
        except IntegrityError:
            raise ValidationError({'week_of': 'A status update already exists for this flag and week.'})

    def perform_update(self, serializer):
        flag = serializer.validated_data.get('flag')
        if flag and not is_staff_user(self.request.user) and flag.flagged_by_id != self.request.user.id:
            raise PermissionDenied("You can only log status updates on idle flags you raised.")
        try:
            serializer.save()
        except IntegrityError:
            raise ValidationError({'week_of': 'A status update already exists for this flag and week.'})


class ReviewDeliveryViewSet(CsvExportMixin, HbprScopedQuerysetMixin, PluginPermissionMixin, viewsets.ModelViewSet):
    plugin_name = 'tl_scorecard'
    serializer_class = ReviewDeliverySerializer
    csv_filename = 'review-deliveries'

    hbpr_leader_field = 'leader'
    hbpr_member_field = None  # a review has no employee subject

    search_fields = ('recipient', 'period')
    private_search_fields = ('notes',)

    def base_queryset(self):
        return ReviewDelivery.objects.select_related('leader', 'recorded_by')

    def own_q(self, user):
        return Q(leader=user)

    def perform_create(self, serializer):
        serializer.save(leader=self.request.user, recorded_by=self.request.user)


MIN_SURVEY_RESPONSES = 3


class EngagementSurveyResponseViewSet(PluginPermissionMixin, viewsets.ModelViewSet):
    """Sentiment/pulse survey responses. Deliberately public to every
    authenticated employee (not TL-only like the rest of this plugin) via
    the 'configure' permission bucket — see plugin.py's manifest comment.
    A respondent only ever sees/creates their OWN rows; a TL never sees
    individual scores, only the team_average aggregate below, so responses
    stay meaningfully anonymous to the person being rated."""
    plugin_name = 'tl_scorecard'
    serializer_class = EngagementSurveyResponseSerializer
    permission_action_map = {
        'list': 'configure', 'create': 'configure', 'retrieve': 'configure',
        'update': 'configure', 'partial_update': 'configure', 'destroy': 'configure',
        'team_average': 'view', 'team_year_average': 'view',
    }

    def get_queryset(self):
        qs = EngagementSurveyResponse.objects.select_related('respondent', 'team')
        if is_staff_user(self.request.user):
            return qs
        return qs.filter(respondent=self.request.user)

    def perform_create(self, serializer):
        # `validators = []` on the serializer (see its Meta — same reason
        # as onboarding's FolderSerializer) means the UniqueConstraint on
        # (respondent, period) is only enforced at the DB level now; turn
        # that IntegrityError into a clean 400 instead of a 500.
        try:
            serializer.save(respondent=self.request.user)
        except IntegrityError:
            raise ValidationError({'period': 'You already submitted a response for this period.'})

    @action(detail=False, methods=['get'], url_path='team-average', url_name='team-average')
    def team_average(self, request):
        """TL-only aggregate — average score for the caller's own team,
        never individual responses (see class docstring)."""
        period = request.query_params.get('period') or business_today().strftime('%Y-%m')

        if not hasattr(request.user, 'profile'):
            return Response({'period': period, 'average_score': None, 'response_count': 0})
        team_member_ids = scoreable_member_ids(request.user)
        agg = EngagementSurveyResponse.objects.filter(
            respondent_id__in=team_member_ids, period=period,
        ).aggregate(average_score=Avg('score'), response_count=Count('id'))
        # Below the threshold the average IS an individual's score: withhold it.
        reveal = agg['response_count'] >= MIN_SURVEY_RESPONSES
        return Response({
            'period': period,
            'average_score': round(agg['average_score'], 1) if reveal else None,
            'response_count': agg['response_count'],
        })


    @action(detail=False, methods=['get'], url_path='team-year-average')
    def team_year_average(self, request):
        """Closed-year pulse, using the frozen year-end roster of the caller."""
        try:
            year = int(request.query_params.get('year', ''))
        except ValueError:
            raise ValidationError({'year': 'Use a completed calendar year.'})
        if not 2000 <= year < business_today().year:
            raise ValidationError({'year': 'Use a completed calendar year.'})

        result = {'year': year, 'state': 'empty', 'average_score': None, 'response_count': 0}
        leader = request.user
        if not hasattr(leader, 'profile'):
            return Response(result)
        authorized = scoreable_member_ids(leader)
        months = [date(year, month, 1) for month in range(1, 13)]
        periods = [month.strftime('%Y-%m') for month in months]
        snapshots = {
            month.strftime('%Y-%m'): set(member_ids)
            for month, member_ids in ScorecardMonthSnapshot.objects.filter(
                leader=leader, month__in=months,
            ).values_list('month', 'member_ids')
        }
        year_end = snapshots.get(periods[-1])
        suppressed = {**result, 'state': 'suppressed', 'response_count': None}
        # Do not recompute a differently scoped year reading when membership changes.
        if year_end is None or year_end != authorized:
            return Response(suppressed)
        groups = list(
            EngagementSurveyResponse.objects.filter(respondent_id__in=authorized, period__in=periods)
            .order_by().values('period').annotate(count=Count('id'), total=Sum('score'))
        )
        if not groups:
            return Response(result)

        # Subtracting the published monthly totals from the year could isolate an
        # unpublished month. Release only if every contributing month has a
        # disclosable count and a frozen roster matching the fixed annual roster.
        if any(
            group['count'] < MIN_SURVEY_RESPONSES or snapshots.get(group['period']) != year_end
            for group in groups
        ):
            return Response(suppressed)

        count = sum(group['count'] for group in groups)
        return Response({
            'year': year, 'state': 'available',
            'average_score': round(sum(group['total'] for group in groups) / count, 1),
            'response_count': count,
        })


class AbsenceViewSet(CsvExportMixin, HbprScopedQuerysetMixin, PluginPermissionMixin, viewsets.ModelViewSet):
    plugin_name = 'tl_scorecard'
    serializer_class = AbsenceSerializer
    csv_filename = 'absences'

    hbpr_leader_field = 'flagged_by'
    hbpr_member_field = 'employee'

    search_fields = ('reason', 'employee__first_name', 'employee__last_name')
    private_search_fields = ('notes',)

    def base_queryset(self):
        return Absence.objects.select_related('employee', 'flagged_by')

    def own_q(self, user):
        return Q(flagged_by=user)

    def perform_create(self, serializer):
        employee = serializer.validated_data['employee']
        if not is_staff_user(self.request.user):
            if employee.id not in scoreable_member_ids(self.request.user):
                raise ValidationError({'employee': 'You can only flag your own team members.'})
        serializer.save(flagged_by=self.request.user)

    def perform_update(self, serializer):
        employee = serializer.validated_data.get('employee')
        if employee and not is_staff_user(self.request.user):
            if employee.id not in scoreable_member_ids(self.request.user):
                raise ValidationError({'employee': 'You can only flag your own team members.'})
        serializer.save()

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.addressed_on is not None:
            return Response({'error': 'An addressed absence cannot be deleted.'}, status=status.HTTP_409_CONFLICT)
        self.perform_destroy(instance)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'])
    def address(self, request, pk=None):
        absence = self.get_object()
        if absence.addressed_on is not None:
            return Response({'error': 'This absence is already addressed.'}, status=status.HTTP_409_CONFLICT)
        absence.addressed_on = business_today()
        absence.save(update_fields=['addressed_on'])
        return Response(AbsenceSerializer(absence, context=self.get_serializer_context()).data)
