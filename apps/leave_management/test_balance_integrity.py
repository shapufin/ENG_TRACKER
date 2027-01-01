from datetime import date

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from apps.leave_management.models import LeaveBalance, LeaveRequest
from plugins.data_import.importers.leave_balances import LeaveBalanceImporter


class BalanceIntegrityTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(get_user_model().objects.create_superuser(username='balance_admin'))
        user = get_user_model().objects.create_user(username='balance_worker')
        self.balance = LeaveBalance.objects.create(user=user, year=2027, leave_type='vacation',
                                                   pending_days=1, total_days=20, used_days=2)
        self.request = LeaveRequest.objects.create(
            user=user, balance=self.balance, request_type='vacation', status='pending',
            start_date=date(2027, 6, 9), end_date=date(2027, 6, 9))
        self.url = f'/api/leave-management/balances/{self.balance.pk}/'
        self.row = dict(username=user.username, leave_type='vacation', year=2027, total_days=21)

    def test_identity(self):
        self.assertEqual(self.client.patch(self.url, {'year': 2031}).status_code, 400)
        self.balance.refresh_from_db()
        self.assertEqual(self.balance.year, 2027)

    def test_delete(self):
        self.assertEqual(self.client.delete(self.url).status_code, 400)
        self.request.refresh_from_db()
        self.assertEqual(self.request.balance_id, self.balance.pk)

    def test_import(self):
        importer = LeaveBalanceImporter()
        options = {'update_existing': True}
        self.assertEqual(importer.commit_row(self.row, options).status, 'updated')
        self.balance.refresh_from_db()
        self.assertEqual((self.balance.total_days, self.balance.used_days, self.balance.pending_days), (21, 2, 1))
        self.assertEqual(importer.commit_row(dict(self.row, pending_days=0), options).status, 'error')

    def test_approved_carry_and_total_correction(self):
        carry = LeaveBalance.objects.create(
            user=self.balance.user, year=2027, leave_type='vacation', is_carry_over=True,
            total_days=3, used_days=1, expires_at=date(2027, 6, 30),
        )
        self.request.status = 'approved'
        self.request.carry_balance = carry
        self.request.carry_days = 1
        self.request.save()
        url = f'/api/leave-management/balances/{carry.pk}/'
        self.assertEqual(self.client.patch(url, {'total_days': 4}).status_code, 200)
        self.assertEqual(self.client.patch(url, {'used_days': 0}).status_code, 400)
        self.assertEqual(self.client.delete(url).status_code, 400)
        carry.refresh_from_db()
        self.assertEqual((carry.total_days, carry.used_days), (4, 1))

    def test_unreferenced_balance_can_be_deleted(self):
        self.request.status = 'rejected'
        self.request.save()
        self.assertEqual(self.client.delete(self.url).status_code, 204)

    def test_balance_pages_break_ties_by_id(self):
        from .viewsets import LeaveBalanceViewSet

        self.assertEqual(LeaveBalanceViewSet.queryset.query.order_by[-1:], ('pk',))
