"""A task carried into a meeting is checked there: done, still open with a reason, or dropped."""
from plugins.tl_scorecard.meeting_minutes import build_minutes, shared_view
from plugins.tl_scorecard.models import Meeting, MeetingActionItem, MeetingActionReview
from plugins.tl_scorecard.test_meeting_live import ActionItemBase


class ReviewBase(ActionItemBase):
    def setUp(self):
        super().setUp()
        self.first = self._on(7)
        self.item = MeetingActionItem.objects.get(pk=self._add(self.first).data['id'])
        self.second = self._on(14)

    def _review(self, outcome, reason='', meeting=None, user=None, **extra):
        meeting = meeting or self.second
        meeting.refresh_from_db()
        self.item.refresh_from_db()
        body = {'revision': meeting.revision, 'item_revision': self.item.revision,
                'outcome': outcome, 'reason': reason, **extra}
        return self._call(
            user or self.lm, 'patch', f'{self.LIVE}{meeting.pk}/reviews/{self.item.pk}/', body)

    def _share(self, meeting):
        meeting.refresh_from_db()
        return self._call(
            self.lm, 'post', f'{self.LIVE}{meeting.pk}/share/', {'revision': meeting.revision})

    def _status(self):
        self.item.refresh_from_db()
        return self.item.status, self.item.closed_in_id


class CarriedTaskTests(ReviewBase):
    def test_only_tasks_opened_before_are_carried(self):
        rows = list(self.second.action_reviews.values_list('item_key', 'outcome'))
        self.assertEqual(rows, [(self.item.pk, 'pending')])
        self.assertFalse(self.first.action_reviews.exists())

    def test_an_unreviewed_task_blocks_sharing(self):
        blocked = self._share(self.second)
        self.assertEqual(blocked.status_code, 400)
        self.assertIn('carried task', str(blocked.data))
        self.assertEqual(self._review('done').status_code, 200)
        self.assertEqual(self._share(self.second).status_code, 200)

    def test_still_open_and_dropped_need_a_reason(self):
        for outcome in ('still_open', 'dropped'):
            refused = self._review(outcome, '   ')
            self.assertEqual(refused.status_code, 400)
            self.assertIn('reason', refused.data)
        self.assertEqual(self._status(), ('open', None))

    def test_a_decision_can_be_changed_and_closes_or_reopens_the_task(self):
        self._review('done')
        self.assertEqual(self._status(), ('closed', self.second.pk))
        self._review('still_open', 'Waiting for the supplier')
        self.assertEqual(self._status(), ('open', None))
        answer = self._review('dropped', 'No longer needed')
        self.assertEqual(self._status(), ('closed', self.second.pk))
        [task] = answer.data['action_items']
        self.assertEqual(task['review'], {'outcome': 'dropped', 'reason': 'No longer needed'})

    def test_an_older_meeting_never_rewinds_a_later_decision(self):
        third = self._on(15)
        self._review('done', meeting=third)
        self.assertEqual(self._review('still_open', 'Not yet on that day').status_code, 200)
        self.assertEqual(self._status(), ('closed', third.pk))

    def test_the_next_meeting_shows_what_was_found_before(self):
        self._review('still_open', 'Waiting for the supplier')
        third = self._on(15)
        data = self._call(self.lm, 'get', f'{self.LIVE}{third.pk}/').data
        [task] = data['action_items']
        self.assertEqual(task['review'], {'outcome': 'pending', 'reason': ''})
        self.assertEqual(task['history'], [
            {'date': '2026-12-14', 'outcome': 'still_open', 'reason': 'Waiting for the supplier'}])

    def test_only_the_author_reviews_and_a_stale_page_saves_nothing(self):
        for user in (self.other_lm, self.employee, self.pm, self.staff):
            self.assertIn(self._review('done', user=user).status_code, (403, 404))
        self.assertEqual(self._review('done', revision=999).status_code, 409)
        self.assertEqual(self._review('done', item_revision=999).status_code, 409)
        self.assertEqual(self._review('done', meeting=self.first).status_code, 404)
        self.assertEqual(MeetingActionReview.objects.get(meeting=self.second).outcome, 'pending')


class SharedOutcomeTests(ReviewBase):
    def _copy(self, outcome, reason):
        self._review(outcome, reason)
        meeting = Meeting.objects.get(pk=self.second.pk)
        meeting.published_minutes = build_minutes(meeting)
        return meeting

    def test_the_reason_reaches_only_a_reader_who_asks_for_it(self):
        meeting = self._copy('still_open', 'CANARY-REASON')
        for audience in ('employee', 'squad', 'partner', 'tasks', 'members'):
            self.assertNotIn('CANARY-REASON', str(shared_view(meeting, audience)), audience)
        [task] = shared_view(meeting, 'partner', reasons=True)['action_items']
        self.assertEqual((task['status'], task['reason']), ('Open', 'CANARY-REASON'))

    def test_a_dropped_task_is_never_done_and_leaves_the_employee_copy(self):
        meeting = self._copy('dropped', 'No longer needed')
        [task] = shared_view(meeting, 'partner')['action_items']
        self.assertEqual(task['status'], 'Dropped')
        self.assertEqual(shared_view(meeting, 'tasks')['action_items'], [])
