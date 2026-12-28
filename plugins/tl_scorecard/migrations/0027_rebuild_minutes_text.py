"""Writes the stored text of shared minutes again from each meeting's saved copy (owner ruling
2026-12-28), so a field retired since the share is in neither search, exports nor year archives.

Only template meetings with a saved copy; free text typed before templates is never touched.
"""
from django.db import migrations

from plugins.tl_scorecard.meeting_minutes import own_audience, shared_text


def rebuild(apps, schema_editor):
    meetings = apps.get_model('tl_scorecard', 'Meeting')._base_manager
    rows = meetings.filter(template_version__gt=0, published_minutes__isnull=False).only(
        'meeting_type', 'published_minutes', 'shared_summary', 'partner_summary')
    for row in rows.iterator(chunk_size=200):
        texts = {
            'shared_summary': shared_text(row, row.shared_summary, own_audience(row)),
            'partner_summary': shared_text(row, row.partner_summary, 'partner'),
        }
        if texts != {name: getattr(row, name) for name in texts}:
            meetings.filter(pk=row.pk).update(**texts)


class Migration(migrations.Migration):

    dependencies = [('tl_scorecard', '0026_one_squad_schedule')]

    operations = [migrations.RunPython(rebuild, migrations.RunPython.noop)]
