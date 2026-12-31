"""Wording of the meeting templates, edited by admins (LM meetings refactor, step 4.14)."""
import io
import tempfile
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

from django.core.management import call_command
from django.db.models import ProtectedError

from apps.permissions.services.role_service import assign_role
from plugins.tl_scorecard.meeting_template import publish, template_texts
from plugins.tl_scorecard.models import Meeting, MeetingTemplateText
from plugins.tl_scorecard.plugin import TlScorecardPlugin
from plugins.tl_scorecard.test_meeting_live import LiveBase
from plugins.tl_scorecard.test_meeting_visibility import API, User

TEMPLATES = f'{API}meeting-templates/'


class MeetingTemplateTextTests(LiveBase):
    def _texts(self, meeting_type='one_on_one', heading='New heading'):
        texts = deepcopy(template_texts(meeting_type))
        texts['sections'][0].update(heading=heading, hint='New hint')
        if texts['guide']:
            texts['guide']['core'] = ['New question?']
        return texts

    def _publish(self, texts=None, version=0, meeting_type='one_on_one', user=None):
        return self._call(user or self.staff, 'post', TEMPLATES, {
            'meeting_type': meeting_type, 'version': version, **(texts or self._texts(meeting_type))})

    def _headings(self, page):
        return [section['heading'] for section in page['template']['sections']]

    def test_the_built_in_wording_until_somebody_publishes(self):
        rows = self._call(self.staff, 'get', TEMPLATES).data
        self.assertEqual([row['meeting_type'] for row in rows], ['one_on_one', 'team_meeting'])
        for row in rows:
            original = template_texts(row['meeting_type'])
            self.assertEqual((row['version'], row['published_at'], row['published_by']), (0, None, None))
            self.assertEqual((row['texts'], row['original']), (original, original))

    def test_only_an_admin_reads_or_publishes(self):
        hr = self._user('mv_hr', 'hr')
        for user in (self.lm, hr, self.hbpr, self.pm, self.manager, self.employee):
            self.assertEqual(self._call(user, 'get', TEMPLATES).status_code, 403, user)
            self.assertEqual(self._publish(user=user).status_code, 403, user)
        self.assertFalse(MeetingTemplateText.objects.exists())

    def test_a_row_is_only_ever_added(self):
        first = self._publish()
        self.assertEqual((first.status_code, first.data['version']), (201, 1))
        self.assertEqual(first.data['texts'], self._texts())
        self.assertEqual(first.data['published_by'], 'mv_staff')
        self.assertEqual(self._publish(template_texts('one_on_one'), version=1).data['version'], 2)
        self.assertEqual(MeetingTemplateText.objects.count(), 2)
        for method in ('put', 'patch', 'delete'):
            self.assertIn(self._call(self.staff, method, TEMPLATES, {}).status_code, (404, 405))
            self.assertIn(self._call(self.staff, method, f'{TEMPLATES}1/', {}).status_code, (404, 405))
        # The other type keeps its own wording and numbers.
        self.assertEqual(self._call(self.staff, 'get', TEMPLATES).data[1]['version'], 0)

    def test_somebody_else_published_meanwhile(self):
        self._publish(self._texts(heading='Theirs'))
        stale = self._publish(self._texts(heading='Mine'))
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.data['current']['texts']['sections'][0]['heading'], 'Theirs')
        # Both looked at the same moment: the database refuses the second one.
        with patch('plugins.tl_scorecard.meeting_template.newest', side_effect=[None, MeetingTemplateText.objects.get()]):
            self.assertEqual(self._publish(self._texts(heading='Mine')).status_code, 409)
        self.assertEqual(MeetingTemplateText.objects.count(), 1)

    def test_what_may_be_written(self):
        def changed(change, meeting_type='one_on_one'):
            texts = self._texts(meeting_type)
            change(texts)
            return texts

        section = lambda **fields: lambda texts: texts['sections'][0].update(fields)  # noqa: E731
        guide = lambda **groups: lambda texts: texts['guide'].update(groups)  # noqa: E731
        for texts in (
            changed(section(heading='')), changed(section(heading='  \n ')), changed(section(heading='x' * 81)),
            changed(section(hint='x' * 201)), changed(section(key='private')), changed(section(key='priorities')),
            changed(section(extra='x')), changed(lambda t: t['sections'].pop()),
            changed(lambda t: t['sections'].append(t['sections'][0])), changed(section(heading='bad\x00text')),
            changed(guide(core=['x'] * 9)), changed(guide(core=['x' * 301])), changed(guide(core='x')),
            changed(guide(other=['x'])), changed(lambda t: t['guide'].pop('odd')), changed(lambda t: t.update(guide=None)),
            changed(lambda t: t.update(extra='x')),
        ):
            with self.subTest(texts=texts):
                self.assertEqual(self._publish(texts).status_code, 400)
        squad = {**self._texts('team_meeting'), 'guide': {'core': [], 'odd': [], 'even': []}}
        self.assertEqual(self._publish(squad, meeting_type='team_meeting').status_code, 400)
        self.assertEqual(self._publish(meeting_type='tl_sync', texts=self._texts()).status_code, 400)
        self.assertFalse(MeetingTemplateText.objects.exists())

    def test_the_order_is_fixed_and_texts_are_tidied(self):
        texts = self._texts(heading='  Two\n lines ')
        texts['sections'].reverse()
        texts['guide'].update(core=['  One?  ', ' '], odd=[])
        saved = self._publish(texts).data['texts']
        self.assertEqual([row['key'] for row in saved['sections']], ['workload', 'blockers', 'growth'])
        self.assertEqual(saved['sections'][0]['heading'], 'Two lines')
        self.assertEqual((saved['guide']['core'], saved['guide']['odd']), (['One?'], []))

    def test_the_limits_allow_the_built_in_wording(self):
        for number, meeting_type in enumerate(('one_on_one', 'team_meeting')):
            restored = self._publish(template_texts(meeting_type), meeting_type=meeting_type)
            self.assertEqual(restored.status_code, 201, restored.data)
            self.assertEqual(restored.data['texts'], template_texts(meeting_type), number)

    def test_a_started_and_a_shared_meeting_keep_their_wording(self):
        built_in = template_texts('one_on_one')['sections'][0]['heading']
        before = self._start().data
        url = f"{self.LIVE}{before['id']}/"
        self._call(self.lm, 'patch', url, {'revision': 0, 'sections': {'workload': ['Too many calls']}})
        self._call(self.lm, 'post', f'{url}share/', {'revision': 1})
        summary = Meeting.objects.get(pk=before['id']).shared_summary
        self._publish(self._texts(heading='Second wording'))

        page = self._call(self.lm, 'get', url).data
        self.assertEqual(self._headings(page)[0], built_in)
        self.assertFalse(page['edited_since_share'])
        self._call(self.lm, 'post', f'{url}share/', {'revision': 1})  # shared again: still its own words
        self.assertEqual(Meeting.objects.get(pk=before['id']).shared_summary, summary)
        self.assertIn(built_in, summary)

        after = self._start(
            meeting_type='one_on_one', counterparty=self.employee.id, started_at='2026-12-10T09:00:00Z').data
        self.assertEqual(after['template'], self._texts(heading='Second wording'))
        self._publish(self._texts(heading='Third wording'), version=1)
        url = f"{self.LIVE}{after['id']}/"
        self.assertEqual(self._headings(self._call(self.lm, 'get', url).data)[0], 'Second wording')
        self._call(self.lm, 'patch', url, {'revision': 0, 'sections': {'workload': ['Fine']}})
        self._call(self.lm, 'post', f'{url}share/', {'revision': 1})
        meeting = Meeting.objects.get(pk=after['id'])
        self.assertIn('Second wording\n- Fine', meeting.shared_summary)
        for helper in ('New hint', 'New question?'):
            self.assertNotIn(helper, str(meeting.published_minutes) + meeting.partner_summary)

    def _without_growth(self):
        """A wording published before the section "growth" existed."""
        texts = self._texts()
        texts['sections'] = [section for section in texts['sections'] if section['key'] != 'growth']
        return MeetingTemplateText.objects.create(
            meeting_type='one_on_one', version=1, texts=texts, published_by=self.staff)

    def _share(self, url, revision):
        return self._call(self.lm, 'post', f'{url}share/', {'revision': revision})

    def test_a_wording_older_than_a_section_uses_the_original_words_for_it(self):
        stored = deepcopy(self._without_growth().texts)
        started = self._start()
        self.assertEqual(started.status_code, 201, started.data)
        self.assertEqual(
            self._headings(started.data), ['New heading', 'Blockers, Friction & Support', 'Two-Way Feedback & Growth'])
        url = f"{self.LIVE}{started.data['id']}/"
        self._call(self.lm, 'patch', url, {'revision': 0, 'sections': {'growth': ['Course'], 'workload': ['Fine']}})
        shared = self._share(url, 1)
        self.assertEqual((shared.status_code, shared.data['edited_since_share']), (200, False))
        self.assertEqual(self._call(self.lm, 'get', url).status_code, 200)
        summary = Meeting.objects.get().shared_summary
        self.assertIn('New heading\n- Fine', summary)
        self.assertIn('Two-Way Feedback & Growth\n- Course', summary)
        self.assertEqual(MeetingTemplateText.objects.get().texts, stored)

    def test_a_meeting_older_than_a_section_keeps_the_sections_it_started_with(self):
        for wording in (None, self._without_growth()):
            with self.subTest(wording=wording):
                Meeting.objects.all().delete()
                url = f"{self.LIVE}{self._start().data['id']}/"
                Meeting.objects.update(sections={'workload': ['Fine'], 'blockers': []}, template_text=wording)
                self.assertEqual(len(self._headings(self._call(self.lm, 'get', url).data)), 2)
                shared = self._share(url, 0)
                self.assertEqual((shared.status_code, shared.data['edited_since_share']), (200, False))
                self.assertEqual(self._call(self.lm, 'get', url).status_code, 200)
                keys = [section['key'] for section in Meeting.objects.get().published_minutes['sections']]
                self.assertEqual(keys, ['workload', 'blockers'])

    def test_an_admin_can_publish_over_a_wording_older_than_a_section(self):
        self._without_growth()
        texts = self._call(self.staff, 'get', TEMPLATES).data[0]['texts']
        self.assertEqual([section['key'] for section in texts['sections']], ['workload', 'blockers', 'growth'])
        self.assertEqual(texts['sections'][0]['heading'], 'New heading')
        self.assertEqual(self._publish(texts, version=1).status_code, 201)

    def test_a_squad_meeting_uses_the_wording_of_its_own_type(self):
        self._publish()
        built_in = template_texts('team_meeting')
        # A new squad meeting has no rotating topic (owner ruling 2026-12-31).
        built_in['sections'] = [row for row in built_in['sections'] if not row['key'].startswith('topic_')]
        self.assertEqual(self._start_squad().data['template'], built_in)
        self._publish(meeting_type='team_meeting')
        started = self._start_squad(started_at='2026-12-10T09:00:00Z').data
        self.assertEqual(self._headings(started)[0], 'New heading')

    def test_who_wrote_it_may_leave_and_used_wording_stays(self):
        admin = User.objects.create_user(username='mv_admin', password='pw', is_staff=True)
        self._publish(user=admin)
        self._start()
        admin.delete()
        row = MeetingTemplateText.objects.get()
        self.assertIsNone(row.published_by)
        self.assertIsNone(self._call(self.staff, 'get', TEMPLATES).data[0]['published_by'])
        with self.assertRaises(ProtectedError):
            row.delete()

    def test_a_dump_and_load_brings_it_back(self):
        publish('one_on_one', 0, self._texts(), self.staff)
        self._start()
        rows = lambda: list(MeetingTemplateText.objects.values('id', 'version', 'texts', 'published_by'))  # noqa: E731
        before = rows(), list(Meeting.objects.values('id', 'template_text'))
        dump = io.StringIO()
        call_command('dumpdata', 'tl_scorecard', stdout=dump)
        Meeting._base_manager.all().delete()
        MeetingTemplateText.objects.all().delete()
        with tempfile.TemporaryDirectory() as folder:
            fixture = Path(folder) / 'texts.json'
            fixture.write_text(dump.getvalue(), encoding='utf-8')
            call_command('loaddata', str(fixture), verbosity=0)
        self.assertEqual(
            (rows(), list(Meeting.objects.values('id', 'template_text'))), before)

    def test_an_admin_who_is_also_hr_is_an_admin(self):
        assign_role(self.staff, 'hr')
        self.assertEqual(self._call(self.staff, 'get', TEMPLATES).status_code, 200)

    def test_the_admin_menu_shows_the_page(self):
        # `PluginSlot` in the admin sidebar leaves out every item that names a section.
        slots = TlScorecardPlugin().get_frontend_metadata()['injection_slots']
        item = next(slot for slot in slots if slot['component'] == 'MeetingTemplatesSidebarItem')
        self.assertEqual(item, {'slot': 'admin-sidebar-nav-system', 'component': 'MeetingTemplatesSidebarItem'})
