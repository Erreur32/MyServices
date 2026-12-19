#!/usr/bin/env python3
"""Signs the agent scripts, so that an agent installs an update only when it comes from the author of MyServices, even from a hacked server.

  python3 scripts/sign_agents.py           create the key the first time, then sign what changed (asks for the passphrase)
  python3 scripts/sign_agents.py --check   say whether every signature is up to date (code 1 otherwise); needs no key

The private key stays on this machine, outside any repository, encrypted with the passphrase: ~/.config/agent-signing/myservices.key (or
MSV_SIGN_KEY). Keep a copy of the file and the passphrase offline: without them, the agents must be installed again with a new key.
agent/signatures.json (public key and signatures) is committed: the image serves it. openssl does the work (RSA 3072, SHA-256).
"""
from __future__ import annotations

import argparse
import base64
import getpass
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from msv.machines import agent_signing  # noqa: E402

KEY = Path(os.environ.get("MSV_SIGN_KEY") or Path.home() / ".config/agent-signing/myservices.key")
MIN_PASSPHRASE = 10


class SignError(Exception):
    pass


def openssl(args: list[str], passphrase: str, option: str, data: bytes | None = None) -> bytes:
    """Runs openssl with the passphrase on a pipe: never in the arguments nor in the environment, which other programs may read."""
    r, w = os.pipe()
    try:
        os.write(w, passphrase.encode() + b"\n")
        os.close(w)
        out = subprocess.run(["openssl", *args, option, f"fd:{r}"], input=data, capture_output=True, pass_fds=(r,), check=False)
    finally:
        os.close(r)
    if out.returncode:
        raise SignError("openssl refused: wrong passphrase, or unreadable key")
    return out.stdout


def create_key(key: Path) -> str:
    print(f"No signing key yet: creating {key}")
    first = getpass.getpass(f"Choose a passphrase (at least {MIN_PASSPHRASE} characters): ")
    if len(first) < MIN_PASSPHRASE:
        raise SignError("passphrase too short, nothing created")
    if getpass.getpass("Same passphrase again: ") != first:
        raise SignError("the two passphrases differ, nothing created")
    key.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    pem = openssl(["genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:3072", "-aes-256-cbc"], first, "-pass")
    with open(os.open(key, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as f:
        f.write(pem)
    return first


def write(state: dict) -> None:
    tmp = agent_signing.FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
    tmp.replace(agent_signing.FILE)
    agent_signing.load.cache_clear()


def sign(key: Path) -> None:
    passphrase = getpass.getpass("Passphrase of the signing key: ") if key.exists() else create_key(key)
    modulus = openssl(["rsa", "-in", str(key), "-noout", "-modulus"], passphrase, "-passin").decode().strip().partition("=")[2].lower()
    old = agent_signing.load()
    if old["key"] and old["key"] != modulus:
        raise SignError("agent/signatures.json holds another public key: the installed agents would refuse this one. Use the first key, or empty "
                        "« key » on purpose and install the agents again")
    try:
        write({"key": modulus, "scripts": {}})   # first: the served scripts carry the public key, so it is part of what is signed
        scripts = {}
        for name, (version, sha) in agent_signing.served().items():
            raw = openssl(["dgst", "-sha256", "-sign", str(key)], passphrase, "-passin", agent_signing.message(name, version, sha))
            scripts[name] = {"version": version, "sha256": sha, "sig": base64.b64encode(raw).decode()}
        write({"key": modulus, "scripts": scripts})
    except BaseException:
        write(old)
        raise


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--check", action="store_true", help="only say whether every signature is up to date")
    args = ap.parse_args()
    try:
        if not args.check:
            sign(KEY)
    except SignError as e:
        print(f"x {e}", file=sys.stderr)
        return 1
    if not agent_signing.load()["key"]:
        print("No signing key yet: the agents check the SHA-256 only. Run scripts/sign_agents.py")
        return 0
    late = agent_signing.unsigned()
    print("x to sign again: " + ", ".join(late) if late else "+ every agent script is signed")
    return 1 if late else 0


if __name__ == "__main__":
    sys.exit(main())
