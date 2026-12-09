"""
Management command to recompute MonthlyKPI records from existing TicketImportBatch data.

Usage:
    python manage.py recompute_kpis
    python manage.py recompute_kpis --user-id 42
    python manage.py recompute_kpis --dry-run

This is useful when MonthlyKPI records are missing or stale because signals
were not connected (e.g. before the apps.py ready() fix was deployed).
"""

from django.core.management.base import BaseCommand
from django.contrib.auth.models import User
from django.db.models import Count

from plugins.ticket_kpi.models import TicketImportBatch, MonthlyKPI, NormalizedTicket
from plugins.ticket_kpi.analytics import compute_monthly_kpi
from plugins.ticket_kpi.mapping_engine import (
    ColumnMapper,
    INC_SLA_SECONDS,
    parse_business_duration,
)
from plugins.ticket_kpi.status_groups import status_group
from core.utils.tabular_file import suggest_mapping


class Command(BaseCommand):
    help = 'Recompute MonthlyKPI records from existing TicketImportBatch data.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--user-id',
            type=int,
            help='Only recompute for this user ID (default: all users with batches).',
        )
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Show what would be recomputed without making changes.',
        )
        parser.add_argument(
            '--backfill-from-raw',
            action='store_true',
            help=(
                'Backfill missing status, business_duration_seconds, '
                'time_to_resolution_hours, and sla_breached from raw_data.'
            ),
        )
        parser.add_argument(
            '--compute-sla',
            action='store_true',
            help='With --backfill-from-raw, derive sla_breached even if profile.compute_sla is False.',
        )

    def _backfill_batches(self, queryset, force_sla: bool, dry_run: bool) -> int:
        updated_total = 0
        for batch in queryset.select_related('profile').iterator():
            profile = batch.profile
            mapper = ColumnMapper(profile=profile)
            transforms = (profile.value_transforms or {}) if profile else {}
            unit = getattr(profile, 'business_duration_unit', 'seconds') if profile else 'seconds'
            compute_sla = force_sla or bool(getattr(profile, 'compute_sla', False))
            compute_res = getattr(profile, 'compute_resolution_time', True) if profile else True

            to_update = []
            for ticket in batch.tickets.all().iterator():
                raw = ticket.raw_data or {}
                if not raw:
                    continue
                raw_keys = list(raw.keys())
                bd_col = (profile.field_mapping or {}).get('business_duration') if profile else None
                if not bd_col:
                    bd_col = suggest_mapping(
                        raw_keys, {'business_duration': ColumnMapper.KNOWN_ALIASES['business_duration']}
                    ).get('business_duration')
                tt_col = (profile.field_mapping or {}).get('ticket_type') if profile else None
                if not tt_col:
                    tt_col = suggest_mapping(
                        raw_keys, {'ticket_type': ColumnMapper.KNOWN_ALIASES['ticket_type']}
                    ).get('ticket_type')

                changed = False
                norm_status = mapper._transform_value('status', ticket.status, transforms)
                if norm_status and norm_status != ticket.status:
                    ticket.status = norm_status
                    changed = True

                duration = ticket.business_duration_seconds
                if duration is None and bd_col and bd_col in raw:
                    duration = parse_business_duration(raw.get(bd_col), unit)
                    if duration is not None:
                        ticket.business_duration_seconds = duration
                        changed = True

                if (
                    compute_res
                    and ticket.time_to_resolution_hours is None
                    and duration is not None
                    and status_group(ticket.status) == 'closed'
                ):
                    ticket.time_to_resolution_hours = round(duration / 3600, 2)
                    changed = True

                if compute_sla and ticket.sla_breached is None and duration is not None:
                    if tt_col and tt_col in raw:
                        norm_type = mapper._transform_value('ticket_type', raw.get(tt_col), transforms)
                        is_incident = str(norm_type).strip().upper() == 'INC'
                    else:
                        is_incident = (ticket.ticket_id or '').upper().startswith('INC')
                    if is_incident:
                        ticket.sla_breached = duration > INC_SLA_SECONDS
                        changed = True

                if changed:
                    to_update.append(ticket)

            if to_update:
                updated_total += len(to_update)
                if not dry_run:
                    NormalizedTicket.objects.bulk_update(
                        to_update,
                        ['status', 'business_duration_seconds', 'time_to_resolution_hours', 'sla_breached'],
                        batch_size=500,
                    )
        return updated_total

    def handle(self, *args, **options):
        user_id = options.get('user_id')
        dry_run = options.get('dry_run')
        backfill = options.get('backfill_from_raw')
        force_sla = options.get('compute_sla')

        queryset = TicketImportBatch.objects.filter(is_overridden=False)
        if user_id:
            queryset = queryset.filter(user_id=user_id)

        if backfill:
            backfilled = self._backfill_batches(queryset, force_sla=force_sla, dry_run=dry_run)
            verb = 'Would backfill' if dry_run else 'Backfilled'
            self.stdout.write(self.style.SUCCESS(f'{verb} {backfilled} ticket(s) from raw_data.'))

        # Get distinct user/month pairs that have non-overridden batches
        pairs = (
            queryset.values('user_id', 'month')
            .annotate(batch_count=Count('id'))
            .order_by('user_id', 'month')
        )

        if not pairs:
            self.stdout.write(self.style.WARNING('No batches found to recompute.'))
            return

        self.stdout.write(f'Found {len(pairs)} user/month pair(s) to process.')

        recomputed = 0
        skipped = 0
        deleted = 0

        for pair in pairs:
            existing_kpi = MonthlyKPI.objects.filter(
                user_id=pair['user_id'], month=pair['month']
            ).first()

            if dry_run:
                if existing_kpi:
                    self.stdout.write(
                        f'  Would update: user={pair["user_id"]} '
                        f'month={pair["month"]} (current total={existing_kpi.total_tickets})'
                    )
                else:
                    self.stdout.write(
                        f'  Would create: user={pair["user_id"]} month={pair["month"]}'
                    )
                recomputed += 1
                continue

            kpi = compute_monthly_kpi(
                user=User.objects.get(id=pair['user_id']),
                month=pair['month'],
            )

            if kpi:
                recomputed += 1
                self.stdout.write(
                    self.style.SUCCESS(
                        f'  Recomputed: user={pair["user_id"]} '
                        f'month={pair["month"]} total_tickets={kpi.total_tickets}'
                    )
                )
            else:
                # compute_monthly_kpi returned None — no valid tickets found
                skipped += 1
                self.stdout.write(
                    self.style.WARNING(
                        f'  Skipped (no valid tickets): user={pair["user_id"]} '
                        f'month={pair["month"]}'
                    )
                )

        # Also clean up orphaned MonthlyKPI records — KPIs whose (user, month)
        # pair has no non-overridden batch. The old per-user check was too
        # coarse: it kept KPIs for months that had no batch as long as the user
        # had *some* batch in another month.
        active_pairs = TicketImportBatch.objects.filter(
            is_overridden=False
        ).values_list('user_id', 'month')
        active_pair_set = set(active_pairs)
        if user_id:
            active_pair_set = {
                (uid, m) for (uid, m) in active_pair_set if uid == user_id
            }

        orphaned_pks = []
        for kpi in MonthlyKPI.objects.only('pk', 'user_id', 'month').iterator():
            if user_id and kpi.user_id != user_id:
                continue
            if (kpi.user_id, kpi.month) not in active_pair_set:
                orphaned_pks.append(kpi.pk)

        orphaned_kpis = MonthlyKPI.objects.filter(pk__in=orphaned_pks)
        orphaned_count = len(orphaned_pks)
        if orphaned_count > 0:
            if dry_run:
                self.stdout.write(
                    self.style.WARNING(
                        f'Would delete {orphaned_count} orphaned MonthlyKPI record(s).'
                    )
                )
            else:
                orphaned_kpis.delete()
                self.stdout.write(
                    self.style.WARNING(
                        f'Deleted {orphaned_count} orphaned MonthlyKPI record(s).'
                    )
                )
            deleted = orphaned_count

        if dry_run:
            self.stdout.write(
                self.style.SUCCESS(
                    f'Dry run complete: {recomputed} would be recomputed, '
                    f'{deleted} would be deleted, {skipped} skipped.'
                )
            )
        else:
            self.stdout.write(
                self.style.SUCCESS(
                    f'Done: {recomputed} recomputed, {deleted} deleted, {skipped} skipped.'
                )
            )
