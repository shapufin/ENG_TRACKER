from django.apps import AppConfig


class DashboardConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.dashboard'
    verbose_name = 'Dashboard'

    def ready(self):
        """Import signals and register the print kinds when app is ready."""
        import apps.dashboard.signals  # noqa: F401

        from .export_kinds import register

        register()
