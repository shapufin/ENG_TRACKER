"""One history of the squad meeting: shared meetings, entries logged before squad meetings
and skipped slots. Each source keeps the readers it already had."""
from django.db.models import CharField, F, Value
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import viewsets
from rest_framework.exceptions import ValidationError

from core.mixins.permissions import PluginPermissionMixin
from core.pagination import StandardResultsPagination

from .names import display_name
from . import meeting_release
from .serializers import attendance_rows, load_published
from .squad_records import squad_meetings, squad_skips, viewing_as
from .viewsets.evidence import MAX_ID, HbprGovernanceEvidenceViewSet, YearParam

ATTENDANCE_FIELDS = ('user', 'user_name', 'role', 'attended', 'absence_reason')


def _row(source, pk, day, leader, *, status, attendance=None, summary='', actions='', reason=''):
    return {
        'source': source, 'id': pk, 'date': day.isoformat(), 'leader': leader.pk,
        'leader_name': display_name(leader), 'status': status, 'attendance': attendance,
        'shared_summary': summary, 'action_items': actions, 'cancel_reason': reason,
    }


def _meeting_row(meeting, user):
    meeting_release.as_released(meeting, user)
    attendance = [
        {field: row[field] for field in ATTENDANCE_FIELDS}
        for row in attendance_rows(meeting, user)
    ]
    return _row('meeting', meeting.pk, meeting.occurred_on, meeting.organizer, status='held',
                attendance=attendance, summary=meeting.shared_summary)


def _earlier_row(entry, user):
    return _row('earlier', entry.pk, entry.occurred_on, entry.assignment.albanian_tl, status=entry.status,
                summary=entry.shared_summary, actions=entry.action_items, reason=entry.cancel_reason)


def _skip_row(skip, user):
    return _row('skipped', skip.pk, skip.slot_date, skip.leader, status='skipped',
                reason=skip.reason if skip.leader_id == user.pk else '')


class SquadMeetingViewSet(PluginPermissionMixin, viewsets.GenericViewSet):
    plugin_name = 'tl_scorecard'
    pagination_class = StandardResultsPagination

    def _sources(self):
        """``source: (queryset, date field, leader field, row builder)``."""
        user = self.request.user
        earlier = viewing_as(HbprGovernanceEvidenceViewSet, user)._scoped_queryset()
        return {
            'meeting': (squad_meetings(user), 'occurred_on', 'organizer_id', _meeting_row),
            'earlier': (earlier.filter(kind='cadence_meeting'), 'occurred_on', 'assignment__albanian_tl_id',
                        _earlier_row),
            'skipped': (squad_skips(user).select_related('leader'), 'slot_date', 'leader_id', _skip_row),
        }

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def list(self, request):
        leader = request.query_params.get('leader')
        if leader and not (leader.isdecimal() and 0 < int(leader) <= MAX_ID):
            raise ValidationError({'leader': 'leader must be an integer.'})
        params = YearParam(data=request.query_params.dict())
        params.is_valid(raise_exception=True)
        year = params.validated_data.get('year')
        sources = self._sources()
        keys = []
        for source, (queryset, day_field, leader_field, _) in sources.items():
            if year:
                queryset = queryset.filter(**{f'{day_field}__year': year})
            if leader:
                queryset = queryset.filter(**{leader_field: int(leader)})
            keys.append(queryset.order_by().annotate(
                day=F(day_field), source=Value(source, output_field=CharField()), row_id=F('pk'),
            ).values_list('day', 'source', 'row_id'))
        ordered = keys[0].union(*keys[1:], all=True).order_by('-day', '-source', '-row_id')
        page = self.paginate_queryset(ordered)
        rows = {}
        for source, (queryset, _, _, build) in sources.items():
            wanted = [pk for _, kind, pk in page if kind == source]
            if wanted:
                items = list(queryset.filter(pk__in=wanted))
                if source == 'meeting':
                    load_published(items, request.user)
                rows.update({(source, item.pk): build(item, request.user) for item in items})
        # A row removed or revoked since its key was read is left out.
        return self.get_paginated_response(
            [rows[source, pk] for _, source, pk in page if (source, pk) in rows])
