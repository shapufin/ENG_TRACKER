"""Meetings moved from the PM's Records tab to PM Meetings: stored share alerts follow them."""
from django.db import migrations


def open_pm_meetings(apps, schema_editor):
    apps.get_model('notifications', 'Notification').objects.filter(
        link='/pm/scorecard?tab=records', dedupe_key__startswith='one-on-one-shared:',
    ).update(link='/pm/meetings')


class Migration(migrations.Migration):
    dependencies = [('notifications', '0012_pushsubscription_failure_count')]

    operations = [migrations.RunPython(open_pm_meetings, migrations.RunPython.noop)]
