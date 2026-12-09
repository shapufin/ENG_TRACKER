from django.apps import AppConfig


class ReportsConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.reports'

    def ready(self):
        import apps.reports.checks  # noqa: F401
        import apps.reports.signals  # noqa: F401

        from .export_kinds import register

        register()
