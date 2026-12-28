"""Live scope for paired Line Managers and their eligible employee subjects.

These helpers never widen ``get_team_member_ids()`` or the overtime/standby
owner rule. A past day is answered with that day's pairings.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, datetime

from django.contrib.auth import get_user_model

from apps.permissions.services.role_service import has_role, users_with_role_q
from apps.users.models import PmLineManagerAssignment
from apps.users.services.pm_assignments import in_effect_q
from apps.users.services.team_leaders import albanian_tl_user_ids, italian_tl_user_ids, managed_member_ids_bulk

User = get_user_model()


@dataclass(frozen=True)
class PmScope:
    pm_user_id: int
    line_manager_ids: set[int]
    member_ids: set[int]
    member_to_lm_ids: dict[int, list[int]]
    members_by_lm: dict[int, set[int]]
    # The first day of the pairing in effect, per Line Manager. Text written before it is not theirs to read.
    since: dict[int, date] = field(default_factory=dict)
    # When that pairing was entered, which can be later than its first day.
    entered_at: dict[int, datetime] = field(default_factory=dict)

    @property
    def all_visible_user_ids(self) -> set[int]:
        return self.line_manager_ids | self.member_ids


def is_pm(user) -> bool:
    """True when ``user`` is an active holder of the ``project_manager`` role."""
    if not user or not getattr(user, 'is_authenticated', False) or not getattr(user, 'is_active', False):
        return False
    return has_role(user, 'project_manager')


def _active_holders(role_code: str):
    return User.objects.filter(users_with_role_q(role_code), is_active=True).values('pk')


def _pairs_in_effect(on: date | None):
    return PmLineManagerAssignment.objects.filter(
        in_effect_q(on),
        project_manager__in=_active_holders('project_manager'),
        line_manager__in=_active_holders('albanian_tl'),
    )


def pm_line_manager_ids(pm_user, on: date | None = None) -> set[int]:
    """Line Managers paired with ``pm_user`` on ``on`` (default: business today)."""
    return set(_pairs_in_effect(on).filter(project_manager=pm_user).values_list('line_manager_id', flat=True))


def get_pm_scope(pm_user, on: date | None = None) -> PmScope:
    """Paired Line Managers and their active linked team members for ``pm_user``."""
    pairs = list(_pairs_in_effect(on).filter(project_manager=pm_user).values_list(
        'line_manager_id', 'effective_from', 'created_at'))
    since = {lm_id: first_day for lm_id, first_day, _entered in pairs}
    lm_ids = set(since)
    if not lm_ids:
        return PmScope(
            pm_user_id=pm_user.pk, line_manager_ids=set(), member_ids=set(), member_to_lm_ids={}, members_by_lm={})
    members_by_lm = managed_member_ids_bulk(lm_ids, active_only=True)
    candidates = set().union(*members_by_lm.values())
    excluded = (
        italian_tl_user_ids(among=candidates)
        | albanian_tl_user_ids(among=candidates, include_linked=True)
        | pm_user_ids(among=candidates)
    )
    members_by_lm = {lm_id: ids - excluded for lm_id, ids in members_by_lm.items()}
    member_to_lm_ids: dict[int, list[int]] = {}
    for lm_id in sorted(lm_ids):
        for member_id in sorted(members_by_lm.get(lm_id, set())):
            member_to_lm_ids.setdefault(member_id, []).append(lm_id)
    return PmScope(
        pm_user_id=pm_user.pk,
        line_manager_ids=lm_ids,
        member_ids=set(member_to_lm_ids.keys()),
        member_to_lm_ids=member_to_lm_ids,
        members_by_lm=members_by_lm,
        since=since,
        entered_at={lm_id: entered for lm_id, _first_day, entered in pairs},
    )


def current_pm_id(line_manager, on: date | None = None) -> int | None:
    """The PM paired with ``line_manager`` on ``on``, or None."""
    return (
        _pairs_in_effect(on)
        .filter(line_manager=line_manager)
        .values_list('project_manager_id', flat=True)
        .first()
    )


def current_pm_since(line_manager) -> date | None:
    """The first day of the Project Manager pairing in effect for ``line_manager``, or None."""
    return _pairs_in_effect(None).filter(line_manager=line_manager).values_list('effective_from', flat=True).first()


def pm_user_ids(among: Iterable[int] | None = None) -> set[int]:
    """Active holders of the Project Manager role, optionally within ``among``."""
    qs = User.objects.filter(users_with_role_q('project_manager'), is_active=True)
    if among is not None:
        qs = qs.filter(pk__in=list(among))
    return set(qs.values_list('pk', flat=True))
