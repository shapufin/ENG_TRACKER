"""F-1d-01 (review 2026-12-15): ticket_kpi decides "is a team leader" with one helper.

``core.mixins.permissions.has_team_leader_role`` (role grants, then live leader
links) is the one definition #423 adopted for review rights. The roster, export
and evidence checks read ``profile.is_team_leader`` instead. Both resolve the same
way today, so this guard keeps the module on the one helper and stops the two from
drifting apart if either changes.
"""
import ast
from pathlib import Path

from django.test import SimpleTestCase

VIEWSETS = Path(__file__).with_name('viewsets.py')


class TeamLeaderHelperConsistencyTests(SimpleTestCase):
    def test_viewsets_never_read_the_profile_team_leader_property(self):
        tree = ast.parse(VIEWSETS.read_text(encoding='utf-8'))
        offenders = [
            node.lineno
            for node in ast.walk(tree)
            if isinstance(node, ast.Attribute) and node.attr == 'is_team_leader'
        ]
        self.assertEqual(offenders, [], 'use has_team_leader_role(user) instead')
