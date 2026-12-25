"""The wording of the meeting templates: read and publish, for admins (owner ruling Q3, 2026-12-24).

``IsAdminUser`` and not the plugin action ``configure``: that one is open to every signed-in user.
"""
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status, viewsets
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from core.mixins.permissions import PluginEnabledMixin

from .meeting_template import clean_texts, newest, publish, template_texts, texts_in_use
from .meeting_types import MEETING_TYPES
from .models import MeetingTemplateText
from .names import display_name
from .serializers_live import KnownFieldsSerializer


class TemplateTextsSerializer(serializers.Serializer):
    sections = serializers.JSONField()
    guide = serializers.JSONField(allow_null=True)


class MeetingTemplateSerializer(serializers.Serializer):
    meeting_type = serializers.CharField()
    version = serializers.IntegerField(help_text='0 = the original wording.')
    published_at = serializers.DateTimeField(allow_null=True)
    published_by = serializers.CharField(allow_null=True)
    texts = TemplateTextsSerializer()
    original = TemplateTextsSerializer()


class PublishTemplateSerializer(KnownFieldsSerializer, TemplateTextsSerializer):
    meeting_type = serializers.ChoiceField(choices=MeetingTemplateText.MEETING_TYPE_CHOICES)
    version = serializers.IntegerField(min_value=0, help_text='The version these words were edited from.')


class StaleTemplateSerializer(serializers.Serializer):
    detail = serializers.CharField()
    current = MeetingTemplateSerializer()


def _body(meeting_type, row) -> dict:
    author = row and row.published_by
    return {
        'meeting_type': meeting_type,
        'version': row.version if row else 0,
        'published_at': row and row.published_at,
        'published_by': display_name(author),
        'texts': texts_in_use(meeting_type, row),
        'original': template_texts(meeting_type),
    }


class MeetingTemplateViewSet(PluginEnabledMixin, viewsets.ViewSet):
    """No edit and no delete: a meeting keeps the wording it was started with."""
    plugin_name = 'tl_scorecard'
    permission_classes = [IsAdminUser]
    pagination_class = None

    @extend_schema(responses=MeetingTemplateSerializer(many=True))
    def list(self, request):
        return Response([_body(meeting_type, newest(meeting_type)) for meeting_type in MEETING_TYPES])

    @extend_schema(
        request=PublishTemplateSerializer,
        responses={201: MeetingTemplateSerializer, 409: StaleTemplateSerializer})
    def create(self, request):
        serializer = PublishTemplateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        meeting_type = data['meeting_type']
        texts = clean_texts(meeting_type, data['sections'], data['guide'])
        row = publish(meeting_type, data['version'], texts, request.user)
        if row is None:
            return Response({
                'detail': 'Somebody else published new wording meanwhile. Nothing was published.',
                'current': _body(meeting_type, newest(meeting_type)),
            }, status=status.HTTP_409_CONFLICT)
        return Response(_body(meeting_type, row), status=status.HTTP_201_CREATED)
