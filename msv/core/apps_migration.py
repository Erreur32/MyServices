"""Applications read without a connector, turned into connectors that the page shows (0.76): once per machine, at the start, after an import and
after a collection (a machine added since by msv.machines.setup).

An AdGuard Home used to be declared by a flag of its machine (« adguard » in services-meta.json): nothing listed it, so nothing said when it
was no longer read. Each one becomes an entry of config.json « connectors », read the way it was: by the agent, or over SSH.
config.json is copied first (SUFFIX). The flags stay in services-meta.json: the version before still reads them if one goes back to it.
« apps_moved » in config.json lists the machines done, so that a connector removed since does not come back.
"""
from __future__ import annotations

import json
import re
import shutil
from collections.abc import Callable
from pathlib import Path

SUFFIX = ".avant-connecteurs"
STATE_FILE = "apps-moved.json"   # in state_dir: what was created, shown once by the page
NAME_MAX = 64


def _name(label: object, ip: str, taken: set[str]) -> str:
    """The machine's name, free among the connectors of the type, and never an address (kept for what a machine declares)."""
    base = str(label or "").strip()[:NAME_MAX - 4]
    if not base or re.fullmatch(r"[\d.]+", base):
        base = "adguard-" + ip.replace(".", "-")
    name, n = base, 2
    while name in taken:
        name, n = f"{base}-{n}", n + 1
    taken.add(name)
    return name


def adguards(connectors: list[dict], machines: dict, read_by_agent: Callable[[str], bool]) -> list[dict]:
    """The connectors to add for the AdGuard Home the machines declare, but those that already have one."""
    mine = [c for c in connectors if c.get("type") == "adguard"]
    covered = {c.get("ip") or c.get("agent") for c in mine}
    taken = {str(c.get("name")) for c in mine}
    out = []
    for ip, m in machines.items():
        if not m.get("adguard") or ip in covered:
            continue
        entry = {"type": "adguard", "name": "", "ip": ip}
        if m.get("ssh") is False or read_by_agent(ip):
            entry["agent"] = ip
        elif isinstance(m.get("ssh"), str):
            entry.update(ssh=m["ssh"], target=m["adguard"])
        else:
            continue   # read by nobody before either
        entry["name"] = _name(m.get("name"), ip, taken)
        out.append(entry)
    return out


def run(config: Path, meta: Path, read_by_agent: Callable[[str], bool]) -> list[dict] | None:
    """Adds the connectors and marks config.json; the entries added, None when there was nothing new to look at. An unreadable file raises
    (OSError, ValueError): nothing is written then, the next pass tries again."""
    raw = json.loads(config.read_text(encoding="utf-8")) if config.exists() else {}
    done = raw.get("apps_moved")
    machines = json.loads(meta.read_text(encoding="utf-8")).get("machines", {}) if meta.exists() else {}
    todo = {ip: m for ip, m in machines.items() if m.get("adguard") and ip not in (done or ())}
    if done is not None and not todo:
        return None
    added = adguards(raw.get("connectors") or [], todo, read_by_agent)
    if added:
        copy = config.with_name(config.name + SUFFIX)
        if config.exists() and not copy.exists():   # the settings of before the first change, never those of a later one
            shutil.copy2(config, copy)
        raw["connectors"] = [*(raw.get("connectors") or []), *added]
    raw["apps_moved"] = sorted({*(done or ()), *todo})
    from connectors.settings import _write
    _write(raw)
    return added


def made(state: Path) -> list[dict]:
    """The connectors created so far: [{"name", "ip", "via"}], for the page."""
    try:
        got = json.loads(state.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [x for x in got if isinstance(x, dict)] if isinstance(got, list) else []


def catch_up(meta: Path, state: Path, log: Callable[[str], None]) -> bool:
    """run() on this installation, told in the log; True when config.json changed (to be read again)."""
    from connectors.adguard import agent_dns
    from connectors.settings import config_file
    try:
        added = run(config_file(), meta, lambda ip: "adguard" in agent_dns(ip))
    except (OSError, ValueError, AttributeError) as e:
        log(f"⚠ connecteurs AdGuard Home : {type(e).__name__}: {e}")
        return False
    if added:
        state.parent.mkdir(parents=True, exist_ok=True)
        rows = [{"name": c["name"], "ip": c["ip"], "via": "agent" if c.get("agent") else "ssh"} for c in added]
        state.write_text(json.dumps(made(state) + rows, ensure_ascii=False), encoding="utf-8")
    for c in added or []:
        how = "par l'agent" if c.get("agent") else "par SSH"
        log(f"AdGuard Home de {c['ip']} : connecteur « {c['name']} » créé, lu {how} comme avant")
    return added is not None
