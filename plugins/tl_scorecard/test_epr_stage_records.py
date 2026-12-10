"""EPR stage evidence (EPRStageRecord + complete_stage), read-only
completed_at invariants, HBPR redaction, employee-shared summaries, and the
year-end evidence pack."""
from datetime import date

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.permissions.models import Role, UserRole
from apps.permissions.services.role_service import assign_role
from apps.plugins.models import PluginPermission
from apps.users.models.hbpr import HbprAlbanianTlAssignment

from .testing import make_user as _make_user
from .models import EPRCycle, EPRGoal, EPRStageRecord, HbprGovernanceEvidence
from .services import epr_metrics
from .viewsets import EPRCycleViewSet, EPRGoalViewSet, EPRStageRecordViewSet
from .viewsets_my_records import MyRecordsViewSet
from .viewsets.evidence import HbprGovernanceEvidenceViewSet


def _assign_tl_role(user, code='italian_tl'):
    role, _ = Role.objects.get_or_create(code=code, defaults={'name': code})
    UserRole.objects.get_or_create(user=user, role=role, defaults={'is_active': True})


class CompleteStageTests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.leader = _make_user('leader_stage')
        _assign_tl_role(self.leader)
        self.member = _make_user('member_stage')
        self.member.profile.italian_tl = self.leader
        self.member.profile.save()
        self.staff = _make_user('staff_stage', is_staff=True)
        self.cycle = EPRCycle.objects.create(user=self.member, year=2026)

    def _complete(self, user, pk, data):
        request = self.factory.post(f'/x/{pk}/complete_stage/', data or {}, format='json')
        force_authenticate(request, user=user)
        return EPRCycleViewSet.as_view({'post': 'complete_stage'})(request, pk=pk)

    def _add_goals(self, count=5):
        for i in range(count):
            EPRGoal.objects.create(cycle=self.cycle, description=f'Goal {i}')

    def _complete_goal_setting(self, titles=None):
        """Complete Goal Setting the way the UI does — stages complete in
        order, so a later stage is unreachable without this."""
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'goal_setting',
            'summary': 'Goals agreed in Workday.',
            'goal_titles': titles or [f'Goal {index}' for index in range(5)],
        })
        self.assertEqual(resp.status_code, 200, resp.data)
        self.cycle.refresh_from_db()
        return resp

    def _complete_mid_year(self):
        self._complete_goal_setting()
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year', 'summary': 'Mid-year review held.',
        })
        self.assertEqual(resp.status_code, 200, resp.data)
        self.cycle.refresh_from_db()
        return resp

    def test_complete_stage_creates_record_and_timestamp(self):
        self._complete_goal_setting()
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year', 'summary': 'Mid-year review held.',
            'reference_url': 'https://workday.example/review/1',
            'shared_with_employee': True,
        })
        self.assertEqual(resp.status_code, 200, resp.data)
        self.cycle.refresh_from_db()
        self.assertIsNotNone(self.cycle.mid_year_completed_at)
        record = EPRStageRecord.objects.get(cycle=self.cycle, stage='mid_year')
        self.assertEqual(record.summary, 'Mid-year review held.')
        self.assertEqual(record.reference_url, 'https://workday.example/review/1')
        self.assertTrue(record.shared_with_employee)
        self.assertEqual(record.recorded_by, self.leader)

    def test_complete_stage_requires_a_summary(self):
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year', 'summary': '   ',
        })
        self.assertEqual(resp.status_code, 400)
        self.assertIn('summary', resp.data)
        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.mid_year_completed_at)
        self.assertFalse(EPRStageRecord.objects.filter(cycle=self.cycle).exists())

    def test_complete_stage_rejects_unknown_stage(self):
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'bogus', 'summary': 'x',
        })
        self.assertEqual(resp.status_code, 400)
        self.assertIn('stage', resp.data)

    def test_complete_stage_rejects_an_overlong_reference_url(self):
        # objects.create skips full_clean — without the guard a URLField
        # overflow would surface as a DB error, not a 400.
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year', 'summary': 'Held.',
            'reference_url': 'https://example.com/' + 'a' * 200,
        })
        self.assertEqual(resp.status_code, 400)
        self.assertIn('reference_url', resp.data)
        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.mid_year_completed_at)

    def test_complete_stage_twice_conflicts(self):
        self._complete_goal_setting()
        first = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year', 'summary': 'Held.',
        })
        self.assertEqual(first.status_code, 200, first.data)
        second = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year', 'summary': 'Again.',
        })
        self.assertEqual(second.status_code, 409)
        self.assertEqual(
            EPRStageRecord.objects.filter(cycle=self.cycle, stage='mid_year').count(), 1)

    def test_complete_stage_response_includes_the_new_record(self):
        """The 200 payload must carry the evidence row it just created — the
        cycle's prefetch cache is stale by then and must not be serialized."""
        self._complete_goal_setting()
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year', 'summary': 'Mid-year review held.',
        })
        self.assertEqual(resp.status_code, 200, resp.data)
        rows = [r for r in resp.data['stage_records'] if r['stage'] == 'mid_year']
        self.assertEqual(len(rows), 1, resp.data['stage_records'])
        self.assertEqual(rows[0]['summary'], 'Mid-year review held.')

    def test_complete_stage_conflicting_row_returns_409_not_500(self):
        """Simulates the race: the evidence row already exists but the
        timestamp was not yet visible to this request's read — the unique
        constraint must surface as 409, never a 500."""
        self._complete_mid_year()
        EPRStageRecord.objects.create(
            cycle=self.cycle, stage='final_review', summary='x',
            recorded_by=self.leader,
        )
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'final_review', 'summary': 'Held.',
        })
        self.assertEqual(resp.status_code, 409)

    def test_complete_stage_rejects_a_malformed_reference_url(self):
        """objects.create skips full_clean, so URL format must be checked here."""
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year', 'summary': 'Held.', 'reference_url': 'not a url',
        })
        self.assertEqual(resp.status_code, 400)
        self.assertIn('reference_url', resp.data)
        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.mid_year_completed_at)

    def test_goal_setting_requires_5_goals(self):
        self._add_goals(4)
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'goal_setting', 'summary': 'Goals agreed.',
        })
        self.assertEqual(resp.status_code, 400)
        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.goal_setting_completed_at)

    def test_goal_setting_completes_with_5_goals(self):
        self._add_goals(5)
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'goal_setting', 'summary': 'Goals agreed.',
        })
        self.assertEqual(resp.status_code, 200, resp.data)

    def test_stages_must_be_completed_in_order(self):
        """A later stage cannot be completed first — otherwise Goal Setting is
        stranded forever (it needs 5 goals, and goal rows stop being writable
        once a later stage is complete)."""
        for stage in ('mid_year', 'final_review'):
            with self.subTest(stage=stage):
                resp = self._complete(self.leader, self.cycle.id, {
                    'stage': stage, 'summary': 'Out of order.',
                })
                self.assertEqual(resp.status_code, 400, resp.data)
                self.assertIn('stage', resp.data)
                self.assertIn('Goal Setting', str(resp.data['stage']))

        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.mid_year_completed_at)
        self.assertIsNone(self.cycle.final_review_completed_at)
        # The dead-end is gone: Goal Setting is still reachable afterwards.
        self._complete_goal_setting()

    def _strand(self, final=False):
        """A legacy cycle: a later stage done before Goal Setting existed."""
        self.cycle.mid_year_completed_at = timezone.now()
        if final:
            self.cycle.final_review_completed_at = timezone.now()
        self.cycle.save(update_fields=['mid_year_completed_at', 'final_review_completed_at'])

    def test_stranded_goal_setting_is_recoverable_with_goal_titles(self):
        for final in (False, True):
            with self.subTest(final=final):
                cycle = EPRCycle.objects.create(user=self.member, year=2030 + final)
                cycle.mid_year_completed_at = timezone.now()
                if final:
                    cycle.final_review_completed_at = timezone.now()
                cycle.save()
                resp = self._complete(self.leader, cycle.id, {
                    'stage': 'goal_setting', 'summary': 'Goals repaired.',
                    'goal_titles': [f'Goal {i}' for i in range(5)],
                })
                self.assertEqual(resp.status_code, 200, resp.data)
                cycle.refresh_from_db()
                self.assertIsNotNone(cycle.goal_setting_completed_at)
                self.assertEqual(cycle.goals.count(), 5)

    def test_stranded_goal_setting_still_needs_five_titles(self):
        self._strand()
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'goal_setting', 'summary': 'x', 'goal_titles': ['a', 'b'],
        })
        self.assertEqual(resp.status_code, 400)
        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.goal_setting_completed_at)

    def test_recovery_after_final_review_leaves_final_review_closed(self):
        self._strand(final=True)
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'goal_setting', 'summary': 'x',
            'goal_titles': [f'Goal {i}' for i in range(5)],
        })
        self.assertEqual(resp.status_code, 200, resp.data)
        again = self._complete(self.leader, self.cycle.id, {
            'stage': 'final_review', 'summary': 'x', 'goal_titles': ['a'] * 5,
        })
        self.assertEqual(again.status_code, 409)

    def test_parse_goal_pdf_allowed_for_stranded_goal_setting(self):
        self._strand()
        request = self.factory.post(
            f'/x/{self.cycle.id}/parse_goal_pdf/', {'stage': 'goal_setting'},
            format='multipart')
        force_authenticate(request, user=self.leader)
        resp = EPRCycleViewSet.as_view({'post': 'parse_goal_pdf'})(request, pk=self.cycle.id)
        # Past the lock check: it now fails only for the missing file.
        self.assertEqual(resp.status_code, 400)
        self.assertIn('file', resp.data)

    def test_final_review_needs_no_goal_titles_once_ordered(self):
        self._complete_mid_year()
        old_ids = list(self.cycle.goals.values_list('id', flat=True))
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'final_review', 'summary': 'Final held.',
        })
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(list(self.cycle.goals.values_list('id', flat=True)), old_ids)

    def test_outsider_tl_cannot_complete(self):
        outsider = _make_user('outsider_stage')
        outsider_cycle = EPRCycle.objects.create(user=outsider, year=2026)
        resp = self._complete(self.leader, outsider_cycle.id, {
            'stage': 'mid_year', 'summary': 'Held.',
        })
        self.assertEqual(resp.status_code, 404)
        self.assertIsNone(EPRCycle.objects.get(pk=outsider_cycle.id).mid_year_completed_at)

    def test_staff_can_complete_stage(self):
        self._complete_goal_setting()
        resp = self._complete(self.staff, self.cycle.id, {
            'stage': 'mid_year', 'summary': 'Held by HR.',
        })
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(
            EPRStageRecord.objects.get(cycle=self.cycle, stage='mid_year').recorded_by,
            self.staff)

    def test_goal_setting_with_goal_titles_replaces_and_stamps(self):
        self._add_goals(2)
        titles = [f' Workday  Goal {index} ' for index in range(1, 6)]
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'goal_setting',
            'summary': 'Workday goals confirmed.',
            'goal_titles': titles,
        })

        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(
            list(self.cycle.goals.order_by('id').values_list('description', flat=True)),
            [f'Workday Goal {index}' for index in range(1, 6)],
        )
        self.cycle.refresh_from_db()
        self.assertIsNotNone(self.cycle.goal_setting_completed_at)

    def test_invalid_goal_titles_preserve_existing_goals_and_stage(self):
        self._add_goals(2)
        old_ids = list(self.cycle.goals.values_list('id', flat=True))
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'goal_setting',
            'summary': 'Workday goals confirmed.',
            'goal_titles': ['One', 'Two', 'Three', 'Four', 'one'],
        })

        self.assertEqual(resp.status_code, 400, resp.data)
        self.assertIn('goal_titles', resp.data)
        self.assertEqual(list(self.cycle.goals.values_list('id', flat=True)), old_ids)
        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.goal_setting_completed_at)
        self.assertFalse(EPRStageRecord.objects.filter(cycle=self.cycle).exists())

    def test_mid_year_without_titles_confirms_existing_goals(self):
        self._complete_goal_setting()
        old_ids = list(self.cycle.goals.values_list('id', flat=True))
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year', 'summary': 'No goal changes.',
        })

        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(list(self.cycle.goals.values_list('id', flat=True)), old_ids)
        self.cycle.refresh_from_db()
        self.assertIsNotNone(self.cycle.mid_year_completed_at)

    def test_mid_year_without_titles_requires_existing_five_goal_set(self):
        """Defense in depth: the order guard makes this unreachable through the
        API, but a legacy/manually-stamped cycle must still be rejected."""
        self._add_goals(3)
        self.cycle.goal_setting_completed_at = timezone.now()
        self.cycle.save(update_fields=['goal_setting_completed_at'])
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year', 'summary': 'No goal changes.',
        })

        self.assertEqual(resp.status_code, 400, resp.data)
        self.assertIn('goals', resp.data)
        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.mid_year_completed_at)

    def test_mid_year_with_titles_replaces_goals_atomically(self):
        self._complete_goal_setting()
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year',
            'summary': 'Updated Workday goals confirmed.',
            'goal_titles': [f'Revised {index}' for index in range(1, 6)],
        })

        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(
            list(self.cycle.goals.order_by('id').values_list('description', flat=True)),
            [f'Revised {index}' for index in range(1, 6)],
        )

    def test_mid_year_with_too_few_titles_preserves_old_goals(self):
        self._complete_goal_setting()
        old_ids = list(self.cycle.goals.values_list('id', flat=True))
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year',
            'summary': 'Updated Workday goals confirmed.',
            'goal_titles': ['One', 'Two', 'Three', 'Four'],
        })

        self.assertEqual(resp.status_code, 400, resp.data)
        self.assertIn('goal_titles', resp.data)
        self.assertEqual(list(self.cycle.goals.values_list('id', flat=True)), old_ids)
        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.mid_year_completed_at)
        self.assertFalse(
            EPRStageRecord.objects.filter(cycle=self.cycle, stage='mid_year').exists())

    def test_failed_mid_year_record_creation_rolls_back_goal_replacement(self):
        """A preexisting evidence row simulates the race; rollback must restore
        the prior goal set rather than leave deleted/replaced rows behind."""
        self._complete_goal_setting()
        old_ids = list(self.cycle.goals.values_list('id', flat=True))
        EPRStageRecord.objects.create(
            cycle=self.cycle, stage='mid_year', summary='Concurrent save.',
            recorded_by=self.leader,
        )
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year',
            'summary': 'Updated Workday goals confirmed.',
            'goal_titles': [f'Revised {index}' for index in range(1, 6)],
        })

        self.assertEqual(resp.status_code, 409)
        self.assertEqual(list(self.cycle.goals.values_list('id', flat=True)), old_ids)
        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.mid_year_completed_at)

    def test_final_review_rejects_goal_titles_and_preserves_rows(self):
        self._complete_mid_year()
        old_ids = list(self.cycle.goals.values_list('id', flat=True))
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'final_review',
            'summary': 'Final review held.',
            'goal_titles': [f'Revised {index}' for index in range(1, 6)],
        })

        self.assertEqual(resp.status_code, 400, resp.data)
        self.assertIn('goal_titles', resp.data)
        self.assertEqual(list(self.cycle.goals.values_list('id', flat=True)), old_ids)
        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.final_review_completed_at)

    def test_goal_titles_rejected_after_mid_year_completed(self):
        self._add_goals()
        self.cycle.mid_year_completed_at = timezone.now()
        self.cycle.save(update_fields=['mid_year_completed_at'])
        old_ids = list(self.cycle.goals.values_list('id', flat=True))
        resp = self._complete(self.leader, self.cycle.id, {
            'stage': 'mid_year',
            'summary': 'Late replacement.',
            'goal_titles': [f'Revised {index}' for index in range(1, 6)],
        })

        self.assertEqual(resp.status_code, 409, resp.data)
        self.assertEqual(list(self.cycle.goals.values_list('id', flat=True)), old_ids)

    def test_direct_epr_goal_endpoint_is_read_only(self):
        goal = EPRGoal.objects.create(cycle=self.cycle, description='Existing')

        for method, mapping, pk, data in (
            ('post', {'post': 'create'}, None,
             {'cycle': self.cycle.id, 'description': 'New'}),
            ('patch', {'patch': 'partial_update'}, goal.id,
             {'description': 'Changed'}),
            ('put', {'put': 'update'}, goal.id,
             {'cycle': self.cycle.id, 'description': 'Changed'}),
            ('delete', {'delete': 'destroy'}, goal.id, None),
        ):
            request = getattr(self.factory, method)(f'/x/{pk or ""}', data, format='json')
            force_authenticate(request, user=self.leader)
            kwargs = {'pk': pk} if pk is not None else {}
            resp = EPRGoalViewSet.as_view(mapping)(request, **kwargs)
            self.assertEqual(resp.status_code, 405, (method, resp.data))

        goal.refresh_from_db()
        self.assertEqual(goal.description, 'Existing')

    def test_completed_at_fields_not_patchable(self):
        """Mirrors Absence.addressed_on: the only writer is the action."""
        request = self.factory.patch(
            f'/x/{self.cycle.id}/',
            {'goal_setting_completed_at': timezone.now().isoformat()},
            format='json',
        )
        force_authenticate(request, user=self.leader)
        resp = EPRCycleViewSet.as_view({'patch': 'partial_update'})(request, pk=self.cycle.id)
        self.assertEqual(resp.status_code, 200)
        self.cycle.refresh_from_db()
        self.assertIsNone(self.cycle.goal_setting_completed_at)


class StageRecordAccessTests(TestCase):
    """Scope/permission on the stage-record resource + serializer redaction."""

    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        for code in ('hbpr', 'italian_tl', 'albanian_tl'):
            Role.objects.get_or_create(code=code, defaults={'name': code})
        PluginPermission.objects.get(plugin_name='tl_scorecard', action='view') \
            .allowed_roles.add(Role.objects.get(code='hbpr'))

        self.hbpr = _make_user('hbpr_stage')
        assign_role(self.hbpr, 'hbpr')
        self.tl = _make_user('tl_stage')
        assign_role(self.tl, 'albanian_tl')
        self.member = _make_user('member_stage_h')
        self.member.profile.albanian_tl = self.tl
        self.member.profile.save()
        HbprAlbanianTlAssignment.objects.create(
            hbpr=self.hbpr, albanian_tl=self.tl,
            cadence='weekly', effective_from=date(2020, 1, 1),
        )
        self.other_tl = _make_user('other_tl_stage')
        assign_role(self.other_tl, 'albanian_tl')
        self.staff = _make_user('staff_stage_h', is_staff=True)

        self.cycle = EPRCycle.objects.create(
            user=self.member, year=2026, mid_year_completed_at=timezone.now())
        self.record = EPRStageRecord.objects.create(
            cycle=self.cycle, stage='mid_year', summary='Private stage notes.',
            reference_url='https://workday.example/r/1', recorded_by=self.tl)

    def _call(self, viewset, mapping, user, pk=None, data=None, method='get'):
        request = getattr(self.factory, method)(f'/x/{pk or ""}', data or {}, format='json')
        force_authenticate(request, user=user)
        kwargs = {'pk': pk} if pk is not None else {}
        return viewset.as_view(mapping)(request, **kwargs)

    def test_owner_tl_sees_full_stage_records(self):
        resp = self._call(EPRCycleViewSet, {'get': 'retrieve'}, self.tl, pk=self.cycle.id)
        self.assertEqual(resp.status_code, 200, resp.data)
        rows = resp.data['stage_records']
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['summary'], 'Private stage notes.')
        self.assertEqual(rows[0]['reference_url'], 'https://workday.example/r/1')

    def test_hbpr_sees_evidence_metadata_not_content(self):
        resp = self._call(EPRCycleViewSet, {'get': 'retrieve'}, self.hbpr, pk=self.cycle.id)
        self.assertEqual(resp.status_code, 200, resp.data)
        rows = resp.data['stage_records']
        self.assertEqual(len(rows), 1)
        self.assertNotIn('summary', rows[0])
        self.assertNotIn('reference_url', rows[0])
        self.assertTrue(rows[0]['has_reference'])
        self.assertEqual(rows[0]['recorded_by_name'], self.tl.get_full_name() or self.tl.username)

    def test_hbpr_gets_no_stage_records_from_the_standalone_endpoint(self):
        """The embed is the only HBPR read path (existence metadata). The
        standalone endpoint serves the FULL serializer, so the HBPR branch
        must be empty — otherwise the redaction has a side door."""
        listing = self._call(EPRStageRecordViewSet, {'get': 'list'}, self.hbpr)
        self.assertEqual(listing.status_code, 200, listing.data)
        payload = (
            listing.data.get('results') if isinstance(listing.data, dict) else listing.data
        )
        self.assertEqual(payload, [])
        detail = self._call(
            EPRStageRecordViewSet, {'get': 'retrieve'}, self.hbpr, pk=self.record.id)
        self.assertIn(detail.status_code, (403, 404))

    def test_owner_tl_can_patch_stage_record(self):
        resp = self._call(
            EPRStageRecordViewSet, {'patch': 'partial_update'}, self.tl,
            pk=self.record.id, data={'summary': 'Corrected.'}, method='patch')
        self.assertEqual(resp.status_code, 200, resp.data)
        self.record.refresh_from_db()
        self.assertEqual(self.record.summary, 'Corrected.')

    def test_staff_can_patch_stage_record(self):
        resp = self._call(
            EPRStageRecordViewSet, {'patch': 'partial_update'}, self.staff,
            pk=self.record.id, data={'summary': 'Staff fix.'}, method='patch')
        self.assertEqual(resp.status_code, 200, resp.data)

    def test_hbpr_cannot_patch_stage_record(self):
        resp = self._call(
            EPRStageRecordViewSet, {'patch': 'partial_update'}, self.hbpr,
            pk=self.record.id, data={'summary': 'Nope.'}, method='patch')
        self.assertEqual(resp.status_code, 403)
        self.record.refresh_from_db()
        self.assertEqual(self.record.summary, 'Private stage notes.')

    def test_other_tl_cannot_patch_stage_record(self):
        resp = self._call(
            EPRStageRecordViewSet, {'patch': 'partial_update'}, self.other_tl,
            pk=self.record.id, data={'summary': 'Nope.'}, method='patch')
        self.assertIn(resp.status_code, (403, 404))

    def test_stage_records_cannot_be_created_directly(self):
        resp = self._call(
            EPRStageRecordViewSet, {'post': 'create'}, self.tl,
            data={'cycle': self.cycle.id, 'stage': 'final_review', 'summary': 'x'},
            method='post')
        self.assertEqual(resp.status_code, 405)


class MyRecordsSharedSummaryTests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        self.member = _make_user('member_myepr')
        self.tl = _make_user('tl_myepr')
        self.cycle = EPRCycle.objects.create(
            user=self.member, year=2026, final_review_completed_at=timezone.now())
        EPRStageRecord.objects.create(
            cycle=self.cycle, stage='final_review', summary='Shared outcome.',
            shared_with_employee=True, recorded_by=self.tl)
        EPRStageRecord.objects.create(
            cycle=self.cycle, stage='mid_year', summary='Private mid-year.',
            shared_with_employee=False, recorded_by=self.tl)

    def test_only_shared_stage_summaries_reach_my_records(self):
        request = self.factory.get('/x/')
        force_authenticate(request, user=self.member)
        resp = MyRecordsViewSet.as_view({'get': 'list'})(request)
        self.assertEqual(resp.status_code, 200)
        cycle = resp.data['epr_cycles'][0]
        stages = {s['stage']: s['summary'] for s in cycle['stage_summaries']}
        self.assertEqual(stages, {'final_review': 'Shared outcome.'})


class YearEndPackTests(TestCase):
    """GET hbpr-evidence/year-end-pack/?assignment=&year= per assignment+year."""

    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        for code in ('hbpr', 'albanian_tl'):
            Role.objects.get_or_create(code=code, defaults={'name': code})
        PluginPermission.objects.get(plugin_name='tl_scorecard', action='view') \
            .allowed_roles.add(Role.objects.get(code='hbpr'))

        self.hbpr = _make_user('hbpr_pack')
        assign_role(self.hbpr, 'hbpr')
        self.tl = _make_user('tl_pack')
        assign_role(self.tl, 'albanian_tl')
        # Ended assignment covering Jan 6-19 2025 (14 days → 2 weekly meetings).
        self.assignment = HbprAlbanianTlAssignment.objects.create(
            hbpr=self.hbpr, albanian_tl=self.tl, cadence='weekly',
            effective_from=date(2025, 1, 6), effective_to=date(2025, 1, 19),
        )
        self.other_tl = _make_user('other_tl_pack')
        assign_role(self.other_tl, 'albanian_tl')
        self.other_hbpr = _make_user('other_hbpr_pack')
        assign_role(self.other_hbpr, 'hbpr')
        self.staff = _make_user('staff_pack', is_staff=True)

        HbprGovernanceEvidence.objects.create(
            assignment=self.assignment, kind='cadence_meeting',
            occurred_on=date(2025, 1, 10), shared_summary='Week one sync.',
            action_items='Follow up on staffing.', recorded_by=self.tl)
        HbprGovernanceEvidence.objects.create(
            assignment=self.assignment, kind='epr_mid_year',
            occurred_on=date(2025, 1, 15), reporting_year=2025,
            shared_summary='HBPR joined mid-year EPR.', recorded_by=self.tl)

    def _pack(self, user, params):
        request = self.factory.get('/x/', params)
        force_authenticate(request, user=user)
        return HbprGovernanceEvidenceViewSet.as_view({'get': 'year_end_pack'})(request)

    def test_pack_counts_held_vs_expected_and_epr_rows(self):
        resp = self._pack(self.tl, {'assignment': self.assignment.id, 'year': '2025'})
        self.assertEqual(resp.status_code, 200, resp.data)
        data = resp.data
        self.assertEqual(data['cadence_expected'], 2)
        self.assertEqual(data['cadence_held'], 1)
        self.assertEqual(data['coverage_pct'], 50.0)
        self.assertEqual(len(data['meetings']), 1)
        self.assertEqual(data['meetings'][0]['shared_summary'], 'Week one sync.')
        self.assertEqual(
            data['epr_mid_year']['shared_summary'], 'HBPR joined mid-year EPR.')
        self.assertIsNone(data['epr_year_end'])

    def test_pack_omits_legacy_evidence_outside_the_assignment_period(self):
        HbprGovernanceEvidence.objects.create(
            assignment=self.assignment, kind='epr_year_end', reporting_year=2025,
            occurred_on=date(2025, 2, 1), recorded_by=self.tl,
        )
        response = self._pack(self.hbpr, {'assignment': self.assignment.id, 'year': '2025'})
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.data['epr_year_end'])

    def test_pack_readable_by_assigned_hbpr_and_staff(self):
        for user in (self.hbpr, self.staff):
            resp = self._pack(user, {'assignment': self.assignment.id, 'year': '2025'})
            self.assertEqual(resp.status_code, 200, (user, resp.data))

    def test_pack_denies_foreign_tl_and_hbpr(self):
        for user in (self.other_tl, self.other_hbpr):
            resp = self._pack(user, {'assignment': self.assignment.id, 'year': '2025'})
            self.assertEqual(resp.status_code, 403, (user, resp.data))

    def test_pack_requires_assignment_and_year(self):
        self.assertEqual(
            self._pack(self.tl, {}).status_code, 400)
        self.assertEqual(
            self._pack(self.tl, {'assignment': self.assignment.id}).status_code, 400)
        self.assertEqual(
            self._pack(self.tl, {'assignment': 'x', 'year': '2025'}).status_code, 400)


class EprMetricsEvidenceTests(TestCase):
    def test_stage_evidence_counters(self):
        member = _make_user('member_evid')
        tl = _make_user('tl_evid')
        cycle = EPRCycle.objects.create(
            user=member, year=2026, mid_year_completed_at=timezone.now())
        EPRStageRecord.objects.create(
            cycle=cycle, stage='mid_year', summary='Held.', recorded_by=tl)
        # A second cycle completed without evidence (pre-migration style).
        EPRCycle.objects.create(
            user=member, year=2025,
            goal_setting_completed_at=timezone.make_aware(timezone.datetime(2025, 3, 1)))

        result = epr_metrics({member.id}, 2026)
        self.assertEqual(result['stages_completed'], 1)
        self.assertEqual(result['stages_with_evidence'], 1)


class HbprPresentInEmployeeEprTests(TestCase):
    """The HBPR attends each employee's EPR; the pack lists it per employee."""

    def setUp(self):
        self.factory = APIRequestFactory()
        call_command('seed_plugin_permissions')
        for code in ('hbpr', 'albanian_tl'):
            Role.objects.get_or_create(code=code, defaults={'name': code})
        self.hbpr = _make_user('hbpr_present')
        assign_role(self.hbpr, 'hbpr')
        self.tl = _make_user('tl_present')
        assign_role(self.tl, 'albanian_tl')
        self.a = _make_user('emp_a_present')
        self.b = _make_user('emp_b_present')
        for emp in (self.a, self.b):
            emp.profile.albanian_tl = self.tl
            emp.profile.save()
        self.assignment = HbprAlbanianTlAssignment.objects.create(
            hbpr=self.hbpr, albanian_tl=self.tl, cadence='weekly',
            effective_from=date(2020, 1, 1))
        self.cycle_a = EPRCycle.objects.create(
            user=self.a, year=2026, goal_setting_completed_at=timezone.now(),
            mid_year_completed_at=timezone.now())
        EPRStageRecord.objects.create(
            cycle=self.cycle_a, stage='mid_year', summary='Private.',
            recorded_by=self.tl, hbpr_present=True)

    def _pack(self, user):
        request = self.factory.get('/x/', {'assignment': self.assignment.id, 'year': '2026'})
        force_authenticate(request, user=user)
        return HbprGovernanceEvidenceViewSet.as_view({'get': 'year_end_pack'})(request)

    def test_pack_lists_every_employee_with_hbpr_presence_and_no_summary(self):
        for viewer in (self.tl, self.hbpr):
            with self.subTest(viewer=viewer.username):
                resp = self._pack(viewer)
                self.assertEqual(resp.status_code, 200, resp.data)
                rows = {r['user_id']: r for r in resp.data['employee_epr']}
                self.assertEqual(set(rows), {self.a.id, self.b.id})
                self.assertTrue(rows[self.a.id]['mid_year']['hbpr_present'])
                self.assertIsNone(rows[self.a.id]['final_review'])
                self.assertIsNone(rows[self.b.id]['mid_year'])
                self.assertNotIn('summary', rows[self.a.id]['mid_year'])

    def test_complete_stage_stores_the_flag(self):
        cycle = EPRCycle.objects.create(
            user=self.b, year=2026, goal_setting_completed_at=timezone.now())
        EPRGoal.objects.bulk_create(
            [EPRGoal(cycle=cycle, description=f'G{i}') for i in range(5)])
        request = self.factory.post(
            f'/x/{cycle.id}/complete_stage/',
            {'stage': 'mid_year', 'summary': 'Done.', 'hbpr_present': True}, format='json')
        force_authenticate(request, user=self.tl)
        resp = EPRCycleViewSet.as_view({'post': 'complete_stage'})(request, pk=cycle.id)
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertTrue(EPRStageRecord.objects.get(cycle=cycle, stage='mid_year').hbpr_present)

    def _complete(self, cycle, stage, **extra):
        request = self.factory.post(
            f'/x/{cycle.id}/complete_stage/',
            {'stage': stage, 'summary': 'Done.', **extra}, format='json')
        force_authenticate(request, user=self.tl)
        return EPRCycleViewSet.as_view({'post': 'complete_stage'})(request, pk=cycle.id)

    def _ready_cycle(self, user, **done):
        cycle = EPRCycle.objects.create(
            user=user, year=2026, goal_setting_completed_at=timezone.now(), **done)
        EPRGoal.objects.bulk_create(
            [EPRGoal(cycle=cycle, description=f'G{i}') for i in range(5)])
        return cycle

    def test_hbpr_present_creates_the_partnership_row_once(self):
        first = self._ready_cycle(self.b)
        self.assertEqual(self._complete(first, 'mid_year', hbpr_present=True).status_code, 200)
        rows = HbprGovernanceEvidence.objects.filter(
            assignment=self.assignment, kind='epr_mid_year', reporting_year=2026)
        self.assertEqual(rows.count(), 1)
        self.assertEqual(rows.get().recorded_by, self.tl)
        # A second employee's attended review reuses the same row.
        third = _make_user('emp_c_present')
        third.profile.albanian_tl = self.tl
        third.profile.save()
        self.tl.profile._scoreable_ids = None  # per-instance scope cache
        second = self._ready_cycle(third)
        self.assertEqual(self._complete(second, 'mid_year', hbpr_present=True).status_code, 200)
        self.assertEqual(rows.count(), 1)

    def test_final_review_maps_to_the_year_end_row(self):
        cycle = self._ready_cycle(self.b, mid_year_completed_at=timezone.now())
        self.assertEqual(self._complete(cycle, 'final_review', hbpr_present=True).status_code, 200)
        self.assertTrue(HbprGovernanceEvidence.objects.filter(
            assignment=self.assignment, kind='epr_year_end', reporting_year=2026).exists())

    def test_no_row_when_hbpr_absent(self):
        cycle = self._ready_cycle(self.b)
        self._complete(cycle, 'mid_year', hbpr_present=False)
        self.assertFalse(HbprGovernanceEvidence.objects.exists())

    def test_no_row_when_the_assignment_has_ended(self):
        self.assignment.effective_to = date(2020, 6, 1)
        self.assignment.save()
        cycle = self._ready_cycle(self.b)
        self.assertEqual(self._complete(cycle, 'mid_year', hbpr_present=True).status_code, 200)
        self.assertFalse(HbprGovernanceEvidence.objects.exists())


class EprPartnershipRowAttendeesTests(HbprPresentInEmployeeEprTests):
    """One partnership row per kind and year, but it names every employee whose
    review the HBPR attended, so neither side has to open each EPR cycle."""

    def _rows(self, user):
        request = self.factory.get('/x/', {'year': '2026'})
        force_authenticate(request, user=user)
        resp = HbprGovernanceEvidenceViewSet.as_view({'get': 'list'})(request)
        self.assertEqual(resp.status_code, 200, resp.data)
        data = resp.data['results'] if isinstance(resp.data, dict) else resp.data
        return [r for r in data if r['kind'] == 'epr_mid_year']

    def test_row_lists_each_attended_employee_and_no_summary(self):
        for emp in (self.a, self.b):
            cycle = EPRCycle.objects.filter(user=emp, year=2026).first() or self._ready_cycle(emp)
            if cycle.mid_year_completed_at is None:
                self.assertEqual(self._complete(cycle, 'mid_year', hbpr_present=True).status_code, 200)
        absent = _make_user('emp_absent')
        absent.profile.albanian_tl = self.tl
        absent.profile.save()
        self.tl.profile._scoreable_ids = None  # per-instance scope cache
        self.assertEqual(self._complete(self._ready_cycle(absent), 'mid_year',
                                        hbpr_present=False).status_code, 200)
        for viewer in (self.tl, self.hbpr):
            with self.subTest(viewer=viewer.username):
                rows = self._rows(viewer)
                self.assertEqual(len(rows), 1)
                ids = {e['user_id'] for e in rows[0]['attended_employees']}
                self.assertEqual(ids, {self.a.id, self.b.id})
                self.assertNotIn('summary', str(rows[0]['attended_employees']))

    def test_pack_omits_attendance_before_replacement_assignment(self):
        from datetime import timedelta

        from core.utils.timezone_local import business_today

        self.assignment.effective_from = business_today() - timedelta(days=1)
        self.assignment.save(update_fields=['effective_from'])
        self.cycle_a.mid_year_completed_at = timezone.now() - timedelta(days=2)
        self.cycle_a.save(update_fields=['mid_year_completed_at'])

        rows = {r['user_id']: r for r in self._pack(self.hbpr).data['employee_epr']}
        self.assertIsNone(rows[self.a.id]['mid_year'])
