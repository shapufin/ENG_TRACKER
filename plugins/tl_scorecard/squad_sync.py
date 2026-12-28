"""Gives every Line Manager who had an HBPR cadence a squad plan (owner ruling 2026-12-27).

Used by migration 0026, with the historical models, and by ``sync_squad_schedules``
for restored backups. Only adds missing plans; never updates or deletes.
"""
from django.db.models import Q

from core.utils.timezone_local import business_today


def first_unfinished(Assignment, today) -> dict:
    """``{leader_id: row}``: the earliest unfinished assignment, so the one in effect today, else the next."""
    first = {}
    for row in Assignment.objects.filter(
            Q(effective_to__isnull=True) | Q(effective_to__gte=today)).order_by('effective_from', 'id'):
        first.setdefault(row.albanian_tl_id, row)
    return first


def add_missing_squad_plans(apps, *, today=None, dry_run=False) -> list:
    """Returns the ids of the leaders who got (or, dry run, would get) a plan."""
    today = today or business_today()
    Assignment = apps.get_model('users', 'HbprAlbanianTlAssignment')
    Plan = apps.get_model('tl_scorecard', 'MeetingPlan')
    planned = set(Plan.objects.filter(meeting_type='team_meeting').values_list('leader_id', flat=True))
    first = first_unfinished(Assignment, today)
    missing = [row for leader_id, row in first.items() if row.cadence and leader_id not in planned]
    if not dry_run:
        Plan.objects.bulk_create([
            Plan(
                leader_id=row.albanian_tl_id, meeting_type='team_meeting', cadence=row.cadence,
                cadence_day_of_week=row.cadence_day_of_week, cadence_nth_week=row.cadence_nth_week,
                effective_from=row.effective_from,
            ) for row in missing
        ])
    return [row.albanian_tl_id for row in missing]
