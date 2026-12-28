"""One squad per leader (owner ruling, 2026-12-27): mark the squad action items and keep one squad plan.

A plan of an archived team is not revived for a leader whose HBPR assignment has its own cadence: it is
deleted, and 0026 adds that cadence. Meetings, skips and published minutes are left as they are. Data only;
the constraints follow in 0025.
"""
from django.db import migrations
from django.db.models import Q

from core.utils.timezone_local import business_today
from plugins.tl_scorecard.squad_sync import first_unfinished

# The most frequent first.
RANK = {'weekly': 0, 'biweekly': 1, 'monthly': 2}


def merge_squads(apps, schema_editor):
    Item = apps.get_model('tl_scorecard', 'MeetingActionItem')
    Plan = apps.get_model('tl_scorecard', 'MeetingPlan')
    # A team, or a squad meeting it was added in: the team link is empty once the team is gone.
    Item.objects.filter(
        Q(team__isnull=False) | Q(opened_in__meeting_type='team_meeting'), employee__isnull=True,
    ).update(for_squad=True)

    plans = {}
    for plan in Plan.objects.filter(meeting_type='team_meeting').select_related('team'):
        plans.setdefault(plan.leader_id, []).append(plan)
    assignments = first_unfinished(apps.get_model('users', 'HbprAlbanianTlAssignment'), business_today())
    for leader_id, rows in plans.items():
        dead = all(p.team and (not p.team.is_active or p.team.is_deleted) for p in rows)
        if dead and getattr(assignments.get(leader_id), 'cadence', None):
            Plan.objects.filter(pk__in=[p.pk for p in rows]).delete()
            continue
        keep = min(rows, key=lambda p: (
            not (p.team and p.team.is_active and not p.team.is_deleted), RANK.get(p.cadence, len(RANK)), p.pk))
        Plan.objects.filter(pk__in=[p.pk for p in rows if p.pk != keep.pk]).delete()
        Plan.objects.filter(pk=keep.pk).update(team=None)


class Migration(migrations.Migration):

    dependencies = [
        ('tl_scorecard', '0023_squad_without_team'),
        ('users', '0034_pmlinemanagerassignment_replaces'),
    ]

    operations = [migrations.RunPython(merge_squads, migrations.RunPython.noop)]
