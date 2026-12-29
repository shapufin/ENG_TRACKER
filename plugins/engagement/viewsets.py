"""
Read-only TL engagement metrics endpoints.

Data is served from `TLApprovalMetric` snapshots. Any snapshot that is stale
(data changed, or a pending deadline has passed) is recomputed before it is
served, so each read reflects current data. `view` access is TL-only via the
plugin permission manifest (HBPR is explicitly denied); non-staff users see
only their own rows, staff see every TL.
"""
from datetime import date

from dateutil.relativedelta import relativedelta
from django.db.models import Q
from django.http import HttpResponse
from django.utils.http import content_disposition_header
from core.utils.metrics_freeze import is_frozen
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response

from core.mixins.permissions import PluginPermissionMixin
from apps.reports.export_views import render_pdf_export

from .excel_export import build_workbook_bytes
from .models import TLApprovalMetric
from .serializers import TLApprovalMetricSerializer
from .services import (
    leader_team_pairs,
    ReadScope,
    _now,
    aggregate_rows,
    compute_tl_metric,
    ensure_current_month_snapshots,
    member_sets_for,
    monthly_rollup,
    stale_snapshot_ids,
)
from core.utils.timezone_local import business_today


def _parse_month(raw):
    if not raw:
        return None
    try:
        parsed = date.fromisoformat(raw)
    except ValueError:
        raise ValueError('month must be an ISO date (YYYY-MM-DD)')
    return parsed.replace(day=1)


def _trend_months(request):
    try:
        months_back = int(request.query_params.get('months', 6))
    except ValueError:
        raise ValueError('months must be an integer')
    return max(1, min(months_back, 24))


def _trend_start(months_back):
    return business_today().replace(day=1) - relativedelta(months=months_back - 1)


class TLEngagementMetricsViewSet(PluginPermissionMixin, viewsets.ViewSet):
    plugin_name = 'engagement'
    pagination_class = None

    def _scope(self):
        """One scope memo per request: DRF builds a new viewset instance per request."""
        if not hasattr(self, '_read_scope'):
            self._read_scope = ReadScope()
        return self._read_scope

    def _base_queryset(self, request):
        # Deactivated TLs drop off every read surface: their rows are no longer
        # refreshed, so showing them would present numbers that can silently age.
        # Empty snapshots carry no members and no requests and are never served. A leader
        # whose team has moved away still sees the decisions they made there (owner rule).
        qs = TLApprovalMetric.objects.select_related('leader', 'team').filter(
            Q(team_size__gt=0) | Q(active_submitters__gt=0),
            leader__is_active=True,
        )
        user = request.user
        if user.is_staff or user.is_superuser:
            ensure_current_month_snapshots(scope=self._scope())
            return qs
        # HBPR has no Engagement access at all (denied at the plugin-permission
        # level), and the role must never broaden this viewset even for a
        # multi-role HBPR+TL user: only the viewer's own TL rows are visible.
        ensure_current_month_snapshots({user.id}, scope=self._scope())
        return qs.filter(leader=user)

    def _refresh(self, rows):
        """Recompute stale snapshots in place before serving them.

        Unfrozen snapshots whose leader no longer manages any active member in
        that team are deleted instead of keeping empty rows. Frozen snapshots
        lazily record `manager_changed_at` if signals were bypassed.
        Returns (rows, refreshed).
        """
        rows = list(rows)
        if not rows:
            return [], False
        scope = self._scope()
        stale = stale_snapshot_ids(rows, scope)
        members = member_sets_for(rows, scope)
        now = _now()
        today = business_today()
        fresh = []
        delete_pks, stamp_pks, clear_pks = [], [], []
        pair_cache = {}

        def keeps_decisions(row):
            # A memberless team stays while the leader's own decisions (owner rule) still
            # put it in their team set for that month; otherwise it would be deleted and
            # recreated on every read.
            key = (row.leader_id, row.month)
            if key not in pair_cache:
                pair_cache[key] = {t.id for _, t in leader_team_pairs([row.leader_id], scope, row.month)}
            return row.team_id in pair_cache[key]
        for row in rows:
            has_members = bool(members.get((row.leader_id, row.team_id))) if row.team_id is not None else True
            if row.pk in stale:
                if not has_members and not keeps_decisions(row):
                    delete_pks.append(row.pk)
                    continue
                row = compute_tl_metric(row.leader, row.team, row.month, scope)
            elif row.team_id is not None and row.team.is_active and is_frozen(row.month, row.computed_at, now):
                if not has_members and row.manager_changed_at is None:
                    row.manager_changed_at = today
                    stamp_pks.append(row.pk)
                elif has_members and row.manager_changed_at is not None:
                    row.manager_changed_at = None
                    clear_pks.append(row.pk)
            fresh.append(row)
        if delete_pks:
            TLApprovalMetric.objects.filter(pk__in=delete_pks).delete()
        if stamp_pks:
            TLApprovalMetric.objects.filter(pk__in=stamp_pks).update(manager_changed_at=today)
        if clear_pks:
            TLApprovalMetric.objects.filter(pk__in=clear_pks).update(manager_changed_at=None)
        return fresh, bool(stale)

    def _ensure_fresh(self, rows):
        return self._refresh(rows)[0]

    def _latest_or_requested(self, qs, month):
        if month:
            return qs.filter(month=month)
        latest = qs.order_by('-month').values_list('month', flat=True).first()
        return qs.filter(month=latest) if latest else qs.none()

    @staticmethod
    def _summary_payload(rows, refreshed, month):
        if not rows:
            return {
                'month': month.isoformat() if month else None,
                'team_count': 0,
                'team_size': 0,
                'active_submitters': 0,
                'approval_rate_pct': None,
                'resubmission_count': 0,
                'decisions_during_leave': 0,
                'decisions_on_holidays': 0,
                'judgeable': 0,
                'on_time': 0,
                'breaches': 0,
                'pending_past_deadline': 0,
                'engagement_score': None,
                'avg_tta_hours': None,
                'score_speed': None,
                'score_approval_rate': None,
                'score_responsiveness': None,
                'score_consistency': None,
                'refreshed_on_read': False,
                'frozen': False,
                'computed_at': None,
            }
        agg = aggregate_rows(rows)
        return {
            'month': rows[0].month.isoformat(),
            'team_count': len(rows),
            **{k: v for k, v in agg.items() if k != 'computed_at'},
            'refreshed_on_read': refreshed,
            'frozen': all(is_frozen(r.month, r.computed_at) for r in rows),
            'computed_at': agg['computed_at'].isoformat() if agg['computed_at'] else None,
        }

    @staticmethod
    def _trend_payload(rows):
        return [{**point, 'month': point['month'].isoformat()} for point in monthly_rollup(rows)]

    @staticmethod
    def _breakdown_payload(rows):
        return TLApprovalMetricSerializer(rows, many=True).data

    @action(detail=False, methods=['get'])
    def summary(self, request):
        try:
            month = _parse_month(request.query_params.get('month'))
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        rows, refreshed = self._refresh(list(self._latest_or_requested(self._base_queryset(request), month)))
        return Response(self._summary_payload(rows, refreshed, month))

    @action(detail=False, methods=['get'])
    def trend(self, request):
        try:
            months_back = _trend_months(request)
            month = _parse_month(request.query_params.get('month'))
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        qs = self._base_queryset(request)
        if month:
            qs = qs.filter(month__gte=month - relativedelta(months=months_back - 1), month__lte=month)
        else:
            qs = qs.filter(month__gte=_trend_start(months_back))
        return Response(self._trend_payload(self._ensure_fresh(list(qs))))

    @action(detail=False, methods=['get'], url_path='team-breakdown')
    def team_breakdown(self, request):
        try:
            month = _parse_month(request.query_params.get('month'))
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        rows = self._ensure_fresh(list(self._latest_or_requested(self._base_queryset(request), month)))
        return Response(self._breakdown_payload(rows))

    @action(detail=False, methods=['get'])
    def dashboard(self, request):
        """Everything the engagement page shows, in one request: summary, trend and
        team breakdown. Each part is the same payload as its own endpoint, but the
        scope and freshness work is done once for the whole page."""
        try:
            month = _parse_month(request.query_params.get('month'))
            months_back = _trend_months(request)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(self._dashboard_data(request, month, months_back))

    def _dashboard_data(self, request, month, months_back):
        base = self._base_queryset(request)
        rows, refreshed = self._refresh(list(self._latest_or_requested(base, month)))
        trend_rows = self._ensure_fresh(list(base.filter(month__gte=_trend_start(months_back))))
        return {
            'summary': self._summary_payload(rows, refreshed, month),
            'trend': self._trend_payload(trend_rows),
            'team_breakdown': self._breakdown_payload(rows),
        }

    @action(detail=False, methods=['get'])
    def status(self, request):
        qs = self._base_queryset(request)
        latest = qs.order_by('-month').values_list('month', flat=True).first()
        if not latest:
            return Response({'has_data': False, 'refreshed_on_read': False, 'computed_at': None})
        rows, refreshed = self._refresh(list(qs.filter(month=latest)))
        computed_at = max((r.computed_at for r in rows if r.computed_at), default=None)
        return Response({
            'has_data': True,
            'month': latest.isoformat(),
            'refreshed_on_read': refreshed,
            'computed_at': computed_at.isoformat() if computed_at else None,
        })

    @action(detail=False, methods=['get'])
    def export(self, request):
        """Download the KPI-evidence report. ?month=YYYY-MM-DD&scope=month|year&file_format=xlsx|pdf."""
        try:
            month = _parse_month(request.query_params.get('month'))
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        if not month:
            return Response({'error': 'month is required'}, status=status.HTTP_400_BAD_REQUEST)

        scope = request.query_params.get('scope', 'month')
        if scope not in ('month', 'year'):
            return Response({'error': 'scope must be "month" or "year"'}, status=status.HTTP_400_BAD_REQUEST)

        file_format = request.query_params.get('file_format', 'xlsx')
        if file_format not in ('xlsx', 'pdf'):
            return Response({'error': 'file_format must be "xlsx" or "pdf"'}, status=status.HTTP_400_BAD_REQUEST)

        if file_format == 'pdf':
            return render_pdf_export(request.user, 'engagement.report', {'month': month.isoformat(), 'scope': scope})

        target_rows, trend_rows, period_label = self._report_data(request, month, scope)
        body = build_workbook_bytes(target_rows, trend_rows, scope, period_label)
        filename = engagement_report_filename(request.user, month, scope, file_format)
        response = HttpResponse(
            body, content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = content_disposition_header(True, filename)
        return response

    def _report_data(self, request, month, scope):
        base_qs = self._base_queryset(request)

        if scope == 'year':
            target_rows = trend_rows = self._ensure_fresh(list(base_qs.filter(month__year=month.year)))
            period_label = str(month.year)
        else:
            # One fetch and one freshness pass cover both the month and its trend window.
            window_start = month - relativedelta(months=5)
            trend_rows = self._ensure_fresh(list(base_qs.filter(month__gte=window_start, month__lte=month)))
            target_rows = [row for row in trend_rows if row.month == month]
            period_label = month.strftime('%B %Y')

        return target_rows, trend_rows, period_label


def engagement_report_filename(user, month, scope, extension):
    period = str(month.year) if scope == 'year' else month.strftime('%Y-%m')
    return f'engagement_{scope}_{user.username}_{period}.{extension}'
