"""Signed capabilities for one server-side print data request."""

import logging
import uuid
import zlib
from datetime import timedelta

from django.conf import settings
from django.core import signing
from django.db import DatabaseError, transaction
from django.utils import timezone

from apps.reports.export_registry import get_export_kind
from apps.reports.models import ExportRenderTicket
from core.maintenance.state import is_maintenance_active
from core.utils.protected_download import new_nonce

TOKEN_SALT = 'core.export-render'
logger = logging.getLogger(__name__)


class ExportTokenError(Exception):
    """The export capability is malformed, expired or already spent."""

    status_code = 403


def _mint_ticket(user, kind, params, max_age) -> tuple[ExportRenderTicket, str]:
    ticket = ExportRenderTicket.objects.create(
        user=user, system=user is None, kind=kind, params=params, nonce=new_nonce(),
        expires_at=timezone.now() + timedelta(seconds=max_age),
    )
    token = signing.dumps({'ticket_id': str(ticket.pk), 'nonce': ticket.nonce}, salt=TOKEN_SALT)
    return ticket, token


def mint_user_ticket(user, kind, params, max_age=None) -> tuple[ExportRenderTicket, str]:
    if user is None or not user.is_authenticated or not user.is_active or user.pk is None:
        raise ValueError('An active user is required for a user export ticket.')
    if max_age is None:
        max_age = settings.EXPORT_TICKET_MAX_AGE
    return _mint_ticket(user, kind, params, max_age)


def mint_system_ticket(kind, params, max_age=None) -> tuple[ExportRenderTicket, str]:
    if is_maintenance_active():
        raise ValueError('System export tickets are unavailable during maintenance.')
    spec = get_export_kind(kind)
    if spec is None or not spec.system_allowed:
        raise ValueError('This export kind does not allow system tickets.')
    if max_age is None:
        max_age = settings.EXPORT_SYSTEM_TICKET_MAX_AGE
    return _mint_ticket(None, kind, params, max_age)


def consume_export_ticket(token: str) -> ExportRenderTicket:
    if not isinstance(token, str) or not token or len(token) > 512:
        raise ExportTokenError('Invalid export ticket.')
    try:
        # The row's expiry is authoritative and accommodates both ticket lifetimes.
        payload = signing.loads(token, salt=TOKEN_SALT)
        if not isinstance(payload, dict) or set(payload) != {'ticket_id', 'nonce'}:
            raise ValueError
        ticket_id = uuid.UUID(payload['ticket_id'])
        nonce = payload['nonce']
        if not isinstance(nonce, str) or not nonce or len(nonce) > 32:
            raise ValueError
    except (signing.BadSignature, ValueError, TypeError, AttributeError, zlib.error) as exc:
        raise ExportTokenError('Invalid export ticket.') from exc

    now = timezone.now()
    with transaction.atomic():
        updated = ExportRenderTicket.objects.filter(
            pk=ticket_id, nonce=nonce, consumed_at__isnull=True, expires_at__gt=now,
        ).update(consumed_at=now)
        if updated != 1:
            raise ExportTokenError('Invalid export ticket.')
        return ExportRenderTicket.objects.select_related('user').get(pk=ticket_id)


def delete_ticket_safe(ticket_id) -> None:
    try:
        ExportRenderTicket.objects.filter(pk=ticket_id).delete()
    except DatabaseError:
        # The daily prune retries cleanup after a database outage.
        logger.warning('Could not delete export render ticket %s', ticket_id)
