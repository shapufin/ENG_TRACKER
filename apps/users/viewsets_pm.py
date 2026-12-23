"""Admin API for Project Manager ↔ Line Manager pairings (spec 2026-11-23 §3.8).

Staff only (ruling R3). Writes go through ``services/pm_assignments.py``; there
is no edit. A pairing ends with ``POST {id}/end/`` and stays as history; only a
pairing that has not run yet can be removed, with ``POST {id}/cancel/``.
"""

from __future__ import annotations

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from .models import PmLineManagerAssignment
from .services.pm_assignments import (
    assign_pm,
    cancel_pm_assignment,
    end_pm_assignment,
    unfinished_q,
)

User = get_user_model()


def _person(user):
    if user is None:
        return None
    return {'id': user.id, 'username': user.username, 'full_name': user.get_full_name() or user.username}


def _name(user):
    return (user.get_full_name() or user.username) if user else None


class PmAssignmentSerializer(serializers.ModelSerializer):
    line_manager = serializers.SerializerMethodField()
    project_manager = serializers.SerializerMethodField()
    assigned_by_name = serializers.SerializerMethodField()
    ended_by_name = serializers.SerializerMethodField()

    class Meta:
        model = PmLineManagerAssignment
        fields = (
            'id', 'line_manager', 'project_manager', 'effective_from', 'effective_to',
            'assigned_by_name', 'ended_by_name', 'created_at',
        )
        read_only_fields = fields

    def get_line_manager(self, obj) -> dict | None:
        return _person(obj.line_manager)

    def get_project_manager(self, obj) -> dict | None:
        return _person(obj.project_manager)

    def get_assigned_by_name(self, obj) -> str | None:
        return _name(obj.assigned_by)

    def get_ended_by_name(self, obj) -> str | None:
        return _name(obj.ended_by)


class _CreateInput(serializers.Serializer):
    line_manager_id = serializers.IntegerField(min_value=1)
    project_manager_id = serializers.IntegerField(min_value=1)
    effective_from = serializers.DateField()


class _EndInput(serializers.Serializer):
    effective_to = serializers.DateField()


def _refusal(exc: DjangoValidationError) -> Response:
    return Response({'error': ' '.join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)


class PmAssignmentViewSet(viewsets.ReadOnlyModelViewSet):
    """List, create and end PM pairings. ``?open=true|false``, ``?line_manager=``, ``?project_manager=``."""

    serializer_class = PmAssignmentSerializer
    permission_classes = [IsAdminUser]
    # A handful of rows per Line Manager: the admin page shows them all.
    pagination_class = None

    def get_queryset(self):
        qs = PmLineManagerAssignment.objects.select_related(
            'line_manager', 'project_manager', 'assigned_by', 'ended_by'
        ).order_by('-effective_from', '-id')
        params = self.request.query_params
        open_param = params.get('open')
        if open_param == 'true':
            qs = qs.filter(unfinished_q())
        elif open_param == 'false':
            qs = qs.exclude(unfinished_q())
        for key in ('line_manager', 'project_manager'):
            value = params.get(key)
            if value and value.isdigit():
                qs = qs.filter(**{f'{key}_id': int(value)})
        return qs

    def create(self, request):
        data = _CreateInput(data=request.data)
        data.is_valid(raise_exception=True)
        people = User.objects.in_bulk(
            [data.validated_data['line_manager_id'], data.validated_data['project_manager_id']]
        )
        line_manager = people.get(data.validated_data['line_manager_id'])
        project_manager = people.get(data.validated_data['project_manager_id'])
        if line_manager is None or project_manager is None:
            return Response({'error': 'Unknown user.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            row = assign_pm(
                line_manager=line_manager, project_manager=project_manager,
                effective_from=data.validated_data['effective_from'],
                actor=request.user, request=request,
            )
        except DjangoValidationError as exc:
            return _refusal(exc)
        except IntegrityError:
            # Another admin paired this Line Manager at the same moment; the
            # one-open-pairing constraint kept the data right.
            return Response(
                {'error': 'The pairings of this Line Manager changed meanwhile. Reload and try again.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(self.get_serializer(self.get_queryset().get(pk=row.pk)).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def end(self, request, pk=None):
        row = self.get_object()
        data = _EndInput(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            end_pm_assignment(row, effective_to=data.validated_data['effective_to'], actor=request.user, request=request)
        except DjangoValidationError as exc:
            return _refusal(exc)
        return Response(self.get_serializer(self.get_queryset().get(pk=row.pk)).data)

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        """Remove a pairing entered by mistake (starts today or later)."""
        try:
            cancel_pm_assignment(self.get_object(), actor=request.user, request=request)
        except DjangoValidationError as exc:
            return _refusal(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)
