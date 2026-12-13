"""A fingerprint of an IP address, so two readings can say « same address » without keeping the address.

The Cloudflare connector keeps, for each A or AAAA record, the fingerprint of its address, never the address itself; the collection
fingerprints the addresses it knows (the followed machines, the Internet link) and matches them, so a name can be shown on the machine
it leads to. An IPv4 address has 2^32 values: a plain hash would be reversed in seconds, so the fingerprint is an HMAC-SHA256 with a
random key of this install (address.key in the cache folder, 600, made once). A lost key only changes the fingerprints: the next
reading of the connector matches again.
"""
from __future__ import annotations

import hashlib
import hmac
import ipaddress
import os
import secrets
from pathlib import Path

KEY_FILE = "address.key"
LENGTH = 16   # hex characters kept: 64 bits, enough to tell a few hundred addresses apart


def _read(f: Path) -> bytes | None:
    try:
        return bytes.fromhex(f.read_text(encoding="ascii").strip())
    except (OSError, ValueError):
        return None


def _key(folder: Path) -> bytes | None:
    f = folder / KEY_FILE
    if (key := _read(f)) is not None:
        return key
    try:
        folder.mkdir(parents=True, exist_ok=True)
        fd = os.open(f, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)   # two readers at once: the second one reads the first one's key
        with os.fdopen(fd, "w", encoding="ascii") as out:
            out.write(secrets.token_hex(32))
    except FileExistsError:
        pass
    except OSError:
        return None
    return _read(f)


def fingerprint(address: str | None, folder: str | Path | None) -> str | None:
    """The fingerprint of an IPv4 or IPv6 address (written in any form), None without a folder for the key or for anything else."""
    if not folder or not address:
        return None
    try:
        ip = ipaddress.ip_address(str(address).strip())
    except ValueError:
        return None
    key = _key(Path(os.path.expanduser(str(folder))))
    if key is None:
        return None
    return hmac.new(key, ip.packed, hashlib.sha256).hexdigest()[:LENGTH]
