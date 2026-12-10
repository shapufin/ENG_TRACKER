"""
Computation layer for the TL Scorecard plugin — pure read functions over
`apps/*` data (Phase 1) and this plugin's own Phase 2 models (Meeting,
IdleFlag, ReviewDelivery). Nothing here writes to the DB.

Deliberately never imports `plugins.engagement` or `plugins.skills` — see
the plugin-isolation architecture rule in the approved plan. Anything from
those plugins is composed in the frontend against their own existing APIs.
"""
from __future__ import annotations

import copy
import math
from bisect import bisect_left
from datetime import date, datetime, time, timedelta

from django.db.models import F, Q
from django.utils import timezone

from core.utils.timezone_local import business_tz

from core.utils.timezone_local import business_today

from apps.leave_management.models import LeaveRequest, count_business_days
from apps.leave_management.models.core import global_holiday_dates
from apps.overtime.models.core import OvertimeLog
from apps.permissions.services.role_service import has_role
from apps.users.services.leader_ownership import owned_by_leader_q

from .scope import scoreable_member_ids
from .models import (
    Absence,
    EPRCycle,
    EPRStageRecord,
    IdleFlag,
    Meeting,
    OneOnOneSkip,
    PIPRecord,
    PromotionFlag,
    ReviewDelivery,
    ScorecardMonthSnapshot,
)
from core.utils.metrics_freeze import is_frozen, is_past_freeze

ONBOARDING_WINDOW_DAYS = 14
# Owner ruling 2026-11-26: 2026 joiners count (one Line Manager until the November split).
# Assumes real hire dates: a profile backfilled with hire_date = date_joined in 2026 counts too.
ONBOARDING_TRACKING_START = date(2026, 1, 1)

def reporting_period(month: date | None) -> date:
    """Normalize any date within a month to that month's first day — the
    one shared "as-of month" convention every later phase should reuse
    (calendar month, not a rolling window)."""
    target = month or business_today()
    return target.replace(day=1)


def _month_bounds(month: date) -> tuple[date, date]:
    if month.month == 12:
        next_month = month.replace(year=month.year + 1, month=1)
    else:
        next_month = month.replace(month=month.month + 1)
    return month, next_month


def _elapsed_working_days(first: date, last: date, holidays=frozenset()) -> int:
    """Mon-Fri days from ``first`` to ``last`` inclusive, minus global public holidays, minus one.

    Never below 0, so a same-day decision is 0 days. Holidays are excluded from the
    leave SLA only (owner ruling 2026-11-19); overtime keeps weekday counting.
    """
    working = count_business_days(first, last) - sum(
        1 for day in holidays if first <= day <= last and day.weekday() < 5
    )
    return max(working - 1, 0)


def _business_days_elapsed(start, end, holidays=frozenset()) -> int:
    """Business days between two datetimes, 0 if decided the same day (Tirane dates)."""
    if start is None or end is None:
        return 0
    return _elapsed_working_days(_local_date(start), _local_date(end), holidays)


def _local_date(value):
    """The Europe/Tirane calendar date of a stored datetime (audit 2026-11-17 M8, D2).

    Same calendar as ``_starts`` and as engagement's ``month_bounds``.
    """
    return timezone.localtime(value, business_tz()).date()


def _starts(day):
    """Midnight of ``day`` in Europe/Tirane: the bound for a ``submitted_at`` filter.

    A plain date in a datetime filter is read as UTC midnight (``TIME_ZONE='UTC'``), which
    put a request submitted at 00:30 on the 1st into the previous month.
    """
    return datetime.combine(day, time.min, tzinfo=business_tz())


def away_all_month(leave_ranges, holidays, month_start, month_end) -> set:
    """Employee ids on approved whole-day leave for every working day of the month.

    ``leave_ranges`` is ``(employee id, start, end)`` of approved, non-half-day leave;
    ``holidays`` the global public-holiday dates. A month with no working day excuses nobody.
    """
    days = []
    day = month_start
    while day < month_end:
        if day.weekday() < 5 and day not in holidays:
            days.append(day)
        day += timedelta(days=1)
    if not days:
        return set()
    by_user = {}
    for employee_id, start, end in leave_ranges:
        by_user.setdefault(employee_id, []).append((start, end))
    return {
        employee_id for employee_id, ranges in by_user.items()
        if all(any(start <= d <= end for start, end in ranges) for d in days)
    }


def _approved_leave_ranges(member_ids, first, end):
    return list(LeaveRequest.objects.filter(
        user_id__in=member_ids, status='approved', is_half_day=False, is_deleted=False,
        start_date__lt=end, end_date__gte=first,
    ).values_list('user_id', 'start_date', 'end_date'))


class TrendWindow:
    """Leave, overtime and meeting rows for every month of a trend, read once.

    The per-month metrics take it as an optional ``window`` and slice it in
    Python instead of each running their own queries, so a six-month trend
    costs four reads for these tables rather than about forty.
    """

    def __init__(self, leader, team_member_ids, first_month: date, end: date):
        self.first_month = first_month
        self.end = end
        self.leave = list(LeaveRequest.objects.filter(
            user_id__in=team_member_ids, submitted_at__gte=_starts(first_month), submitted_at__lt=_starts(end),
        ))
        self.pending_leave = [
            _local_date(submitted) for submitted in LeaveRequest.objects.filter(
                user_id__in=team_member_ids, status='pending', submitted_at__lt=_starts(end),
            ).values_list('submitted_at', flat=True)
        ]
        self.overtime = list(OvertimeLog.objects.filter(
            owned_by_leader_q(leader.id), submitted_at__gte=_starts(first_month), submitted_at__lt=_starts(end),
        ))
        self.meetings = list(Meeting.objects.filter(
            organizer=leader, occurred_on__gte=first_month, occurred_on__lt=end,
        ).prefetch_related('attendees'))
        # Approved whole-day leave and global holidays, for "away all month" (ruling R7).
        self.leave_ranges = _approved_leave_ranges(team_member_ids, first_month, end)
        # One holiday read covers the leave SLA too: a request submitted in the window may be
        # decided up to a year later, so the range runs past the window's end.
        self.leave_holiday_end = end + timedelta(days=366)
        self.leave_holidays = global_holiday_dates(first_month, self.leave_holiday_end)
        self.holidays = {day for day in self.leave_holidays if day < end}
        # (employee id, slot date) of every 1-on-1 skipped with a reason: not a miss (ruling R1).
        self.skips = [
            (employee_id, slot_date) for employee_id, slot_date, reason in OneOnOneSkip.objects.filter(
                leader=leader, slot_date__gte=first_month, slot_date__lt=end,
            ).values_list('employee_id', 'slot_date', 'reason') if reason.strip()
        ]
        self.hire_dates = _onboarding_hire_dates(team_member_ids)
        # No lower bound: the single-month path has none either, so a 1-on-1 held
        # before the start date counts the same in /trend and /scorecard.
        self.onboarding_meetings = list(Meeting.objects.filter(
            meeting_type='one_on_one',
            onboarding_discussed=True,
            counterparty_id__in=team_member_ids,
            occurred_on__lt=end,
        ))

    @staticmethod
    def _submitted_in(rows, month_start, month_end):
        return [r for r in rows if month_start <= _local_date(r.submitted_at) < month_end]

    def leave_in(self, month_start, month_end):
        return self._submitted_in(self.leave, month_start, month_end)

    def overtime_in(self, month_start, month_end):
        return self._submitted_in(self.overtime, month_start, month_end)

    def pending_leave_before(self, month_end) -> int:
        return sum(1 for submitted in self.pending_leave if submitted < month_end)

    def away_in(self, month_start, month_end) -> set:
        return away_all_month(self.leave_ranges, self.holidays, month_start, month_end)

    def skipped_in(self, month_start, month_end) -> set:
        return {e for e, day in self.skips if month_start <= day < month_end}

    def meetings_in(self, meeting_type, month_start, month_end):
        return [
            m for m in self.meetings
            if m.meeting_type == meeting_type and month_start <= m.occurred_on < month_end
        ]


def leave_sla_metrics(team_member_ids, month: date, window: TrendWindow | None = None) -> dict:
    """Leave-approval SLA + month-end pending count for a TL's team."""
    month_start, month_end = _month_bounds(month)
    if window is not None:
        rows = window.leave_in(month_start, month_end)
    else:
        rows = LeaveRequest.objects.filter(
            user_id__in=team_member_ids, submitted_at__gte=_starts(month_start), submitted_at__lt=_starts(month_end),
        )

    decided = [r for r in rows if r.status in ('approved', 'rejected') and r.approved_at]
    holidays = set()
    if decided:
        last_decided = max(_local_date(r.approved_at) for r in decided)
        if window is not None and last_decided < window.leave_holiday_end:
            holidays = window.leave_holidays  # the trend reads holidays once, not per month
        else:
            holidays = global_holiday_dates(min(_local_date(r.submitted_at) for r in decided), last_decided)
    within_2_days = sum(
        1 for r in decided if _business_days_elapsed(r.submitted_at, r.approved_at, holidays) <= 2
    )
    pct_within_2_days = round((within_2_days / len(decided)) * 100, 1) if decided else None

    if window is not None:
        pending_at_month_end = window.pending_leave_before(month_end)
    else:
        pending_at_month_end = LeaveRequest.objects.filter(
            user_id__in=team_member_ids, status='pending', submitted_at__lt=_starts(month_end),
        ).count()

    return {
        'decided_count': len(decided),
        'within_2_days': within_2_days,
        'pct_within_2_days': pct_within_2_days,
        'pending_at_month_end': pending_at_month_end,
    }


def ot_turnaround_metrics(leader_id: int, month: date, window: TrendWindow | None = None) -> dict:
    """Overtime approval turnaround only — deliberately NOT a measure of
    'unauthorized overtime': that KPI has no data source yet, since
    OvertimeLog has no pre-approval concept.

    Counts the rows this leader owns (owner rule, ``leader_ownership``): a decision
    stays with the leader who made it after the employee moves to another leader.
    """
    month_start, month_end = _month_bounds(month)
    if window is not None:
        rows = window.overtime_in(month_start, month_end)
    else:
        rows = OvertimeLog.objects.filter(
            owned_by_leader_q(leader_id), submitted_at__gte=_starts(month_start), submitted_at__lt=_starts(month_end),
        )
    decided = [r for r in rows if r.status in ('approved', 'rejected') and r.approved_at]
    if not decided:
        return {
            'decided_count': 0, 'elapsed_workdays_total': 0,
            'avg_turnaround_days': None, 'within_sla': 0, 'pct_within_sla': None,
        }

    if window is not None:
        holidays = window.leave_holidays
    else:
        holidays = global_holiday_dates(
            min(_local_date(r.submitted_at) for r in decided),
            max(_local_date(r.approved_at) for r in decided),
        )
    decided_days = [_business_days_elapsed(r.submitted_at, r.approved_at, holidays) for r in decided]
    within = sum(1 for d in decided_days if d <= OT_SLA_WORKING_DAYS)
    elapsed = sum(decided_days)
    return {
        'decided_count': len(decided),
        'elapsed_workdays_total': elapsed,
        'avg_turnaround_days': round(elapsed / len(decided), 1),
        'within_sla': within,
        'pct_within_sla': round(within / len(decided) * 100, 1),
    }


def meeting_compliance_metrics(leader, team_member_ids, month: date, window: TrendWindow | None = None) -> dict:
    """1-on-1 compliance %, TL-sync count, and team-meeting governance —
    all three KPIs the Meeting model covers (gap-audit findings #12/#13)."""
    month_start, month_end = _month_bounds(month)

    if window is not None:
        members_with_one_on_one = {
            m.counterparty_id for m in window.meetings_in('one_on_one', month_start, month_end)
        }
        tl_sync_count = len(window.meetings_in('tl_sync', month_start, month_end))
        team_meetings = window.meetings_in('team_meeting', month_start, month_end)
        skipped = window.skipped_in(month_start, month_end)
        away = window.away_in(month_start, month_end)
    else:
        away = away_all_month(
            _approved_leave_ranges(team_member_ids, month_start, month_end),
            global_holiday_dates(month_start, month_end), month_start, month_end,
        )
        skipped = {
            e for e, reason in OneOnOneSkip.objects.filter(
                leader=leader, slot_date__gte=month_start, slot_date__lt=month_end,
            ).values_list('employee_id', 'reason') if reason.strip()
        }
        def _month_meetings(meeting_type):
            return Meeting.objects.filter(
                organizer=leader, meeting_type=meeting_type,
                occurred_on__gte=month_start, occurred_on__lt=month_end,
            )

        members_with_one_on_one = set(_month_meetings('one_on_one').values_list('counterparty_id', flat=True))
        tl_sync_count = _month_meetings('tl_sync').count()
        team_meetings = list(_month_meetings('team_meeting').prefetch_related('attendees'))
    members = set(team_member_ids)
    compliant_members = len(members_with_one_on_one & members)
    # A member whose 1-on-1 was skipped with a reason is not a miss: they leave the
    # denominator unless a 1-on-1 was held anyway (ruling R1, item 84).
    # Approved leave for the whole month excuses the same way (ruling R7, 2026-11-17).
    eligible = len(members - ((skipped | away) - members_with_one_on_one))
    one_on_one_pct = round((compliant_members / eligible) * 100, 1) if eligible else None
    # `.attendees.all()`, not `.filter(...)` — the latter bypasses the
    # prefetch_related cache above and re-queries per meeting (N+1).
    held_with_hrbp = sum(1 for m in team_meetings if any(a.role == 'hrbp' for a in m.attendees.all()))
    notes_within_24h = sum(
        1 for m in team_meetings
        if m.notes_published_at and (m.notes_published_at - m.created_at) <= timedelta(hours=24)
    )

    return {
        'one_on_one_compliance_pct': one_on_one_pct,
        'one_on_one_compliant': compliant_members,
        'one_on_one_eligible': eligible,
        'tl_sync_count': tl_sync_count,
        'team_meetings_held': len(team_meetings),
        'team_meetings_with_hrbp': held_with_hrbp,
        'team_meeting_notes_within_24h': notes_within_24h,
    }


def idle_metrics(leader) -> dict:
    """Open/resolved idle-flag counts (gap-audit finding #9). Not
    month-scoped — an idle flag can stay open across month boundaries, so
    "currently open" is more useful than "opened this month"."""
    flags = IdleFlag.objects.filter(flagged_by=leader)
    return {
        'open_count': flags.filter(status='open').count(),
        'resolved_count': flags.filter(status='resolved').count(),
    }


def review_delivery_count(leader, year: int) -> int:
    """Cumulative management-review deliveries for the year (gap-audit
    finding #6 — "≥12 monthly reviews" is a running annual count, not a
    single month's number)."""
    return ReviewDelivery.objects.filter(leader=leader, delivered_on__year=year).count()


def seniority_ratio(team_member_ids) -> dict:
    """Junior/senior workforce ratio (gap-audit finding #1). Lazily
    imports UserProfile — apps.users is a core app, not a plugin, so this
    doesn't violate the plugin-isolation rule."""
    from apps.users.models.core import UserProfile

    counts = {'junior': 0, 'mid': 0, 'senior': 0, 'unset': 0}
    for level in UserProfile.objects.filter(user_id__in=team_member_ids).values_list('seniority_level', flat=True):
        counts[level or 'unset'] += 1
    return counts


# Phase 3's "not typed in" due-date schedule for EPR — tune once, here,
# rather than a TL typing a due date on every cycle.
EPR_STAGE_DUE_MONTH_DAY = {
    'goal_setting': (3, 31),
    'mid_year': (9, 30),
    'final_review': (12, 31),
}

ESCALATION_LEAVE_SLA_DAYS = 2
ESCALATION_IDLE_STALE_WEEKS = 4
ESCALATION_PIP_PENDING_DAYS = 14
ESCALATION_ABSENCE_SLA_DAYS = 5

PROMOTION_TARGET_PCT = 3.0
OT_SLA_WORKING_DAYS = 2  # must equal plugins/engagement/sla.py SLA_WORKING_DAYS['overtime']
# Scorecard targets per role code. The first role the viewer holds wins, in this order.
# Line Manager (albanian_tl) is the KPI owner's set (Enri). A new role such as PM gets its
# own entry here; a viewer with no listed role gets the Line Manager set.
SCORECARD_TARGETS_BY_ROLE = {
    'albanian_tl': {
        'tl_sync_per_year': 26,
        'tl_sync_full_year': 45,
        'reviews_per_year': 12,
        'one_on_one_pct': 100.0,
        'promotion_pct': PROMOTION_TARGET_PCT,
        'ot_within_sla_pct': 100.0,
    },
}
DEFAULT_TARGET_ROLE = 'albanian_tl'


def scorecard_targets(user) -> dict:
    """The targets for this viewer's role (see ``SCORECARD_TARGETS_BY_ROLE``)."""
    for role_code, targets in SCORECARD_TARGETS_BY_ROLE.items():
        if has_role(user, role_code):
            return dict(targets)
    return dict(SCORECARD_TARGETS_BY_ROLE[DEFAULT_TARGET_ROLE])


def absence_metrics(team_member_ids) -> dict:
    """Unaddressed count + 5-working-day SLA breach count (gap-audit
    finding #5). `addressed_on is None` means still open."""
    open_absences = list(Absence.objects.filter(
        employee_id__in=team_member_ids, addressed_on__isnull=True).only('absence_date'))
    today = business_today()
    breached = sum(
        1 for a in open_absences
        if count_business_days(a.absence_date, today) - 1 > ESCALATION_ABSENCE_SLA_DAYS
    )
    return {'open_count': len(open_absences), 'breached_5_day_sla': breached}


def pip_metrics(leader) -> dict:
    """Pending-HR-approval count for a TL's PIPs — "too long" is computed
    from created_at, never typed."""
    pips = PIPRecord.objects.filter(tl=leader)
    pending = pips.filter(approved_at__isnull=True)
    return {'active_count': pips.filter(status='active').count(), 'pending_approval_count': pending.count()}


def promotion_ratio(team_member_ids, year: int, leader) -> dict:
    """3%/year high-potential target (gap-audit finding). Nomination is
    manual; this ratio is fully automatic.

    A member the leader nominated who was promoted and then left the team (owner
    ruling 2026-11-26: the November team split) still counts for that leader, once,
    and is part of the team size the rate is measured against.
    """
    promoted_ids = set(
        PromotionFlag.objects.filter(
            Q(employee_id__in=team_member_ids) | Q(nominated_by=leader),
            status='promoted', decided_on__year=year,
        ).values_list('employee_id', flat=True)
    )
    team_size = len(set(team_member_ids) | promoted_ids)
    promoted = len(promoted_ids)
    pct = round((promoted / team_size) * 100, 1) if team_size else None
    return {'promoted_count': promoted, 'team_size': team_size, 'promoted_pct': pct, 'target_pct': PROMOTION_TARGET_PCT}


def epr_stage_due_date(year: int, stage: str) -> date:
    month, day = EPR_STAGE_DUE_MONTH_DAY[stage]
    return date(year, month, day)


def epr_metrics(team_member_ids, year: int) -> dict:
    """Per-stage on-time completion for a TL's team this year. Due dates
    come from epr_stage_due_date(), never from a typed-in field."""
    cycles = list(
        EPRCycle.objects.filter(user_id__in=team_member_ids, year=year)
        .prefetch_related('goals', 'stage_records')
    )
    total = len(team_member_ids)
    stages = {}
    stages_completed = 0
    for stage in EPR_STAGE_DUE_MONTH_DAY:
        field = f'{stage}_completed_at'
        due = epr_stage_due_date(year, stage)
        on_time = sum(
            1 for c in cycles
            if getattr(c, field) and getattr(c, field).date() <= due
        )
        stages_completed += sum(1 for c in cycles if getattr(c, field))
        stages[stage] = {
            'due_date': due.isoformat(),
            'completed_on_time': on_time,
            'team_size': total,
            'pct_on_time': round((on_time / total) * 100, 1) if total else None,
        }
    goals_met = sum(1 for c in cycles if len(c.goals.all()) >= 5)
    stages_with_evidence = sum(
        1 for c in cycles
        for r in c.stage_records.all()
        if getattr(c, f'{r.stage}_completed_at')
    )
    return {
        'stages': stages,
        'cycles_with_5plus_goals': goals_met,
        'cycles_started': len(cycles),
        'stages_completed': stages_completed,
        'stages_with_evidence': stages_with_evidence,
    }


def _pack_name(user):
    if user is None:
        return None
    return user.get_full_name() or user.username


def evidence_for_reporting_year(queryset, year: int):
    """Match the reporting year independently of the assignment's occurrence dates."""
    return queryset.filter(
        Q(kind='cadence_meeting', occurred_on__year=year)
        | Q(kind__in=('epr_mid_year', 'epr_year_end'), reporting_year=year),
        Q(assignment__effective_to__isnull=True) | Q(occurred_on__lte=F('assignment__effective_to')),
        occurred_on__gte=F('assignment__effective_from'),
    )


def employee_epr_presence(assignment, year: int) -> list[dict]:
    """Per employee of the assigned Line Manager: when Mid-year and Final Review were held and
    whether the HBPR attended. Dates and the flag only, never the summary, so
    an HBPR can read it without seeing review content."""
    from django.contrib.auth.models import User

    from apps.users.services.team_leaders import albanian_tl_user_ids, italian_tl_user_ids

    ids = assignment.albanian_tl.profile.get_team_member_ids()
    ids = ids - albanian_tl_user_ids(among=ids) - italian_tl_user_ids(among=ids)
    people = list(
        User.objects.filter(id__in=ids, is_active=True)
        .order_by('last_name', 'first_name', 'username')
    )
    cycles = {
        c.user_id: c
        for c in EPRCycle.objects.filter(user_id__in=ids, year=year).prefetch_related('stage_records')
    }

    tz = business_tz()

    def _stage(cycle, stage):
        done_at = getattr(cycle, f'{stage}_completed_at', None) if cycle else None
        if not done_at:
            return None
        completed_on = timezone.localtime(done_at, tz).date()
        if completed_on < assignment.effective_from or (
            assignment.effective_to and completed_on > assignment.effective_to
        ):
            return None
        record = next((r for r in cycle.stage_records.all() if r.stage == stage), None)
        return {
            'completed_on': completed_on.isoformat(),
            'hbpr_present': bool(record and record.hbpr_present),
        }

    return [
        {
            'user_id': person.id,
            'user_name': _pack_name(person),
            'mid_year': _stage(cycles.get(person.id), 'mid_year'),
            'final_review': _stage(cycles.get(person.id), 'final_review'),
        }
        for person in people
    ]


def build_year_end_pack(assignment, year: int, evidence_qs) -> dict:
    """Held-vs-expected cadence + EPR participations for one assignment+year
    — the packaged summary the Line Manager hands to their manager at year-end.

    Expected-meeting window: ``max(effective_from, Jan 1)`` →
    ``min(effective_to, Dec 31, today)`` (a current assignment can't owe a
    future meeting). Weekly → ceil(days/7); biweekly → ceil(days/14);
    monthly → calendar months touched.

    ``evidence_qs`` is the caller's already-scoped evidence queryset — the
    viewset passes ``self._scoped_queryset()`` (the pack's own ``?year=``
    must not hit the list's ``reporting_year`` row filter, which would drop
    every NULL-year cadence meeting).
    """
    rows = list(
        evidence_for_reporting_year(evidence_qs.filter(assignment=assignment), year)
        .select_related('recorded_by')
        .order_by('occurred_on', 'id')
    )
    cadence_rows = [r for r in rows if r.kind == 'cadence_meeting']
    meetings = [r for r in cadence_rows if r.status == 'held']
    cancelled = [r for r in cadence_rows if r.status == 'cancelled']
    epr_mid = next(
        (r for r in rows if r.kind == 'epr_mid_year'), None)
    epr_end = next(
        (r for r in rows if r.kind == 'epr_year_end'), None)

    window_start = max(assignment.effective_from, date(year, 1, 1))
    # The app clock (business_today(), same as hbpr_assignments.today()),
    # not the host's local date — the two can differ across midnight.
    window_end = min(
        assignment.effective_to or date.max,
        date(year, 12, 31),
        business_today(),
    )
    if not assignment.cadence or window_end < window_start:
        expected = 0
    else:
        days = (window_end - window_start).days + 1
        if assignment.cadence == 'weekly':
            expected = math.ceil(days / 7)
        elif assignment.cadence == 'biweekly':
            expected = math.ceil(days / 14)
        else:  # monthly
            expected = (window_end.year * 12 + window_end.month) \
                - (window_start.year * 12 + window_start.month) + 1
    held = len(meetings)

    def _row(r):
        if r is None:
            return None
        return {
            'id': r.id,
            'occurred_on': r.occurred_on.isoformat(),
            'shared_summary': r.shared_summary,
            'action_items': r.action_items,
            'reference_url': r.reference_url,
            'recorded_by_name': _pack_name(r.recorded_by),
            'cancel_reason': r.cancel_reason,
        }

    return {
        'assignment': {
            'id': assignment.id,
            'albanian_tl_name': _pack_name(assignment.albanian_tl),
            'hbpr_name': _pack_name(assignment.hbpr),
            'cadence': assignment.cadence,
            'cadence_display': assignment.cadence_display,
            'cadence_missing': not assignment.cadence,
            'effective_from': assignment.effective_from.isoformat(),
            'effective_to': assignment.effective_to.isoformat()
            if assignment.effective_to else None,
        },
        'year': year,
        'cadence_expected': expected,
        'cadence_held': held,
        'coverage_pct': round((held / expected) * 100, 1) if expected else None,
        'cadence_cancelled': len(cancelled),
        'meetings': [_row(r) for r in meetings],
        'cancelled_meetings': [_row(r) for r in cancelled],
        'epr_mid_year': _row(epr_mid),
        'epr_year_end': _row(epr_end),
        'employee_epr': employee_epr_presence(assignment, year),
    }


def scorecard_trend(user, months: int, end_month: date) -> list[dict]:
    """Last `months` calendar months of `build_scorecard`, oldest first —
    reuses the existing per-month function as-is, no new metric logic and
    no snapshot model (same "computed live" approach as the rest of this
    plugin)."""
    end = reporting_period(end_month)
    team_member_ids = scoreable_member_ids(user)
    current_state = _current_state_metrics(user, team_member_ids)
    first = end.replace(day=1)
    for _ in range(months - 1):
        first = (first - timedelta(days=1)).replace(day=1)
    window = TrendWindow(user, team_member_ids, first, _month_bounds(end)[1])
    snapshots = None
    if is_past_freeze(first):  # the oldest point may be final: one query for every point
        snapshots = {
            snap.month: snap
            for snap in ScorecardMonthSnapshot.objects.filter(leader=user, month__gte=first, month__lte=end)
        }
    points = []
    year_metrics: dict = {}
    cursor = end
    for _ in range(months):
        points.append(build_scorecard(user, cursor, current_state, year_metrics, window, snapshots))
        if cursor == first:
            break
        if cursor.month == 1:
            cursor = cursor.replace(year=cursor.year - 1, month=12)
        else:
            cursor = cursor.replace(month=cursor.month - 1)
    return list(reversed(points))


def year_scorecard_summary(points, *, include_restricted, include_one_on_one):
    """Aggregate disjoint month blocks from an already masked Jan-to-cutoff trend.

    Retain the cutoff point's native YTD reviews, calendar-year promotion, pending
    leave and live observations. Frozen counts and their evidence are authoritative.
    """
    summary = copy.deepcopy(points[-1])
    incomplete = False

    def count(block, key):
        nonlocal incomplete
        values = [p.get(block, {}).get(key) for p in points]
        if any(value is None for value in values):
            incomplete = True
            return None
        return sum(values)

    def rate(block, numerator, denominator, *, scale=100):
        nonlocal incomplete
        evidence = [(p.get(block, {}).get(numerator), p.get(block, {}).get(denominator)) for p in points]
        if any(total is None or (total > 0 and value is None) for value, total in evidence):
            incomplete = True
            return None
        total = sum(total for _, total in evidence)
        return round(sum(value for value, total in evidence if total) / total * scale, 1) if total else None

    meetings = summary.setdefault('meetings', {})
    for key in ('tl_sync_count', 'team_meetings_held', 'team_meetings_with_hrbp'):
        meetings[key] = count('meetings', key)
    if include_one_on_one:
        meetings['one_on_one_compliance_pct'] = rate(
            'meetings', 'one_on_one_compliant', 'one_on_one_eligible',
        )
    if include_restricted and include_one_on_one:
        meetings['onboarding_pct'] = rate('meetings', 'onboarding_done', 'onboarding_due')
    if include_restricted:
        summary.setdefault('leave', {})['pct_within_2_days'] = rate(
            'leave', 'within_2_days', 'decided_count',
        )
        summary.setdefault('overtime', {}).update(
            avg_turnaround_days=rate('overtime', 'elapsed_workdays_total', 'decided_count', scale=1),
            pct_within_sla=rate('overtime', 'within_sla', 'decided_count'),
        )
    # The report must not expose cutoff-month numerators as annual evidence.
    for block, keys in (
        ('meetings', ('one_on_one_compliant', 'one_on_one_eligible', 'onboarding_done', 'onboarding_due',
                      'team_meeting_notes_within_24h')),
        ('leave', ('within_2_days', 'decided_count')),
        ('overtime', ('within_sla', 'decided_count', 'elapsed_workdays_total')),
    ):
        for key in keys:
            summary.get(block, {}).pop(key, None)
    return summary, incomplete


def escalation_candidates(leader, subject_ids=None, include_leave=True) -> list[dict]:
    """Computed, not logged — surfaces anything that would become an
    escalation if left unhandled, from data already tracked elsewhere.
    Directly answers "0 escalations from administrative delays" without a
    single new manual entry.

    ``subject_ids`` limits every candidate to those employees (an HBPR sees only
    its assigned population); ``include_leave=False`` drops leave candidates,
    which an HBPR-only viewer is denied."""
    team_member_ids = scoreable_member_ids(leader)
    if subject_ids is not None:
        team_member_ids = set(team_member_ids) & set(subject_ids)

    def _limit(qs, field):
        return qs if subject_ids is None else qs.filter(**{f'{field}__in': team_member_ids})

    today = business_today()
    candidates = []

    pending_leave = (
        LeaveRequest.objects.filter(user_id__in=team_member_ids, status='pending').select_related('user')
        if include_leave else []
    )
    pending_rows = list(pending_leave)
    submitted_days = [_local_date(r.submitted_at) for r in pending_rows if r.submitted_at]
    leave_holidays = global_holiday_dates(min(submitted_days), today) if submitted_days else set()
    for r in pending_rows:
        elapsed = (
            _elapsed_working_days(_local_date(r.submitted_at), today, leave_holidays)
            if r.submitted_at else 0
        )
        if elapsed > ESCALATION_LEAVE_SLA_DAYS:
            candidates.append({
                'kind': 'leave_pending', 'subject_id': r.user_id, 'subject_name': str(r.user),
                'detail': f'Leave request pending {elapsed} business days (SLA: {ESCALATION_LEAVE_SLA_DAYS}).',
                'since': _local_date(r.submitted_at),
            })

    stale_cutoff = today - timedelta(weeks=ESCALATION_IDLE_STALE_WEEKS)
    for flag in _limit(
            IdleFlag.objects.filter(flagged_by=leader, status='open'), 'employee_id',
    ).select_related('employee').prefetch_related('status_updates'):
        latest_update = max((u.week_of for u in flag.status_updates.all()), default=None)
        last_activity = latest_update or flag.flagged_on
        if last_activity < stale_cutoff:
            candidates.append({
                'kind': 'idle_flag_stale', 'subject_id': flag.employee_id, 'subject_name': str(flag.employee),
                'detail': f'Idle flag open with no status update since {last_activity}.',
                'since': last_activity,
            })

    pip_cutoff = today - timedelta(days=ESCALATION_PIP_PENDING_DAYS)
    for pip in _limit(PIPRecord.objects.filter(
            tl=leader, approved_at__isnull=True, created_at__date__lt=pip_cutoff),
            'employee_id').select_related('employee'):
        candidates.append({
            'kind': 'pip_pending_approval', 'subject_id': pip.employee_id, 'subject_name': str(pip.employee),
            'detail': f'PIP still pending HR approval since {pip.created_at.date()}.',
            'since': pip.created_at.date(),
        })

    for a in _limit(Absence.objects.filter(
            flagged_by=leader, addressed_on__isnull=True), 'employee_id').select_related('employee'):
        elapsed = count_business_days(a.absence_date, today) - 1
        if elapsed > ESCALATION_ABSENCE_SLA_DAYS:
            candidates.append({
                'kind': 'absence_unaddressed', 'subject_id': a.employee_id, 'subject_name': str(a.employee),
                'detail': f'Absence on {a.absence_date} unaddressed for {elapsed} business days.',
                'since': a.absence_date,
            })

    return candidates


def governance_records(
    leader, team_member_ids, year: int, subject_ids=None, include_review_content=True,
) -> dict:
    """Row-level detail (not just counts) for the export workbook's
    Governance sheet — open PIPs, open absences, pending promotion flags,
    and in-progress EPR cycles for this TL's team. Reuses the same
    querysets as pip_metrics/absence_metrics/promotion_ratio/epr_metrics,
    just without collapsing them to counts.

    ``subject_ids`` (when given) limits PIP/absence/promotion rows to those
    employees, so a viewer scoped to a subset never sees a record about someone
    outside it just because the TL once wrote it.

    EPR rows carry the stage dates, who recorded them and HBPR attendance;
    ``include_review_content`` (the leader and staff only, never an HBPR) adds the
    stage summary and reference link."""
    def _limit(qs, field):
        return qs if subject_ids is None else qs.filter(**{f'{field}__in': subject_ids})

    open_pips = [
        {'employee': str(p.employee), 'status': p.status, 'start_date': p.start_date.isoformat(),
         'approved': p.approved_at is not None, 'shared_notes': p.shared_notes}
        for p in _limit(PIPRecord.objects.filter(tl=leader), 'employee_id')
        .exclude(status__in=('completed', 'cancelled')).select_related('employee')
    ]
    open_absences = [
        {'employee': str(a.employee), 'absence_date': a.absence_date.isoformat(), 'reason': a.reason}
        for a in _limit(Absence.objects.filter(flagged_by=leader, addressed_on__isnull=True), 'employee_id')
        .select_related('employee')
    ]
    pending_promotions = [
        {'employee': str(p.employee), 'nominated_on': p.nominated_on.isoformat()}
        for p in _limit(PromotionFlag.objects.filter(nominated_by=leader, status='nominated'), 'employee_id')
        .select_related('employee')
    ]
    cycles = list(
        _limit(EPRCycle.objects.filter(user_id__in=team_member_ids, year=year), 'user_id')
        .select_related('user').prefetch_related('goals', 'stage_records__recorded_by')
    )
    stage_labels = dict(EPRStageRecord.STAGE_CHOICES)

    def _on(stamp):
        return stamp.date().isoformat() if stamp else None

    def _attended(cycle, stage):
        return any(r.hbpr_present for r in cycle.stage_records.all() if r.stage == stage)

    in_progress_cycles = [
        {
            'employee': str(c.user), 'year': c.year,
            'goal_setting_done': c.goal_setting_completed_at is not None,
            'mid_year_done': c.mid_year_completed_at is not None,
            'final_review_done': c.final_review_completed_at is not None,
            'goal_setting_on': _on(c.goal_setting_completed_at),
            'mid_year_on': _on(c.mid_year_completed_at),
            'final_review_on': _on(c.final_review_completed_at),
            'hbpr_mid_year': _attended(c, 'mid_year'),
            'hbpr_final_review': _attended(c, 'final_review'),
            'goal_count': len(c.goals.all()),
            'goal_titles': [g.description for g in c.goals.all()],
        }
        for c in cycles
    ]
    stage_evidence = [
        {
            'employee': str(c.user), 'year': c.year,
            'stage': stage_labels.get(r.stage, r.stage),
            'completed_on': _on(getattr(c, f'{r.stage}_completed_at')),
            'recorded_by': _pack_name(r.recorded_by),
            'hbpr_present': r.hbpr_present,
            'shared_with_employee': r.shared_with_employee,
            'reference_url': r.reference_url if include_review_content else '',
            'has_reference': bool(r.reference_url),
            'summary': r.summary if include_review_content else '',
        }
        for c in cycles
        for r in sorted(c.stage_records.all(), key=lambda rec: rec.id)
    ]
    return {
        'open_pips': open_pips,
        'open_absences': open_absences,
        'pending_promotions': pending_promotions,
        'epr_cycles': in_progress_cycles,
        'epr_stage_evidence': stage_evidence,
    }


def _current_state_metrics(user, team_member_ids) -> dict:
    """Metrics that describe "now", not a month — identical for every point of a
    trend, so `scorecard_trend` computes them once."""
    return {
        'idle': idle_metrics(user),
        'seniority': seniority_ratio(team_member_ids),
        'absences': absence_metrics(team_member_ids),
        'pip': pip_metrics(user),
        'escalation_count': len(escalation_candidates(user)),
    }


def month_blocks(user, month: date, team_member_ids, window: TrendWindow | None = None) -> dict:
    """The month-bound part of a scorecard: what the freeze stores."""
    meetings = meeting_compliance_metrics(user, team_member_ids, month, window)
    meetings.update(onboarding_metrics(user, month, window, member_ids=team_member_ids))
    return {
        'team_size': len(team_member_ids),
        'leave': leave_sla_metrics(team_member_ids, month, window),
        'overtime': ot_turnaround_metrics(user.id, month, window),
        'meetings': meetings,
    }


def _onboarding_hire_dates(member_ids) -> dict[int, date | None]:
    """user_id -> onboarding start: ``hire_date``, else the Tirane date of ``date_joined``
    (a UTC ``.date()`` put a 00:30 sign-up on the previous day, and so in another month)."""
    from django.contrib.auth.models import User
    return {
        user_id: hire_date or (_local_date(joined) if joined else None)
        for user_id, hire_date, joined in User.objects.filter(id__in=member_ids).values_list(
            'id', 'profile__hire_date', 'date_joined',
        )
    }


def _onboarding_due_map(leader, month: date, window: TrendWindow | None = None,
                        member_ids=None) -> dict[int, date]:
    """Resolve user_id -> due date for team joiners whose 14-day window closes in month.

    ``member_ids`` is the month's roster when the caller has one (the freeze job, a
    past-month export); otherwise the leader's live scoreable roster.
    """
    month = reporting_period(month)
    month_start, month_end = _month_bounds(month)

    if window is not None:
        starts = window.hire_dates
    else:
        starts = _onboarding_hire_dates(
            scoreable_member_ids(leader) if member_ids is None else member_ids,
        )

    due_map = {}
    for user_id, start in starts.items():
        if start is None or start < ONBOARDING_TRACKING_START:
            continue
        due = start + timedelta(days=ONBOARDING_WINDOW_DAYS)
        if month_start <= due < month_end:
            due_map[user_id] = due
    return due_map


def onboarding_metrics(leader, month: date, window: TrendWindow | None = None,
                       member_ids=None) -> dict:
    """Joiners due within 14 calendar days of hire date whose due date falls in this month.

    Cohort: scoreable_member_ids(leader) (link-only, keeps deactivated users; no is_active filter).
    start = profile.hire_date or user.date_joined.date().
    Skip start < ONBOARDING_TRACKING_START.
    due = start + timedelta(days=ONBOARDING_WINDOW_DAYS).
    Owned by the month `due` falls in (not the hire month).
    Done = exists Meeting(meeting_type='one_on_one', counterparty=joiner, onboarding_discussed=True, occurred_on <= due).
    No organizer filter.
    pct = round(done / due * 100, 1), None when due == 0.
    """
    due_map = _onboarding_due_map(leader, month, window, member_ids)
    due_count = len(due_map)
    if not due_map:
        return {'onboarding_due': 0, 'onboarding_done': 0, 'onboarding_pct': None}

    done_user_ids = set()
    if window is not None:
        for m in window.onboarding_meetings:
            if m.counterparty_id in due_map and m.occurred_on <= due_map[m.counterparty_id]:
                done_user_ids.add(m.counterparty_id)
    else:
        meetings = Meeting.objects.filter(
            meeting_type='one_on_one',
            onboarding_discussed=True,
            counterparty_id__in=due_map.keys(),
        )
        for m in meetings:
            if m.occurred_on <= due_map[m.counterparty_id]:
                done_user_ids.add(m.counterparty_id)

    done_count = len(done_user_ids)
    pct = round((done_count / due_count) * 100, 1) if due_count > 0 else None
    return {
        'onboarding_due': due_count,
        'onboarding_done': done_count,
        'onboarding_pct': pct,
    }


def onboarding_joiners(leader, month: date, member_ids=None) -> list[dict]:
    """Joiners due in this month, with their meeting status for the Governance sheet.

    Returns [{user_id, name, due, met_on: date | None, organizer_name: str | None}].
    met_on = earliest tagged one_on_one (onboarding_discussed=True, counterparty=joiner) with occurred_on <= due, else None.
    organizer_name = that meeting's organizer str, else None.
    Names and 1-on-1 dates: callers serve this to the leader and staff only.
    """
    due_map = _onboarding_due_map(leader, month, member_ids=member_ids)
    if not due_map:
        return []

    from django.contrib.auth.models import User
    users = {
        u.id: u
        for u in User.objects.filter(id__in=due_map.keys())
    }

    meetings = list(
        Meeting.objects.filter(
            meeting_type='one_on_one',
            onboarding_discussed=True,
            counterparty_id__in=due_map.keys(),
        ).select_related('organizer').order_by('occurred_on', 'id')
    )

    earliest_meeting = {}
    for m in meetings:
        cid = m.counterparty_id
        if cid in due_map and m.occurred_on <= due_map[cid]:
            if cid not in earliest_meeting:
                earliest_meeting[cid] = m

    joiners = []
    for user_id in sorted(due_map.keys(), key=lambda uid: (due_map[uid], _pack_name(users.get(uid)) or '')):
        user = users.get(user_id)
        due = due_map[user_id]
        m = earliest_meeting.get(user_id)
        joiners.append({
            'user_id': user_id,
            'name': _pack_name(user) if user else str(user_id),
            'due': due,
            'met_on': m.occurred_on if m else None,
            'organizer_name': _pack_name(m.organizer) if m and m.organizer else None,
        })
    return joiners


def snapshot_blocks(user, month: date, snapshots: dict | None = None) -> dict | None:
    """The stored month blocks when ``month`` is final, else ``None`` (compute live).

    ``snapshots`` is a ``{month: snapshot}`` preload (the trend), otherwise one lookup.
    A snapshot written before the freeze is provisional and is not trusted.
    """
    if not is_past_freeze(month):
        return None
    if snapshots is None:
        snapshot = ScorecardMonthSnapshot.objects.filter(leader=user, month=month).first()
    else:
        snapshot = snapshots.get(month)
    if snapshot is None or not is_frozen(month, snapshot.computed_at):
        return None
    return copy.deepcopy(snapshot.payload)


def build_scorecard(
    user, month: date, current_state: dict | None = None, year_metrics: dict | None = None,
    window: TrendWindow | None = None, snapshots: dict | None = None,
) -> dict:
    """Full scorecard for one TL (`user`) for `month`.

    `year_metrics` lets a multi-month caller (the trend) share the two
    calendar-year metrics across the months of one year instead of re-querying
    them for every point, and `window` does the same for leave, overtime and
    meetings.
    """
    team_member_ids = scoreable_member_ids(user)
    month = reporting_period(month)
    if current_state is None:
        current_state = _current_state_metrics(user, team_member_ids)
    if year_metrics is None:
        year_metrics = {}
    if month.year not in year_metrics:
        year_metrics[month.year] = {
            'review_dates': list(ReviewDelivery.objects.filter(
                leader=user, delivered_on__year=month.year,
            ).order_by('delivered_on').values_list('delivered_on', flat=True)),
            'promotion': promotion_ratio(team_member_ids, month.year, user),
            'tl_sync_dates': list(Meeting.objects.filter(
                organizer=user, meeting_type='tl_sync',
                occurred_on__gte=date(month.year, 1, 1), occurred_on__lt=date(month.year + 1, 1, 1),
            ).order_by('occurred_on').values_list('occurred_on', flat=True)),
        }
    year_part = copy.deepcopy(year_metrics[month.year])  # points are masked in place later
    review_dates = year_part.pop('review_dates')
    tl_sync_dates = year_part.pop('tl_sync_dates')
    month_part = snapshot_blocks(user, month, snapshots)
    frozen = month_part is not None
    if not frozen:
        month_part = month_blocks(user, month, team_member_ids, window)
    # Live, never frozen: the year-to-date pace and the targets change without a month closing.
    targets = scorecard_targets(user)
    month_end = _month_bounds(month)[1]
    return {
        'month': month.isoformat(),
        **month_part,
        'frozen': frozen,
        **year_part,
        **current_state,
        'review_deliveries_ytd': bisect_left(review_dates, month_end),
        'tl_sync_ytd': bisect_left(tl_sync_dates, month_end),
        'tl_sync_expected_ytd': math.ceil(targets['tl_sync_per_year'] * month.month / 12),
        'targets': targets,
    }
