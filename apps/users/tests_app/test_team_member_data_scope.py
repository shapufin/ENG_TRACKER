"""A team's member details are served only through the scoped ``members`` action."""

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from apps.users.models import Team, TeamMembership


class TeamMemberDataScopeTests(APITestCase):
    def test_no_team_endpoint_lists_another_teams_members_to_an_employee(self):
        viewer = User.objects.create_user(username='tmd_viewer', password='x')
        member = User.objects.create_user(username='tmd_member', password='x', email='member@example.test')
        team = Team.objects.create(name='TMD Team', code='TMD')
        TeamMembership.objects.create(user_profile=member.profile, team=team, is_primary_team=True)
        self.client.force_authenticate(viewer)
        for path in ('', 'members/', 'hierarchy/'):
            with self.subTest(path=path):
                response = self.client.get(f'/api/users/teams/{team.pk}/{path}')
                self.assertNotContains(
                    response, 'member@example.test', status_code=response.status_code)
