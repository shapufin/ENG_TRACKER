"""One definition per type of live meeting: complete, and no type is ever taken for another."""
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import patch

from django.test import SimpleTestCase

from plugins.tl_scorecard import meeting_live, meeting_minutes, meeting_types
from plugins.tl_scorecard.meeting_access import covers_meeting
from plugins.tl_scorecard.meeting_actions import items_for
from plugins.tl_scorecard.meeting_template import clean_sections, template_texts, texts_of
from plugins.tl_scorecard.meeting_types import MEETING_TYPES, DetailField, definition_of
from plugins.tl_scorecard.models import Meeting, MeetingTemplateText
from plugins.tl_scorecard.serializers_live import DETAIL_SERIALIZERS, LiveMeetingSerializer, StartMeetingSerializer


class MeetingTypeTests(SimpleTestCase):
    def test_every_list_of_types_is_the_same(self):
        codes = list(MEETING_TYPES)
        self.assertEqual(codes, ['one_on_one', 'team_meeting'])
        self.assertEqual([code for code, _label in MeetingTemplateText.MEETING_TYPE_CHOICES], codes)
        self.assertEqual(list(StartMeetingSerializer().fields['meeting_type'].choices), codes)
        self.assertEqual(list(DETAIL_SERIALIZERS), codes)
        for code, definition in MEETING_TYPES.items():
            self.assertEqual(set(definition.hints), set(definition.sections), code)
            self.assertIs(DETAIL_SERIALIZERS[code].Meta.model, definition.detail_model)

    def test_only_a_one_on_one_has_private_notes(self):
        self.assertEqual([code for code, row in MEETING_TYPES.items() if row.has_private_notes], ['one_on_one'])

    def test_an_unknown_type_is_an_error_and_never_another_type(self):
        meeting = Meeting(meeting_type='tl_sync', sections={}, header={})
        minutes = {'meeting_type': 'tl_sync', 'detail': {}, 'attendance': [], 'sections': [], 'action_items': []}
        for call in (
            lambda: definition_of('tl_sync'),
            lambda: template_texts('tl_sync'),
            lambda: texts_of(meeting),
            lambda: clean_sections('tl_sync', {}),
            lambda: meeting_minutes.own_audience(meeting),
            lambda: meeting_minutes.build_minutes(meeting),
            lambda: meeting_minutes.for_reader(minutes, 'employee'),
            lambda: meeting_minutes.as_text(minutes),
            lambda: items_for(meeting),
            lambda: meeting_live.guests(meeting),
            lambda: meeting_live.update(meeting, {'details': {}}),
            lambda: meeting_live.confidential_block(meeting),
            lambda: meeting_live._check_target(None, 'tl_sync', None, None),
            lambda: LiveMeetingSerializer().get_details(meeting),
            lambda: covers_meeting(SimpleNamespace(pk=1), meeting, 'hbpr'),
        ):
            with self.assertRaisesMessage(ValueError, "tl_sync"):
                call()

    def test_only_the_project_manager_is_ever_a_hand_share_reader(self):
        # Owner ruling 2026-12-27.
        for code, definition in MEETING_TYPES.items():
            self.assertEqual(definition.hand_share_roles, ('project_manager',), code)

    def test_a_new_typed_field_is_not_for_the_employee_or_the_squad_by_itself(self):
        for code, definition in MEETING_TYPES.items():
            changed = replace(definition, details=(*definition.details, DetailField('new_field', 'New field')))
            minutes = {
                'meeting_type': code, 'detail': {'new_field': 'NEW-MARK', 'unlisted': 'UNLISTED-MARK'},
                'attendance': [], 'sections': [], 'action_items': []}
            with patch.dict(meeting_types.MEETING_TYPES, {code: changed}):
                for audience in ('employee', 'squad'):
                    version = meeting_minutes.for_reader(minutes, audience)
                    self.assertNotIn('MARK', str(version) + meeting_minutes.as_text(version))
                partner = meeting_minutes.for_reader(minutes, 'partner')
                self.assertIn('NEW-MARK', meeting_minutes.as_text(partner))
                self.assertNotIn('UNLISTED-MARK', str(partner))
