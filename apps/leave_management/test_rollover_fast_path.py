from datetime import date
from unittest.mock import patch

from django.contrib.auth.models import User
from django.test import TestCase

from core.utils.clock_testing import pin_clock

from .services import carry_over
from .viewsets import ensure_current_year_balance


class CompletedRolloverTests(TestCase):
    def test_completed_year_skips_lock(self):
        carry_over.GlobalSettings.objects.update_or_create(pk=1, defaults={'carry_over_applied_year': 2027})
        manager = carry_over.GlobalSettings.objects
        with patch.object(manager, 'select_for_update', wraps=manager.select_for_update) as lock:
            self.assertEqual(carry_over.apply_year_end_carry_over(date(2027, 1, 1)), {'created': 0, 'skipped': 0})
            lock.assert_not_called()

    def test_balance_creation_requests_settings_lock(self):
        carry_over.GlobalSettings.objects.update_or_create(pk=1, defaults={'carry_over_applied_year': 2027})
        manager = carry_over.GlobalSettings.objects
        with patch.object(manager, 'select_for_update', wraps=manager.select_for_update) as lock:
            self.addCleanup(pin_clock(date(2027, 12, 31)))
            ensure_current_year_balance(User.objects.create_user(username='year_end_worker'), 2027)
            lock.assert_called_once()
