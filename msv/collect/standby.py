"""Connectors kept in reserve: the same data is already read by another source, so the service is not asked. Decided per instance, before the
reading, and only when the other source covers everything this one gave last time:
  netatmo            Home Assistant reads the same devices (as many sensors, shutters, cameras and heated rooms)
  unifi              MynetworK reads the same equipment (every MAC address) and passes on the waiting updates
  pdm                the Proxmox VE connectors, together, read the same nodes, guests and storages
  upnp-box           the connector of the box itself reads the same Internet line (same public address) and gives as much
  glances, netdata   the machine is read by its own agent, processor, memory and any temperature they gave included
The other source fails, goes quiet or covers less: the connector is read again in the same pass. It is also read once a day (RECHECK), so that
a device added since is noticed. « Always read » in its settings, or a period of its own, keeps it out of this.
"""
from __future__ import annotations

import json
import time
from collections import Counter
from pathlib import Path

import connectors.base as cbase
from connectors.box_kit import BOXES
from msv.api.api_link import host_ip
from msv.machines.matching import norm_mac

FRESH = 1200   # s, the other source was read in this pass or the previous one
DOWN = 3600   # s, the other source failed this recently: a switched off one, left in the state file, is not « down »
RECHECK = 24 * 3600   # s, a connector in reserve is read all the same when its last reading is older
CAMERAS, COVERS = ("NACamera", "NOC", "NDB", "NCS", "NSD"), ("NBR", "NBO", "NBS", "Z3V", "Z3L")
GATEWAYS = ("NBG", "NLG", "NAPlug")   # relays of the shutters, switches and thermostats: no measure of their own, Home Assistant does not list them
HOUSE_WORDS = ("caméras", "volets", "capteurs", "pièces chauffées")   # the counts of _house
AGENT_WORDS = {"res": "l'agent ne donne pas le processeur et la mémoire", "temp": "l'agent ne donne pas la température"}

Gap = list[str] | None   # what the other source lacks, in words for the card; None: it covers everything, []: not covered, nothing worth saying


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


def _netatmo(mine: dict, other: dict) -> Gap:
    house, modules = other.get("netatmo"), [m for m in mine.get("modules") or [] if not _silent(m)]
    if not modules:
        return []
    if not isinstance(house, dict):
        return ["Home Assistant ne lit pas Netatmo"]
    counts = zip(HOUSE_WORDS, _house({**mine, "modules": modules}), _house(house))
    return [f"Home Assistant : {word} {there} sur {here}" for word, here, there in counts if here > there] or None


def _gear(d: dict) -> list[dict]:
    return (d.get("unifi") or {}).get("devices") or []


def _unifi(mine: dict, other: dict) -> Gap:
    """Every device of mine is there, with its waiting update: an older MynetworK does not pass it on."""
    macs, gear = {norm_mac(x.get("mac")) for x in _gear(mine)}, _gear(other)
    if not macs or None in macs:
        return []
    there = macs & {norm_mac(x.get("mac")) for x in gear}
    if there != macs:
        return [f"MynetworK : appareils UniFi {len(there)} sur {len(macs)}"]
    return None if macs <= {norm_mac(x.get("mac")) for x in gear if x.get("upgradable") is not None} else ["MynetworK ne transmet pas les mises à jour en attente"]


PVE, BOX = "Proxmox VE", "le connecteur de la box"


def _pool(readings: list[dict]) -> dict:
    """The readings of several Proxmox VE servers as one: Datacenter Manager gives them all at once."""
    return {k: [x for r in readings for x in r.get(k) or []] for k in ("nodes", "guests", "storage")}


def _pdm(mine: dict, other: dict) -> Gap:
    """Every node, guest and storage is there. Counted, not only named: two servers may both be called « pve »."""
    if not mine.get("nodes"):
        return []
    if mine.get("problems"):
        return ["Datacenter Manager signale un serveur en erreur"]   # what that server holds is not known
    for word, rows, fields in (("nœuds", "nodes", ("name",)), ("machines virtuelles", "guests", ("type", "vmid", "name")), ("stockages", "storage", ("node", "name"))):
        here, there = (Counter(tuple(x.get(f) for f in fields) for x in d.get(rows) or []) for d in (mine, other))
        if here - there:
            return [f"{PVE} : {word} {(here & there).total()} sur {here.total()}"]
    return None


def _upnp(mine: dict, other: dict) -> Gap:
    here, there = mine.get("box") or {}, other.get("box") or {}
    if not here.get("public_ip") or here["public_ip"] != there.get("public_ip"):
        return [f"{BOX} ne montre pas la même adresse Internet"]
    missing = {k for k, v in here.items() if v is not None and there.get(k) is None} - {"model"}
    if missing & {"down_bps", "up_bps"}:
        return [f"{BOX} ne donne pas le débit"]
    return [f"{BOX} donne moins d'informations"] if missing else None


COVERED_BY = {   # type: (types that may cover it, who they are for the card, what they lack)
    "netatmo": ({"home-assistant"}, "Home Assistant", _netatmo),
    "unifi": ({"mynetwork"}, "MynetworK", _unifi),
    "pdm": ({"proxmox"}, PVE, _pdm),
    "upnp-box": (BOXES - {"upnp-box"}, BOX, _upnp),
}


def last_hosts(stats_file: Path) -> list[dict]:
    """The machines of the last health pass (stats.json); [] when it cannot be read."""
    try:
        return json.loads(stats_file.read_text(encoding="utf-8")).get("hosts") or []
    except (OSError, ValueError, AttributeError):
        return []


def _agent(conn: cbase.Connector, mine: dict, hosts: list[dict], fresh: set[str]) -> Gap:
    """The machine of this connector has a fresh agent, and its last health needed nothing from a connector."""
    ip = next((i for i in (host_ip(conn.conf.get("url")), *((mine.get("host") or {}).get("ips") or [])) if i in fresh), None)
    h = next((x for x in hosts if str(x.get("name")).endswith(f" · {ip}")), None) if ip else None   # health names its machines « Name · IP »
    if not h:
        return []   # no agent on this machine: nothing to explain
    if h.get("source") != "agent":
        return ["la santé de la machine n'est pas lue par son agent"]
    if "ha" in (h.get("sources") or []):
        return ["un connecteur complète l'agent"]
    wanted = AGENT_WORDS if (mine.get("host") or {}).get("temp") is not None else {"res": AGENT_WORDS["res"]}   # a virtual machine has no temperature to give
    return [text for k, text in wanted.items() if not (h.get(k) or {}).get("available")] or None


def _gap(conn: cbase.Connector, state: dict, hosts: list[dict], fresh: set[str], now: float) -> tuple[str, Gap]:
    """(who, None) when another source covers everything this connector gave last time, ("", what it lacks) otherwise."""
    mine = _last(state.get(f"{conn.type}/{conn.name}"), now, RECHECK)
    if not mine:
        return "", []   # never read, failed, or a day old: what it gives is not known well enough
    if conn.type not in COVERED_BY:
        gap = _agent(conn, mine, hosts, fresh)
        return ("l'agent" if gap is None else ""), gap
    kinds, label, lacks = COVERED_BY[conn.type]
    entries = [e for k, e in state.items() if k.split("/")[0] in kinds]
    others = [o for e in entries if (o := _last(e, now, FRESH))]
    if conn.type == "pdm" and others:
        others = [_pool(others)]
    gaps = [lacks(mine, o) for o in others]
    if None in gaps:
        return label, None
    if gaps:
        return "", min(gaps, key=len)
    down = any(isinstance(e, dict) and not e.get("ok") and now - (e.get("tried") or 0) < DOWN for e in entries)
    return "", [f"{label} ne répond pas"] if down else []


def reader(conn: cbase.Connector, state: dict, hosts: list[dict] | None = None, fresh: set[str] | None = None, now: float | None = None) -> str:
    """Who already reads what this connector would, '' when it has to be read. hosts: the machines of stats.json; fresh: the addresses whose
    agent reported a moment ago."""
    if conn.type not in cbase.STANDBY_TYPES or conn.conf.get("always") or conn.conf.get("every"):
        return ""
    return _gap(conn, state, hosts or [], fresh or set(), time.time() if now is None else now)[0]


def direct(conn: cbase.Connector, state: dict, hosts: list[dict] | None = None, fresh: set[str] | None = None, now: float | None = None) -> list[str]:
    """Why this connector, just read, is not in reserve, for its card; [] when no other source could spare it."""
    if conn.type not in cbase.STANDBY_TYPES:
        return []
    if conn.conf.get("always"):
        return ["« Toujours lire » est coché"]
    if conn.conf.get("every"):
        return ["période de lecture réglée à la main"]
    who, gap = _gap(conn, state, hosts or [], fresh or set(), time.time() if now is None else now)
    return [f"en réserve à la prochaine collecte, déjà lu par {who}"] if who else gap or []   # its first reading, or the daily one


def status(conn: cbase.Connector, by: str, state: dict) -> cbase.Status:
    version = (state.get(f"{conn.type}/{conn.name}") or {}).get("version")
    return cbase.Status(conn.type, conn.name, True, f"en réserve : déjà lu par {by}", version, cbase.version_tested(version, conn.tested),
                        extra=cbase.url_host(conn.conf), standby=by)


def card(by: str) -> dict:
    """The data of its row in data.json: nothing of its old reading, which would pass for a fresh one."""
    return {"standby": by, "facts": [{"label": "En réserve", "value": f"déjà lu par {by}"}], "problems": []}
