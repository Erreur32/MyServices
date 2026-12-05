"""Two-factor sign-in: time-based codes (TOTP, RFC 6238) as Google Authenticator, Aegis, 2FAS or a password manager give them,
and one-time recovery codes. Standard library only.

The secret is kept encrypted in the database (« enc:v1: », the key of config.json's secrets, /config/secret.key): a copy of the
database alone does not give the codes. A code is accepted once (the step used is kept), one step early or late for a clock a little off.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
import struct
import time
from pathlib import Path
from urllib.parse import quote, urlencode

from cryptography.fernet import InvalidToken

from msv.core import secrets_store

STEP = 30            # seconds per code
DIGITS = 6
DRIFT = 1            # steps accepted before and after the current one
ISSUER = "MyServices"
RECOVERY_COUNT = 10


def _config_file() -> Path:
    return Path(os.environ.get("MYSERVICES_CONFIG") or Path(__file__).resolve().parents[2] / "config.json")


def new_secret() -> str:
    """160 random bits in base32, without padding (what the apps expect)."""
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def _key(secret: str) -> bytes:
    s = secret.strip().replace(" ", "").upper()
    return base64.b32decode(s + "=" * (-len(s) % 8))


def code_at(secret: str, step: int) -> str:
    """The code of one step (HOTP, RFC 4226, SHA-1 as every app uses)."""
    mac = hmac.new(_key(secret), struct.pack(">Q", step), hashlib.sha1).digest()   # NOSONAR S4790: HMAC-SHA1 is what RFC 6238 and every authenticator app use; HMAC keeps it safe
    off = mac[-1] & 0x0F
    return str((struct.unpack(">I", mac[off:off + 4])[0] & 0x7FFFFFFF) % 10 ** DIGITS).zfill(DIGITS)


def clean(code: str | None) -> str:
    """What was typed, without spaces or dashes."""
    return "".join(ch for ch in str(code or "") if ch.isalnum()).lower()


def match(secret: str, code: str | None, last_step: int = 0, now: float | None = None) -> int | None:
    """The step the code belongs to (a little early or late is accepted); None when wrong or already used (a step not after last_step)."""
    typed = clean(code)
    if len(typed) != DIGITS or not typed.isdigit():
        return None
    current = int((now or time.time()) // STEP)
    for step in range(current - DRIFT, current + DRIFT + 1):
        if step > last_step and hmac.compare_digest(code_at(secret, step), typed):
            return step
    return None


def uri(secret: str, username: str) -> str:
    """otpauth:// link the apps read from the QR code or open on a phone."""
    label = quote(f"{ISSUER}:{username}", safe=":@")
    return f"otpauth://totp/{label}?" + urlencode({"secret": secret, "issuer": ISSUER, "digits": DIGITS, "period": STEP})


def recovery_codes() -> list[str]:
    """One-time codes for a lost phone: « abcd-efgh », 40 bits each, shown once."""
    alphabet = "abcdefghjkmnpqrstuvwxyz23456789"   # no 0/o or 1/l/i to misread
    return ["".join(secrets.choice(alphabet) for _ in range(4)) + "-" + "".join(secrets.choice(alphabet) for _ in range(4))
            for _ in range(RECOVERY_COUNT)]


def recovery_hash(code: str) -> str:
    return hashlib.sha256(clean(code).encode()).hexdigest()


def seal(secret: str) -> str:
    """The secret encrypted for the database."""
    f = secrets_store._fernet(_config_file(), create=True)
    return secrets_store.PREFIX + f.encrypt(secret.encode()).decode()


def unseal(stored: str) -> str:
    if not secrets_store.is_encrypted(stored):
        return stored
    f = secrets_store._fernet(_config_file())
    return f.decrypt(stored[len(secrets_store.PREFIX):].encode()).decode()


def readable(stored: str) -> str | None:
    """The secret, or None when it cannot be decrypted (config/secret.key missing or replaced): the sign-in then refuses app codes
    instead of failing, and the account can still use a recovery code."""
    try:
        return unseal(stored)
    except (secrets_store.SecretError, InvalidToken, ValueError):
        return None
