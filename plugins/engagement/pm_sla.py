"""Decision deadlines as a Project Manager sees them: a rolling 30-day view.

Line Managers are judged by the same deadlines as their engagement score
(``sla.deadline_for``). A request counts once: decided inside the window's
submissions, or still waiting past its deadline whatever its age. Overtime and
standby decisions follow the owner rule, so a decision stays with the Line Manager who
made it after the employee moves; only its count is reported. Leave has no owner rule,
so every decision on a member's leave counts, as in the engagement snapshots.
"""
from collections import defaultdict
from datetime import timedelta

from django.db.models import Q

from apps.dashboard.models.calendar import PublicHoliday, UserCalendarPreference
from apps.leave_management.models import LeaveRequest
from apps.users.models import UserProfile
from apps.users.services.leader_ownership import DECIDED_STATUSES, leader_user_ids, owner_leader_id
from core.utils.timezone_local import business_today, business_tz

from .services import _TYPE_CONFIG, REQUEST_TYPES, _local_midnight, _now
from .sla import SLA_WORKING_DAYS, deadline_for

WINDOW_DAYS = 30
# Longer than any deadline plus a holiday run, so due dates never miss a holiday.
HOLIDAY_MARGIN_DAYS = 30


def _holidays_by_leader(leader_ids, start, end):
    """``{leader_id: holiday dates}``: global ones plus each leader's active calendars."""
    leaders_of = defaultdict(set)
    for leader_id, calendar_id in UserCalendarPreference.objects.filter(
        user_id__in=leader_ids, is_active=True, is_deleted=False,
    ).values_list('user_id', 'calendar_id'):
        leaders_of[calendar_id].add(leader_id)
    result = {leader_id: set() for leader_id in leader_ids}
    for calendar_id, day in PublicHoliday.objects.filter(
        Q(calendar__isnull=True) | Q(calendar_id__in=list(leaders_of)),
        is_deleted=False, date__gte=start, date__lte=end,
    ).values_list('calendar_id', 'date'):
        for leader_id in leader_ids if calendar_id is None else leaders_of[calendar_id]:
            result[leader_id].add(day)
    return result


def _judge(tally, deadline, decided_at, now):
    if decided_at is None and now <= deadline:
        return
    tally['judged'] += 1
    if decided_at is None:
        tally['overdue'] += 1
    elif decided_at <= deadline:
        tally['on_time'] += 1


def _new_tally():
    return {'judged': 0, 'on_time': 0, 'overdue': 0}


def _pct(tally):
    return round(tally['on_time'] / tally['judged'] * 100, 1) if tally['judged'] else None


def _age_days(stamp, today):
    return max(0, (today - stamp.astimezone(business_tz()).date()).days)


def build_pm_sla(pm, scope):
    today, now = business_today(), _now()
    window_start = _local_midnight(today - timedelta(days=WINDOW_DAYS - 1))
    lm_ids = sorted(scope.line_manager_ids)

    submitted = Q(submitted_at__gte=window_start) | Q(submitted_at__isnull=True, created_at__gte=window_start)
    members = Q(user_id__in=scope.member_ids)
    recent = Q(status='pending') & members | Q(status__in=DECIDED_STATUSES) & submitted & members
    decided_by_lm = Q(status__in=DECIDED_STATUSES, approved_by_id__in=lm_ids) & submitted
    fields = ('user_id', 'status', 'submitted_at', 'created_at', 'approved_at', 'approved_by_id')
    rows = {
        kind: list(
            _TYPE_CONFIG[kind]['model'].objects
            .filter(recent if kind == 'leave' else recent | decided_by_lm, is_deleted=False)
            .values_list(*fields)
        )
        for kind in REQUEST_TYPES
    }
    # The PM's window is by decision date: "what did I decide in the last 30 days".
    own_rows = list(
        LeaveRequest.objects.filter(user_id__in=lm_ids, is_deleted=False)
        .filter(Q(status='pending') | Q(
            status__in=DECIDED_STATUSES, approved_by=pm, approved_at__gte=window_start,
        ))
        .order_by('id').values_list('id', *fields)
    )

    stamps = [row[2] or row[3] for kind_rows in rows.values() for row in kind_rows]
    stamps += [row[3] or row[4] for row in own_rows]
    first_day = min([window_start, *stamps]).astimezone(business_tz()).date()
    holidays = _holidays_by_leader([*lm_ids, pm.id], first_day, today + timedelta(days=HOLIDAY_MARGIN_DAYS))

    leaders = leader_user_ids()
    links = {
        user_id: (albanian, italian)
        for user_id, albanian, italian in UserProfile.objects.filter(user_id__in=scope.member_ids)
        .values_list('user_id', 'albanian_tl_id', 'italian_tl_id')
    }
    tallies = {lm_id: {kind: _new_tally() for kind in REQUEST_TYPES} for lm_id in lm_ids}
    waiting, due_today, oldest = defaultdict(int), defaultdict(int), {}
    for kind, kind_rows in rows.items():
        for user_id, status, submitted_at, created_at, approved_at, decider_id in kind_rows:
            stamp = submitted_at or created_at
            if status != 'pending' and kind != 'leave':
                owner = owner_leader_id(status, decider_id, *links.get(user_id, (None, None)), leaders)
                # A leader's own entries are not a queue they answer for.
                credited = (owner,) if owner in tallies and owner != user_id else ()
            else:
                credited = scope.member_to_lm_ids.get(user_id, ())
            for lm_id in credited:
                if status != 'pending' and approved_at is None:
                    continue
                deadline = deadline_for(kind, stamp, holidays[lm_id])
                if status == 'pending':
                    waiting[lm_id] += 1
                    oldest[lm_id] = max(oldest.get(lm_id, 0), _age_days(stamp, today))
                    due_today[lm_id] += deadline.date() == today and now <= deadline
                _judge(tallies[lm_id][kind], deadline, None if status == 'pending' else approved_at, now)

    line_managers = []
    for lm_id in lm_ids:
        types = tallies[lm_id]
        total = {key: sum(tally[key] for tally in types.values()) for key in _new_tally()}
        line_managers.append({
            'id': lm_id,
            'on_time_pct': _pct(total),
            'breaches': total['judged'] - total['on_time'],
            'overdue_now': total['overdue'],
            'waiting': waiting[lm_id],
            'due_today': due_today[lm_id],
            'oldest_waiting_days': oldest.get(lm_id),
            'types': {
                kind: {
                    'judged': tally['judged'], 'on_time': tally['on_time'],
                    'on_time_pct': _pct(tally), 'breaches': tally['judged'] - tally['on_time'],
                }
                for kind, tally in types.items()
            },
        })

    own, decided, own_oldest, due = _new_tally(), _new_tally(), None, []
    for row_id, _user_id, status, submitted_at, created_at, approved_at, _ in own_rows:
        stamp = submitted_at or created_at
        deadline = deadline_for('pm_leave', stamp, holidays[pm.id])  # the PM's own calendar
        if status != 'pending':
            _judge(own, deadline, approved_at, now)
            _judge(decided, deadline, approved_at, now)
            continue
        _judge(own, deadline, None, now)
        own_oldest = max(own_oldest or 0, _age_days(stamp, today))
        due_on = deadline.date()
        due.append({
            'leave_request_id': row_id,
            'due_on': due_on.isoformat(),
            'due_status': 'overdue' if due_on < today else 'due_today' if due_on == today else 'on_track',
        })

    return {
        'business_today': today.isoformat(),
        'window_days': WINDOW_DAYS,
        'line_managers': line_managers,
        'own_decisions': {
            'open': len(due),
            'oldest_waiting_days': own_oldest,
            'overdue_now': own['overdue'],
            'decided': decided['judged'],
            # On time among decided ones; ``breaches`` also counts open requests past the deadline.
            'on_time_pct': _pct(decided),
            'breaches': own['judged'] - own['on_time'],
            'deadline_working_days': SLA_WORKING_DAYS['pm_leave'],
        },
        'pending_leave_due': due,
    }
