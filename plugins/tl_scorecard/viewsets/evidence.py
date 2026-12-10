"""HBPR <-> Line Manager governance evidence."""

from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.users.models.hbpr import HbprAlbanianTlAssignment
from apps.users.services.hbpr_scope import is_hbpr
from core.mixins.permissions import PluginPermissionMixin, is_staff_user
from core.utils.timezone_local import business_today


from ..models import (
    HbprGovernanceEvidence,
)
from ..serializers import (
    HbprGovernanceEvidenceSerializer,
)
from ..services import build_year_end_pack


class HbprGovernanceEvidenceViewSet(PluginPermissionMixin, viewsets.ModelViewSet):
    """Evidence of the HBPR ↔ Line Manager governance relationship.

    Authored by the **assigned Line Manager only**; read and exported by the assigned
    HBPR and staff. There is no destroy — the evidence is the Line Manager's record to
    hand to their manager, so corrections go through audited updates.
    """

    plugin_name = 'tl_scorecard'
    serializer_class = HbprGovernanceEvidenceSerializer

    def _scoped_queryset(self):
        """Role-scoped evidence rows, before any `?kind/year/leader` row
        filters — the year-end pack consumes this directly so its own
        `?year=` can't collide with the list's `reporting_year` filter."""
        from django.db.models import OuterRef, Subquery

        qs = HbprGovernanceEvidence.objects.select_related(
            'assignment__hbpr', 'assignment__albanian_tl', 'recorded_by', 'updated_by',
        )
        # One subquery for the owning assignment's latest cadence meeting, so a
        # list response does not run two queries per row for the cadence fields.
        qs = qs.annotate(
            last_cadence_on=Subquery(
                HbprGovernanceEvidence.objects.filter(
                    assignment=OuterRef('assignment_id'), kind='cadence_meeting',
                ).order_by('-occurred_on').values('occurred_on')[:1]
            )
        )
        user = self.request.user
        if not is_staff_user(user):
            from apps.users.services.hbpr_assignments import today

            if is_hbpr(user):
                # An HBPR reads evidence for the assignments they own, current
                # and historical (an ended assignment's evidence is still theirs)
                # — but a FUTURE-dated assignment grants nothing yet, mirroring
                # hbpr_scope's `effective_from <= today` rule, and a deactivated
                # Line Manager's assignment is out of scope too.
                qs = qs.filter(
                    assignment__hbpr=user,
                    assignment__effective_from__lte=today(),
                    assignment__albanian_tl__is_active=True,
                )
            else:
                # A Line Manager reads the evidence recorded on their own
                # assignments.
                qs = qs.filter(assignment__albanian_tl=user)
        return qs

    def get_queryset(self):
        from django.db.models import Q

        qs = self._scoped_queryset()
        params = self.request.query_params
        kind = params.get('kind')
        if kind:
            qs = qs.filter(kind=kind)
        year = params.get('year')
        if year:
            try:
                year_value = int(year)
            except ValueError:
                raise ValidationError({'year': 'year must be an integer.'})
            qs = qs.filter(reporting_year=year_value)
        period_year = params.get('period_year')
        if period_year:
            # The reporting year of a record: EPR evidence by `reporting_year`,
            # cadence meetings (no reporting year) by the year they occurred.
            try:
                py = int(period_year)
            except ValueError:
                raise ValidationError({'period_year': 'period_year must be an integer.'})
            qs = qs.filter(
                Q(reporting_year=py) | Q(reporting_year__isnull=True, occurred_on__year=py)
            )
        leader = params.get('leader')
        if leader:
            try:
                qs = qs.filter(assignment__albanian_tl_id=int(leader))
            except ValueError:
                raise ValidationError({'leader': 'leader must be an integer.'})
        assignment = params.get('assignment')
        if assignment:
            try:
                qs = qs.filter(assignment_id=int(assignment))
            except ValueError:
                raise ValidationError({'assignment': 'assignment must be an integer.'})
        return qs

    def perform_create(self, serializer):
        assignment = serializer.validated_data['assignment']
        # Staff audit this evidence; only the assigned Line Manager authors it.
        if assignment.albanian_tl_id != self.request.user.id:
            raise PermissionDenied(
                'Only the assigned Line Manager can record this evidence.'
            )
        self._ensure_in_window(assignment, serializer.validated_data.get('occurred_on'))
        serializer.save(recorded_by=self.request.user)

    @staticmethod
    def _ensure_in_window(assignment, occurred_on):
        if occurred_on and (occurred_on < assignment.effective_from or (
                assignment.effective_to and occurred_on > assignment.effective_to)):
            raise ValidationError({'occurred_on': 'The date is outside the assignment period.'})

    def perform_update(self, serializer):
        instance = serializer.instance
        if instance.assignment.albanian_tl_id != self.request.user.id:
            raise PermissionDenied(
                'Only the assigned Line Manager can edit this evidence.'
            )
        self._ensure_in_window(
            serializer.validated_data.get('assignment', instance.assignment),
            serializer.validated_data.get('occurred_on', instance.occurred_on),
        )
        serializer.save(updated_by=self.request.user)

    def destroy(self, request, *args, **kwargs):
        raise PermissionDenied(
            'Governance evidence cannot be deleted; update it instead.'
        )

    @action(detail=False, methods=['get'], url_path='year-end-pack')
    def year_end_pack(self, request):
        """Packaged per-assignment+year summary the Line Manager hands to their
        manager: cadence meetings held vs expected, both EPR participations.
        Readable by the assigned TL, the owning HBPR and staff."""
        try:
            assignment_id = int(request.query_params.get('assignment', ''))
            year = int(request.query_params.get('year', ''))
        except ValueError:
            raise ValidationError({
                'detail': 'Query params assignment and year are required integers.',
            })
        assignment = self._pack_assignment(request.user, assignment_id)
        return Response(self._pack_data(assignment, year))

    @staticmethod
    def _pack_assignment(user, assignment_id):
        try:
            assignment = HbprAlbanianTlAssignment.objects.select_related(
                'hbpr', 'albanian_tl').get(pk=assignment_id)
        except HbprAlbanianTlAssignment.DoesNotExist:
            raise PermissionDenied('You cannot read this evidence pack.')
        if not is_staff_user(user) and user.id != assignment.albanian_tl_id:
            if (
                user.id != assignment.hbpr_id
                or not is_hbpr(user)
                or assignment.effective_from > business_today()
                or not assignment.albanian_tl.is_active
            ):
                raise PermissionDenied('You cannot read this evidence pack.')
        return assignment

    def _pack_data(self, assignment, year):
        return build_year_end_pack(assignment, year, self._scoped_queryset())
