"""F-0-01: the Skills progression and readiness endpoints appear in the OpenAPI schema."""
from django.test import TestCase
from drf_spectacular.drainage import GENERATOR_STATS, reset_generator_stats
from drf_spectacular.generators import SchemaGenerator

SYMBOLS = ('SkillProgressionViewSet', 'SkillReadinessViewSet', 'get_categories', 'get_publisher_name')


class SkillsOpenApiSchemaTests(TestCase):
    maxDiff = None

    def test_progression_and_readiness_generate_without_schema_warnings(self):
        reset_generator_stats()
        self.addCleanup(reset_generator_stats)
        with GENERATOR_STATS.silence():
            SchemaGenerator().get_schema(request=None, public=True)
        emitted = [*GENERATOR_STATS._warn_cache, *GENERATOR_STATS._error_cache]
        offenders = [msg for msg in emitted if any(symbol in msg for symbol in SYMBOLS)]
        self.assertEqual(offenders, [])
