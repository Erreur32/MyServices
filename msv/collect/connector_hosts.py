"""Which machine a connector reads when its URL is a name: the last resort after its own address and the NPM host that carries the name.

The name is asked to the DNS of the collector, once per pass. The answer counts only when it is a machine MyServices knows: a name that
goes through NPM without being declared there answers NPM's address, not the machine behind it, so an unknown address is left out.
Published as « host_ip » next to « host » in data.json « connectors »; the page (Home) and the watcher use it to put a connector under
its machine.
"""
from __future__ import annotations

import ipaddress
import socket
import time
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout

TIMEOUT = 2.0   # s for all the names of a pass: a DNS that does not answer must not hold the collection


def _is_ip(host: str) -> bool:
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def resolve(name: str) -> str | None:
    """The first IPv4 address of `name`, None when it does not resolve."""
    try:
        infos = socket.getaddrinfo(name, None, socket.AF_INET, socket.SOCK_STREAM)
    except (OSError, UnicodeError):
        return None
    return str(infos[0][4][0]) if infos else None


def add_host_ips(entries: list[dict], npm_names: set[str], machines: set[str], lookup=resolve, timeout: float = TIMEOUT) -> None:
    """Sets « host_ip » on each connector entry whose « host » is a name that NPM does not carry and that resolves to a known machine."""
    names = sorted({str(e["host"]).lower() for e in entries
                    if e.get("host") and not e.get("ip") and not _is_ip(str(e["host"])) and str(e["host"]).lower() not in npm_names})
    if not names:
        return
    found: dict[str, str | None] = {}
    ex = ThreadPoolExecutor(min(8, len(names)))   # not « with »: its exit would wait for a DNS that does not answer
    jobs = {n: ex.submit(lookup, n) for n in names}
    deadline = time.monotonic() + timeout   # one limit for all the names, not one each
    for n, job in jobs.items():
        try:
            found[n] = job.result(timeout=max(0.0, deadline - time.monotonic()))
        except FutureTimeout:
            found[n] = None
    ex.shutdown(wait=False, cancel_futures=True)
    for e in entries:
        ip = None if e.get("ip") else found.get(str(e.get("host") or "").lower())
        if ip in machines:
            e["host_ip"] = ip
