"""Live TL scorecard endpoints (no snapshot model)."""
from datetime import date

from django.contrib.auth.models import User
from django.http import HttpResponse
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.http import content_disposition_header
from rest_framework import serializers, viewsets, status
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.reports.export_views import render_pdf_export
from apps.users.models.hbpr import CADENCE_CHOICES, NTH_WEEK_CHOICES
from apps.users.services.hbpr_scope import get_hbpr_scope, is_hbpr
from core.mixins.permissions import PluginPermissionMixin, is_hbpr_only

from ..meeting_release import release_due
from ..excel_export import build_workbook_bytes
from core.utils import export_sections
from ..report_kpis import year_summary

from ..names import display_name
from ..scope import scoreable_member_ids
from ..snapshots import epr_roster, frozen_member_ids
from ..models import (
    MeetingPlan,
    HbprGovernanceEvidence,
)
from ..serializers import (
    EprProgressSerializer,
    EscalationCandidateSerializer,
    ScorecardSerializer,
    TeamMemberSummarySerializer,
)
from ..team_members import team_member_summaries
from ..viewsets_meeting_plans import expected_due_on
from ..services import (
    build_scorecard,
    epr_metrics,
    escalation_candidates,
    governance_records,
    onboarding_joiners,
    scorecard_trend,
)
from core.mixins.permissions import is_staff_user
from core.utils.timezone_local import business_today


def _parse_month(raw):
    if not raw:
        return None
    try:
        parsed = date.fromisoformat(raw)
    except ValueError:
        raise ValueError('month must be an ISO date (YYYY-MM-DD)')
    return parsed.replace(day=1)


class CadenceChangeSerializer(serializers.Serializer):
    """Full replacement of the schedule triple; ``null`` clears the two optional parts.

    ``cadence`` is required because ``update_assignment`` reads ``None`` as
    "leave unchanged". Cross-field rules (nth-week only for monthly, needs a
    weekday) stay in the model's ``clean()``. The vocabularies are the model's
    own — a second copy here would reject a cadence the model accepts.
    """

    cadence = serializers.ChoiceField(choices=[code for code, _label in CADENCE_CHOICES])
    cadence_day_of_week = serializers.IntegerField(min_value=0, max_value=6, allow_null=True, required=False)
    cadence_nth_week = serializers.ChoiceField(choices=list(NTH_WEEK_CHOICES), allow_null=True, required=False)

    def validate(self, attrs):
        cadence = attrs.get('cadence')
        nth_week = attrs.get('cadence_nth_week')
        day_of_week = attrs.get('cadence_day_of_week')
        if nth_week is not None:
            if cadence != 'monthly':
                raise serializers.ValidationError({'cadence_nth_week': 'Only valid for monthly cadence.'})
            if day_of_week is None:
                raise serializers.ValidationError({'cadence_day_of_week': 'Required when specifying week of month.'})
        return attrs


def _audit_cadence_change(user, assignment, old, new):
    """Best-effort audit row without a hard audit_log dependency."""
    try:
        from plugins.audit_log.signals import log_action
    except ImportError:
        return
    log_action(
        user,
        'update',
        description=f'HBPR meeting schedule changed for assignment #{assignment.pk}',
        obj=assignment,
        old_values=old,
        new_values=new,
    )


def _cadence_triple(plan):
    return {
        field: getattr(plan, field, None)
        for field in ('cadence', 'cadence_day_of_week', 'cadence_nth_week')
    }


class TLScorecardViewSet(PluginPermissionMixin, viewsets.ViewSet):
    plugin_name = 'tl_scorecard'
    throttle_scope = None  # set per action (export)
    # A leader's own 1-on-1 plans: the leader check below decides, not the manage grant.
    permission_action_map = {
        'one_on_one_plans': 'view',
        'one_on_one_plans_clear': 'view',
        'one_on_one_skip': 'view',
    }

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if self.action in ('scorecard', 'trend', 'export'):
            release_due()  # the figures must not wait for the hourly job

    def _resolve_leader(self, request):
        """A TL always sees their own scorecard. Staff/superuser may pass
        `?leader_id=` to view any TL's — same shape as this app's reports
        endpoints, which let staff pick a target rather than aggregating
        across everyone by default."""
        user = request.user
        is_staff = user.is_staff or user.is_superuser
        leader_id = request.query_params.get('leader_id')
        if not leader_id:
            profile = getattr(user, 'profile', None)
            if is_hbpr(user) and not is_staff and not (profile and profile.is_team_leader):
                # An HBPR has no team of their own: they must name an in-scope TL.
                raise ValidationError({'leader_id': 'leader_id is required.'})
            return user
        try:
            leader_pk = int(leader_id)
        except (TypeError, ValueError):
            raise ValidationError({'leader_id': 'leader_id must be an integer.'})
        if not is_staff and leader_pk != user.id:
            # Same error whether the id exists or not, so it can't be probed.
            scope = get_hbpr_scope(user)
            if scope is None or not scope.has_tl(leader_pk):
                raise PermissionDenied('You cannot view this team leader\'s scorecard.')
        try:
            leader = User.objects.select_related('profile').get(pk=leader_pk)
        except User.DoesNotExist:
            raise NotFound('leader_id does not match an existing user.')
        profile = getattr(leader, 'profile', None)
        if profile is None or not profile.is_team_leader:
            raise ValidationError({'leader_id': 'leader_id must belong to a team leader.'})
        return leader

    @staticmethod
    def _mask_one_on_one(request, leader, *payloads):
        """An HBPR reads a TL's governance, never their employee 1-on-1s —
        and the compliance % is derived from exactly those meetings."""
        user = request.user
        if user.is_staff or user.is_superuser or leader.id == user.id:
            return
        for payload in payloads:
            meetings = payload['meetings']
            meetings['one_on_one_compliance_pct'] = None
            meetings['one_on_one_compliant'] = None
            meetings['one_on_one_eligible'] = None
            meetings['onboarding_due'] = None
            meetings['onboarding_done'] = None
            meetings['onboarding_pct'] = None

    @staticmethod
    def _hbpr_subject_ids(request, leader):
        """The employees a non-owner HBPR viewer may see about `leader`'s team,
        or None when the viewer is staff/the leader (no limit)."""
        user = request.user
        if is_staff_user(user) or leader.id == user.id:
            return None
        scope = get_hbpr_scope(user)
        if scope is None:
            return None
        return set(scoreable_member_ids(leader)) & scope.user_ids

    def _mask_hbpr_only(self, request, leader, *payloads, drop_blocks=True):
        """Leave and overtime are denied to HBPR-only viewers (CLAUDE.md), so
        their scorecard omits those blocks and counts no leave escalations."""
        if not is_hbpr_only(request.user):
            return
        escalations = len(escalation_candidates(
            leader, self._hbpr_subject_ids(request, leader), include_leave=False))
        for payload in payloads:
            if drop_blocks:
                payload.pop('leave', None)
                payload.pop('overtime', None)
            payload['escalation_count'] = escalations

    @action(detail=False, methods=['get'])
    def scorecard(self, request):
        try:
            month = _parse_month(request.query_params.get('month'))
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        leader = self._resolve_leader(request)
        if not hasattr(leader, 'profile'):
            return Response({'error': 'This user has no profile to resolve a team from.'},
                             status=status.HTTP_400_BAD_REQUEST)

        data = build_scorecard(leader, month or business_today())
        self._mask_one_on_one(request, leader, data)
        self._mask_hbpr_only(request, leader, data)
        from .. import services_hbpr

        payload = dict(ScorecardSerializer(data).data)
        payload['hbpr_cadence'] = services_hbpr.cadence_banner(leader, request.user)
        return Response(payload)

    @action(detail=False, methods=['get'])
    def trend(self, request):
        """Last N months of scorecard metrics, oldest first. ?months=6 (default), ?leader_id= like `scorecard`."""
        months_raw = request.query_params.get('months', '6')
        try:
            months = int(months_raw)
        except ValueError:
            return Response({'error': 'months must be an integer'}, status=status.HTTP_400_BAD_REQUEST)
        if not (1 <= months <= 24):
            return Response({'error': 'months must be between 1 and 24'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            month = _parse_month(request.query_params.get('month'))
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        leader = self._resolve_leader(request)
        if not hasattr(leader, 'profile'):
            return Response({'error': 'This user has no profile to resolve a team from.'},
                             status=status.HTTP_400_BAD_REQUEST)

        return Response(self._trend_data(request, leader, months, month or business_today()))

    def _trend_data(self, request, leader, months, month):
        points = scorecard_trend(leader, months, month)
        self._mask_one_on_one(request, leader, *points)
        self._mask_hbpr_only(request, leader, *points)
        return ScorecardSerializer(points, many=True).data

    @action(detail=False, methods=['get'], url_path='team-members')
    def team_members(self, request):
        """Per-member summary (wage, leave, EPR, governance) for the leader's team.

        Carries pay and leave, so an HBPR is refused outright (even for an
        in-scope Line Manager), and anyone else may read only their own team
        unless they are staff. 1-on-1 dates are the leader's or staff's only.
        """
        user = request.user
        if is_hbpr_only(user):
            raise PermissionDenied('The team view is not available to HBPR accounts.')
        leader = self._resolve_leader(request)
        if not is_staff_user(user) and leader.id != user.id:
            raise PermissionDenied("You cannot view this team leader's team.")
        if not hasattr(leader, 'profile'):
            return Response({'error': 'This user has no profile to resolve a team from.'},
                             status=status.HTTP_400_BAD_REQUEST)
        rows = team_member_summaries(
            leader, business_today(), include_meetings=is_staff_user(user) or leader.id == user.id,
        )
        return Response(TeamMemberSummarySerializer(rows, many=True).data)

    @staticmethod
    def _own_team_leader(request):
        """1-on-1 plans are the leader's own: no HBPR, no staff acting for a leader."""
        from apps.permissions.services.role_service import has_role

        user = request.user
        if is_hbpr_only(user) or not (has_role(user, 'italian_tl') or has_role(user, 'albanian_tl')):
            raise PermissionDenied('Only a team leader manages their own 1-on-1 plans.')
        return user

    @staticmethod
    def _employees(leader, body):
        ids = body.get('employee_ids')
        if not isinstance(ids, list) or not ids or not all(isinstance(i, int) and not isinstance(i, bool) for i in ids):
            raise ValidationError({'employee_ids': 'Give a list of employee ids.'})
        users = {u.id: u for u in User.objects.filter(id__in=ids)}
        if len(users) != len(set(ids)):
            raise ValidationError({'employee_ids': 'Unknown employee.'})
        return [users[i] for i in dict.fromkeys(ids)]

    @action(detail=False, methods=['post'], url_path='one-on-one-plans')
    def one_on_one_plans(self, request):
        """Set the recurring 1-on-1 schedule for one or many of the leader's members.

        All or nothing: one employee outside the leader's team rejects the batch.
        Creates no meeting; the leader confirms or skips each due slot.
        """
        from django.db import transaction

        from .. import one_on_one

        leader = self._own_team_leader(request)
        employees = self._employees(leader, request.data)
        try:
            with transaction.atomic():
                for employee in employees:
                    one_on_one.set_plan(
                        leader, employee,
                        cadence=request.data.get('cadence'),
                        day_of_week=request.data.get('cadence_day_of_week'),
                        nth_week=request.data.get('cadence_nth_week'),
                    )
        except DjangoValidationError as exc:
            return Response(exc.message_dict, status=status.HTTP_400_BAD_REQUEST)
        return Response({'updated': len(employees)})

    @action(detail=False, methods=['post'], url_path='one-on-one-plans/clear')
    def one_on_one_plans_clear(self, request):
        from .. import one_on_one

        leader = self._own_team_leader(request)
        employees = self._employees(leader, request.data)
        cleared = sum(one_on_one.clear_plan(leader, e) for e in employees)
        return Response({'cleared': cleared})

    @action(detail=False, methods=['post'], url_path='one-on-one-plans/skip')
    def one_on_one_skip(self, request):
        """Skip the 1-on-1 that is due now, with a reason. Not a held meeting.

        ``due_on`` is the date the caller saw: 409 when another slot is due by now."""
        from .. import one_on_one

        leader = self._own_team_leader(request)
        employee_id = request.data.get('employee')
        employee = User.objects.filter(id=employee_id).first() if isinstance(employee_id, int) else None
        if employee is None:
            raise ValidationError({'employee': 'Unknown employee.'})
        expected = expected_due_on(request.data)
        try:
            if request.data.get('all_due') is True:
                skips = one_on_one.skip_all_due(
                    leader, employee, reason=request.data.get('reason'), recorded_by=request.user,
                    expected=expected,
                )
            else:
                skips = [one_on_one.skip_slot(
                    leader, employee, reason=request.data.get('reason'), recorded_by=request.user,
                    expected=expected,
                )]
        except one_on_one.StaleSlot as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_409_CONFLICT)
        except DjangoValidationError as exc:
            return Response(exc.message_dict, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {'id': skips[0].id, 'slot_date': skips[0].slot_date, 'skipped': len(skips)},
            status=status.HTTP_201_CREATED,
        )

    @action(detail=False, methods=['get'], url_path='epr-progress')
    def epr_progress(self, request):
        """On-time EPR stage completion for the leader's team in `?year=`."""
        try:
            year = int(request.query_params.get('year', business_today().year))
        except (TypeError, ValueError):
            raise ValidationError({'year': 'year must be an integer.'})
        if not (2000 <= year <= 2100):
            raise ValidationError({'year': 'year must be between 2000 and 2100.'})

        leader = self._resolve_leader(request)
        return Response(self._epr_progress_data(leader, year))

    @staticmethod
    def _epr_progress_data(leader, year):
        roster = epr_roster(leader, year, scoreable_member_ids(leader))
        return EprProgressSerializer(epr_metrics(roster, year)).data

    @action(detail=False, methods=['get'])
    def partnership(self, request):
        """The resolved leader's own HBPR partnership (assignment + cadence/EPR).

        A Line Manager authors the governance evidence but cannot read the
        staff-only `/api/users/hbpr-assignments/`, so this is where they see who
        their HBPR is and what the cadence state is. Same leader resolution as
        `scorecard`/`export`.
        """
        from .. import services_hbpr

        try:
            year = services_hbpr.parse_reporting_year(request.query_params.get('year'))
        except ValueError as exc:
            raise ValidationError({'year': str(exc)})
        leader = self._resolve_leader(request)
        return Response(services_hbpr.partnership(leader, reporting_year=year, viewer=request.user))

    @action(detail=False, methods=['post'], url_path='partnership/cadence')
    def change_cadence(self, request):
        """The assigned Line Manager (or staff) changes the HBPR meeting schedule.

        The schedule is the Line Manager's squad plan; the audit row is the only history.
        Returns the same payload as ``partnership`` so the page can swap it in.
        """
        from apps.users.services.hbpr_assignments import active_assignment_for_tl
        from .. import services_hbpr, squad_cadence

        try:
            year = services_hbpr.parse_reporting_year(request.query_params.get('year'))
        except ValueError as exc:
            raise ValidationError({'year': str(exc)})
        leader = self._resolve_leader(request)
        assignment = active_assignment_for_tl(leader.id)
        if assignment is None:
            return Response({'detail': 'No open HBPR assignment.'}, status=status.HTTP_400_BAD_REQUEST)
        if request.user.id != assignment.albanian_tl_id and not is_staff_user(request.user):
            raise PermissionDenied('Only the assigned team leader can change this schedule.')

        body = CadenceChangeSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        new = {
            'cadence': body.validated_data['cadence'],
            'cadence_day_of_week': body.validated_data.get('cadence_day_of_week'),
            'cadence_nth_week': body.validated_data.get('cadence_nth_week'),
        }
        old = _cadence_triple(
            MeetingPlan.objects.filter(leader=leader, meeting_type='team_meeting').first())
        try:
            squad_cadence.set_schedule(
                leader.id, cadence=new['cadence'], day_of_week=new['cadence_day_of_week'],
                nth_week=new['cadence_nth_week'])
        except DjangoValidationError as exc:
            return Response(exc.message_dict, status=status.HTTP_400_BAD_REQUEST)
        if old != new:
            _audit_cadence_change(request.user, assignment, old, new)
        return Response(services_hbpr.partnership(leader, reporting_year=year, viewer=request.user))

    @action(detail=False, methods=['get'])
    def escalations(self, request):
        """Computed candidates, not a log — see services.escalation_candidates."""
        leader = self._resolve_leader(request)
        candidates = escalation_candidates(
            leader, self._hbpr_subject_ids(request, leader),
            include_leave=not is_hbpr_only(request.user),
        )
        return Response(EscalationCandidateSerializer(candidates, many=True).data)

    @action(detail=False, methods=['get'], throttle_scope='export')
    def export(self, request):
        """Download the summary: ?file_format=xlsx (default) or pdf. ?month=YYYY-MM-DD.

        ?scope=month (default) trends the last 6 months; ?scope=year summarises
        January to December of the selected month's year.
        """
        file_format = request.query_params.get('file_format', 'xlsx')
        if file_format not in ('xlsx', 'pdf'):
            return Response({'error': 'file_format must be xlsx or pdf'}, status=status.HTTP_400_BAD_REQUEST)
        scope = request.query_params.get('scope', 'month')
        if scope not in ('month', 'year'):
            return Response({'error': 'scope must be "month" or "year"'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            month = _parse_month(request.query_params.get('month'))
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        leader = self._resolve_leader(request)
        if not hasattr(leader, 'profile'):
            return Response({'error': 'This user has no profile to resolve a team from.'},
                             status=status.HTTP_400_BAD_REQUEST)

        month = month or business_today()
        if file_format == 'pdf':
            return render_pdf_export(request.user, 'tl_scorecard.report', {
                'month': month.isoformat(), 'scope': scope,
                'leader_id': request.query_params.get('leader_id') or None,
            })

        data = self._report_data(request, leader, month, scope)
        body = build_workbook_bytes(
            data['scorecard'], data['governance'], data['period_label'],
            hbpr_evidence=data['hbpr_evidence'], trend=data['trend'],
            include_restricted=data['include_restricted'], epr=data['epr'],
            extra_rows=data['engagement_rows'],
        )
        filename = scorecard_report_filename(leader, month, scope, 'xlsx')
        response = HttpResponse(
            body, content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = content_disposition_header(True, filename)
        return response

    def _report_data(self, request, leader, month, scope):
        full_year = scope == 'year'
        # A year export covers January to December of the selected year.
        trend_end = date(month.year, 12, 1) if full_year else month
        trend = scorecard_trend(leader, 12 if full_year else 6, trend_end)
        self._mask_one_on_one(request, leader, *trend)
        # The builders read the leave/overtime blocks themselves (and skip them
        # via include_restricted); only the escalation count needs recounting.
        self._mask_hbpr_only(request, leader, *trend, drop_blocks=False)
        # The newest trend point is the requested month's scorecard; a year export
        # summarises every point of the year instead.
        scorecard = year_summary(trend) if full_year else trend[-1]
        team_member_ids = scoreable_member_ids(leader)
        subject_ids = None
        if not is_staff_user(request.user) and leader.id != request.user.id:
            hbpr_scope = get_hbpr_scope(request.user)
            if hbpr_scope is not None:
                subject_ids = set(team_member_ids) & hbpr_scope.user_ids
        include_restricted = not is_hbpr_only(request.user)
        month_roster = frozen_member_ids(leader, month, team_member_ids)
        governance = governance_records(
            leader, month_roster, month.year, subject_ids,
            include_review_content=is_staff_user(request.user) or leader.id == request.user.id,
        )
        # Joiner names and 1-on-1 dates come from employee one-on-ones: owner or staff
        # only (the _mask_one_on_one rule), never by role mix (an HBPR who is also HR).
        if is_staff_user(request.user) or leader.id == request.user.id:
            governance['onboarding'] = onboarding_joiners(leader, month, month_roster)
        period_label = (
            f'Full year {month.year}' if full_year
            else date.fromisoformat(scorecard['month']).strftime('%B %Y')
        )

        # HBPR ↔ Line Manager governance evidence for this leader (the Line Manager authors
        # it; employee one-on-ones are never part of this data set).
        evidence_qs = HbprGovernanceEvidence.objects.filter(assignment__albanian_tl=leader)
        if not is_staff_user(request.user) and leader.id != request.user.id:
            # An HBPR exports the evidence of the assignments they own, not what
            # a predecessor built up with the same Line Manager.
            if is_hbpr(request.user):
                evidence_qs = evidence_qs.filter(
                    assignment__hbpr=request.user,
                    assignment__effective_from__lte=business_today(),
                    assignment__albanian_tl__is_active=True,
                )
            else:
                evidence_qs = evidence_qs.none()
        # The same dates bound the squad meetings and skips: an HBPR gets those of their
        # own assignments only.
        windows = None
        if not is_staff_user(request.user) and leader.id != request.user.id:
            windows = list(leader.hbpr_assignments.filter(
                hbpr=request.user, effective_from__lte=business_today(),
            ).values_list('effective_from', 'effective_to')) if is_hbpr(request.user) and leader.is_active else []
        from ..squad_records import pack_entries  # it imports a sibling viewset

        shared, skipped = pack_entries(leader.id, request.user, windows)
        squad_rows = [
            {
                'kind_display': 'Squad Meeting',
                'status': 'skipped' if entry['source'] == 'skipped' else 'held',
                'cancel_reason': entry['cancel_reason'],
                'recorded_by': entry['recorded_by_name'],
                'occurred_on': entry['occurred_on'],
                'reporting_year': None,
                'shared_summary': entry['shared_summary'],
                'action_items': '',
                'reference_url': '',
            }
            for entry in shared + skipped
        ]
        evidence_rows = [
            {
                'kind_display': row.get_kind_display(),
                'status': row.status,
                'cancel_reason': row.cancel_reason,
                'recorded_by': display_name(row.recorded_by),
                'occurred_on': row.occurred_on.isoformat(),
                'reporting_year': row.reporting_year,
                'shared_summary': row.shared_summary,
                'action_items': row.action_items,
                'reference_url': row.reference_url,
            }
            for row in evidence_qs.select_related('recorded_by').order_by('-occurred_on', '-id')
        ]
        evidence_rows = sorted(evidence_rows + squad_rows, key=lambda row: row['occurred_on'], reverse=True)

        # Leave and overtime are denied to HBPR-only viewers (CLAUDE.md), so their
        # export omits those KPI rows.
        epr = epr_metrics(epr_roster(leader, month.year, team_member_ids), month.year)
        # Engagement is the Line Manager's own data: never HBPR-only viewers, and only the
        # leader or staff. It arrives through the export_sections hook, not an import.
        may_see_engagement = include_restricted and (is_staff_user(request.user) or leader.id == request.user.id)
        engagement_rows = export_sections.rows_for(leader, month, scope) if may_see_engagement else []
        return {
            'scorecard': scorecard, 'trend': trend, 'governance': governance,
            'epr': epr, 'period_label': period_label, 'hbpr_evidence': evidence_rows,
            'include_restricted': include_restricted, 'engagement_rows': engagement_rows,
        }


def scorecard_report_filename(leader, month, scope, extension):
    if scope == 'year':
        return f'tl_scorecard_year_{leader.username}_{month.year}.{extension}'
    return f'tl_scorecard_{leader.username}_{month:%Y-%m}.{extension}'
