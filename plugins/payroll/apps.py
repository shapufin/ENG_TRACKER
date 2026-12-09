from django.apps import AppConfig


class PayrollConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'plugins.payroll'
    verbose_name = 'Payroll Plugin'

    def ready(self):
        from .export_kinds import register

        register()
