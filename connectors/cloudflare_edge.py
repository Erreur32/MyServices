"""What the names behind Cloudflare really answer to a visitor, asked through Cloudflare itself: a server that redirects to https or sends HSTS on its
own needs no Cloudflare setting for it.

The address comes from a public DNS over https: the one of the network may answer the server directly (AdGuard rewrites), and the check would then miss
Cloudflare. One GET of « / » in http and one in https for each proxied name, no redirect followed, only the code and the headers are read.
"""
from __future__ import annotations

import http.client
import ipaddress
import socket
import ssl
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

from connectors.base import ConnectorError

DNS = "https://cloudflare-dns.com/dns-query"
TIMEOUT = 4.0    # s for each request
MAX_NAMES = 40   # for one domain
MAX_TIME = 15.0  # s for one domain: the names left by then are not asked
READERS = 8
Answer = tuple[int, dict[str, str]]


class _Tls(http.client.HTTPSConnection):
    """An https connection to an address, with the name of the site in TLS: its certificate is checked against that name."""

    def __init__(self, ip: str, name: str):
        self._tls = ssl.create_default_context()
        super().__init__(ip, timeout=TIMEOUT, context=self._tls)
        self._name = name

    def connect(self):
        self.sock = self._tls.wrap_socket(socket.create_connection((self.host, self.port), self.timeout), server_hostname=self._name)


def address(ctx, name: str) -> str | None:
    """The public IPv4 address of a name, None without any."""
    try:
        got = ctx.http(f"{DNS}?{urllib.parse.urlencode({'name': name, 'type': 'A'})}", headers={"Accept": "application/dns-json"}, timeout=TIMEOUT)
    except ConnectorError:
        return None
    for line in (got.get("Answer") or []) if isinstance(got, dict) else []:
        try:
            ip = ipaddress.IPv4Address(str(line.get("data")))
        except ValueError:
            continue   # a CNAME on the way
        if ip.is_global:   # never a machine of the network
            return str(ip)
    return None


def ask(ip: str, name: str, tls: bool) -> Answer | None:
    """The code and the headers of « / », None when nothing readable comes back."""
    conn = _Tls(ip, name) if tls else http.client.HTTPConnection(ip, timeout=TIMEOUT)
    try:
        conn.request("GET", "/", headers={"Host": name, "User-Agent": "myservices"})
        r = conn.getresponse()
        return r.status, {k.lower(): v for k, v in r.getheaders()}
    except (OSError, ValueError, http.client.HTTPException):
        return None
    finally:
        conn.close()


def _redirects(got: Answer | None) -> bool | None:
    """Whether http leads to https; None when the server behind did not answer."""
    if got is None or got[0] >= 500:
        return None
    return 300 <= got[0] < 400 and got[1].get("location", "").lower().startswith("https://")


def _hsts(got: Answer | None) -> bool | None:
    if got is None or got[0] >= 500:
        return None
    parts = [p.strip().lower() for p in got[1].get("strict-transport-security", "").split(";")]
    return any(p.startswith("max-age=") and p.removeprefix("max-age=").strip('"') not in ("", "0") for p in parts)


def _whole(answers: list[bool | None], complete: bool) -> bool | None:
    """One answer for the domain: a single no is a no, a yes needs every name."""
    if False in answers:
        return False
    return True if complete and answers and None not in answers else None


def read(ctx, records: list[dict]) -> dict:
    """{"https": every proxied name leads http to https, "hsts": every page of them sends HSTS}: True, False, or None when it is not proved."""
    names = sorted({str(r["name"]).lower() for r in records if r.get("proxied") and r.get("name")})
    asked = [n for n in names if not n.startswith("*")][:MAX_NAMES]
    end = time.monotonic() + MAX_TIME

    def one(name: str) -> tuple[Answer | None, Answer | None]:
        ip = address(ctx, name) if time.monotonic() < end else None
        return (ask(ip, name, False), ask(ip, name, True)) if ip else (None, None)
    with ThreadPoolExecutor(READERS) as pool:
        got = list(pool.map(one, asked))
    complete = len(asked) == len(names)
    pages = [tls for _, tls in got if tls is None or not 300 <= tls[0] < 400]   # a name that only redirects shows no page: it does not decide
    return {"https": _whole([_redirects(plain) for plain, _ in got], complete), "hsts": _whole([_hsts(p) for p in pages], complete)}
