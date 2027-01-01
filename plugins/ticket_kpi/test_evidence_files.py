"""Evidence files follow their record: replaced or deleted records leave nothing behind."""
import shutil
import tempfile
from datetime import date

from django.contrib.auth.models import User
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .models import KPIEvidence
from .signals import connect

EMAIL = b'From: a@example.com\nTo: b@example.com\nSubject: %s\n\nbody\n'
MEDIA = tempfile.mkdtemp()


@override_settings(MEDIA_ROOT=MEDIA)
class EvidenceFileTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        connect()
        self.staff = User.objects.create_user('ev_staff', password='x', is_staff=True)
        self.api = APIClient()
        self.api.force_authenticate(self.staff)
        self.doc = KPIEvidence(
            user=self.staff, month=date(2026, 5, 1), evidence_type='email_thread',
            parsed_email={'subject': 'Old subject'},
        )
        self.doc.file.save('old.eml', ContentFile(EMAIL % b'Old subject'), save=False)
        self.doc.save()
        self.old_name = self.doc.file.name

    def patch(self, **data):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.api.patch(
                f'/api/plugins/ticket_kpi/evidence/{self.doc.pk}/', data, format='multipart')
        self.assertEqual(response.status_code, 200, response.content)
        self.doc.refresh_from_db()

    def test_a_replacement_drops_the_old_file_and_its_preview(self):
        self.patch(file=SimpleUploadedFile('new.eml', EMAIL % b'New subject'))
        self.assertFalse(self.doc.file.storage.exists(self.old_name))
        self.assertEqual(self.doc.parsed_email.get('subject'), 'New subject')

    def test_a_replacement_that_is_not_an_email_has_no_preview(self):
        self.patch(file=SimpleUploadedFile('note.txt', b'hi'), evidence_type='document')
        self.assertFalse(self.doc.parsed_email)

    def test_editing_the_description_keeps_the_file(self):
        self.patch(description='context')
        self.assertTrue(self.doc.file.storage.exists(self.old_name))
        self.assertEqual(self.doc.parsed_email, {'subject': 'Old subject'})

    def test_deleting_the_record_deletes_the_file(self):
        with self.captureOnCommitCallbacks(execute=True):
            self.doc.delete()
        self.assertFalse(KPIEvidence._meta.get_field('file').storage.exists(self.old_name))

    def test_restore_reusing_deleted_filename_keeps_file_at_commit(self):
        name = self.doc.file.name
        with self.captureOnCommitCallbacks(execute=True):
            self.doc.delete()
            self.doc.save(force_insert=True)
        self.assertTrue(self.doc.file.storage.exists(name))
