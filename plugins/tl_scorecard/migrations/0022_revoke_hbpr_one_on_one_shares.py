"""Owner ruling 2026-12-27: a 1-on-1 is no longer shared with the HBPR. Stops the active
shares; the rows stay. Nothing to undo: a stopped share is not reopened."""
from django.db import migrations
from django.utils import timezone


def revoke(apps, schema_editor):
    apps.get_model('tl_scorecard', 'MeetingShare').objects.filter(
        role='hbpr', stopped_at__isnull=True, meeting__meeting_type='one_on_one',
    ).update(stopped_at=timezone.now())


class Migration(migrations.Migration):

    dependencies = [('tl_scorecard', '0021_one_on_one_label')]

    operations = [migrations.RunPython(revoke, migrations.RunPython.noop)]
