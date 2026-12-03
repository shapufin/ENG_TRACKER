# Backfill archived_at for teams retired before the field existed (or retired
# outside team_lifecycle.archive_team). Without a date the 365-day retention
# gate fails closed forever: the team can never be deleted or purged.

from django.db import migrations
from django.db.models import F


def backfill_archived_at(apps, schema_editor):
    Team = apps.get_model('users', 'Team')
    Team.objects.filter(is_active=False, archived_at__isnull=True).update(
        archived_at=F('updated_at'),
    )


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0031_phone_approval'),
    ]

    operations = [
        migrations.RunPython(backfill_archived_at, migrations.RunPython.noop),
    ]
