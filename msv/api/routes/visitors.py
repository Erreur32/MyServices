"""API routes: visitors of the sites (Rybbit, Umami), read when the Visitors page is open; the figures of the last 24 h are in data.json."""
from __future__ import annotations

import threading
import time
from collections.abc import Callable
from typing import Literal

from fastapi import APIRouter

from msv.api import server as core
from msv.api.common import API, deny, read_produced

router = APIRouter()

Period = Literal["24h", "7d", "30d"]
MINUTES: dict[str, int] = {"24h": 1440, "7d": 7 * 1440, "30d": 30 * 1440}
KEEP_S = 120        # several pages open, or a period clicked again, ask the tools once
MAX_KEPT = 200
UPSTREAM = 503      # not 502, which Cloudflare replaces with its own page, hiding the reason

_kept: dict[tuple, tuple[float, object]] = {}
_locks: dict[tuple, threading.Lock] = {}
_guard = threading.Lock()


def _cached(key: tuple, ask: Callable[[], object]):
    """The answer kept for two minutes; two readers of the same thing wait for one reading. An error is not kept."""
    with _guard:
        lock = _locks.setdefault(key, threading.Lock())
    with lock:
        hit = _kept.get(key)
        if hit and time.monotonic() - hit[0] < KEEP_S:
            return hit[1]
        value = ask()
        with _guard:
            if len(_kept) >= MAX_KEPT:
                _kept.clear()
            _kept[key] = (time.monotonic(), value)
        return value


def _tools() -> list:
    import connectors
    return [c for c in connectors.instances(core.CFG, kind="status") if hasattr(c, "visitors")]


def _known(connector: str, name: str, site: str) -> bool:
    """The site was seen at the last collection, or in an answer kept here: nothing else is ever asked to the tool."""
    kept = [_kept.get((connector, name, period)) for period in MINUTES]
    if any(s.get("id") == site for hit in kept if hit for s in hit[1]):
        return True
    rows = (read_produced(core.DATA_FILE) or {}).get("services_status") or []
    return any(s.get("id") == site for c in rows if c.get("connector") == connector and (c.get("instance") or c.get("name")) == name for s in c.get("visits") or [])


@router.get(API + "/visitors", tags=["services"], summary="Visiteurs de chaque site sur la période, lus à la demande dans Rybbit et Umami (tout utilisateur connecté)")
def visitors(period: Period = "24h"):
    import connectors
    sites, errors = [], []
    for tool in _tools():
        try:
            found = _cached((tool.type, tool.name, period), lambda t=tool: t.visitors(MINUTES[period]))
            sites += [{**s, "connector": tool.type, "instance": tool.name} for s in found]
        except connectors.ConnectorError as e:
            errors.append({"connector": tool.type, "instance": tool.name, "message": str(e)})
    return {"period": period, "sites": sites, "errors": errors}


@router.get(API + "/visitors/site", tags=["services"], summary="Pages, provenance, pays et appareils des visiteurs d'un site, lus à la demande (tout utilisateur connecté)")
def visitors_site(connector: str, name: str, site: str, period: Period = "24h"):
    import connectors
    if not _known(connector, name, site):
        return deny(404, "site inconnu (pas vu à la dernière collecte)")
    tool = next((c for c in _tools() if c.type == connector and c.name == name), None)
    if tool is None:
        return deny(404, "connecteur introuvable")
    try:
        return _cached((connector, name, site, period), lambda: tool.breakdown(site, MINUTES[period]))
    except connectors.ConnectorError as e:
        return deny(UPSTREAM, str(e))
