"""Report balances and figures follow the same people scope as the rows beside them."""
from datetime import date
from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from apps.leave_management.models import LeaveBalance
from apps.overtime.models import Client, OvertimeLog
from apps.permissions.models import Role
from apps.permissions.services.role_service import assign_role
from apps.users.models import Team
from core.utils.clock_testing import pin_clock

JULY = {'start_date': '2026-07-01', 'end_date': '2026-07-31'}


def make_user(name, *roles):
    user = User.objects.create_user(name, password='x')
    for code in roles:
        Role.objects.get_or_create(code=code, defaults={'name': code})
        assign_role(user, code)
    user.profile.refresh_from_db()
    return user


def set_leader(user, leader):
    user.profile.albanian_tl = leader
    user.profile.save()


class ReportScopeFigureTests(APITestCase):
    def setUp(self):
        self.addCleanup(pin_clock(date(2026, 12, 15)))
        self.hr = make_user('sf_hr', 'hr')
        self.lead = make_user('sf_lead', 'albanian_tl')
        self.other_lead = make_user('sf_other_lead', 'albanian_tl')
        self.mate = make_user('sf_mate')
        self.moved = make_user('sf_moved')
        set_leader(self.mate, self.lead)
        set_leader(self.moved, self.other_lead)
        self.client_obj = Client.objects.create(name='Acme', code='ACM')
        self.blue = Team.objects.create(name='Blue', code='BLU')
        self.red = Team.objects.create(name='Red', code='RED')
        self.mate.profile.teams.add(self.blue)
        self.moved.profile.teams.add(self.red)
        for user, used in ((self.mate, 5), (self.moved, 15)):
            LeaveBalance.objects.update_or_create(
                user=user, leave_type='vacation', year=2026, is_carry_over=False,
                defaults={'total_days': Decimal('20'), 'used_days': Decimal(used)},
            )

    def overtime(self, user, day, hours):
        return OvertimeLog.objects.create(
            user=user, client=self.client_obj, date=day, hours=hours, description='x',
            status='approved', approved_by=self.lead,
        )

    def get(self, viewer, path, **params):
        self.client.force_authenticate(User.objects.get(pk=viewer.pk))
        response = self.client.get(f'/api/reports/{path}/', {**JULY, **params})
        self.assertEqual(response.status_code, 200, getattr(response, 'data', None))
        return response.data

    def test_leader_does_not_read_the_balance_of_someone_who_moved_away(self):
        self.overtime(self.mate, date(2026, 7, 6), 2)
        self.overtime(self.moved, date(2026, 7, 7), 3)  # decided by this leader, so the row stays
        users = {row['username']: row for row in self.get(self.lead, 'detailed', group_by='user')['users']}
        self.assertEqual(users['sf_moved']['overtime']['total_hours'], 3)
        self.assertIsNone(users['sf_moved']['leave_balance'])
        self.assertIsNotNone(users['sf_mate']['leave_balance'])
        company = self.get(self.hr, 'detailed', group_by='user')['users']
        self.assertTrue(all(row['leave_balance'] is not None for row in company))

    def test_overtime_is_compared_with_the_previous_period_in_the_same_scope(self):
        self.overtime(self.mate, date(2026, 6, 10), 4)
        self.overtime(self.mate, date(2026, 7, 10), 6)
        outsider = make_user('sf_outsider')
        OvertimeLog.objects.create(
            user=outsider, client=self.client_obj, date=date(2026, 6, 11), hours=20, description='x',
            status='approved')
        self.assertEqual(self.get(self.lead, 'insights')['overtime_increase'], 50.0)

    def test_leave_utilization_follows_the_picked_people(self):
        for params in ({'team_ids': str(self.blue.pk)}, {'albanian_tl_id': str(self.lead.pk)}):
            with self.subTest(params=params):
                self.assertEqual(self.get(self.hr, 'insights', **params)['leave_utilization'], 25.0)
        self.assertEqual(self.get(self.hr, 'insights')['leave_utilization'], 50.0)
