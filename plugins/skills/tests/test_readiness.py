"""Explicit rating evidence and Standard readiness (plan sections 2, 3, 5 and 7)."""
from datetime import UTC, date, datetime, timedelta
from unittest.mock import patch

from django.contrib.auth.models import User
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.permissions.services.role_service import assign_role
from apps.plugins.models import Plugin
from apps.plugins.services.permission_manifest import sync_plugin_permission_manifest
from apps.users.models import Tech, TechLevel, UserTech
from core.utils.clock_testing import pin_clock
from core.utils.timezone_local import business_today
from plugins.data_import.importers.user_skills import UserSkillImporter
from plugins.skills import signals
from plugins.skills.plugin import SkillsPlugin
from plugins.tl_scorecard.plugin import TlScorecardPlugin
from plugins.skills.models import (
    Skill,
    SkillCategory,
    SkillRatingConfirmation,
    SkillRatingHistory,
    SkillStandard,
    SkillStandardRevision,
    UserSkill,
)
from plugins.skills.services.rating_evidence import rating_evidence

BASE = '/api/plugins/skills/'


def make_user(username, role='employee', **extra):
    user = User.objects.create_user(username=username, password='x', **extra)
    assign_role(user, 'employee')
    if role != 'employee':
        assign_role(user, role)
    return user


def link(member, leader, field='italian_tl'):
    setattr(member.profile, field, leader)
    member.profile.save(update_fields=[field])


class ReadinessBase(TestCase):
    """L1 needs A=2 critical and B=2; L3 needs A=4 critical, B=4 and C=5."""

    @classmethod
    def setUpTestData(cls):
        Plugin.objects.update_or_create(name='skills', defaults={'is_enabled': True})
        sync_plugin_permission_manifest(SkillsPlugin(), reset=True)
        cls.field = Tech.objects.create(name='Infrastructure', code='INFRA')
        cls.l1 = TechLevel.objects.create(tech=cls.field, name='Junior', code='L1', rank=1)
        cls.l2 = TechLevel.objects.create(tech=cls.field, name='Middle', code='L2', rank=2)
        cls.l3 = TechLevel.objects.create(tech=cls.field, name='Senior', code='L3', rank=3)
        cls.l4 = TechLevel.objects.create(tech=cls.field, name='Lead', code='L4', rank=4)
        category = SkillCategory.objects.create(name='Cloud', code='CLOUD', tech=cls.field)
        cls.category = category
        cls.a, cls.b, cls.c = (
            Skill.objects.create(category=category, name=name, code=name) for name in ('A', 'B', 'C')
        )
        cls.leader = make_user('leader', 'italian_tl')
        cls.line_manager = make_user('line-manager', 'albanian_tl')
        cls.member = make_user('member')
        link(cls.member, cls.line_manager, 'albanian_tl')
        link(cls.member, cls.leader)
        cls.standard(cls.l1, {cls.a: (2, True), cls.b: (2, False)})
        cls.standard(cls.l3, {cls.a: (4, True), cls.b: (4, False), cls.c: (5, False)})

    def setUp(self):
        # Midday: counting days back from "now" must not slip a date across a clock change.
        self.addCleanup(pin_clock(business_today()))
        signals.connect()

    @staticmethod
    def standard(grade, rows, days_ago=1):
        revision = SkillStandardRevision.objects.create(
            tech_level=grade, effective_from=business_today() - timedelta(days=days_ago),
        )
        for skill, (level, critical) in rows.items():
            SkillStandard.objects.create(
                revision=revision, skill=skill, required_level=level, is_critical=critical,
            )
        return revision

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(User.objects.get(pk=user.pk))
        return client

    def assign(self, user, grade):
        UserTech.objects.update_or_create(
            user_profile=user.profile, tech=self.field, defaults={'level': grade},
        )

    def rate(self, user, skill, level, actor=None):
        rating, _ = UserSkill.objects.get_or_create(
            user=user, skill=skill, defaults={'level': level, 'last_updated_by': actor or user},
        )
        if rating.level != level:
            rating.level = level
            rating.last_updated_by = actor or user
            rating.save()
        return rating

    def confirm(self, rating, expected=None, by=None):
        return self.client_for(by or self.line_manager).post(
            f'{BASE}user-skills/{rating.pk}/confirm/',
            {'expected_level': rating.level if expected is None else expected}, format='json',
        )

    def ratings(self, user, levels, confirmed=True):
        for skill, level in zip((self.a, self.b, self.c), levels):
            rating = self.rate(user, skill, level)
            if confirmed:
                response = self.confirm(rating)
                self.assertEqual(response.status_code, 201, response.data)

    def person(self, user=None, viewer=None):
        user = user or self.member
        response = self.client_for(viewer or user).get(
            f'{BASE}readiness/person/', {'user_id': user.pk},
        )
        self.assertEqual(response.status_code, 200, response.data)
        return response.data['results'][0]

    def team(self, viewer=None, **params):
        response = self.client_for(viewer or self.leader).get(
            f'{BASE}readiness/team/', {'tech_id': self.field.pk, **params},
        )
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def target(self, payload, grade):
        return next(row for row in payload['levels'] if row['level_id'] == grade.pk)

    def assertPcts(self, evaluation, own, verified, gap):
        self.assertEqual(
            (evaluation['self_readiness_pct'], evaluation['verified_readiness_pct'],
             evaluation['calibration_gap_pp']),
            (own, verified, gap),
        )


class ConfirmationTests(ReadinessBase):
    def test_line_manager_confirms_at_the_current_level_with_view_only(self):
        rating = self.rate(self.member, self.a, 3)
        response = self.confirm(rating)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['confirmed_level'], 3)
        row = SkillRatingConfirmation.objects.get()
        self.assertEqual(
            (row.user_skill_id, row.user_id, row.skill_id, row.confirmed_by_id),
            (rating.pk, self.member.pk, self.a.pk, self.line_manager.pk),
        )
        # Confirming again at the same level appends; nothing is edited in place.
        self.assertEqual(self.confirm(rating).status_code, 201)
        self.assertEqual(SkillRatingConfirmation.objects.count(), 2)

    def test_stale_level_is_a_conflict_and_bad_input_is_rejected(self):
        rating = self.rate(self.member, self.a, 3)
        self.assertEqual(self.confirm(rating, expected=2).status_code, 409)
        for bad in (0, 6, '3', None, True):
            client = self.client_for(self.line_manager)
            response = client.post(
                f'{BASE}user-skills/{rating.pk}/confirm/', {'expected_level': bad}, format='json',
            )
            self.assertEqual(response.status_code, 400, bad)
        self.assertFalse(SkillRatingConfirmation.objects.exists())

    def test_self_pure_hr_stranger_and_disabled_plugin_cannot_confirm(self):
        rating = self.rate(self.member, self.a, 3)
        hr = make_user('pure-hr', 'hr')
        stranger = make_user('other-leader', 'italian_tl')
        hbpr = make_user('partner', 'hbpr')
        peer = make_user('peer')
        for actor, codes in (
            (self.member, {403}), (hr, {403}), (hbpr, {403, 404}),
            (stranger, {404}), (peer, {404}),
        ):
            with self.subTest(actor=actor.username):
                self.assertIn(self.confirm(rating, by=actor).status_code, codes)
        Plugin.objects.filter(name='skills').update(is_enabled=False)
        self.assertEqual(self.confirm(rating).status_code, 403)
        self.assertFalse(SkillRatingConfirmation.objects.exists())

    def test_ordinary_writes_never_create_evidence(self):
        rating = self.rate(self.member, self.a, 2)
        client = self.client_for(self.line_manager)
        self.assertEqual(
            client.post(f'{BASE}user-skills/{rating.pk}/rate/', {'level': 4}, format='json').status_code,
            200,
        )
        self.assertFalse(SkillRatingConfirmation.objects.exists())

    def test_csv_import_cannot_verify(self):
        self.assign(self.member, self.l1)
        staff = User.objects.create_user(username='importer', is_staff=True)

        def run(skill, level, **kwargs):
            row = {'username': self.member.username, 'skill_code': skill.code, 'level': level}
            result = UserSkillImporter().commit_row(
                row, {'update_existing': True}, context={'actor': staff}, **kwargs,
            )
            self.assertIn(result.status, ('created', 'updated', 'valid'), result.errors)

        run(self.a, 2, dry_run=True)
        self.assertFalse(UserSkill.objects.exists())
        run(self.a, 2)
        run(self.b, 2)
        evaluation = self.person()['held_grade']['evaluation']
        self.assertPcts(evaluation, 100.0, 0.0, 100.0)
        self.confirm(UserSkill.objects.get(skill=self.a))
        run(self.a, 4)
        row = next(
            row for row in self.person()['held_grade']['evaluation']['requirements']
            if row['skill_id'] == self.a.pk
        )
        self.assertEqual((row['current_level'], row['verified_level']), (4, 2))
        self.assertEqual(SkillRatingConfirmation.objects.count(), 1)

    def test_non_object_body_is_a_400(self):
        rating = self.rate(self.member, self.a, 3)
        response = self.client_for(self.line_manager).post(
            f'{BASE}user-skills/{rating.pk}/confirm/', [1], format='json',
        )
        self.assertEqual(response.status_code, 400)

    def test_a_downgrade_in_the_same_instant_still_lowers(self):
        rating = self.rate(self.member, self.a, 3)
        self.confirm(rating)
        self.rate(self.member, self.a, 2, actor=self.line_manager)
        self.rate(self.member, self.a, 4)
        SkillRatingHistory.objects.filter(source='tl').update(
            changed_at=SkillRatingConfirmation.objects.get().confirmed_at,
        )
        rating.refresh_from_db()
        self.assertEqual(rating_evidence([rating], timezone.now())[rating.pk]['verified'], 2)

    def test_staff_and_hr_leader_confirm_but_hbpr_hr_and_inactive_subjects_do_not(self):
        rating = self.rate(self.member, self.a, 3)
        staff = User.objects.create_user(username='staffer', is_staff=True)
        hr_leader = make_user('hr-leader', 'hr')
        assign_role(hr_leader, 'italian_tl')
        link(make_user('their-report'), hr_leader)
        for actor in (staff, hr_leader):
            self.assertEqual(self.confirm(rating, by=actor).status_code, 201, actor.username)
        partner = make_user('hbpr-hr', 'hbpr')
        assign_role(partner, 'hr')
        self.assertEqual(self.confirm(rating, by=partner).status_code, 403)
        User.objects.filter(pk=self.member.pk).update(is_active=False)
        self.assertEqual(self.confirm(rating, by=staff).status_code, 404)

    def test_create_and_patch_never_create_evidence(self):
        client = self.client_for(self.member)
        response = client.post(f'{BASE}user-skills/', {'skill': self.a.pk, 'level': 3}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        rating = UserSkill.objects.get(user=self.member, skill=self.a)
        response = client.patch(f'{BASE}user-skills/{rating.pk}/', {'level': 4}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(SkillRatingConfirmation.objects.exists())

    def test_ratings_cannot_be_imported_while_the_plugin_is_disabled(self):
        staff = User.objects.create_user(username='importer', is_staff=True)
        self.assertIsNone(UserSkillImporter().check_authority(staff))
        Plugin.objects.filter(name='skills').update(is_enabled=False)
        self.assertIn('enabled', UserSkillImporter().check_authority(staff))

    def test_deleting_a_rating_keeps_the_audit_and_the_new_rating_starts_unverified(self):
        self.assign(self.member, self.l1)
        rating = self.rate(self.member, self.a, 3)
        self.confirm(rating)
        rating.delete()
        row = SkillRatingConfirmation.objects.get()
        self.assertEqual(
            (row.user_skill_id, row.confirmed_level, row.user_id, row.skill_id, row.confirmed_by_id),
            (None, 3, self.member.pk, self.a.pk, self.line_manager.pk),
        )
        self.rate(self.member, self.a, 3)
        evaluation = self.person()['held_grade']['evaluation']
        self.assertEqual(evaluation['verified_count'], 0)


class PersonReadinessTests(ReadinessBase):
    def test_junior_fixture(self):
        self.assign(self.member, self.l1)
        self.confirm(self.rate(self.member, self.a, 5))
        self.rate(self.member, self.b, 1)
        evaluation = self.person()['held_grade']['evaluation']
        self.assertPcts(evaluation, 75.0, 50.0, 25.0)
        self.assertEqual(
            (evaluation['rated_count'], evaluation['verified_count'], evaluation['required_count'],
             evaluation['unrated_count'], evaluation['unverified_rated_count']),
            (2, 1, 2, 0, 1),
        )
        self.assertEqual(evaluation['blockers'], [])
        self.assertFalse(evaluation['ready'])

    def test_senior_and_critical_failure_fixtures(self):
        self.assign(self.member, self.l2)
        self.ratings(self.member, (4, 5, 4))
        card = self.person()
        evaluation = card['next_grade']['evaluation']
        self.assertEqual(card['next_grade']['id'], self.l3.pk)
        self.assertPcts(evaluation, 93.33, 93.33, 0.0)
        self.assertEqual((evaluation['ready'], card['next_grade_ready']), (True, True))

        self.confirm(self.rate(self.member, self.a, 3, actor=self.line_manager))
        self.confirm(self.rate(self.member, self.c, 5))
        evaluation = self.person()['next_grade']['evaluation']
        self.assertPcts(evaluation, 91.67, 91.67, 0.0)
        self.assertEqual(evaluation['blockers'], [{'skill_id': self.a.pk, 'reason': 'below_requirement'}])
        self.assertFalse(evaluation['ready'])

    def test_self_raise_does_not_lift_and_self_drop_lowers_verified(self):
        self.assign(self.member, self.l2)
        self.confirm(self.rate(self.member, self.a, 3))
        first = SkillRatingConfirmation.objects.get()

        def verified():
            rows = self.person()['next_grade']['evaluation']['requirements']
            return next(row for row in rows if row['skill_id'] == self.a.pk)['verified_level']

        self.rate(self.member, self.a, 4)
        self.assertEqual(verified(), 3)
        self.rate(self.member, self.a, 2)
        self.assertEqual(verified(), 2)
        row = SkillRatingConfirmation.objects.get()
        self.assertEqual((row.confirmed_level, row.confirmed_at), (3, first.confirmed_at))

    def test_reviewer_downgrade_then_self_raise_stays_capped(self):
        self.assign(self.member, self.l2)
        self.standard(self.l3, {self.a: (3, True)}, days_ago=0)
        rating = self.rate(self.member, self.a, 3)
        self.confirm(rating)
        client = self.client_for(self.line_manager)
        client.post(f'{BASE}user-skills/{rating.pk}/rate/', {'level': 2}, format='json')
        self.rate(self.member, self.a, 4)
        evaluation = self.person()['next_grade']['evaluation']
        self.assertEqual(evaluation['requirements'][0]['verified_level'], 2)
        self.assertEqual(evaluation['blockers'][0]['reason'], 'below_requirement')

    def test_unconfirmed_and_unrated_states(self):
        self.assign(self.member, self.l1)
        evaluation = self.person()['held_grade']['evaluation']
        self.assertEqual(evaluation['state'], 'no_ratings')
        self.assertPcts(evaluation, 0.0, 0.0, 0.0)
        self.assertEqual(evaluation['blockers'], [{'skill_id': self.a.pk, 'reason': 'unrated'}])
        self.ratings(self.member, (2, 2), confirmed=False)
        evaluation = self.person()['held_grade']['evaluation']
        self.assertPcts(evaluation, 100.0, 0.0, 100.0)
        self.assertEqual(evaluation['blockers'], [{'skill_id': self.a.pk, 'reason': 'unverified'}])

    def test_new_catalog_skill_does_not_move_a_published_figure(self):
        self.assign(self.member, self.l2)
        self.ratings(self.member, (4, 5, 4))
        extra = Skill.objects.create(category=self.category, name='D', code='D')
        self.rate(self.member, extra, 5)
        evaluation = self.person()['next_grade']['evaluation']
        self.assertEqual((evaluation['verified_readiness_pct'], evaluation['required_count']), (93.33, 3))

    def test_no_standard_is_null_not_zero(self):
        self.assign(self.member, self.l2)
        evaluation = self.person()['held_grade']['evaluation']
        self.assertEqual(evaluation['state'], 'no_standard')
        for key in ('self_readiness_pct', 'verified_readiness_pct', 'calibration_gap_pp',
                    'rating_coverage_pct', 'verified_coverage_pct', 'ready', 'revision_id'):
            self.assertIsNone(evaluation[key], key)

    def test_ungraded_assignment_has_no_grades_and_no_assignment_is_empty(self):
        self.assign(self.member, None)
        card = self.person()
        self.assertEqual((card['held_grade'], card['next_grade'], card['next_grade_ready']), (None, None, None))
        outsider = make_user('unassigned')
        response = self.client_for(outsider).get(f'{BASE}readiness/person/')
        self.assertEqual(response.data['results'], [])

    def test_evidence_goes_stale_on_day_180(self):
        self.assign(self.member, self.l1)
        self.ratings(self.member, (2, 2))

        def age(days):
            moment = timezone.now() - timedelta(days=days)
            SkillRatingConfirmation.objects.update(confirmed_at=moment)
            SkillRatingHistory.objects.update(changed_at=moment - timedelta(seconds=1))
            return self.person()['held_grade']['evaluation']

        fresh = age(179)
        self.assertEqual((fresh['rating_stale_count'], fresh['verification_stale_count']), (0, 0))
        stale = age(180)
        self.assertEqual((stale['rating_stale_count'], stale['verification_stale_count']), (2, 2))
        self.assertEqual(stale['verified_readiness_pct'], 100.0)
        row = stale['requirements'][0]
        self.assertEqual((row['verification_age_days'], row['verification_age_state']), (180, 'stale'))

    def test_rating_without_a_level_event_has_unknown_age(self):
        self.assign(self.member, self.l1)
        self.rate(self.member, self.a, 2)
        SkillRatingHistory.objects.all().delete()
        row = next(
            row for row in self.person()['held_grade']['evaluation']['requirements']
            if row['skill_id'] == self.a.pk
        )
        self.assertEqual((row['rating_age_days'], row['rating_age_state']), (None, 'unknown'))

    def test_person_and_team_ignore_evidence_after_the_request_time(self):
        self.assign(self.member, self.l2)
        self.ratings(self.member, (4, 4, 5))
        a_rating = UserSkill.objects.get(user=self.member, skill=self.a)
        request_time = timezone.now()
        future = request_time + timedelta(days=1)
        SkillRatingConfirmation.objects.create(
            user_skill=a_rating, user=self.member, skill=self.a,
            confirmed_by=self.line_manager, confirmed_level=5,
        )
        SkillRatingConfirmation.objects.filter(user_skill=a_rating, confirmed_level=5).update(
            confirmed_at=future,
        )
        SkillRatingHistory.objects.filter(user_skill=a_rating).update(changed_at=future)
        SkillRatingHistory.objects.create(
            user_skill=a_rating, user=self.member, skill=self.a,
            changed_by=self.line_manager, source='tl', old_level=4, new_level=1,
        )
        SkillRatingHistory.objects.filter(user_skill=a_rating, new_level=1).update(
            changed_at=future + timedelta(seconds=1),
        )

        with patch('django.utils.timezone.now', return_value=request_time):
            evaluation = self.person()['next_grade']['evaluation']
            team_target = self.target(self.team(), self.l3)

        critical = next(row for row in evaluation['requirements'] if row['skill_id'] == self.a.pk)
        self.assertEqual(critical['verified_level'], 4)
        self.assertEqual(critical['rating_age_state'], 'unknown')
        self.assertGreaterEqual(critical['verification_age_days'], 0)
        self.assertTrue(evaluation['ready'])
        self.assertEqual(team_target['bench_ready_count'], 1)
        self.assertEqual(team_target['rating_unknown_age_count'], 1)

    def test_evidence_survives_disabling_and_reenabling_the_plugin(self):
        self.assign(self.member, self.l1)
        self.ratings(self.member, (2, 2))
        Plugin.objects.filter(name='skills').update(is_enabled=False)
        self.assertEqual(
            self.client_for(self.member).get(f'{BASE}readiness/person/').status_code, 403,
        )
        Plugin.objects.filter(name='skills').update(is_enabled=True)
        self.assertEqual(self.person()['held_grade']['evaluation']['verified_count'], 2)

    def test_hidden_inactive_and_unknown_people_look_the_same(self):
        stranger = make_user('stranger')
        gone = make_user('gone', is_active=False)
        client = self.client_for(self.member)
        answers = {
            client.get(f'{BASE}readiness/person/', {'user_id': pk}).status_code
            for pk in (stranger.pk, gone.pk, 999999)
        }
        self.assertEqual(answers, {404})
        self.assertEqual(client.get(f'{BASE}readiness/person/', {'nope': 1}).status_code, 400)


    def test_exactly_eighty_percent_is_ready_and_revisions_follow_their_dates(self):
        self.assign(self.member, self.l2)
        extra = [Skill.objects.create(category=self.category, name=n, code=n) for n in 'DE']
        skills = (self.a, self.b, self.c, *extra)
        self.standard(self.l3, {skill: (5, False) for skill in skills}, days_ago=0)
        for skill in skills[:4]:
            self.confirm(self.rate(self.member, skill, 5))
        evaluation = self.person()['next_grade']['evaluation']
        self.assertEqual((evaluation['verified_readiness_pct'], evaluation['ready']), (80.0, True))
        current = evaluation['revision_id']
        self.standard(self.l3, {self.a: (1, False)}, days_ago=-1)
        self.assertEqual(self.person()['next_grade']['evaluation']['revision_id'], current)
        empty = SkillStandardRevision.objects.create(tech_level=self.l1, effective_from=business_today())
        self.assign(self.member, self.l1)
        held = self.person()['held_grade']['evaluation']
        self.assertEqual((held['state'], held['revision_id']), ('no_standard', empty.pk))

    def test_invalid_stored_level_counts_as_missing(self):
        self.assign(self.member, self.l1)
        rating = self.rate(self.member, self.a, 2)
        UserSkill.objects.filter(pk=rating.pk).update(level=9)
        evaluation = self.person()['held_grade']['evaluation']
        self.assertEqual((evaluation['invalid_count'], evaluation['rated_count']), (1, 0))
        self.assertEqual(evaluation['blockers'], [{'skill_id': self.a.pk, 'reason': 'unrated'}])

    def test_next_grade_skips_inactive_levels(self):
        TechLevel.objects.filter(pk=self.l3.pk).update(is_active=False)
        self.assign(self.member, self.l2)
        self.assertEqual(self.person()['next_grade']['id'], self.l4.pk)

    def test_the_response_uses_one_business_date(self):
        self.assign(self.member, self.l1)
        rating = self.rate(self.member, self.a, 2)
        request_time = datetime(2030, 1, 1, 23, 30, tzinfo=UTC)
        SkillRatingHistory.objects.filter(user_skill=rating).update(
            changed_at=request_time - timedelta(hours=1),
        )
        with patch('django.utils.timezone.now', return_value=request_time):
            response = self.client_for(self.member).get(f'{BASE}readiness/person/')
        self.assertEqual(response.data['as_of_date'], date(2030, 1, 2))
        row = response.data['results'][0]['held_grade']['evaluation']['requirements'][0]
        self.assertEqual(row['rating_age_days'], 1)

    def test_reassigned_leader_and_inactive_report_look_unknown(self):
        report = make_user('report')
        link(report, self.leader)
        gone = make_user('gone')
        link(gone, self.leader)
        User.objects.filter(pk=gone.pk).update(is_active=False)
        client = self.client_for(self.leader)
        url = f'{BASE}readiness/person/'
        self.assertEqual(client.get(url, {'user_id': report.pk}).status_code, 200)
        link(report, make_user('new-leader', 'italian_tl'))
        answers = [
            (response.status_code, response.data)
            for response in (client.get(url, {'user_id': pk}) for pk in (report.pk, gone.pk, 999999))
        ]
        self.assertEqual(answers, [answers[2]] * 3)
        self.assertEqual(answers[2][0], 404)

    def test_pure_hr_reads_but_cannot_confirm(self):
        self.assign(self.member, self.l1)
        hr = make_user('hr-reader', 'hr')
        self.assertEqual(self.person(viewer=hr)['field']['id'], self.field.pk)
        response = self.client_for(hr).get(f'{BASE}readiness/team/', {'tech_id': self.field.pk})
        self.assertEqual(response.status_code, 200)

    def test_person_query_count_does_not_grow_with_fields(self):
        self.assign(self.member, self.l1)
        client = self.client_for(self.member)
        url = f'{BASE}readiness/person/'
        client.get(url)
        with CaptureQueriesContext(connection) as one:
            client.get(url)
        one_count = len(one)
        for number in range(3):
            tech = Tech.objects.create(name=f'Extra {number}', code=f'X{number}')
            level = TechLevel.objects.create(tech=tech, name='One', code='L1', rank=1)
            UserTech.objects.create(user_profile=self.member.profile, tech=tech, level=level)
        client = self.client_for(self.member)
        client.get(url)
        with CaptureQueriesContext(connection) as many:
            client.get(url)
        self.assertLessEqual(len(many), one_count + 1)

class TeamReadinessTests(ReadinessBase):
    def bench(self):
        """M1 passes, M2 fails critical A, M3 and M4 are incumbents, M5 is ungraded."""
        people = {}
        for name, grade, levels in (
            ('m1', self.l2, (4, 4, 5)), ('m2', self.l1, (3, 4, 5)), ('m3', self.l3, (5, 5, 5)),
            ('m4', self.l4, (5, 5, 5)), ('m5', None, (5, 5, 5)),
        ):
            user = people[name] = make_user(name)
            link(user, self.leader)
            self.assign(user, grade)
            for skill, level in zip((self.a, self.b, self.c), levels):
                self.confirm(self.rate(user, skill, level), by=self.leader)
        return people

    def test_bench_counts_only_people_below_the_target(self):
        people = self.bench()
        payload = self.team()
        row = self.target(payload, self.l3)
        self.assertEqual(
            (row['bench_ready_count'], row['bench_denominator'], row['bench_pct'], row['eligible_cell_count']),
            (1, 2, 50.0, 6),
        )
        self.assertEqual(
            (row['rated_cell_count'], row['verified_cell_count'], row['held_count']), (6, 6, 1),
        )
        self.assertEqual(payload['field_assigned_count'], 5)
        self.assertEqual(payload['unassigned_grade_count'], 1)
        self.assertEqual(
            sum(grade['held_count'] for grade in payload['grade_distribution'])
            + payload['unassigned_grade_count'],
            payload['field_assigned_count'],
        )
        self.assertEqual(payload['not_assigned_count'], payload['cohort_count'] - 5)

        moment = timezone.now() - timedelta(days=180)
        SkillRatingConfirmation.objects.filter(
            user=people['m1'], skill=self.a,
        ).update(confirmed_at=moment)
        self.assertEqual(self.target(self.team(), self.l3)['bench_ready_count'], 0)
        self.assertEqual(
            self.person(people['m1'])['next_grade']['evaluation']['verified_readiness_pct'], 100.0,
        )

    def test_entry_grade_has_no_one_below_and_missing_standard_wins(self):
        self.assign(self.member, self.l2)
        payload = self.team()
        entry = self.target(payload, self.l1)
        self.assertEqual(
            (entry['state'], entry['bench_denominator'], entry['bench_pct'], entry['verified_coverage_pct']),
            ('no_one_below', 0, None, None),
        )
        self.assertEqual(self.target(payload, self.l4)['state'], 'no_standard')
        UserTech.objects.all().delete()
        self.assertEqual(self.target(self.team(), self.l3)['state'], 'no_field_assignments')

    def test_team_payload_names_nobody(self):
        self.bench()
        text = str(self.team())
        for word in ('m1', 'user_id', 'member', 'confirmed_by', 'notes'):
            self.assertNotIn(word, text)

    def test_employee_sees_only_themself_and_hbpr_is_denied(self):
        self.assign(self.member, self.l2)
        other = make_user('peer')
        self.assign(other, self.l2)
        payload = self.team(viewer=self.member)
        self.assertEqual((payload['cohort_count'], payload['field_assigned_count']), (1, 1))
        hbpr = make_user('partner', 'hbpr')
        response = self.client_for(hbpr).get(f'{BASE}readiness/team/', {'tech_id': self.field.pk})
        self.assertEqual(response.status_code, 403)

    def test_scorecard_scope_is_the_leaders_own_scoreable_reports(self):
        Plugin.objects.update_or_create(name='tl_scorecard', defaults={'is_enabled': True})
        sync_plugin_permission_manifest(TlScorecardPlugin(), reset=True)
        manager_report = make_user('lm-report', 'albanian_tl')
        link(manager_report, self.leader)
        for user in (self.member, manager_report):
            self.assign(user, self.l2)
        self.assertEqual(self.team(scope='scorecard')['cohort_count'], 1)
        response = self.client_for(self.member).get(
            f'{BASE}readiness/team/', {'tech_id': self.field.pk, 'scope': 'scorecard'},
        )
        self.assertEqual(response.status_code, 403)
        Plugin.objects.filter(name='tl_scorecard').update(is_enabled=False)
        response = self.client_for(self.leader).get(
            f'{BASE}readiness/team/', {'tech_id': self.field.pk, 'scope': 'scorecard'},
        )
        self.assertEqual(response.status_code, 403)

    def test_field_picker_lists_only_fields_with_in_scope_assignments(self):
        Tech.objects.create(name='Database', code='DB')
        self.assign(self.member, self.l2)
        response = self.client_for(self.leader).get(f'{BASE}readiness/team/fields/')
        self.assertEqual(
            [(row['id'], row['assigned_count']) for row in response.data['results']],
            [(self.field.pk, 1)],
        )

    def test_field_picker_leaves_out_inactive_fields(self):
        # F-1a-01 ruling: pickers list active records only (item 30); a retired
        # Field's standards are not actionable. Direct tech_id requests still work.
        retired = Tech.objects.create(name='Retired', code='RET', is_active=False)
        self.assign(self.member, self.l2)
        UserTech.objects.create(user_profile=self.member.profile, tech=retired)
        response = self.client_for(self.leader).get(f'{BASE}readiness/team/fields/')
        self.assertEqual([row['id'] for row in response.data['results']], [self.field.pk])
        direct = self.client_for(self.leader).get(f'{BASE}readiness/team/', {'tech_id': retired.pk})
        self.assertEqual(direct.status_code, 200)

    def test_team_counts_stale_and_unknown_evidence(self):
        self.assign(self.member, self.l2)
        self.ratings(self.member, (4, 4, 5))
        moment = timezone.now() - timedelta(days=181)
        SkillRatingConfirmation.objects.update(confirmed_at=moment)
        SkillRatingHistory.objects.filter(skill=self.a).delete()
        row = self.target(self.team(), self.l3)
        self.assertEqual(
            (row['verification_stale_count'], row['rating_unknown_age_count'], row['bench_ready_count']),
            (3, 1, 0),
        )

    def test_repeated_parameters_are_rejected(self):
        response = self.client_for(self.leader).get(
            f'{BASE}readiness/team/?tech_id={self.field.pk}&scope=matrix&scope=scorecard',
        )
        self.assertEqual(response.status_code, 400)

    def test_team_inputs_are_validated(self):
        client = self.client_for(self.leader)
        for params in ({}, {'tech_id': 'x'}, {'tech_id': self.field.pk, 'scope': 'all'},
                       {'tech_id': self.field.pk, 'nope': 1}):
            self.assertEqual(client.get(f'{BASE}readiness/team/', params).status_code, 400, params)
        self.assertEqual(client.get(f'{BASE}readiness/team/', {'tech_id': 999999}).status_code, 404)

    def test_query_count_does_not_grow_with_the_team(self):
        self.assign(self.member, self.l2)
        self.ratings(self.member, (4, 4, 4))
        client = self.client_for(self.leader)
        url, params = f'{BASE}readiness/team/', {'tech_id': self.field.pk}
        client.get(url, params)
        with CaptureQueriesContext(connection) as small:
            client.get(url, params)
        small_count = len(small)
        for number in range(20):
            user = make_user(f'bulk{number}')
            link(user, self.leader)
            self.assign(user, self.l1)
            self.confirm(self.rate(user, self.a, 4), by=self.leader)
        client = self.client_for(self.leader)
        client.get(url, params)
        with CaptureQueriesContext(connection) as large:
            client.get(url, params)
        self.assertEqual(len(large), small_count)
