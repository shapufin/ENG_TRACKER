"""The data migration that turns per-team squads into one squad per leader (0024)."""
from datetime import date

from django.core.management import call_command
from django.core.management.color import no_style
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase

BEFORE = [('tl_scorecard', '0023_squad_without_team'), ('users', '0034_pmlinemanagerassignment_replaces')]


class MergeSquadsMigrationTests(TransactionTestCase):
    # What data migrations seeded must still be there for the tests that run after this one.
    serialized_rollback = True

    @classmethod
    def setUpClass(cls):
        # An earlier TransactionTestCase leaves re-created content types behind, which collide
        # with the serialized copy loaded here.
        call_command('flush', verbosity=0, interactive=False, inhibit_post_migrate=True)
        super().setUpClass()

    def _migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.loader.build_graph()
        executor.migrate(targets)
        return MigrationExecutor(connection).loader.project_state(targets).apps

    def setUp(self):
        latest = MigrationExecutor(connection).loader.graph.leaf_nodes()
        self.addCleanup(self._migrate, latest)
        self.old = self._migrate(BEFORE)
        self._reset_sequences()

    def _reset_sequences(self):
        # The serialized data is loaded with its own ids, which PostgreSQL sequences do not follow.
        tables = set(connection.introspection.table_names())
        models = [model for model in self.old.get_models() if model._meta.db_table in tables]
        statements = connection.ops.sequence_reset_sql(no_style(), models)
        with connection.cursor() as cursor:
            for statement in statements:
                cursor.execute(statement)

    def test_items_are_marked_and_one_squad_plan_per_leader_survives(self):
        def model(app, name):
            return self.old.get_model(app, name)

        User, Team = model('auth', 'User'), model('users', 'Team')
        Meeting, Item = model('tl_scorecard', 'Meeting'), model('tl_scorecard', 'MeetingActionItem')
        Plan, Skip = model('tl_scorecard', 'MeetingPlan'), model('tl_scorecard', 'MeetingPlanSkip')
        lm, other, third, manager, employee, fourth = (
            User.objects.create(username=f'ms_{index}') for index in range(6))
        live, second, dead = (
            Team.objects.create(name=f'MS {code}', code=code, is_active=code != 'MSD') for code in ('MSA', 'MSB', 'MSD'))

        def plan(leader, team, cadence, **extra):
            return Plan.objects.create(**{
                'leader': leader, 'meeting_type': 'team_meeting', 'team': team, 'cadence': cadence,
                'effective_from': date(2026, 12, 1), **extra})

        # An active team beats a more frequent plan of an archived one; then the most frequent, then the lowest id.
        plan(lm, dead, 'weekly')
        plan(lm, live, 'monthly')
        kept = plan(lm, second, 'biweekly')
        first = plan(other, live, 'biweekly')
        plan(other, second, 'biweekly')
        # A dead team's plan is not revived when the pairing has its own cadence: 0026 adds that one.
        plan(third, dead, 'monthly')
        model('users', 'HbprAlbanianTlAssignment').objects.create(
            hbpr=manager, albanian_tl=third, cadence='weekly', effective_from=date(2026, 11, 2))
        only_dead = plan(fourth, dead, 'monthly')
        managers = plan(lm, None, 'weekly', meeting_type='tl_sync', counterparty=manager)

        meeting = Meeting.objects.create(
            meeting_type='team_meeting', organizer=lm, team=live, occurred_on=date(2026, 12, 2),
            template_version=1, published_minutes={'kept': True})
        gone_team = Meeting.objects.create(
            meeting_type='team_meeting', organizer=lm, occurred_on=date(2026, 12, 3), template_version=1)
        one = Meeting.objects.create(
            meeting_type='one_on_one', organizer=lm, counterparty=employee, occurred_on=date(2026, 12, 2))
        Item.objects.create(leader=lm, team=live, opened_in=meeting, text='with a team')
        Item.objects.create(leader=lm, opened_in=gone_team, text='team gone')
        Item.objects.create(leader=lm, opened_in=one, text='employee erased')
        Item.objects.create(leader=lm, opened_in=one, employee=employee, text='one on one')
        Skip.objects.create(
            leader=lm, meeting_type='team_meeting', team=live, slot_date=date(2026, 12, 9), reason='x')

        new = self._migrate([('tl_scorecard', '0025_squad_constraints')])

        def rows(name, *fields):
            return set(new.get_model('tl_scorecard', name).objects.values_list(*fields))

        self.assertEqual(rows('MeetingActionItem', 'text', 'for_squad'), {
            ('with a team', True), ('team gone', True), ('employee erased', False), ('one on one', False)})
        self.assertEqual(rows('MeetingPlan', 'id', 'team_id'), {
            (kept.pk, None), (first.pk, None), (only_dead.pk, None), (managers.pk, None)})
        self.assertEqual(rows('Meeting', 'id', 'team_id'), {
            (meeting.pk, live.pk), (gone_team.pk, None), (one.pk, None)})
        self.assertEqual(rows('MeetingPlanSkip', 'team_id'), {(live.pk,)})
        self.assertEqual(
            new.get_model('tl_scorecard', 'Meeting').objects.get(pk=meeting.pk).published_minutes, {'kept': True})

        new = self._migrate([('tl_scorecard', '0026_one_squad_schedule')])
        self.assertEqual(
            list(new.get_model('tl_scorecard', 'MeetingPlan').objects.filter(leader_id=third.pk).values_list(
                'cadence', 'team_id', 'effective_from')),
            [('weekly', None, date(2026, 11, 2))])
