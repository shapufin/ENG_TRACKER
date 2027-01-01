from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from .services.restore import RestoreError, _install_media


class MediaRollbackTests(TestCase):
    def test_partial_install(self):
        with TemporaryDirectory() as root:
            first, second, dest, conflict = [Path(root) / name for name in ('a', 'b', 'old', 'dir')]
            first.write_text('new')
            second.write_text('new')
            dest.write_text('old')
            conflict.mkdir()
            with self.assertRaises(RestoreError):
                _install_media([(first, dest), (second, conflict)])
            self.assertEqual(dest.read_text(), 'old')

    def test_failure_after_install_restores_original_and_removes_new_file(self):
        from .services.restore import _media_installation

        with TemporaryDirectory() as root:
            first, second, dest, new = [Path(root) / name for name in ('a', 'b', 'old', 'created')]
            first.write_text('changed')
            second.write_text('new')
            dest.write_text('old')
            with self.assertRaisesRegex(RuntimeError, 'commit failed'):
                with _media_installation([(first, dest), (second, new)]) as (install, _):
                    install()
                    self.assertEqual(dest.read_text(), 'changed')
                    self.assertTrue(new.exists())
                    raise RuntimeError('commit failed')
            self.assertEqual(dest.read_text(), 'old')
            self.assertFalse(new.exists())

    def test_failed_undo_preserves_recovery_map(self):
        import json
        from unittest.mock import patch
        from .services.restore import MediaRecoveryError, _media_installation

        with TemporaryDirectory() as root:
            staged, target = Path(root) / 'source', Path(root) / 'target'
            staged.write_text('new')
            target.write_text('old')
            with self.assertRaises(MediaRecoveryError), self.assertLogs('plugins.site_backup.services.restore'):
                with patch('os.replace', side_effect=[None, OSError('rollback failed')]):
                    with _media_installation([(staged, target)]) as (install, _):
                        install()
                        raise RuntimeError('commit failed')
            mapping = json.loads((Path(root) / 'recovery.json').read_text())
            self.assertEqual(mapping[0]['target'], str(target))
            self.assertEqual(Path(mapping[0]['original']).read_text(), 'old')
