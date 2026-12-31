import io
import zipfile

from django.test import SimpleTestCase

from plugins.site_backup.services.restore import RestoreError, _preview_media


class PreviewMediaTests(SimpleTestCase):
    def test_the_preview_refuses_a_path_outside_media(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as archive:
            archive.writestr('media/../../outside.txt', 'x')
        with zipfile.ZipFile(buffer) as archive, self.assertRaises(RestoreError):
            _preview_media(archive)
