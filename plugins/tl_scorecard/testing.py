"""Shared test helpers for the tl_scorecard plugin (imported only by tests)."""
from django.apps import apps
from django.contrib.auth.models import User

from apps.users.models.core import UserProfile

from .squad_sync import add_missing_squad_plans


def make_user(username, **kwargs):
    """A user with a profile, as every scorecard fixture needs."""
    user = User.objects.create_user(username=username, password='testpass123', **kwargs)
    UserProfile.objects.get_or_create(user=user)
    return user


def squad_plans() -> None:
    """The squad plans of the cadences typed on the test assignments, as migration 0026 makes them."""
    add_missing_squad_plans(apps)


def report_payload(user, **params):
    """The data the PDF renderer receives for `tl_scorecard.report`, validated as the export kind does."""
    from .export_kinds import _ReportParams, _report_payload, _validate

    return _report_payload(user, _validate(_ReportParams, params))


def payload_text(payload):
    """Every string in a report payload as one text, for content assertions."""
    import json

    return json.dumps(payload, default=str, ensure_ascii=False)
