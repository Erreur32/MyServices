"""Connectors kept in reserve: the same data is already read by another source, so the service is not asked. Decided per instance, before the
reading, and only when the other source covers everything this one gave last time:
  netatmo            Home Assistant reads the same devices (as many sensors, shutters, cameras and heated rooms)
  unifi              MynetworK reads the same equipment (every MAC address) and passes on the waiting updates
  glances, netdata   the machine is read by its own agent, processor, memory and any temperature they gave included
The other source fails, goes quiet or covers less: the connector is read again in the same pass. It is also read once a day (RECHECK), so that
a device added since is noticed. « Always read » in its settings, or a period of its own, keeps it out of this.
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import connectors.base as cbase
from msv.api.api_link import host_ip
from msv.machines.matching import norm_mac

FRESH = 1200   # s, the other source was read in this pass or the previous one
RECHECK = 24 * 3600   # s, a connector in reserve is read all the same when its last reading is older
CAMERAS, COVERS = ("NACamera", "NOC", "NDB", "NCS", "NSD"), ("NBR", "NBO", "NBS", "Z3V", "Z3L")

GATEWAYS = ("NBG", "NLG", "NAPlug")   # relays of the shutters, switches and thermostats: no measure of their own, Home Assistant does not list them


def _last(entry: object, now: float, max_age: float) -> dict:
    """The last good reading of a connector when it succeeded and is recent, {} otherwise (also after its settings changed: readers.settings_changed)."""
    if not isinstance(entry, dict) or not entry.get("ok") or not entry.get("tried") or not isinstance(entry.get("last"), dict):
        return {}
    at = entry.get("at")
    return entry["last"] if isinstance(at, (int, float)) and now - at < max_age else {}


def _house(d: dict) -> tuple[int, int, int, int]:
    """(cameras, shutters, other devices, heated rooms) of a Netatmo reading."""
    types = [m.get("type") for m in d.get("modules") or [] if m.get("type") not in GATEWAYS]
    cams, covers = sum(t in CAMERAS for t in types), sum(t in COVERS for t in types)
    return cams, covers, len(types) - cams - covers, len(d.get("rooms") or [])


def _silent(m: dict) -> bool:
    """Unreachable and without a single value: nothing to lose, and Home Assistant drops such a device after a restart."""
    return m.get("reachable") is False and not m.get("values")


def _netatmo(mine: dict, other: dict) -> bool:
    house, modules = other.get("netatmo"), [m for m in mine.get("modules") or [] if not _silent(m)]
    return bool(modules) and isinstance(house, dict) and all(a <= b for a, b in zip(_house({**mine, "modules": modules}), _house(house)))


def _gear(d: dict) -> list[dict]:
    return (d.get("unifi") or {}).get("devices") or []


def _unifi(mine: dict, other: dict) -> bool:
    """Every device of mine is there, with its waiting update: an older MynetworK does not pass it on."""
    macs = {norm_mac(x.get("mac")) for x in _gear(mine)}
    return bool(macs) and None not in macs and macs <= {norm_mac(x.get("mac")) for x in _gear(other) if x.get("upgradable") is not None}


COVERED_BY = {"netatmo": ("home-assistant", "Home Assistant", _netatmo), "unifi": ("mynetwork", "MynetworK", _unifi)}


def last_hosts(stats_file: Path) -> list[dict]:
    """The machines of the last health pass (stats.json); [] when it cannot be read."""
    try:
        return json.loads(stats_file.read_text(encoding="utf-8")).get("hosts") or []
    except (OSError, ValueError, AttributeError):
        return []


def _agent_reads(conn: cbase.Connector, mine: dict, hosts: list[dict], fresh: set[str]) -> bool:
    """The machine of this connector has a fresh agent, and its last health needed nothing from a connector."""
    ip = next((i for i in (host_ip(conn.conf.get("url")), *((mine.get("host") or {}).get("ips") or [])) if i in fresh), None)
    h = next((x for x in hosts if str(x.get("name")).endswith(f" · {ip}")), None) if ip else None   # health names its machines « Name · IP »
    if not h or h.get("source") != "agent" or "ha" in (h.get("sources") or []):
        return False
    wanted = ("res", "temp") if (mine.get("host") or {}).get("temp") is not None else ("res",)   # a virtual machine has no temperature to give
    return all((h.get(k) or {}).get("available") for k in wanted)


def reader(conn: cbase.Connector, state: dict, hosts: list[dict] | None = None, fresh: set[str] | None = None, now: float | None = None) -> str:
    """Who already reads what this connector would, '' when it has to be read. hosts: the machines of stats.json; fresh: the addresses whose
    agent reported a moment ago."""
    now = time.time() if now is None else now
    if conn.type not in cbase.STANDBY_TYPES or conn.conf.get("always") or conn.conf.get("every"):
        return ""
    mine = _last(state.get(f"{conn.type}/{conn.name}"), now, RECHECK)
    if not mine:
        return ""   # never read, failed, or a day old: what it gives is not known well enough
    if conn.type not in COVERED_BY:
        return "l'agent" if _agent_reads(conn, mine, hosts or [], fresh or set()) else ""
    kind, label, covers = COVERED_BY[conn.type]
    others = (_last(e, now, FRESH) for k, e in state.items() if k.startswith(f"{kind}/"))
    return label if any(covers(mine, o) for o in others) else ""


def status(conn: cbase.Connector, by: str, state: dict) -> cbase.Status:
    version = (state.get(f"{conn.type}/{conn.name}") or {}).get("version")
    return cbase.Status(conn.type, conn.name, True, f"en réserve : déjà lu par {by}", version, cbase.version_tested(version, conn.tested),
                        extra=cbase.url_host(conn.conf), standby=by)


def card(by: str) -> dict:
    """The data of its row in data.json: nothing of its old reading, which would pass for a fresh one."""
    return {"standby": by, "facts": [{"label": "En réserve", "value": f"déjà lu par {by}"}], "problems": []}
