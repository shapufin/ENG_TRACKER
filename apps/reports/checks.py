from django.conf import settings
from django.core.checks import Error, Tags, register


@register(Tags.compatibility)
def check_export_render_concurrency(app_configs, **kwargs):
    if not 1 <= settings.EXPORT_RENDER_CONCURRENCY <= 4:
        return [Error('EXPORT_RENDER_CONCURRENCY must be between 1 and 4.', id='reports.E001')]
    return []
