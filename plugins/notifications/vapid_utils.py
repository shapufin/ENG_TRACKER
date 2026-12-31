"""VAPID key management for Web Push notifications.

VAPID (Voluntary Application Server Identification) keys are used to
identify the application server to the push service. The private key
signs the JWT sent with each push request. The public key is sent to the
browser when subscribing.

In development keys are generated on demand and stored in a file. In production
(``VAPID_REQUIRE_ENV``) they must come from the environment.
"""

import os
import json
import logging
from pathlib import Path
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid01 as Vapid
from py_vapid.utils import b64urlencode

logger = logging.getLogger(__name__)

# Store VAPID keys in a file outside the repo (not in git)
VAPID_KEYS_FILE = Path(os.environ.get("VAPID_KEYS_FILE", ".vapid_keys.json"))


def get_vapid_subject() -> str:
    """Return the VAPID subject contact URI (RFC 8292).

    Apple APNs strictly rejects non-resolvable domains (such as .local) with
    403 Forbidden {"reason": "BadJwtToken"}. If VAPID_SUBJECT is not explicitly
    configured or points to .local, derive a valid subject from WEBAUTHN_RP_ID
    or WEBAUTHN_ORIGINS when available.
    """
    subject = os.environ.get("VAPID_SUBJECT") or getattr(settings, "VAPID_SUBJECT", None)
    if subject and not subject.endswith(".local") and "@engineering-tracker.local" not in subject:
        return subject
    rp_id = getattr(settings, "WEBAUTHN_RP_ID", "")
    if rp_id and not rp_id.endswith(".local") and "." in rp_id:
        return f"mailto:admin@{rp_id}"
    origins = getattr(settings, "WEBAUTHN_ORIGINS", [])
    if origins and str(origins[0]).startswith("https://"):
        return origins[0]
    return subject or "mailto:admin@engineering-tracker.local"


VAPID_SUBJECT = get_vapid_subject()


def generate_vapid_keys():
    """Generate a new VAPID key pair and save to file."""
    vapid = Vapid()
    vapid.generate_keys()
    # py_vapid exposes key objects; store the base64url strings that
    # Vapid.from_string() (private, raw 32 bytes) and the browser (public,
    # uncompressed point) consume.
    keys = {
        "public_key": b64urlencode(
            vapid.public_key.public_bytes(
                serialization.Encoding.X962,
                serialization.PublicFormat.UncompressedPoint,
            )
        ),
        "private_key": b64urlencode(
            vapid.private_key.private_numbers().private_value.to_bytes(32, "big")
        ),
    }
    try:
        # Owner-only from the first byte: this file holds the private key.
        fd = os.open(VAPID_KEYS_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as handle:
            os.fchmod(handle.fileno(), 0o600)
            handle.write(json.dumps(keys))
        logger.info("Generated and saved VAPID keys to %s", VAPID_KEYS_FILE)
    except Exception as e:
        logger.warning("Could not save VAPID keys to file: %s", e)
    return keys


def get_vapid_keys():
    """Load VAPID keys from env vars, file, or generate if not present.

    Priority: VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY env vars > file > generate.
    Env vars are the preferred method for Docker/production deployments.
    """
    # 1. Check environment variables (Docker/production)
    env_public = os.environ.get("VAPID_PUBLIC_KEY")
    env_private = os.environ.get("VAPID_PRIVATE_KEY")
    if env_public and env_private:
        return {"public_key": env_public, "private_key": env_private}

    # SEC-18: production never falls back to a key file or generated keys. A
    # container-local file is lost on redeploy, which silently invalidates every
    # browser subscription, so fail loudly instead.
    if getattr(settings, "VAPID_REQUIRE_ENV", False):
        raise ImproperlyConfigured(
            "VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set in production "
            "(see docker-compose.yml)."
        )

    # 2. Check file
    try:
        if VAPID_KEYS_FILE.exists():
            keys = json.loads(VAPID_KEYS_FILE.read_text())
            if keys.get("public_key") and keys.get("private_key"):
                return keys
    except Exception as e:
        logger.warning("Could not load VAPID keys from file: %s", e)

    # 3. Generate new keys
    return generate_vapid_keys()


def get_public_key():
    """Return the VAPID public key as a base64url string for the browser."""
    keys = get_vapid_keys()
    return keys["public_key"]


def get_private_key():
    """Return the VAPID private key for signing push requests."""
    keys = get_vapid_keys()
    return keys["private_key"]
