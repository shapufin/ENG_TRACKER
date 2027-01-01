from datetime import date

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from apps.leave_management.models import LeaveRequest


class ReportRowsTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(get_user_model().objects.create_superuser(username='report_admin'))
        self.url = '/api/reports/detailed/'

    def test_invalid_id(self):
        self.assertEqual(self.client.get(self.url, {'italian_tl_id': 'none'}).status_code, 400)

    def test_leave_rows(self):
        user = get_user_model().objects.create_user(username='report_worker')
        row = LeaveRequest.objects.create(user=user, request_type='vacation', status='pending',
                                          start_date=date(2027, 6, 9), end_date=date(2027, 6, 10))
        self.url = '/api/leave-management/requests/admin_requests/'
        params = dict(report='true', start_date='2027-06-10', end_date='2027-06-30')
        response = self.client.get(self.url, params)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['results'][0]['id'], row.pk)
        self.assertEqual(float(response.data['results'][0]['days_in_window']), 1)
        self.assertEqual(self.client.get(self.url, dict(params, team_ids='99999')).data['count'], 0)
        self.assertEqual(self.client.get(self.url, dict(params, workspace_ids='99999')).data['count'], 0)
        self.client.force_authenticate(user)
        self.assertEqual(self.client.get(self.url, params).status_code, 403)
