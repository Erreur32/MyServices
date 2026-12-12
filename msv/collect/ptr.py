"""Reverse DNS (PTR) of the machines' addresses, for the DNS card of a machine's Network tab.

Asked to the resolver of the MyServices host, at most WAIT_S per address and all in parallel, then kept TTL_S: a name changes seldom and the
collection must not wait on a slow resolver. An address without a name is kept too (None), a lookup that timed out only TTL_FAILED_S.
"""
from __future__ import annotations

import ipaddress
import socket
import threading
import time
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout

WAIT_S = 2.0
TTL_S = 24 * 3600
TTL_FAILED_S = 3600
MAX_PARALLEL = 16
_lock = threading.Lock()
_cache: dict[str, tuple[float, str | None, bool]] = {}   # ip -> (when, name or None, answered)


def wanted(ip: str, addresses: list[str] | None = None) -> list[str]:
    """The addresses of a machine whose PTR is asked: its main one, plus its global ones (public IPv4, global IPv6), without the prefix."""
    out = [ip]
    for a in addresses or []:
        try:
            addr = ipaddress.ip_address(a.split("/")[0])
        except ValueError:
            continue
        if addr.is_global and str(addr) not in out:
            out.append(str(addr))
    return out


def _ask(ip: str) -> str | None:
    """The PTR name of one address, None when it has none."""
    try:
        return socket.gethostbyaddr(ip)[0].rstrip(".") or None
    except (OSError, UnicodeError):
        return None


def lookup(ips: list[str], now: float | None = None, ask=_ask) -> dict[str, str | None]:
    """{ip: PTR name or None} of every address, from the cache when it is recent enough, else asked (at most WAIT_S, all at once)."""
    now = time.time() if now is None else now
    out, todo = {}, []
    with _lock:
        for ip in dict.fromkeys(ips):
            got = _cache.get(ip)
            if got and now - got[0] < (TTL_S if got[2] else TTL_FAILED_S):
                out[ip] = got[1]
            else:
                todo.append(ip)
    if not todo:
        return out
    ex = ThreadPoolExecutor(min(MAX_PARALLEL, len(todo)))
    jobs = {ip: ex.submit(ask, ip) for ip in todo}
    deadline = time.monotonic() + WAIT_S
    for ip, job in jobs.items():
        try:
            name, answered = job.result(timeout=max(0.0, deadline - time.monotonic())), True
        except FutureTimeout:
            name, answered = None, False
        out[ip] = name
        with _lock:
            _cache[ip] = (now, name, answered)
    ex.shutdown(wait=False, cancel_futures=True)   # a lookup still running ends on its own: nobody waits for it
    return out


def reset() -> None:
    """Forgets every kept name (tests)."""
    with _lock:
        _cache.clear()
