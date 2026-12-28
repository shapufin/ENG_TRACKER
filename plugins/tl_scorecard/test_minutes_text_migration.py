"""0027 rebuilds the stored text of shared minutes, so a retired field is no longer in it."""
from datetime import date, datetime, timezone as dt_timezone
from importlib import import_module

from django.apps import apps as django_apps
from django.test import TestCase

from .meeting_types import definition_of
from .models import Meeting
from .testing import make_user

STORED = 'Summary\nApproximate number of calls: 12\n\nTopics\n- Roadmap'


class RebuildMinutesTextTests(TestCase):
    def setUp(self):
        self.lm = make_user('mt_lm')

    def _meeting(self, **extra):
        kind = 'one_on_one'
        minutes = {
            'version': 1, 'meeting_type': kind, 'date': '2026-11-02', 'header': {},
            'detail': {'call_count': 12}, 'attendance': [], 'action_items': [], 'revision': 1,
            'sections': [{'key': 'topics', 'heading': 'Topics', 'bullets': ['Roadmap']}],
        }
        assert 'call_count' not in [field.name for field in definition_of(kind).details]
        return Meeting.objects.create(**{
            'meeting_type': kind, 'organizer': self.lm, 'occurred_on': date(2026, 11, 2), 'template_version': 1,
            'shared_at': datetime(2026, 11, 2, tzinfo=dt_timezone.utc), 'published_minutes': minutes,
            'shared_summary': STORED, 'partner_summary': STORED, **extra})

    def _run(self):
        import_module('plugins.tl_scorecard.migrations.0027_rebuild_minutes_text').rebuild(django_apps, None)

    def test_the_retired_line_leaves_both_stored_texts(self):
        meeting = self._meeting()
        self._run()
        meeting.refresh_from_db()
        for text in (meeting.shared_summary, meeting.partner_summary):
            self.assertIn('- Roadmap', text)
            self.assertNotIn('number of calls', text)

    def test_free_text_and_empty_columns_are_left_alone(self):
        legacy = self._meeting(template_version=0, published_minutes=None, partner_summary='')
        unshared = self._meeting(shared_summary='', partner_summary='')
        self._run()
        legacy.refresh_from_db()
        unshared.refresh_from_db()
        self.assertEqual((legacy.shared_summary, legacy.partner_summary), (STORED, ''))
        self.assertEqual((unshared.shared_summary, unshared.partner_summary), ('', ''))
