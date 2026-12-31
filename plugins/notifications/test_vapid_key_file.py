import stat
import tempfile
from pathlib import Path
from unittest.mock import patch

from django.test import SimpleTestCase

from plugins.notifications import vapid_utils


class VapidKeyFileTests(SimpleTestCase):
    def test_the_generated_key_file_is_readable_by_its_owner_only(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'vapid.json'
            with patch.object(vapid_utils, 'VAPID_KEYS_FILE', path):
                vapid_utils.generate_vapid_keys()
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
