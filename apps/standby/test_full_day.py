from datetime import date, time
from unittest.mock import MagicMock, patch

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from apps.overtime.models import Client
from apps.standby.models import StandbyLog
from core.utils.clock_testing import pin_clock

TODAY = date(2026, 11, 18)
DAY = date(2026, 11, 17)


class StandbyMakeFullDayTests(TestCase):
    def setUp(self):
        self.addCleanup(pin_clock(TODAY))
        self.user = User.objects.create_user('fd_owner', password='x')
        self.api = APIClient()
        self.api.force_authenticate(self.user)

    def make(self, start, end, day=DAY, user=None, **extra):
        return StandbyLog.objects.create(
            user=user or self.user, date=day, start_time=start, end_time=end, hours=1, **extra
        )

    def post(self, log):
        return self.api.post(f'/api/standby/logs/{log.pk}/make_full_day/?ignore_date_filter=true')

    def rows(self, day=DAY):
        return [
            (r.start_time, r.end_time, int(r.hours), r.status)
            for r in StandbyLog.objects.filter(user=self.user, date=day).order_by('start_time')
        ]

    def test_two_blocks_become_one_24h_block(self):
        a, b = Client.objects.create(name='A', code='FDA'), Client.objects.create(name='B', code='FDB')
        morning = self.make(time(0), time(8, 30), description='first', status='approved')
        evening = self.make(time(18), time(0), description='second')
        morning.clients.set([a])
        evening.clients.set([b])

        response = self.post(evening)

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.rows(), [(time(0), time(0), 24, 'pending')])
        kept = StandbyLog.objects.get(user=self.user, date=DAY)
        self.assertEqual(set(kept.clients.all()), {a, b})
        self.assertEqual(kept.description, 'first; second')

    def test_single_block_and_rejected_blocks_are_left_alone(self):
        block = self.make(time(18), time(0))
        self.make(time(0), time(9), status='rejected')

        self.assertEqual(self.post(block).status_code, 200)
        self.assertEqual(
            sorted(r[2:] for r in self.rows()), [(9, 'rejected'), (24, 'pending')]
        )

    def assertRefused(self, log, status=400):
        before = list(StandbyLog.objects.values_list('pk', 'start_time', 'end_time', 'hours'))
        response = self.post(log)
        self.assertEqual(response.status_code, status, response.data)
        self.assertEqual(
            list(StandbyLog.objects.values_list('pk', 'start_time', 'end_time', 'hours')), before
        )

    def test_already_full_day_is_refused(self):
        self.assertRefused(self.make(time(0), time(0)))

    def test_block_crossing_midnight_is_refused(self):
        self.assertRefused(self.make(time(18), time(9)))

    def test_previous_day_spill_is_refused(self):
        self.make(time(18), time(9), day=date(2026, 11, 16))
        self.assertRefused(self.make(time(18), time(0)))

    def test_past_month_is_locked_for_the_owner(self):
        self.assertRefused(self.make(time(18), time(0), day=date(2026, 10, 20)), status=403)

    def test_block_referenced_by_payroll_is_refused(self):
        morning = self.make(time(0), time(9))
        evening = self.make(time(18), time(0))
        referenced = MagicMock()
        referenced.exists.return_value = True
        with patch(
            'plugins.payroll.models.PayrollRunEntry.objects.filter', return_value=referenced
        ):
            self.assertRefused(evening)
        self.assertTrue(StandbyLog.objects.filter(pk=morning.pk).exists())

    def test_another_user_cannot_use_it(self):
        other = User.objects.create_user('fd_other', password='x')
        theirs = self.make(time(18), time(0), user=other)
        self.assertEqual(self.post(theirs).status_code, 404)
