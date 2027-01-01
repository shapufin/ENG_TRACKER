from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from .services import closer


class SnapshotClaimTests(TestCase):
    def test_stale_read(self):
        row = closer.YearSnapshot.objects.create(year=2022, status='failed')
        closer.YearSnapshot.objects.filter(pk=row.pk).update(status='building', started_at=timezone.now())
        with patch.object(closer, 'latest_snapshot', return_value=row):
            self.assertFalse(closer._lock_snapshot(row.year, False)[1])
