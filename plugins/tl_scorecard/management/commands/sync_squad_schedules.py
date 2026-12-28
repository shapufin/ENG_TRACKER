"""Repeats the data step of migration 0026, for a restored backup."""
from django.apps import apps
from django.core.management.base import BaseCommand

from plugins.tl_scorecard.squad_sync import add_missing_squad_plans


class Command(BaseCommand):
    help = 'Add the missing squad meeting schedules from the stored HBPR cadences.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true')

    def handle(self, *args, **options):
        leaders = add_missing_squad_plans(apps, dry_run=options['dry_run'])
        verb = 'Would add' if options['dry_run'] else 'Added'
        self.stdout.write(f'{verb} {len(leaders)} squad meeting schedule(s).')
