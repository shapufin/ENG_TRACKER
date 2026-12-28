"""Query and row budgets of the squad history, the squad states and the reminders.

Today is Tuesday 15 December 2026.
"""
from datetime import date
from unittest.mock import patch

from django.db import connection
from django.test.utils import CaptureQueriesContext

from . import notification_types, squad_cadence, viewsets_squad
from .models import HbprGovernanceEvidence, MeetingPlanSkip
from .reminders import process_cadence_reminders
from .test_squad_cadence import TODAY, _Base
from .test_squad_history import _History


class HistoryPagingTests(_History):
    def _same_day(self):
        day = date(2026, 12, 10)
        rows = [('skipped', MeetingPlanSkip.objects.create(
            leader=self.lm, meeting_type='team_meeting', slot_date=day, reason='r').pk)]
        rows += [('meeting', self._squad(day).pk) for _ in range(2)]
        rows += [('earlier', self._row(self.assignment, day).pk) for _ in range(2)]
        return sorted(rows, reverse=True)

    def test_equal_dates_page_across_the_sources_by_source_then_id(self):
        expected = self._same_day()
        pages = [self._keys(self.lm, page=page, page_size=2) for page in (1, 2, 3)]
        self.assertEqual(sum(pages, [])[:5], expected)
        self.assertEqual(self._history(self.lm, page_size=2)['count'], 9)

    def test_the_database_pages_the_keys(self):
        with CaptureQueriesContext(connection) as queries:
            self._history(self.lm, page_size=2)
        keys = [q['sql'] for q in queries if 'UNION ALL' in q['sql'] and 'COUNT(' not in q['sql']]
        self.assertEqual(len(keys), 1)
        self.assertIn('LIMIT 2', keys[0])

    def test_a_row_gone_before_it_is_loaded_is_left_out(self):
        paginate = viewsets_squad.SquadMeetingViewSet.paginate_queryset

        def then_delete(view, queryset):
            page = paginate(view, queryset)
            MeetingPlanSkip.objects.all().delete()
            return page

        with patch.object(viewsets_squad.SquadMeetingViewSet, 'paginate_queryset', then_delete):
            keys = self._keys(self.lm)
        self.assertEqual(keys, [('meeting', self.meeting.id), ('earlier', self.row.id), ('earlier', self.old_row.id)])


class _Squads(_Base):
    def _leader(self, name, **assignment):
        leader = self._user(name, 'albanian_tl')
        self._report(leader, f'{name}_report')
        self._plan(leader, effective_from=date(2026, 11, 2))
        return leader, self._assignment(leader, **{'effective_from': date(2026, 11, 2), **assignment})


class StatesBudgetTests(_Squads):
    def test_the_history_is_read_once(self):
        leader, _ = self._leader('qb_one')
        with CaptureQueriesContext(connection) as queries:
            squad_cadence.states([leader.id])
        aggregates = [q['sql'] for q in queries if 'MAX(' in q['sql'] and HbprGovernanceEvidence._meta.db_table in q['sql']]
        self.assertEqual(len(aggregates), 2)  # held and cancelled

    def test_each_assignment_takes_only_its_own_leaders_meetings(self):
        first, one = self._leader('qb_one')
        second, two = self._leader('qb_two')
        self._squad(date(2026, 12, 1), organizer=first)
        self._squad(date(2026, 11, 9), organizer=second)
        self.assertEqual(
            squad_cadence.held_by_assignment([one, two]), {one.pk: date(2026, 12, 1), two.pk: date(2026, 11, 9)})


class ReminderBudgetTests(_Squads):
    def _run(self):
        with patch.object(notification_types.HbprCadenceOverdue, 'dispatch') as dispatch, \
                CaptureQueriesContext(connection) as queries:
            told = process_cadence_reminders(today=TODAY)
        return told, len(queries), [call.args[0] for call in dispatch.call_args_list]

    def test_the_pairings_are_loaded_once_for_every_leader(self):
        self._leader('qb_one')
        self._run()  # fills the role caches
        told, one, _ = self._run()
        self.assertEqual(told, 1)
        other = self._user('qb_hbpr', 'hbpr')
        second, _ = self._leader('qb_two', hbpr=other)
        third, _ = self._leader('qb_three')
        told, three, contexts = self._run()
        self.assertEqual((told, three), (3, one))
        hbprs = {c['leader_id']: c['hbpr_id'] for c in contexts}
        self.assertEqual((hbprs[second.id], hbprs[third.id]), (other.id, self.hbpr.id))
