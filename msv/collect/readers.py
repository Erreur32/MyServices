"""One reader per connector (tier 4 of the request plan): the server reads every configured connector at its own period and keeps the
result in the shared state (<state_dir>/connectors.json). The collection, the health check and the live tier reuse that reading instead
of calling the service again: one caller per service, at a frequency the user sets per connector (Settings → Connectors, « every »),
with the default of Tasks and schedules (« fast_every »; 0 = readers off, every task reads directly as before).

Only what is shown between two collections is read that often (LIVE, or a period set by the user): the collection reads the others itself,
once per pass, since nobody sees their reading before it is published (`collected`: the collection runs often enough for that).

A connector is due when it was never tried, or when its last attempt is older than its period. After a failure the wait grows (5, 10, 20,
then 30 minutes) and is shared by every task: a service that is down is asked once, not by each of them. NPM stays with the collection (its hosts are the backbone of the pass),
the per-machine SSH readers (Docker, processes, AdGuard by SSH) too: they are the inventory, not a service API.
"""
from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import connectors
import connectors.base as cbase
from msv.collect import fast

KINDS = ("services", "status", "network", "security", "containers", "logs", "virtualization", "health", "backups", "dns", "inventory")
SKIP_TYPES = {"npm", "docker", "process"}   # read by the collection itself
TIMEOUT = 60   # s, one reading
WORKERS = 8   # readings at the same time: one slow service does not hold the others
SLACK = 90   # s, a reading older than its period by less than this is still « recent » for the tasks (the reader is about to renew it)
# Types whose reading is used before the next collection: live.json (fast.py), the GPU tiles (tile_history.py), the Internet rate (bandwidth.py)
BOXES = frozenset({"arris-surfboard", "asus-router", "bbox", "connect-box", "fritzbox", "hitron-coda", "liberty-gateway", "livebox", "mikrotik", "openwrt",
                   "sagemcom-fast", "sfrbox", "speedport", "swisscom-box", "technicolor-gateway", "tmobile-home-internet", "tplink-router", "upnp-box",
                   "verizon-fios", "vodafone-station"})
LIVE = frozenset({"mynetwork", "beszel", "proxmox", "gpuviewr"}) | BOXES
RETRY_FIRST, RETRY_MAX = 300, 1740   # s, wait after a first failure, doubled at each one; just under 30 min, so that the second next collection tries again
READ_GAP = 30   # s, between two « read now » of one connector: some services lock an account after too many calls in a row


class TooSoon(Exception):
    """A « read now » right after the last reading; args[0]: the seconds left."""


def instances(cfg: dict) -> list[cbase.Connector]:
    """Every instance the readers handle, once each (an instance with two kinds comes once)."""
    out: dict[str, cbase.Connector] = {}
    for kind in KINDS:
        for c in connectors.instances(cfg, kind=kind):
            if c.type not in SKIP_TYPES and not c.conf.get("ssh") and f"{c.type}/{c.name}" not in out:
                out[f"{c.type}/{c.name}"] = c
    return list(out.values())


def live(conn: cbase.Connector) -> bool:
    """Read at its own period, between the collections too: its figures are shown live, or the user set a period on this instance."""
    return conn.type in LIVE or bool(conn.conf.get("every"))


def retry_wait(failures: int) -> float:
    """How long a service is left alone after `failures` failures in a row."""
    return min(RETRY_MAX, RETRY_FIRST * 2 ** min(failures - 1, 10)) if failures > 0 else 0


def due(conn: cbase.Connector, state: dict, now: float, default: float, collected: bool = False) -> bool:
    """Never tried, or last attempt older than the instance's period (longer after failures). collected: only the live ones after the first
    reading, the collection reads the others."""
    entry = state.get(f"{conn.type}/{conn.name}") or {}
    tried = entry.get("tried")
    if not isinstance(tried, (int, float)):
        return True
    if collected and not live(conn):
        return False
    wait = retry_wait(entry.get("failures") or 0) if not entry.get("ok") else 0
    return now - tried >= max(cbase.period(conn, default), wait)


def max_age(conn: cbase.Connector, default: float) -> float:
    """How old a shared reading may be for a task to reuse it: the instance's period plus a margin."""
    return cbase.period(conn, default) + SLACK


def tick(cfg: dict, state_path: Path, now: float | None = None, default: float = 300, timeout: float = TIMEOUT, collected: bool = False) -> list[tuple[cbase.Connector, cbase.Status]]:
    """Reads the connectors that are due, in parallel, and merges their entries into the shared state; (instance, status) of each one read."""
    now = time.time() if now is None else now
    state = cbase.load_state(state_path)
    todo = [c for c in instances(cfg) if due(c, state, now, default, collected)]
    if not todo:
        return []
    # The attempt is noted before reading: a pass that fails before the end (no thread left) must not make every connector due
    # again at the next tick, i.e. read every 10 s
    keys = [f"{c.type}/{c.name}" for c in todo]
    for key in keys:
        _note_attempt(state, key, now)
    try:
        with ThreadPoolExecutor(min(WORKERS, len(todo))) as ex:
            jobs = [(c, ex.submit(cbase.run_isolated, c, state, timeout)) for c in todo]
        return [(c, job.result()[1]) for c, job in jobs]
    finally:
        cbase.merge_state(state_path, state, keys)


def _note_attempt(state: dict, key: str, now: float) -> None:
    state[key] = {**(state.get(key) or {"ok": False, "failures": 0, "since": None, "message": "lecture non lancée"}), "tried": now}


def read_one(cfg: dict, state_path: Path, type_: str, name: str, now: float | None = None, timeout: float = TIMEOUT) -> cbase.Status | None:
    """« Read now » of one connector, whatever its period. None: the readers do not handle it (NPM, SSH), the collection reads it."""
    conn = next((c for c in instances(cfg) if (c.type, c.name) == (type_, name)), None)
    if conn is None:
        return None
    now = time.time() if now is None else now
    key, state = f"{type_}/{name}", cbase.load_state(state_path)
    tried = (state.get(key) or {}).get("tried")
    if isinstance(tried, (int, float)) and now - tried < READ_GAP:
        raise TooSoon(int(READ_GAP - (now - tried)) + 1)
    _note_attempt(state, key, now)
    cbase.merge_state(state_path, state, [key])   # the reader's next tick leaves it alone
    _, status = cbase.run_isolated(conn, state, timeout)
    cbase.merge_state(state_path, state, [key])
    return status


def settings_changed(state_path: Path, type_: str, name: str) -> None:
    """Its settings were just saved: the wait of its old failures is dropped, the next look reads it."""
    key, state = f"{type_}/{name}", cbase.load_state(state_path)
    if isinstance(state.get(key), dict):
        state[key] = {**state[key], "tried": None, "failures": 0}
        cbase.merge_state(state_path, state, [key])


def on(cfg: dict) -> bool:
    """Readers on: a default period above zero (Tasks and schedules, « fast_every »)."""
    every = cfg.get("fast_every")
    return isinstance(every, (int, float)) and every > 0


def resting(conn: cbase.Connector, state: dict) -> bool:
    """This service failed a moment ago, whoever asked it: left alone until its wait is over."""
    entry = state.get(f"{conn.type}/{conn.name}") or {}
    tried = entry.get("tried")
    return not entry.get("ok") and isinstance(tried, (int, float)) and time.time() - tried < retry_wait(entry.get("failures") or 0)


def recent(conn: cbase.Connector, state: dict, cfg: dict) -> tuple[dict | None, cbase.Status | None]:
    """(data, status) of the shared reading of this instance when the readers are on and it is recent enough; (None, None) otherwise:
    the task then reads the service itself (first start, readers off, reading too old). A service that just failed is not asked again
    before its wait is over: its last good data (None without any) and the status of that failure."""
    if not on(cfg):
        return None, None
    if resting(conn, state):
        return state[f"{conn.type}/{conn.name}"].get("last"), cbase.status_of(conn, state)
    data = cbase.recent(conn, state, max_age(conn, cfg["fast_every"]))
    if data is None:
        return None, None
    return data, cbase.status_of(conn, state)


def cycle(cfg: dict, state_path: Path, live_path: Path, followed: list[str], last: dict, log=print, collected: bool = False) -> dict:
    """One turn of the server loop: the due connectors are read, a failure is logged, and live.json is derived again from the
    shared state when something was read (or never derived yet). Returns the live document to hand back at the next turn."""
    read = tick(cfg, state_path, default=cfg["fast_every"], collected=collected)
    for c, st in read:
        if not st.ok:
            log(f"⚠ lecteur {c.type}/{c.name} : {st.message}")
    if read or not last:
        last = fast.refresh(cfg, live_path, followed, cbase.load_state(state_path), instances(cfg), last)
    return last
