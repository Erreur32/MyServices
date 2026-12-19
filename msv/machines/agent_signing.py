"""Signatures of the scripts the agents download when they update themselves (agent.py, agent.ps1, npm-api.sh).

The author signs them when a version is made (scripts/sign_agents.py), with a private key that is never on a server. agent/signatures.json
holds the public key and the signatures. An agent carries the public key it was installed with and refuses any other script: whoever controls
a MyServices server cannot run code on its machines by offering an update. RSA 3072, PKCS#1 v1.5, SHA-256: what Python and Windows PowerShell 5.1
can both check without installing anything.
"""
from __future__ import annotations

import base64
import hashlib
import json
from functools import lru_cache
from pathlib import Path

FILE = Path(__file__).resolve().parents[2] / "agent" / "signatures.json"
EXPONENT = 65537
SHA256_INFO = bytes.fromhex("3031300d060960864801650304020105000420")   # DigestInfo of SHA-256 (RFC 8017)


@lru_cache(maxsize=1)
def load() -> dict:
    """{"key": modulus of the public key in hexadecimal, "" without one, "scripts": {name: {"version", "sha256", "sig"}}}"""
    try:
        got = json.loads(FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        got = {}
    return {"key": str(got.get("key") or ""), "scripts": got.get("scripts") or {}}


def message(name: str, version: str, sha256: str) -> bytes:
    """What is signed. The name and the version are in it: a signature is worth nothing for another script, nor for an older one."""
    return f"myservices-agent\n{name}\n{version}\n{sha256}".encode()


def served() -> dict[str, tuple[str, str]]:
    """{name: (version, SHA-256)} of the scripts as this version serves them."""
    from msv.machines import agents
    from msv.remote import npmapi
    return {**{name: (agents.version_of(kind), agents.script_sha256(name)) for kind, name in agents.SCRIPT_OF.items()},
            "npm-api.sh": (npmapi.SCRIPT_VERSION, npmapi.SCRIPT_SHA256)}


def signature(name: str, version: str, sha256: str) -> str | None:
    """The signature to send with an update; None when this very script was not signed."""
    got = load()["scripts"].get(name) or {}
    return got.get("sig") if (got.get("version"), got.get("sha256")) == (version, sha256) else None


def valid(key: str, sig: str, data: bytes) -> bool:
    """Checks a signature the way the Linux agent does."""
    n, raw = int(key, 16), base64.b64decode(sig)
    size = (n.bit_length() + 7) // 8
    tail = SHA256_INFO + hashlib.sha256(data).digest()
    want = b"\x00\x01" + b"\xff" * (size - len(tail) - 3) + b"\x00" + tail
    return len(raw) == size and pow(int.from_bytes(raw, "big"), EXPONENT, n).to_bytes(size, "big") == want


def unsigned() -> list[str]:
    """Scripts whose signature is missing, out of date or false."""
    key = load()["key"]
    return [name for name, (version, sha) in served().items()
            if not (sig := signature(name, version, sha)) or not valid(key, sig, message(name, version, sha))]
