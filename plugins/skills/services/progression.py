"""Skill progression: monthly level series, gains/drops and current certificates.

Read-only. Built from SkillRatingHistory (denormalised user/skill ids, so rows
survive a deleted rating) and UserSkill.certified_on. No backfill: a series is
empty before its first recorded rating. A history row with new_level=None is a
deletion and ends the series. A month is sampled no later than the period end
and no later than today, so a later rating or a future month is never shown.
"""
from calendar import monthrange
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone as dt_timezone

from django.db.models import F
from django.utils import timezone

from core.utils.timezone_local import business_today, business_tz
from plugins.skills.models import Skill, SkillRatingHistory, UserSkill

MAX_MONTHS = 12


def _months(start, end):
    months = []
    year, month = start.year, start.month
    while (year, month) <= (end.year, end.month):
        months.append(date(year, month, 1))
        month += 1
        if month == 13:
            year, month = year + 1, 1
    return months


def _month_end(month_start):
    return date(month_start.year, month_start.month,
                monthrange(month_start.year, month_start.month)[1])


def _local_day(moment):
    return timezone.localtime(moment, business_tz()).date()


def _level_on(rows, day):
    """Sample the latest value (level or observation) on or before ``day``."""
    value = None
    for changed_day, observation in rows:
        if changed_day > day:
            break
        value = observation
    return value


def build_progression(member_ids, start, end, today=None):
    """Return the progression payload for ``member_ids`` over ``start``..``end``.

    Raises ``ValueError`` when the period spans more than ``MAX_MONTHS`` months.
    Query count is constant: one history query, one certificate query, one name query.
    """
    months = _months(start, end)
    if len(months) > MAX_MONTHS:
        raise ValueError(f"A period may span at most {MAX_MONTHS} months.")
    member_ids = list(member_ids)
    today_day = today or business_today()
    cap = min(end, today_day)
    # A generous UTC bound. Rows after the period end are dropped by local day below.
    load_before = timezone.make_aware(
        datetime.combine(end + timedelta(days=2), time.min), dt_timezone.utc)

    history = (
        SkillRatingHistory.objects
        .filter(user_id__in=member_ids, skill_id__isnull=False, changed_at__lt=load_before)
        .order_by("changed_at", "id")
        .values("user_id", "skill_id", "old_level", "new_level", "changed_at")
    )
    series = defaultdict(lambda: defaultdict(list))  # user -> skill -> [(day, level)]
    first_day = {}
    gains = defaultdict(int)
    drops = defaultdict(int)
    period_rows = defaultdict(list)  # user -> [(day, skill_id, old_level, new_level)]
    for row in history:
        user_id = row["user_id"]
        day = _local_day(row["changed_at"])
        if day > end:
            continue
        skill_id = row["skill_id"]
        series[user_id][skill_id].append((day, row["new_level"]))
        if user_id not in first_day or day < first_day[user_id]:
            first_day[user_id] = day
        if start <= day <= end:
            period_rows[user_id].append((day, skill_id, row["old_level"], row["new_level"]))
            if row["old_level"] is not None and row["new_level"] is not None:
                if row["new_level"] > row["old_level"]:
                    gains[user_id] += 1
                elif row["new_level"] < row["old_level"]:
                    drops[user_id] += 1

    certified = defaultdict(int)
    for user_id in UserSkill.objects.filter(
        user_id__in=member_ids, certified_on__gte=start, certified_on__lte=end
    ).values_list("user_id", flat=True):
        certified[user_id] += 1

    skill_ids = {skill_id for skills in series.values() for skill_id in skills}
    skill_info = {
        skill_id: (name, category)
        for skill_id, name, category in Skill.objects.filter(id__in=skill_ids)
        .values_list("id", "name", "category__name")
    }

    members = []
    for user_id in member_ids:
        skills = []
        user_series = series.get(user_id, {})
        for skill_id in sorted(user_series):
            rows = user_series[skill_id]
            skills.append({
                "skill_id": skill_id,
                "name": skill_info.get(skill_id, ("", ""))[0],
                "monthly": [
                    {"month": month.isoformat(),
                     "level": _level_on(rows, min(_month_end(month), cap)) if month <= cap else None}
                    for month in months
                ],
            })
        monthly_average = []
        for index, month in enumerate(months):
            rated = [s["monthly"][index]["level"] for s in skills
                     if s["monthly"][index]["level"] is not None]
            value = round(sum(rated) / len(rated), 2) if rated else None
            monthly_average.append({"month": month.isoformat(), "value": value})
        baseline_day = first_day.get(user_id)
        events = []
        baseline_skills = []
        for day, skill_id, old_level, new_level in period_rows.get(user_id, []):
            name, category = skill_info.get(skill_id, ("", ""))
            if day == baseline_day:
                continue
            if old_level is None and new_level is None:
                continue
            if old_level is None:
                kind = "added"
            elif new_level is None:
                kind = "removed"
            elif new_level > old_level:
                kind = "gain"
            elif new_level < old_level:
                kind = "drop"
            else:
                continue
            events.append({
                "skill_id": skill_id,
                "name": name,
                "category": category,
                "date": day.isoformat(),
                "old_level": old_level,
                "new_level": new_level,
                "kind": kind,
            })
        events.reverse()  # rows arrive in (changed_at, id) order, so this is newest first
        for skill_id in sorted(user_series):
            rows = user_series[skill_id]
            if baseline_day is not None and rows[0][0] == baseline_day \
                    and _level_on(rows, min(end, cap)) is not None:
                baseline_skills.append({"skill_id": skill_id,
                                        "name": skill_info.get(skill_id, ("", ""))[0]})
        baseline_skills.sort(key=lambda skill: skill["name"])
        members.append({
            "user_id": user_id,
            "first_rating_date": baseline_day.isoformat() if baseline_day else None,
            "gains": gains[user_id],
            "drops": drops[user_id],
            "certified": certified[user_id],
            "monthly_average": monthly_average,
            "skills": skills,
            "events": events,
            "baseline_skills": baseline_skills,
        })

    return {
        "months": [month.isoformat() for month in months],
        "today": today_day.isoformat(),
        "summary": {
            "gains": sum(m["gains"] for m in members),
            "drops": sum(m["drops"] for m in members),
            "certified": sum(m["certified"] for m in members),
            "member_count": len(members),
        },
        "members": members,
    }


def _personal_event_kind(old_level, new_level):
    if new_level is None:
        return "removed"
    if old_level is None:
        return "added"
    if new_level == old_level:
        return "unchanged"
    return "gain" if new_level > old_level else "drop"


def build_personal_skill_timeline(user_id, skill_id, months=6, now=None):
    """Return monthly observations and audit events for one skill in one query."""
    if not isinstance(months, int) or not 2 <= months <= MAX_MONTHS:
        raise ValueError(f"Months must be between 2 and {MAX_MONTHS}.")

    now = now or timezone.now()
    tz = business_tz()
    # Add elapsed time in UTC so the endpoint stays exclusive during a repeated local hour.
    as_of = timezone.localtime(now, dt_timezone.utc)
    local_as_of = timezone.localtime(as_of, tz)
    as_of_date = local_as_of.date()
    current_month = as_of_date.replace(day=1)
    month_index = current_month.year * 12 + current_month.month - 1
    year, zero_based_month = divmod(month_index - (months - 1), 12)
    window_start = date(year, zero_based_month + 1, 1)

    history = (
        SkillRatingHistory.objects.filter(user_id=user_id, skill_id=skill_id, changed_at__lte=now)
        .order_by("changed_at", "id")
        .values(
            "id", "old_level", "new_level", "source", "changed_at",
            changed_by_name=F("changed_by__username"),
        )
    )
    anchor = None
    observations = []
    events = []
    for row in history:
        day = _local_day(row["changed_at"])
        changed_at = timezone.localtime(row["changed_at"], tz).isoformat()
        level = row["new_level"]
        observation = {
            "level": level,
            "changed_at": changed_at,
            "state": "removed" if level is None else "observed",
        }
        if day < window_start:
            anchor = (day, observation)
        elif day <= as_of_date:
            observations.append((day, observation))
            events.append({
                "id": row["id"],
                "old_level": row["old_level"],
                "new_level": level,
                "kind": _personal_event_kind(row["old_level"], level),
                "source": row["source"],
                "changed_by_name": row["changed_by_name"],
                "changed_at": changed_at,
                "business_date": day.isoformat(),
            })

    if anchor is not None:
        observations.insert(0, anchor)
    samples = [(day, (day, observation)) for day, observation in observations]
    points = []
    for month in _months(window_start, current_month):
        is_complete = month < current_month
        sample_day = _month_end(month) if is_complete else as_of_date
        endpoint = (
            datetime.combine(sample_day + timedelta(days=1), time.min, tzinfo=tz)
            if is_complete else as_of + timedelta(microseconds=1)
        )
        sample = _level_on(samples, sample_day)
        level, observed_at, state = None, None, "unknown"
        if sample is not None:
            observed_day, observation = sample
            level = observation["level"]
            observed_at = observation["changed_at"]
            state = observation["state"]
            if level is not None and observed_day < month:
                state = "carried"
        points.append({
            "month": month.isoformat(),
            "is_complete": is_complete,
            "is_to_date": not is_complete,
            "exclusive_endpoint": timezone.localtime(endpoint, tz).isoformat(),
            "observed_level": level,
            "observed_at": observed_at,
            "state": state,
            "carried": state == "carried",
        })

    return {
        "as_of_date": as_of_date.isoformat(),
        "as_of_timestamp": local_as_of.isoformat(),
        "months_count": months,
        "current_level": points[-1]["observed_level"],
        "anchor": anchor[1] if anchor is not None else None,
        "points": points,
        "events": list(reversed(events)),
    }
