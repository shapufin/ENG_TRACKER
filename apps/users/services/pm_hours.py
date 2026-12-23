"""Which overtime and standby rows a Project Manager sees for one team and month.

One definition for the workspace ledger and for plugins that break the same hours
down, so their totals can never disagree.
"""
from datetime import date

from django.db.models import Q

from .leader_ownership import leader_user_ids, owned_by_leader_q


def payroll_month_q(start: date, end: date) -> Q:
    """Rows settled in the month, else requested for it, else worked in it."""
    return (
        Q(resolved_settlement_period__range=(start, end))
        | Q(resolved_settlement_period__isnull=True, requested_processing_period__range=(start, end))
        | Q(
            resolved_settlement_period__isnull=True,
            requested_processing_period__isnull=True,
            date__range=(start, end),
        )
    )


def team_month_q(line_manager_id: int, member_ids, start: date, end: date) -> Q:
    """The Line Manager's own rows (owner rule) for the given members and month."""
    owner_q = owned_by_leader_q(line_manager_id, leaders=leader_user_ids())
    return payroll_month_q(start, end) & owner_q & Q(user_id__in=member_ids)
