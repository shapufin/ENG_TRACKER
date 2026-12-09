from django.apps import AppConfig


class TlScorecardConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'plugins.tl_scorecard'
    verbose_name = 'TL Scorecard Plugin'

    def ready(self):
        from .export_kinds import register

        register()
