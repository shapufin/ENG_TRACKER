"""Live TL scorecard endpoints (no snapshot model)."""
import logging
from datetime import date

from django.contrib.auth.models import User
from django.db import transaction
from django.http import HttpResponse
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers, viewsets, status
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.users.models.hbpr import CADENCE_CHOICES, NTH_WEEK_CHOICES
from apps.users.services.hbpr_scope import get_hbpr_scope, is_hbpr
from core.mixins.permissions import PluginPermissionMixin, is_hbpr_only
from core.plugins.registry import PluginRegistry

from ..excel_export import build_workbook_bytes
from ..pdf_export import build_scorecard_pdf
from ..report_kpis import ScorecardReport

from ..scope import scoreable_member_ids
from ..snapshots import epr_roster, frozen_member_ids
from ..models import (
    HbprGovernanceEvidence,
)
from ..serializers import (
    EprProgressSerializer,
    EscalationCandidateSerializer,
    ScorecardSerializer,
    TeamMemberSummarySerializer,
)
from ..team_members import team_member_summaries
from ..services import (
    build_scorecard,
    epr_metrics,
    evidence_for_reporting_year,
    escalation_candidates,
    governance_records,
    onboarding_joiners,
    scorecard_trend,
    year_scorecard_summary,
)
from core.mixins.permissions import is_staff_user
from core.utils.timezone_local import business_today

logger = logging.getLogger(__name__)


def _team_engagement(viewer, leader, first_month, last_month):
    registry = PluginRegistry()
    plugin = registry.get_plugin('engagement')
    provider = getattr(plugin, 'get_team_engagement_report', None)
    if provider is None:
        return None, 'failed' if 'engagement' in registry.load_errors else 'absent'
    try:
        with transaction.atomic():
            return provider(viewer=viewer, leader=leader, first_month=first_month, last_month=last_month), ''
    except Exception:
        logger.exception('Engagement provider failed while building a Scorecard export')
        return None, 'failed'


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


def _cadence_triple(assignment):
    return {
        'cadence': assignment.cadence,
        'cadence_day_of_week': assignment.cadence_day_of_week,
        'cadence_nth_week': assignment.cadence_nth_week,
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
        """An HBPR reads a TL's governance, never their employee one-on-ones —
        and the compliance % is derived from exactly those meetings."""
        user = request.user
        if user.is_staff or user.is_superuser or leader.id == user.id:
            return
        for payload in payloads:
            meetings = payload.setdefault('meetings', {})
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

        points = scorecard_trend(leader, months, month or business_today())
        self._mask_one_on_one(request, leader, *points)
        self._mask_hbpr_only(request, leader, *points)
        return Response(ScorecardSerializer(points, many=True).data)

    @action(detail=False, methods=['get'], url_path='team-members')
    def team_members(self, request):
        """Per-member summary (wage, leave, EPR, governance) for the leader's team.

        Carries pay and leave, so an HBPR is refused outright (even for an
        in-scope Line Manager), and anyone else may read only their own team
        unless they are staff. One-on-one dates are the leader's or staff's only.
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
        """Skip the 1-on-1 that is due now, with a reason. Not a held meeting."""
        from .. import one_on_one

        leader = self._own_team_leader(request)
        employee_id = request.data.get('employee')
        employee = User.objects.filter(id=employee_id).first() if isinstance(employee_id, int) else None
        if employee is None:
            raise ValidationError({'employee': 'Unknown employee.'})
        try:
            if request.data.get('all_due') is True:
                skips = one_on_one.skip_all_due(
                    leader, employee, reason=request.data.get('reason'), recorded_by=request.user,
                )
            else:
                skips = [one_on_one.skip_slot(
                    leader, employee, reason=request.data.get('reason'), recorded_by=request.user,
                )]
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
        roster = epr_roster(leader, year, scoreable_member_ids(leader))
        return Response(EprProgressSerializer(epr_metrics(roster, year)).data)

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

        Reuses ``update_assignment`` as-is; the audit row is the only history.
        Returns the same payload as ``partnership`` so the page can swap it in.
        """
        from apps.users.services.hbpr_assignments import (
            AssignmentError,
            active_assignment_for_tl,
            update_assignment,
        )
        from .. import services_hbpr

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
        old = _cadence_triple(assignment)
        try:
            update_assignment(assignment=assignment, actor=request.user, **new)
        except AssignmentError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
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

        ?scope=month (default) trends the last 6 months; ?scope=year covers the
        selected calendar year through its last eligible business month.
        """
        file_format = request.query_params.get('file_format', 'xlsx')
        if file_format not in ('xlsx', 'pdf'):
            return Response({'error': 'file_format must be xlsx or pdf'}, status=status.HTTP_400_BAD_REQUEST)
        export_scope = request.query_params.get('scope', 'month')
        if export_scope not in ('month', 'year'):
            return Response({'error': 'scope must be "month" or "year"'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            month = _parse_month(request.query_params.get('month'))
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        leader = self._resolve_leader(request)
        if not hasattr(leader, 'profile'):
            return Response({'error': 'This user has no profile to resolve a team from.'},
                             status=status.HTTP_400_BAD_REQUEST)

        today = business_today()
        month = month or today.replace(day=1)
        is_year = export_scope == 'year'
        report = self._export_report(request, leader, month, today, is_year=is_year)
        if file_format == 'pdf':
            body = build_scorecard_pdf(report)
            content_type = 'application/pdf'
        else:
            body = build_workbook_bytes(report)
            content_type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

        if is_year:
            filename = f'tl_scorecard_year_{leader.username}_{month.year}.{file_format}'
        else:
            filename = f'tl_scorecard_{leader.username}_{month:%Y-%m}.{file_format}'
        response = HttpResponse(body, content_type=content_type)
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response

    def _export_report(self, request, leader, month, today, *, is_year):
        viewer = request.user
        include_one_on_one = is_staff_user(viewer) or leader.pk == viewer.pk
        include_restricted = not is_hbpr_only(viewer)
        report_context = {
            'leader_name': leader.get_full_name() or leader.username,
            'generated_by': viewer.get_full_name() or viewer.username,
            'include_restricted': include_restricted,
            'is_year': is_year,
            'observed_on': today,
        }
        if is_year and month.year > today.year:
            return ScorecardReport(str(month.year), None, **report_context)

        cutoff = month
        period_label = month.strftime('%B %Y')
        if is_year:
            cutoff = month.replace(month=12 if month.year < today.year else today.month)
            if month.year < today.year:
                period_label = f'Full year {month.year}'
            else:
                month_range = f'January–{cutoff:%B %Y}' if cutoff.month > 1 else cutoff.strftime('%B %Y')
                period_label = f'Year to date · {month_range}'
        trend = scorecard_trend(leader, cutoff.month if is_year else 6, cutoff)
        self._mask_one_on_one(request, leader, *trend)
        self._mask_hbpr_only(request, leader, *trend)
        summary, incomplete = trend[-1], False
        if is_year:
            summary, incomplete = year_scorecard_summary(
                trend, include_restricted=include_restricted, include_one_on_one=include_one_on_one,
            )
            self._mask_one_on_one(request, leader, summary)

        team_member_ids = scoreable_member_ids(leader)
        subject_ids = self._hbpr_subject_ids(request, leader)
        year_roster = epr_roster(leader, month.year, team_member_ids)
        if subject_ids is not None:
            year_roster &= subject_ids
        governance_roster = year_roster if is_year else frozen_member_ids(leader, month, team_member_ids)
        governance = governance_records(
            leader, governance_roster, month.year, subject_ids, include_review_content=include_one_on_one,
        )
        if not is_year and include_one_on_one and include_restricted:
            governance['onboarding'] = onboarding_joiners(leader, month, governance_roster)

        # HBPR ↔ Line Manager governance evidence for this leader (the Line Manager authors
        # it; employee one-on-ones are never part of this data set).
        evidence_qs = HbprGovernanceEvidence.objects.filter(assignment__albanian_tl=leader)
        if is_year:
            evidence_qs = evidence_for_reporting_year(evidence_qs, month.year)
        if not include_one_on_one:
            # An HBPR exports the evidence of the assignments they own, not what
            # a predecessor built up with the same Line Manager.
            evidence_qs = evidence_qs.filter(
                assignment__hbpr=viewer, assignment__effective_from__lte=today,
                assignment__albanian_tl__is_active=True,
            )
        evidence_rows = [
            {
                'kind_display': row.get_kind_display(),
                'status': row.status,
                'cancel_reason': row.cancel_reason,
                'recorded_by': row.recorded_by.get_full_name() or row.recorded_by.username,
                'occurred_on': row.occurred_on.isoformat(),
                'reporting_year': row.reporting_year,
                'shared_summary': row.shared_summary,
                'action_items': row.action_items,
                'reference_url': row.reference_url,
            }
            for row in evidence_qs.select_related('recorded_by').order_by('-occurred_on', '-id')
        ]

        first_month = cutoff.replace(month=1) if is_year else cutoff
        engagement, engagement_unavailable = _team_engagement(viewer, leader, first_month, cutoff)
        return ScorecardReport(
            period_label, summary, governance=governance, trend=trend,
            epr=epr_metrics(year_roster, month.year), hbpr_evidence=evidence_rows,
            incomplete_evidence=incomplete, engagement=engagement,
            engagement_unavailable=engagement_unavailable, **report_context,
        )
