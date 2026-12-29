"""The PM records workbook: every matching row, the same privacy as the list."""
from io import BytesIO
from unittest.mock import patch

from django.core.cache import cache
from openpyxl import load_workbook

from plugins.tl_scorecard.models import IdleFlag, Meeting
from plugins.tl_scorecard.test_pm_scorecard_api import PmScorecardApiTests as _Base
from datetime import date

URL = '/api/plugins/tl_scorecard/pm/records/export/'
LIST = '/api/plugins/tl_scorecard/pm/records/'


class PmRecordsExportTests(_Base):
    def setUp(self):
        super().setUp()
        cache.clear()  # the export throttle counts per user across tests
        self.api.force_authenticate(self.pm)

    def _book(self, **params):
        response = self.api.get(URL, params)
        self.assertEqual(response.status_code, 200, getattr(response, 'data', None))
        return load_workbook(BytesIO(response.content)), response

    def _rows(self, **params):
        header, *rows = self._book(**params)[0]['Records'].values
        return [dict(zip(header, row)) for row in rows]

    def test_export_has_every_row_of_the_filtered_list_in_order(self):
        IdleFlag.objects.bulk_create([
            IdleFlag(employee=self.emp, flagged_by=self.lm, flagged_on=date(2026, 11, 1), status='open')
            for _ in range(130)
        ])
        for params in ({}, {'type': 'idle'}, {'search': 'idle'}, {'from': '2026-12-01'}):
            with self.subTest(params=params):
                total = self.api.get(LIST, params).data['count']
                rows = self._rows(**params)
                self.assertEqual(len(rows), total)
                first = self.api.get(LIST, {**params, 'page_size': 100}).data['results']
                self.assertEqual([r['Record'] for r in rows[:len(first)]], [r['title'] for r in first])

    def test_export_keeps_private_text_out_and_neutralises_formulas(self):
        Meeting.objects.create(
            meeting_type='team_meeting', organizer=self.lm, occurred_on=date(2026, 12, 9),
            pm_note='=HYPERLINK("x")', shared_summary='SQUAD ONLY',
        )
        book, response = self._book()
        text = ' '.join(str(v) for sheet in book for row in sheet.values for v in row if v is not None)
        for secret in ('SECRET', 'PRIVATE', 'SQUAD ONLY', 'Medical clinic'):
            self.assertNotIn(secret, text)
        self.assertIn('Agreed Q1 focus areas', text)
        note = next(r['Note for PM'] for r in self._rows(type='meeting') if r['Note for PM'])
        self.assertTrue(note.startswith("'="))
        self.assertIn('pm-scorecard-records-2026-12-15.xlsx', response['Content-Disposition'])

    def test_a_meetings_only_export_is_named_for_meetings(self):
        response = self.api.get(URL, {'type': 'meeting'})

        self.assertEqual(response.status_code, 200)
        self.assertIn('pm-meetings-', response['Content-Disposition'])

    def test_a_summary_longer_than_a_cell_goes_on_in_the_next_row(self):
        text = 'x' * 40000 + 'THE-END'
        Meeting.objects.filter(pk=self.shared_meeting.pk).update(shared_summary=text)

        rows = [row for row in self._rows(type='meeting') if (row['Shared Summary'] or '').startswith('x')]

        self.assertEqual(''.join(row['Shared Summary'] for row in rows), text)
        self.assertTrue(rows[1]['Record'].endswith(', continued'))

    def test_too_many_rows_is_refused_never_cut_short(self):
        with patch('plugins.tl_scorecard.viewsets_pm.EXPORT_MAX_ROWS', 2):
            for params in ({}, {'search': 'pms'}):
                response = self.api.get(URL, params)
                self.assertEqual(response.status_code, 400)
                self.assertIn('Narrow the filters', str(response.data))

    def test_access_matches_the_list(self):
        for user in (self.emp, self.lm, self.admin):
            self.api.force_authenticate(user)
            self.assertEqual(self.api.get(URL).status_code, 403)
        self.api.force_authenticate(self.pm)
        self.assertEqual(self.api.get(URL, {'line_manager_id': self.other_lm.id}).status_code, 404)


# Only this file's tests: the shared setUp comes from the base class.
for _name in [name for name in dir(_Base) if name.startswith('test_')]:
    setattr(PmRecordsExportTests, _name, None)
del _Base
