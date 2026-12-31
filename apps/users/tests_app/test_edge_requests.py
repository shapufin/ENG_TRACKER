"""Edge requests: nested team counts stay masked, and a missing profile is not a crash."""
from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from apps.users.models import Team


class TeamMemberPayloadTests(APITestCase):
    def test_a_member_does_not_see_team_counts_through_the_member_list(self):
        team = Team.objects.create(name='Edge', code='EDGE')
        member = User.objects.create_user('edge_member', password='x')
        member.profile.teams.add(team)
        self.client.force_authenticate(member)
        response = self.client.get(f'/api/users/teams/{team.pk}/members/')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([t['members_count'] for t in response.data[0]['teams_detail']], [None])

    def test_an_account_without_a_profile_can_choose_its_clients(self):
        user = User.objects.create_user('edge_bare', password='x')
        user.profile.delete()
        self.client.force_authenticate(User.objects.get(pk=user.pk))
        response = self.client.post('/api/users/users/assign_clients/', {'client_ids': []}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
