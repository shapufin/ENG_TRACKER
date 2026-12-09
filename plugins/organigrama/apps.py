from django.apps import AppConfig


class OrganigramaConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'plugins.organigrama'
    verbose_name = 'Organigrama Plugin'

    def ready(self):
        # Signals are connected by plugin.py ready() on activation, NOT here.
        # AppConfig.ready() runs on every Django startup regardless of the
        # plugin's enabled/disabled state; connecting here would re-activate
        # signals for a disabled plugin after a server restart.
        # The export kind is not a signal: the mint and fetch views refuse it
        # while the plugin is disabled.
        from .export_kinds import register

        register()
