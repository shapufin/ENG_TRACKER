"""The browser runs write from several threads to one SQLite file."""
import importlib

from django.test import SimpleTestCase


class E2ESettingsTests(SimpleTestCase):
    def test_a_transaction_takes_the_write_lock_at_its_start(self):
        # Without it a request that reads first and writes later answers 500 "database is locked"
        # at once when another one saves in between; the timeout does not help there.
        options = importlib.import_module('config.settings_e2e').DATABASES['default']['OPTIONS']
        self.assertEqual(options.get('transaction_mode'), 'IMMEDIATE')
