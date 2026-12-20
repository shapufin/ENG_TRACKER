"""Who a Project Manager covers (spec 2026-11-23 §3.4, rulings R1, R6).

Live queries, never cached. A PM reaches Line Managers only: these helpers are
never called from ``get_team_member_ids()`` and never widen the overtime/standby
owner rule. A past day is answered with that day's pairings.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date

from django.contrib.auth import get_user_model

from apps.permissions.services.role_service import users_with_role_q
from apps.users.models import PmLineManagerAssignment
from apps.users.services.pm_assignments import in_effect_q

User = get_user_model()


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


def current_pm_id(line_manager, on: date | None = None) -> int | None:
    """The PM paired with ``line_manager`` on ``on``, or None."""
    return (
        _pairs_in_effect(on)
        .filter(line_manager=line_manager)
        .values_list('project_manager_id', flat=True)
        .first()
    )


def pm_user_ids(among: Iterable[int] | None = None) -> set[int]:
    """Active holders of the Project Manager role, optionally within ``among``."""
    qs = User.objects.filter(users_with_role_q('project_manager'), is_active=True)
    if among is not None:
        qs = qs.filter(pk__in=list(among))
    return set(qs.values_list('pk', flat=True))
