from unittest.mock import patch

from django.test import TestCase

from . import scheduled_reports as scheduler


class ScheduleRevisionTests(TestCase):
    def test_changed_recipients(self):
        row = scheduler.ScheduledReport.objects.create(name='demo', recipients=['a@example.invalid'])

        def render(report):
            report.recipients = ['b@example.invalid']
            report.save()
            return b'data', 'text/csv', 'csv'

        with patch.object(scheduler, '_render', render), patch.object(scheduler, 'EmailMessage') as mail:
            self.assertEqual(scheduler.run_due_reports(), 0)
            mail.assert_not_called()
        row.refresh_from_db()
        self.assertIsNone(row.last_run_at)
