"""Owner ruling 2026-12-27: the squad meeting is the meeting with the HBPR and its plan is the
only schedule. Adds the missing plans from the stored cadences; nothing is changed or deleted."""
from django.db import migrations, models

from plugins.tl_scorecard.squad_sync import add_missing_squad_plans


def add_plans(apps, schema_editor):
    add_missing_squad_plans(apps)


class Migration(migrations.Migration):

    dependencies = [
        ('tl_scorecard', '0025_squad_constraints'),
        ('users', '0034_pmlinemanagerassignment_replaces'),
    ]

    operations = [
        migrations.AlterField(
            model_name='hbprgovernanceevidence',
            name='kind',
            field=models.CharField(choices=[('cadence_meeting', 'Squad Meeting (earlier entry)'), ('epr_mid_year', 'EPR mid-year participation'), ('epr_year_end', 'EPR year-end participation')], max_length=20),
        ),
        migrations.RunPython(add_plans, migrations.RunPython.noop),
    ]
