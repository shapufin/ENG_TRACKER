"""`hbpr/records/`: server-side pages that reuse the resource viewsets' own scope."""
import csv
import io
from datetime import date

from django.utils import timezone
from rest_framework.test import force_authenticate

from . import hbpr_records
from .models import Absence, IdleFlag, Meeting, PIPRecord, PromotionFlag
from .test_tl_scorecard_hbpr import HbprScorecardBase
from .testing import make_user as _make_user
from .viewsets import PIPRecordViewSet
from .viewsets_hbpr import HbprViewSet


class HbprRecordsEndpointTests(HbprScorecardBase):
    def _get(self, user, **params):
        request = self.factory.get('/api/plugins/tl_scorecard/hbpr/records/', params)
        force_authenticate(request, user=user)
        return HbprViewSet.as_view({'get': 'records'})(request)

    def test_page_equals_what_the_resource_viewset_lists_for_the_same_hbpr(self):
        response = self._get(self.hbpr, kind='pips')
        self.assertEqual(response.status_code, 200, response.data)
        listed = self._list_ids(PIPRecordViewSet, self.hbpr)
        self.assertEqual({r['id'] for r in response.data['results']}, listed)
        self.assertEqual(response.data['count'], len(listed))
        self.assertNotIn(self.pip_out.id, listed)

    def test_pip_status_filters_treat_unapproved_legacy_active_as_pending(self):
        legacy = PIPRecord.objects.create(employee=self.member, tl=self.tl, start_date=date(2026, 2, 1), status='active')
        active = PIPRecord.objects.create(
            employee=self.member, tl=self.tl, start_date=date(2026, 2, 2), status='active', approved_at=timezone.now(),
        )
        pending_ids = {row['id'] for row in self._get(self.hbpr, kind='pips', status='draft').data['results']}
        active_ids = {row['id'] for row in self._get(self.hbpr, kind='pips', status='active').data['results']}
        self.assertIn(legacy.id, pending_ids)
        self.assertNotIn(legacy.id, active_ids)
        self.assertIn(active.id, active_ids)
        download = self._get(self.hbpr, kind='pips', status='draft', file_format='csv')
        self.assertEqual(download.status_code, 200)
        exported = {int(row['id']): row['status'] for row in csv.DictReader(
            io.StringIO(download.content.decode('utf-8-sig'))
        )}
        self.assertEqual(exported[legacy.id], 'draft')
        self.assertNotIn(active.id, exported)

    def test_never_returns_an_employee_one_on_one(self):
        response = self._get(self.hbpr, kind='meetings')
        ids = {r['id'] for r in response.data['results']}
        self.assertIn(self.meeting_in.id, ids)
        self.assertNotIn(self.one_on_one.id, ids)
        self.assertNotIn(self.meeting_out.id, ids)

    def test_kind_is_required_and_validated(self):
        self.assertEqual(self._get(self.hbpr).status_code, 400)
        self.assertEqual(self._get(self.hbpr, kind='one_on_ones').status_code, 400)

    def test_only_an_hbpr_may_call_it(self):
        for user in (self.tl, self.member, self.staff):
            with self.subTest(user=user.username):
                self.assertEqual(self._get(user, kind='pips').status_code, 403)

    def test_superuser_may_call_it_and_sees_every_row(self):
        root = _make_user('root_rec', is_superuser=True, is_staff=True)
        data = self._get(root, kind='pips', limit=100).data
        self.assertEqual(data['count'], PIPRecord.objects.count())

    def test_limit_offset_and_count(self):
        for i in range(3):
            PIPRecord.objects.create(
                employee=self.member, tl=self.tl, start_date=date(2026, 1, 1 + i))
        total = self._get(self.hbpr, kind='pips').data['count']
        self.assertEqual(total, 4)
        first = self._get(self.hbpr, kind='pips', limit=3, offset=0).data
        second = self._get(self.hbpr, kind='pips', limit=3, offset=3).data
        self.assertEqual((first['count'], len(first['results'])), (4, 3))
        self.assertEqual((second['count'], len(second['results'])), (4, 1))
        ids = [r['id'] for r in first['results'] + second['results']]
        self.assertEqual(len(set(ids)), 4)

    def test_same_date_rows_page_in_a_stable_total_order(self):
        # A date alone is not a total order: ties must break on id or offset
        # paging can repeat/skip rows between pages.
        same_day = [
            PIPRecord.objects.create(employee=self.member, tl=self.tl, start_date=date(2026, 2, 2)).id
            for _ in range(3)
        ]
        ids = [r['id'] for r in self._get(self.hbpr, kind='pips', limit=100).data['results']]
        self.assertEqual([i for i in ids if i in same_day], sorted(same_day, reverse=True))

    def test_bad_paging_params_are_400(self):
        for params in (
            {'limit': 'x'}, {'offset': '-1'}, {'limit': '0'}, {'leader': 'abc'},
            {'offset': str(10 ** 30)},  # beyond the DB integer range: 400, never a 500
        ):
            with self.subTest(params=params):
                self.assertEqual(self._get(self.hbpr, kind='pips', **params).status_code, 400)

    def test_leader_filter_cannot_widen_scope(self):
        self.assertEqual(self._get(self.hbpr, kind='pips', leader=self.tl.id).data['count'], 1)
        # An out-of-scope leader is simply empty, never someone else's rows.
        self.assertEqual(self._get(self.hbpr, kind='pips', leader=self.other_tl.id).data['count'], 0)

    def test_status_and_period_filters(self):
        self.assertEqual(self._get(self.hbpr, kind='pips', status='draft').data['count'], 1)
        self.assertEqual(self._get(self.hbpr, kind='pips', status='cancelled').data['count'], 0)
        self.assertEqual(self._get(self.hbpr, kind='pips', period='2000-01').data['count'], 0)
        this_month = date.today().strftime('%Y-%m')
        self.assertEqual(self._get(self.hbpr, kind='pips', period=this_month).data['count'], 1)
        self.assertEqual(self._get(self.hbpr, kind='pips', period='2026-13').status_code, 400)

    def test_absence_status_filter(self):
        Absence.objects.filter(pk=self.absence_in.pk).update(addressed_on=date.today())
        self.assertEqual(self._get(self.hbpr, kind='absences', status='addressed').data['count'], 1)
        self.assertEqual(self._get(self.hbpr, kind='absences', status='open').data['count'], 0)
        self.assertEqual(self._get(self.hbpr, kind='absences', status='bogus').status_code, 400)

    def test_search_text_filters_the_page_server_side(self):
        full = self._get(self.hbpr, kind='absences').data['count']
        self.assertGreater(full, 0)
        narrowed = self._get(self.hbpr, kind='absences', q='zzz-no-such-text').data
        self.assertEqual((narrowed['count'], narrowed['results']), (0, []))
        blank = self._get(self.hbpr, kind='absences', q='').data['count']
        self.assertEqual(blank, full)

    def test_private_notes_stay_redacted(self):
        IdleFlag.objects.filter(pk=self.idle_in.pk).update(notes='private idle note')
        results = self._get(self.hbpr, kind='idle').data['results']
        self.assertEqual([r['notes'] for r in results], [''])

    def test_search_cannot_probe_private_notes(self):
        """`?q=` must not match a column the serializer blanks for this viewer:
        hit/miss on a private word would leak the note's content."""
        word = 'zq-private-probe'
        IdleFlag.objects.filter(pk=self.idle_in.pk).update(notes=word)
        Absence.objects.filter(pk=self.absence_in.pk).update(notes=word)
        PIPRecord.objects.filter(pk=self.pip_in.pk).update(notes=word)
        PromotionFlag.objects.filter(pk=self.promo_in.pk).update(notes=word)
        Meeting.objects.filter(pk=self.meeting_in.pk).update(notes=word)
        for kind in ('idle', 'absences', 'pips', 'promotions', 'meetings'):
            with self.subTest(kind=kind):
                data = self._get(self.hbpr, kind=kind, q=word).data
                self.assertEqual((data['count'], data['results']), (0, []))

    def test_search_still_matches_shared_text_for_hbpr(self):
        PIPRecord.objects.filter(pk=self.pip_in.pk).update(shared_notes='zq-shared-visible')
        data = self._get(self.hbpr, kind='pips', q='zq-shared-visible').data
        self.assertEqual(data['count'], 1)

    def test_query_count_does_not_grow_with_rows(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        def count():
            with CaptureQueriesContext(connection) as ctx:
                self._get(self.hbpr, kind='pips', limit=100)
            return len(ctx)

        baseline = count()
        for i in range(5):
            PIPRecord.objects.create(
                employee=self.member, tl=self.tl, start_date=date(2026, 2, 1 + i))
        self.assertLessEqual(count(), baseline + 1)


class HbprRecordsSummaryTests(HbprScorecardBase):
    """`hbpr/records/summary/`: per-kind counts under the same scope as the pages."""

    def _get(self, user, **params):
        request = self.factory.get('/api/plugins/tl_scorecard/hbpr/records/summary/', params)
        force_authenticate(request, user=user)
        return HbprViewSet.as_view({'get': 'records_summary'})(request)

    def _page_count(self, kind, **params):
        request = self.factory.get('/api/plugins/tl_scorecard/hbpr/records/', {'kind': kind, **params})
        force_authenticate(request, user=self.hbpr)
        return HbprViewSet.as_view({'get': 'records'})(request).data['count']

    def test_counts_match_what_each_kind_page_reports(self):
        response = self._get(self.hbpr)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            sorted(response.data),
            ['absences', 'idle', 'meetings', 'pips', 'promotions', 'reviews'],
        )
        for kind in response.data:
            with self.subTest(kind=kind):
                self.assertEqual(response.data[kind], self._page_count(kind))

    def test_one_on_ones_are_not_counted(self):
        # The base fixture holds an in-scope meeting plus a 1-on-1 and an
        # out-of-scope meeting: only the governance meeting counts.
        self.assertEqual(self._get(self.hbpr).data['meetings'], 1)

    def test_only_an_hbpr_may_call_it(self):
        for user in (self.tl, self.member, self.staff):
            with self.subTest(user=user.username):
                self.assertEqual(self._get(user).status_code, 403)

    def test_superuser_may_call_it(self):
        root = _make_user('root_summary', is_superuser=True, is_staff=True)
        self.assertEqual(self._get(root).status_code, 200)

    def test_leader_filter_cannot_widen_scope(self):
        in_scope = self._get(self.hbpr, leader=self.tl.id).data
        self.assertEqual(in_scope, self._get(self.hbpr).data)
        # An out-of-scope leader yields zeros, never someone else's rows.
        self.assertEqual(
            self._get(self.hbpr, leader=self.other_tl.id).data,
            {kind: 0 for kind in in_scope},
        )

    def test_period_filter_applies(self):
        this_month = date.today().strftime('%Y-%m')
        self.assertEqual(
            self._get(self.hbpr, period='2000-01').data,
            {kind: 0 for kind in hbpr_records.RECORD_SPECS},
        )
        unfiltered = self._get(self.hbpr).data
        for kind in unfiltered:
            with self.subTest(kind=kind):
                page = self.factory.get(
                    '/api/plugins/tl_scorecard/hbpr/records/',
                    {'kind': kind, 'period': this_month},
                )
                force_authenticate(page, user=self.hbpr)
                expected = HbprViewSet.as_view({'get': 'records'})(page).data['count']
                self.assertEqual(
                    self._get(self.hbpr, period=this_month).data[kind], expected)

    def test_bad_params_are_400(self):
        self.assertEqual(self._get(self.hbpr, leader='abc').status_code, 400)
        self.assertEqual(self._get(self.hbpr, period='2026-13').status_code, 400)

    def test_search_text_applies_to_counts(self):
        full = self._get(self.hbpr).data
        self.assertGreater(sum(full.values()), 0)
        narrowed = self._get(self.hbpr, q='zzz-no-such-text').data
        self.assertEqual(narrowed, {kind: 0 for kind in full})

    def test_summary_action_is_routed(self):
        # The frontend calls this path directly (as_view() tests bypass
        # routing), so pin the URL here.
        from .urls import router

        names = [url.name for url in router.urls]
        self.assertIn('tl-scorecard-hbpr-records-summary', names)
        paths = [str(url.pattern) for url in router.urls]
        self.assertTrue(any('records_summary' in path for path in paths))
