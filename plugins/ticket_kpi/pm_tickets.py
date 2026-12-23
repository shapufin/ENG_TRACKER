"""Tickets closed in the last 30 days, for the Project Manager's paired teams.

Tickets arrive as monthly uploads, so "no upload" is unknown (``None``), never zero.
"""
from collections import defaultdict
from datetime import datetime, time, timedelta

from core.utils.timezone_local import business_today, business_tz

from .models import NormalizedTicket, TicketImportBatch
from .status_groups import status_group

WINDOW_DAYS = 30


def build_pm_tickets(scope) -> dict:
    today = business_today()
    tz = business_tz()
    first = today - timedelta(days=WINDOW_DAYS - 1)
    days = [first + timedelta(days=offset) for offset in range(WINDOW_DAYS)]
    months = sorted({day.replace(day=1) for day in days})
    previous_first = first - timedelta(days=WINDOW_DAYS)
    previous_months = {(previous_first + timedelta(days=offset)).replace(day=1) for offset in range(WINDOW_DAYS)}
    batches = TicketImportBatch.objects.filter(user_id__in=scope.member_ids, is_overridden=False)

    imported = defaultdict(set)
    for user_id, month in batches.filter(month__in={*months, *previous_months}).values_list('user_id', 'month'):
        imported[user_id].add(month)

    resolved, breached = (defaultdict(lambda: defaultdict(int)) for _ in range(2))
    previous = defaultdict(int)
    judged = defaultdict(int)  # closed tickets whose export says whether the SLA was met
    window = (datetime.combine(previous_first, time.min, tzinfo=tz), datetime.combine(today, time.max, tzinfo=tz))
    tickets = NormalizedTicket.objects.filter(batch__user_id__in=scope.member_ids, batch__is_overridden=False)
    for user_id, status, resolved_at, sla_breached in tickets.filter(resolved_at__range=window).values_list(
        'batch__user_id', 'status', 'resolved_at', 'sla_breached',
    ):
        if status_group(status) == 'closed':
            day = resolved_at.astimezone(tz).date()
            if day < first:
                previous[user_id] += 1
                continue
            resolved[user_id][day] += 1
            breached[user_id][day] += int(sla_breached is True)
            judged[user_id] += int(sla_breached is not None)
    # Closed tickets whose export had no closing time cannot be placed on a day.
    undated = defaultdict(int)
    for user_id, status in tickets.filter(resolved_at__isnull=True, batch__month__in=months).values_list(
        'batch__user_id', 'status',
    ):
        undated[user_id] += int(status_group(status) == 'closed')

    employees = {}
    for user_id in sorted(scope.member_ids):
        known = bool(imported[user_id].intersection(months) or resolved[user_id])
        sla_known = known and (judged[user_id] > 0 or not (resolved[user_id] or undated[user_id]))
        employees[user_id] = {
            'id': user_id,
            'resolved': sum(resolved[user_id].values()) if known else None,
            'sla_breaches': sum(breached[user_id].values()) if sla_known else None,
            'closed_without_sla': sum(resolved[user_id].values()) - judged[user_id] if known else None,
            'closed_without_date': undated[user_id] if known else None,
            'missing_months': [month.strftime('%Y-%m') for month in months if month not in imported[user_id]],
            'daily': [resolved[user_id].get(day, 0) for day in days] if known else None,
            'daily_breached': [breached[user_id].get(day, 0) for day in days] if sla_known else None,
            # Comparable only when every month of the earlier window was uploaded.
            'previous_resolved': previous[user_id] if previous_months <= imported[user_id] else None,
        }

    line_managers = []
    for lm_id in sorted(scope.line_manager_ids):
        team = [employees[user_id] for user_id in sorted(scope.members_by_lm.get(lm_id, ()))]
        known = [row for row in team if row['resolved'] is not None]
        judged_rows = [row['sla_breaches'] for row in known if row['sla_breaches'] is not None]
        line_managers.append({
            'id': lm_id,
            'resolved': sum(row['resolved'] for row in known) if known else None,
            'sla_breaches': sum(judged_rows) if judged_rows else None,
            'closed_without_sla': sum(row['closed_without_sla'] for row in known) if known else None,
            'employees_with_data': len(known),
            'team_size': len(team),
        })
    return {
        'business_today': today.isoformat(),
        'from': first.isoformat(),
        'to': today.isoformat(),
        'line_managers': line_managers,
        'employees': list(employees.values()),
    }
