"""Team-level approval totals for server-side reports."""
from dataclasses import dataclass
from datetime import date
from typing import Literal

from django.contrib.auth.models import User

from core.mixins.permissions import PluginPermissionMixin, is_staff_user
from core.utils.timezone_local import business_today

from .services import (
    ReadScope,
    _now,
    _sum_type_metric,
    ensure_current_month_snapshots,
    refresh_snapshots,
    reportable_metrics,
)


@dataclass(frozen=True)
class TeamEngagementTotals:
    decided: int
    approved: int
    judgeable: int
    on_time: int

    @property
    def on_time_pct(self) -> float | None:
        return round(self.on_time / self.judgeable * 100, 1) if self.judgeable else None


@dataclass(frozen=True)
class TeamEngagementReport:
    status: Literal['available', 'disabled', 'denied', 'no_data']
    totals: TeamEngagementTotals | None = None


def team_engagement_report(*, viewer: User, leader: User, first_month: date, last_month: date) -> TeamEngagementReport:
    permissions = PluginPermissionMixin()
    if permissions._plugin_is_disabled('engagement'):
        return TeamEngagementReport('disabled')
    if not viewer.is_authenticated or not viewer.is_active or not (
        (is_staff_user(viewer) or viewer.pk == leader.pk)
        and permissions._has_plugin_permission(viewer, 'engagement', 'view')
    ):
        return TeamEngagementReport('denied')
    if not leader.is_active:
        return TeamEngagementReport('no_data')

    today = business_today()
    scope = ReadScope()
    if first_month <= today.replace(day=1) <= last_month:
        ensure_current_month_snapshots({leader.pk}, scope=scope)
    rows, _ = refresh_snapshots(
        reportable_metrics().filter(leader=leader, month__range=(first_month, last_month)),
        scope, now=_now(), today=today,
    )
    if not rows:
        return TeamEngagementReport('no_data')
    decided, approved, judgeable, on_time = (
        _sum_type_metric(rows, key) for key in ('decided', 'approved', 'judgeable', 'on_time')
    )
    return TeamEngagementReport('available', TeamEngagementTotals(decided, approved, judgeable, on_time))
