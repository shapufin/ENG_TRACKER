from django.contrib.auth.models import User
from rest_framework.test import APITestCase

URL = '/api/plugins/ticket_kpi/upload/bulk_review_batches/'


class BulkReviewInputTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(User.objects.create_user('br_staff', password='x', is_staff=True))

    def test_ids_must_be_numbers_and_the_list_bounded(self):
        for ids in (['abc'], [{'a': 1}], list(range(1, 502))):
            response = self.client.post(URL, {'batch_ids': ids}, format='json')
            self.assertEqual(response.status_code, 400, ids[:1])
