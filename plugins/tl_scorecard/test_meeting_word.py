"""The Word download of the minutes (owner ruling 2026-12-27): the layout of the owner's two
templates, the readers of the PDF, and private notes only for their author."""
from io import BytesIO
from xml.etree import ElementTree
from zipfile import ZipFile

from django.test import SimpleTestCase

from apps.plugins.models import Plugin
from apps.reports.models import AuditLog
from django.utils import timezone
from plugins.tl_scorecard import meeting_docx
from plugins.tl_scorecard.meeting_minutes import build_minutes
from plugins.tl_scorecard.models import Meeting, MeetingConfidential, TeamMeetingDetail
from plugins.tl_scorecard.test_meeting_minutes_doors import MinutesDoorsBase
from plugins.tl_scorecard.test_meeting_visibility import API, User

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
PARTS = {
    '[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml',
    'word/fontTable.xml',
}


def read(content):
    """``(paragraphs outside tables, tables as rows of cell texts, all text)``; every part must parse."""
    with ZipFile(BytesIO(content)) as archive:
        assert set(archive.namelist()) == PARTS, archive.namelist()
        roots = {name: ElementTree.fromstring(archive.read(name)) for name in archive.namelist()}
    body = roots['word/document.xml'].find(f'{W}body')

    def text(element):
        return '\n'.join(
            ''.join(t.text or '' for t in p.iter(f'{W}t')) for p in element.iter(f'{W}p'))

    paragraphs = [text(p) for p in body.findall(f'{W}p')]
    tables = [[[text(c) for c in row.findall(f'{W}tc')] for row in table.findall(f'{W}tr')]
              for table in body.findall(f'{W}tbl')]
    return paragraphs, tables, text(body)


class WordBase(MinutesDoorsBase):
    def _url(self, meeting):
        return f'{API}meeting-word/{meeting.pk}/'

    def _word(self, user, meeting, **params):
        api = self._api_of(user)
        return api.get(self._url(meeting), params)

    def _api_of(self, user):
        from rest_framework.test import APIClient

        api = APIClient()
        if user:
            api.force_authenticate(user)
        return api

    def _document(self, user, meeting, **params):
        response = self._word(user, meeting, **params)
        self.assertEqual(response.status_code, 200, getattr(response, 'data', None))
        return read(response.content)


class LayoutTests(WordBase):
    def test_a_one_on_one_has_the_tables_of_the_template(self):
        meeting = self._held()
        response = self._word(self.lm, meeting)
        self.assertEqual(response['Content-Type'], DOCX)
        self.assertEqual(response['Cache-Control'], 'no-store')
        self.assertEqual(
            response['Content-Disposition'], 'attachment; filename="meeting-minutes-2026-12-08.docx"')
        paragraphs, tables, text = read(response.content)
        headings = [
            '1-on-1 (15 min)', 'Block 1: MoM & Meeting Summary', 'Table 1 — Quick Pulse (1 min)',
            'Table 2 — Discussion Points (capture 1–2 concise bullets live, no MoM rewrite needed)',
            'Table 3 — Action Points & Follow-up (3 min)']
        self.assertEqual([p for p in paragraphs if p in headings], headings)
        pulse, topics, actions = tables
        self.assertEqual([row[0] for row in pulse], [
            'Field', 'Employee / Client / Manager', 'Date & Month', 'Allocation & Pulse (1–5)',
            'Standby & Overtime this month'])
        self.assertEqual(pulse[1][1], 'mv_employee | — | —')
        self.assertEqual(pulse[2][1], '08.12.2026')
        self.assertEqual(pulse[3][1], 'Workload: 5/5 (5 = too much)')
        self.assertEqual(topics[0], ['Topic (per Governance)', 'Short Notes & Decisions'])
        self.assertEqual(
            [row[0].split('\n')[0] for row in topics[1:]], [
                '1. Workload, Standby & EPR Evidence (4 min)', '2. Blockers, Friction & Support (4 min)',
                '3. Two-Way Feedback & Growth (4 min)'])
        self.assertEqual([row[1] for row in topics[1:]], ['• Too many calls', '', ''])
        self.assertEqual(
            actions[0], ['Action Item (include open follow-ups from last month)', 'Owner', 'Due Date', 'Status'])
        self.assertEqual(actions[1], ['Order laptop', 'mv_lm', '20.12.2026', 'Open'])
        for absent in ('SECRET-MARK', 'Block 2', 'Private', 'PM / HR', 'PM/HR', 'calls this', 'Quick Question', 'idle'):
            self.assertNotIn(absent.lower(), text.lower().replace('too many calls', ''))

    def test_a_squad_meeting_has_the_tables_of_the_template(self):
        meeting = self._held('team_meeting')
        paragraphs, tables, text = self._document(self.lm, meeting)
        headings = [
            'Team Meeting (30 min)', '1. Meeting Details',
            '2. Operational Agenda (30 min — No individual "what I did yesterday" round-robins)',
            '3. Action Points & Follow-up (5 min)']
        self.assertEqual([p for p in paragraphs if p in headings], headings)
        self.assertNotIn('Next squad meeting:', text)  # nothing was planned
        details, agenda, actions = tables
        self.assertEqual([row[0] for row in details], [
            'Field', 'Date & Frequency', 'Attendees / Absences', '24-Hour Action Points Deadline'])
        self.assertIn('mv_hbpr (HBPR)', details[2][1])
        self.assertIn(' | Absent: mv_employee – Shift or standby', details[2][1])
        self.assertEqual(agenda[0], ['Block & Time', 'Focus (Key Question)', 'Summary & Decisions'])
        self.assertEqual([row[0] for row in agenda[1:]], [
            '1. Priorities & Allocations (5 min)', '2. Standby, Blockers & Backup (10 min)'])
        self.assertNotIn('rotating', text.lower())
        self.assertIn('Company/PM updates', agenda[1][1])
        self.assertEqual(agenda[1][2], '• Migration')
        self.assertEqual(actions[0], [
            'Action Item (include open items from last meeting)', 'Owner', 'Due Date', 'Status',
            'Escalate to PM/HR?'])
        # The squad never learns what is escalated, so the cell stays empty.
        self.assertEqual(actions[1], ['Order laptop', 'mv_lm', '20.12.2026', 'Open', ''])
        for absent in ('PMNOTE-MARK', 'send to Team'):
            self.assertNotIn(absent, text)

    def test_a_squad_meeting_prints_the_topic_the_pulse_and_the_plan(self):
        meeting = self._held('team_meeting', release=False)
        TeamMeetingDetail.objects.filter(meeting=meeting).update(
            topic_title='Ana: Restore drill', team_pulse=4, next_presenter='Guest', next_topic='Backups')
        Meeting.objects.filter(pk=meeting.pk).update(published_minutes=build_minutes(Meeting.objects.get(pk=meeting.pk)))
        content = self._word(self.employee, meeting).content
        paragraphs, tables, _ = read(content)
        with ZipFile(BytesIO(content)) as archive:
            document = ElementTree.fromstring(archive.read('word/document.xml'))
        self.assertIn('Next squad meeting: ', [
            ''.join(t.text or '' for t in run.iter(f'{W}t')) for run in document.iter(f'{W}r')
            if run.find(f'{W}rPr/{W}b') is not None])
        details = {row[0]: row[1] for row in tables[0]}
        self.assertEqual((details['Topic'], details['Team pulse']), ('Ana: Restore drill', '4/5'))
        self.assertIn('Next squad meeting: Guest – Backups', paragraphs)

    def test_a_meeting_with_an_old_topic_text_still_prints_it(self):
        meeting = self._on(8, 'team_meeting')
        Meeting.objects.filter(pk=meeting.pk).update(
            sections={'priorities': [], 'standby': [], 'topic_knowledge': ['Old text'], 'topic_improvement': []})
        TeamMeetingDetail.objects.filter(meeting=meeting).update(topic_type='knowledge')
        meeting = Meeting.objects.get(pk=meeting.pk)
        Meeting.objects.filter(pk=meeting.pk).update(
            published_minutes=build_minutes(meeting), shared_at=timezone.now())
        _, tables, text = self._document(self.lm, meeting)
        self.assertEqual(tables[1][3][0].split('\n')[0], '3. Rotating Topic (10 min)')
        self.assertIn('Old text', text)

    def test_the_labels_the_template_prints_bold_are_bold(self):
        content = self._word(self.employee, self._held('team_meeting')).content
        with ZipFile(BytesIO(content)) as archive:
            document = ElementTree.fromstring(archive.read('word/document.xml'))
        bold = [''.join(t.text or '' for t in run.iter(f'{W}t')) for run in document.iter(f'{W}r')
                if run.find(f'{W}rPr/{W}b') is not None]
        for label in ('Date & Frequency', 'Attendees / Absences', '24-Hour Action Points Deadline'):
            self.assertIn(label, bold)

    def test_a_person_with_attendance_not_recorded_is_not_listed_as_present(self):
        details = self._document(self.employee, self._held('team_meeting'))[1][0]
        present, rest = details[2][1].split(' | ', 1)
        self.assertNotIn('mv_hbpr', present)
        self.assertIn('Not recorded: mv_hbpr (HBPR)', rest)

    def test_the_project_manager_reads_the_partner_version(self):
        for kind in ('one_on_one', 'team_meeting'):
            meeting = self._held(kind)
            if kind == 'one_on_one':
                self.assertEqual(self._word(self.pm, meeting).status_code, 403)
                self._share_with(meeting, 'project_manager')
            _, tables, text = self._document(self.pm, meeting)
            if kind == 'one_on_one':
                self.assertIn('Allocation: IDLE risk', tables[0][3][1])
                self.assertNotIn('SECRET-MARK', text)
            else:
                self.assertEqual(tables[2][1][4], 'Yes')

    def test_published_wording_and_escaping_and_long_text(self):
        meeting = self._on(9)
        url = f'{self.LIVE}{meeting.pk}/'
        nasty = 'a <b> & "c" ]]> ' + 'x' * 470
        self.assertEqual(self._patch({'revision': 0, 'sections': {'growth': [nasty, 'two']}}, url=url).status_code, 200)
        self._call(self.lm, 'post', f'{url}share/', {'revision': 1, 'expected_reader_id': self.pm.pk})
        meeting.refresh_from_db()
        minutes = meeting.published_minutes
        minutes['sections'][2]['bullets'].append('bell\x07 end￿')
        Meeting.objects.filter(pk=meeting.pk).update(published_minutes=minutes)
        _, tables, _ = self._document(self.lm, meeting)
        self.assertEqual(tables[1][3][1], f'• {nasty}\n• two\n• bell end')
        # PostgreSQL cannot store a NUL in JSON, so it is checked on the writer itself.
        self.assertIn('>null end<', meeting_docx._run('null\x00 end'))

    def test_wording_is_the_one_the_meeting_started_with(self):
        from plugins.tl_scorecard.meeting_template import publish, template_texts

        texts = template_texts('team_meeting')
        texts['sections'][0].update(heading='Our priorities', hint='What matters? (7 min)')
        publish('team_meeting', 0, texts, self.staff)
        _, tables, _ = self._document(self.lm, self._held('team_meeting'))
        self.assertEqual(tables[1][1][:2], ['1. Our priorities (7 min)', 'What matters?'])


class ReaderTests(WordBase):
    def test_the_same_people_as_the_pdf(self):
        root = User.objects.create_superuser(username='mv_root', password='pw')
        for kind in ('one_on_one', 'team_meeting'):
            meeting = self._held(kind)
            for user in (self.lm, self.employee, self.pm, self.hbpr, self.manager, self.other_lm, self.staff, root):
                # The share of a squad meeting reaches its Project Manager; a 1-on-1 waits for one by hand.
                readers = (self.lm, self.employee, *((self.pm,) if kind == 'team_meeting' else ()))
                expected = 200 if user in readers else 403
                self.assertEqual(self._word(user, meeting).status_code, expected, (kind, user.username))
                self.assertEqual(self._pdf(user, meeting)[0], expected, (kind, user.username))
            self.assertEqual(self._word(None, meeting).status_code, 401)

    def test_nothing_before_the_share_or_for_no_meeting(self):
        meeting = self._on(8)
        for user in (self.lm, self.employee):
            self.assertEqual(self._word(user, meeting).status_code, 403)
        self.assertEqual(self._api_of(self.lm).get(f'{API}meeting-word/999999/').status_code, 403)

    def test_a_disabled_plugin_refuses(self):
        meeting = self._held()
        Plugin.objects.update_or_create(name='tl_scorecard', defaults={'is_enabled': False})
        self.assertIn(self._word(self.lm, meeting).status_code, (403, 404))


class FrequencyTests(WordBase):
    def _when(self, meeting):
        return self._document(self.employee, meeting)[1][0][1][1]

    def test_frequency_frozen_until_reshare(self):
        meeting = self._held('team_meeting', release=False)  # still before its deadline
        url = f'{self.LIVE}{meeting.pk}/'
        self.assertEqual(self._patch({'revision': 1, 'frequency': 'weekly'}, url=url).status_code, 200)
        self.assertEqual(self._call(self.lm, 'post', f'{url}share/', {'revision': 2, 'expected_reader_id': self.pm.pk}).status_code, 200)
        self.assertEqual(self._when(meeting), '08.12.2026 | Weekly')

        changed = self._patch({'revision': 2, 'frequency': 'monthly'}, url=url)
        self.assertTrue(changed.data['edited_since_share'])
        self.assertEqual(self._when(meeting), '08.12.2026 | Weekly')

        self._call(self.lm, 'post', f'{url}share/', {'revision': 3, 'expected_reader_id': self.pm.pk})
        self.assertEqual(self._when(meeting), '08.12.2026 | Monthly')
        self.assertFalse(self._call(self.lm, 'get', url).data['edited_since_share'])

    def test_a_copy_shared_without_a_frequency_says_so(self):
        meeting = self._held('team_meeting')
        meeting.refresh_from_db()
        meeting.published_minutes.pop('frequency', None)
        Meeting.objects.filter(pk=meeting.pk).update(published_minutes=meeting.published_minutes, frequency='weekly')
        self.assertEqual(self._when(meeting), '08.12.2026 | Not recorded')
        self.assertFalse(self._call(self.lm, 'get', f'{self.LIVE}{meeting.pk}/').data['edited_since_share'])


class PrivateNotesTests(WordBase):
    def test_only_the_author_who_asks_gets_block_2(self):
        meeting = self._held()
        MeetingConfidential.objects.filter(meeting=meeting).update(
            attrition_risk='high', key_signals='SECRET-MARK <&>', escalation_needed=True,
            escalation_topic='Pay', escalation_date='2026-12-22')
        response = self._word(self.lm, meeting, private=1)
        self.assertEqual(
            response['Content-Disposition'], 'attachment; filename="meeting-minutes-2026-12-08-PRIVATE.docx"')
        paragraphs, _, _ = read(response.content)
        self.assertEqual(paragraphs[-4:], [
            'Block 2: LM Private Notes (Confidential — DO NOT include in standard MoM)',
            '• Retention / Attrition Risk: High', '• Key Signals / Drivers (if any): SECRET-MARK <&>',
            '• Separate confidential escalation to PM/HBPR needed? Yes – Pay, 22.12.2026'])
        self.assertNotIn('SECRET-MARK', self._document(self.lm, meeting)[2])

    def test_anybody_else_who_asks_gets_a_plain_refusal(self):
        meeting = self._held()
        self._share_with(meeting, 'project_manager')
        plain = self._word(self.other_lm, meeting).data
        for user in (self.employee, self.pm, self.staff, self.hbpr, self.other_lm,
                     User.objects.create_superuser(username='mv_root', password='pw')):
            response = self._word(user, meeting, private=1)
            self.assertEqual((response.status_code, response.data), (403, plain), user.username)

    def test_an_author_without_notes_and_a_squad_meeting(self):
        meeting = self._on(9)
        url = f'{self.LIVE}{meeting.pk}/'
        self.assertEqual(self._patch({'revision': 0, 'sections': {'growth': ['x']}}, url=url).status_code, 200)
        self.assertEqual(self._call(self.lm, 'post', f'{url}share/', {'revision': 1, 'expected_reader_id': self.pm.pk}).status_code, 200)
        paragraphs = self._document(self.lm, meeting, private=1)[0]
        self.assertEqual(paragraphs[-3], '• Retention / Attrition Risk: —')
        squad = self._held('team_meeting')
        response = self._word(self.lm, squad, private=1)
        self.assertNotIn('PRIVATE', response['Content-Disposition'])
        self.assertNotIn('Block 2', read(response.content)[2])

    def test_the_audit_row_is_the_same_with_and_without(self):
        meeting = self._held()
        rows = []
        for params in ({}, {'private': 1}):
            AuditLog.objects.all().delete()
            self._word(self.lm, meeting, **params)
            row = AuditLog.objects.get()
            rows.append((row.action, row.model_name, row.object_id, row.object_repr,
                         row.old_values, row.new_values, row.extra_data))
        self.assertEqual(rows[0], rows[1])
        self.assertEqual(rows[0][:3], ('export_docx_downloaded', 'export_render', str(meeting.pk)))
        self.assertNotIn('SECRET', str(rows))


class TemplateStyleTests(SimpleTestCase):
    """The look of the owner's two files: font, heading colours and thin horizontal rules."""

    def test_the_styles_and_tables_follow_the_templates(self):
        one_on_one, squad = meeting_docx._styles('one_on_one'), meeting_docx._styles('team_meeting')
        for styles in (one_on_one, squad):
            self.assertIn('w:ascii="Inter"', styles)
            self.assertIn('<w:color w:val="334155"/>', styles)
        self.assertIn('1e3a8a', one_on_one)  # only the 1-on-1 has blue block headings
        self.assertNotIn('1e3a8a', squad)
        table = meeting_docx._table((5000, 5000), ['Field', 'Value'], [['a', 'b']])
        self.assertIn('w:color="cbd5e1"', table)
        self.assertIn('<w:left w:val="nil"/>', table)
        self.assertNotIn('<w:shd', table)
