"""Skill progression: monthly level series, gains/drops and current certificates.

Read-only. Built from ``SkillRatingHistory`` (denormalised user/skill ids, so
rows survive a deleted rating) and ``UserSkill.certified_on``. No backfill: a
series is empty before its first recorded rating. A history row with
``new_level=None`` is a deletion and ends the series.
"""
from calendar import monthrange
from collections import defaultdict
from datetime import date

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
    """Level in force at the end of ``day``: the last row changed on or before it."""
    level = None
    for changed_day, new_level in rows:
        if changed_day > day:
            break
        level = new_level
    return level


def build_progression(member_ids, start, end, today=None):
    """Return the progression payload for ``member_ids`` over ``start``..``end``.

    Raises ``ValueError`` when the period spans more than ``MAX_MONTHS`` months.
    """
    months = _months(start, end)
    # Never sample past the requested end or past today: a later rating is not known
    # for the period, and a future month is not an observation.
    cap = min(end, today or business_today())
    if len(months) > MAX_MONTHS:
        raise ValueError(f"A period may span at most {MAX_MONTHS} months.")
    member_ids = list(member_ids)

    history = (
        SkillRatingHistory.objects
        .filter(user_id__in=member_ids, skill_id__isnull=False)
        .order_by("changed_at", "id")
        .values("user_id", "skill_id", "old_level", "new_level", "changed_at")
    )
    series = defaultdict(list)       # (user_id, skill_id) -> [(day, new_level)]
    first_day = {}                   # user_id -> earliest recorded day
    gains = defaultdict(int)
    drops = defaultdict(int)
    for row in history:
        day = _local_day(row["changed_at"])
        series[(row["user_id"], row["skill_id"])].append((day, row["new_level"]))
        first_day[row["user_id"]] = min(day, first_day.get(row["user_id"], day))
        if start <= day <= end and row["old_level"] is not None and row["new_level"] is not None:
            if row["new_level"] > row["old_level"]:
                gains[row["user_id"]] += 1
            elif row["new_level"] < row["old_level"]:
                drops[row["user_id"]] += 1

    certified = defaultdict(int)
    for user_id in UserSkill.objects.filter(
        user_id__in=member_ids, certified_on__gte=start, certified_on__lte=end
    ).values_list("user_id", flat=True):
        certified[user_id] += 1

    skill_names = dict(Skill.objects.filter(
        id__in={skill_id for _, skill_id in series}
    ).values_list("id", "name"))

    members = []
    for user_id in member_ids:
        skills = []
        for (owner, skill_id), rows in sorted(series.items(), key=lambda item: item[0][1]):
            if owner != user_id:
                continue
            skills.append({
                "skill_id": skill_id,
                "name": skill_names.get(skill_id, ""),
                "monthly": [
                    {"month": month.isoformat(), "level": _level_on(rows, min(_month_end(month), cap)) if month <= cap else None}
                    for month in months
                ],
            })
        monthly_average = []
        for index, month in enumerate(months):
            levels = [s["monthly"][index]["level"] for s in skills]
            rated = [level for level in levels if level is not None]
            value = round(sum(rated) / len(rated), 2) if rated else None
            monthly_average.append({"month": month.isoformat(), "value": value})
        members.append({
            "user_id": user_id,
            "first_rating_date": first_day[user_id].isoformat() if user_id in first_day else None,
            "gains": gains[user_id],
            "drops": drops[user_id],
            "certified": certified[user_id],
            "monthly_average": monthly_average,
            "skills": skills,
        })

    return {
        "months": [month.isoformat() for month in months],
        "summary": {
            "gains": sum(m["gains"] for m in members),
            "drops": sum(m["drops"] for m in members),
            "certified": sum(m["certified"] for m in members),
            "member_count": len(members),
        },
        "members": members,
    }
