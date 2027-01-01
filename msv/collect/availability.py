"""Availability over time (Historique → Disponibilité), in SQLite (/data/myservices.db).

After each collection, sample() reads the published data.json and stores one point per thing watched:
  svc:<type>:<id>     a service (NPM host or local service): backend answers, and its response time
  machine:<ip>        a followed machine: answers the ping
  kuma:<inst>:<name>  an Uptime Kuma monitor: up, and its response time
Things switched off on purpose (disabled host, paused, machine off, Kuma maintenance or pending) are not sampled: they would
count as downtime. Two tables keep the size small:
  avail_samples  one row per thing and collection, kept SAMPLE_DAYS days (the last day in detail, the hour strip)
  avail_days     one row per thing and day (points, points up, sum of response times), kept DAY_DAYS days (stats, day strip)
avail_items gives each key its label, kind and machine. Older rows are purged at each sample().

The pulses (pulse.py: machine ping every 30 s, service port every minute) add a third table, with no extra request: record() keeps, for what
they follow, runs of the same state { key, first and last pulse seen, up }. A healthy thing is one row that grows; a new row only appears when
its state changes (or after a hole longer than `gap`), so an outage of a minute is a row of a minute and the table stays small (a few rows per
thing and per day at most, kept DAY_DAYS days). report() reads a cell from the runs where they cover it, from the collections elsewhere.
What an outage was (real, a restart, planned) is decided in outages.py when the report is made.
"""
from __future__ import annotations

import json
import sqlite3
import time
from bisect import bisect_right
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path

from msv.collect import outages

SAMPLE_DAYS = 14
DAY_DAYS = 365
REBOOT = outages.REBOOT   # up of a run: a restart of the machine (watcher.restarts), counted as available and shown apart, never an outage
RESTART_SLACK = 180   # s around a restart: its runs begin and end on pulses, a little apart from the events
QUARTER = 900   # s: a cell of the 24 h view; also what one collection stands for in a mix (shortcut: the default 15 minutes, read the setting if it matters)

SCHEMA = """
CREATE TABLE IF NOT EXISTS avail_items (key TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT, machine TEXT, target TEXT, seen REAL NOT NULL);
CREATE TABLE IF NOT EXISTS avail_samples (key TEXT NOT NULL, ts INTEGER NOT NULL, up INTEGER NOT NULL, ms INTEGER,
  PRIMARY KEY (key, ts)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS avail_samples_ts ON avail_samples(ts);
CREATE TABLE IF NOT EXISTS avail_days (key TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, up INTEGER NOT NULL,
  ms_sum INTEGER NOT NULL DEFAULT 0, ms_n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (key, day)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS avail_runs (key TEXT NOT NULL, t0 INTEGER NOT NULL, t1 INTEGER NOT NULL, up INTEGER NOT NULL, PRIMARY KEY (key, t0)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS avail_runs_t1 ON avail_runs(t1);
"""


@contextmanager
def _db(path: str | Path):
    db = sqlite3.connect(str(path), timeout=10, isolation_level=None)
    try:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA journal_mode = WAL")
        db.executescript(SCHEMA + outages.SCHEMA)
        yield db
    finally:
        db.close()


def points(data: dict) -> list[dict]:
    """What to sample in data.json: [{key, kind, label, machine, target, up, ms}]."""
    out = []
    off = {m["ip"] for m in data.get("machine_list") or [] if m.get("off") or m.get("disabled") or not m.get("ping")}
    for r in data.get("hosts") or []:
        b = r.get("backend") or {}
        if not r.get("enabled", True) or r.get("paused") or r.get("machine_off") or r.get("stopped") or b.get("up") is None or r.get("type") in ("redirect", "dead"):
            continue
        if not b.get("up") and (r.get("host_ip") or r.get("ip")) in off:
            continue   # its machine is down or off: the machine's own line already says it
        name = (r.get("domains") or [None])[0] or (r.get("service") or {}).get("name") or r.get("name") or f'{r["type"]} {r["id"]}'
        out.append({"key": f'svc:{r["type"]}:{r["id"]}', "kind": "service", "label": name, "machine": r.get("machine"),
                    "target": f'{r.get("ip")}:{r.get("port")}' if r.get("ip") and r.get("port") else None, "up": bool(b["up"]), "ms": b.get("ms")})
    for m in data.get("machine_list") or []:
        if m.get("off") or m.get("disabled"):
            continue
        out.append({"key": f'machine:{m["ip"]}', "kind": "machine", "label": m.get("name") or m["ip"], "machine": m.get("name"),
                    "target": m["ip"], "up": bool(m.get("ping")), "ms": None})
    seen = set()
    for r in data.get("hosts") or []:
        for u in r.get("uptime") or []:
            k = f'kuma:{u.get("instance")}:{u.get("name")}'
            if k in seen or u.get("stale") or u.get("status") not in ("up", "down"):
                continue
            seen.add(k)
            out.append({"key": k, "kind": "kuma", "label": u.get("name"), "machine": r.get("machine"), "target": (r.get("domains") or [None])[0],
                        "up": u["status"] == "up", "ms": u.get("response_ms")})
    return out


def sample(db_path: str | Path, data_file: Path, now: float | None = None) -> int:
    """Points of the current data.json stored once (the same collection read twice adds nothing). Returns the number added."""
    try:
        data = json.loads(data_file.read_text(encoding="utf-8"))
        ts = int(datetime.fromisoformat(data["generated"]).timestamp())
    except (OSError, ValueError, KeyError, TypeError):
        return 0
    now = now or time.time()
    day = datetime.fromtimestamp(ts).strftime("%Y-%m-%d")
    n = 0
    with _db(db_path) as db:
        db.execute("BEGIN")
        for p in points(data):
            ms = int(p["ms"]) if isinstance(p["ms"], (int, float)) and not isinstance(p["ms"], bool) else None
            if not db.execute("INSERT OR IGNORE INTO avail_samples (key, ts, up, ms) VALUES (?, ?, ?, ?)", (p["key"], ts, int(p["up"]), ms)).rowcount:
                continue
            n += 1
            db.execute("INSERT INTO avail_days (key, day, n, up, ms_sum, ms_n) VALUES (?, ?, 1, ?, ?, ?) ON CONFLICT (key, day) DO UPDATE SET "
                       "n = n + 1, up = up + excluded.up, ms_sum = ms_sum + excluded.ms_sum, ms_n = ms_n + excluded.ms_n",
                       (p["key"], day, int(p["up"]), ms or 0, int(ms is not None)))
            db.execute("INSERT INTO avail_items (key, kind, label, machine, target, seen) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET "
                       "kind = excluded.kind, label = excluded.label, machine = excluded.machine, target = excluded.target, seen = excluded.seen",
                       (p["key"], p["kind"], p["label"], p["machine"], p["target"], ts))
        db.execute("DELETE FROM avail_samples WHERE ts < ?", (now - SAMPLE_DAYS * 86400,))
        old_day = datetime.fromtimestamp(now - DAY_DAYS * 86400).strftime("%Y-%m-%d")
        db.execute("DELETE FROM avail_days WHERE day < ?", (old_day,))
        db.execute("DELETE FROM avail_marks WHERE t1 < ?", (now - DAY_DAYS * 86400,))
        db.execute("DELETE FROM avail_items WHERE seen < ?", (now - DAY_DAYS * 86400,))
        db.execute("COMMIT")
    return n


def record(db_path: str | Path, states: dict[str, tuple[bool, float | None]], now: float, gap: float) -> None:
    """What the pulses know right now, {key: (confirmed state, when it began)}: the last run of the key grows while its state holds and the hole
    since its last pulse is at most `gap` s; else a run starts (at the first contrary pulse when the state just changed, which the pulse
    only confirmed a few seconds later)."""
    at = int(now)
    with _db(db_path) as db:
        db.execute("BEGIN")
        for key, (up, began) in states.items():
            last = db.execute("SELECT t0, t1, up FROM avail_runs WHERE key = ? ORDER BY t0 DESC LIMIT 1", (key,)).fetchone()
            joined = last is not None and at - last["t1"] <= gap
            if joined and last["up"] != REBOOT and bool(last["up"]) == up:
                db.execute("UPDATE avail_runs SET t1 = ? WHERE key = ? AND t0 = ?", (at, key, last["t0"]))
                continue
            t0 = at
            if joined:
                t0 = min(max(int(began or at), last["t0"] + 1), at)
                db.execute("UPDATE avail_runs SET t1 = ? WHERE key = ? AND t0 = ?", (t0, key, last["t0"]))
            db.execute("INSERT OR REPLACE INTO avail_runs (key, t0, t1, up) VALUES (?, ?, ?, ?)", (key, t0, at, int(up)))
        db.execute("DELETE FROM avail_runs WHERE t1 < ?", (now - DAY_DAYS * 86400,))
        db.execute("COMMIT")


def mark_restart(db_path: str | Path, ip: str, t0: float, t1: float) -> int:
    """The outage runs of a machine and of its services between t0 and t1 become a restart (REBOOT); number of runs changed."""
    with _db(db_path) as db:
        return db.execute("UPDATE avail_runs SET up = ? WHERE up = 0 AND t0 <= ? AND t1 >= ? AND (key = ? OR key IN "
                          "(SELECT key FROM avail_items WHERE substr(target, 1, ?) = ?))",
                          (REBOOT, int(t1) + RESTART_SLACK, int(t0) - RESTART_SLACK, f"machine:{ip}", len(ip) + 1, f"{ip}:")).rowcount


def set_mark(db_path: str | Path, key: str, t0: float, t1: float, kind: str | None, by: str, now: float | None = None) -> None:
    """Says what the outage of `key` between t0 and t1 was (outages.write_mark)."""
    with _db(db_path) as db:
        outages.write_mark(db, key, int(t0), int(t1), kind, by, now or time.time())


def _run_cells(runs: list[tuple[int, int, int]], slots: list[int], width: int) -> dict[int, list[int]]:
    """{slot index: [seconds watched, seconds up, seconds of a restart, seconds planned]} for the runs (t0, t1, state) of one key; a slot lasts
    until the next one (`width` for the last). A restart counts as up; a planned stop is not watched at all."""
    out: dict[int, list[int]] = {}
    for t0, t1, up in runs:
        i = max(bisect_right(slots, t0) - 1, 0)
        while i < len(slots) and slots[i] < t1:
            end = slots[i + 1] if i + 1 < len(slots) else slots[i] + width
            sec = min(t1, end) - max(t0, slots[i])
            if sec > 0:
                c = out.setdefault(i, [0, 0, 0, 0])
                if up == outages.PLANNED:
                    c[3] += sec
                else:
                    c[0] += sec
                    c[1] += sec * (up != outages.DOWN)
                    c[2] += sec * (up == REBOOT)
            i += 1
    return out


def _slots(db: sqlite3.Connection, days: int, now: float) -> tuple[list[int], int, dict]:
    """(start of each cell, its width, {(key, start): what the collections read in it}): a quarter of an hour over one day, else a day."""
    if days == 1:   # from the samples
        start = int(now // QUARTER * QUARTER) - 95 * QUARTER
        rows = db.execute("SELECT key, ts / ? * ? AS t, COUNT(*) AS n, SUM(up) AS up, SUM(COALESCE(ms, 0)) AS ms_sum, COUNT(ms) AS ms_n "
                          "FROM avail_samples WHERE ts >= ? GROUP BY key, t", (QUARTER, QUARTER, start)).fetchall()
        return [start + i * QUARTER for i in range(96)], QUARTER, {(r["key"], r["t"]): r for r in rows}
    today = datetime.fromtimestamp(now).date()
    dayset = [today - timedelta(days=days - 1 - i) for i in range(days)]   # by the calendar: a change of clock makes a day of 23 or 25 hours
    rows = db.execute("SELECT key, day, n, up, ms_sum, ms_n FROM avail_days WHERE day >= ?", (dayset[0].isoformat(),)).fetchall()
    slots = [int(datetime(d.year, d.month, d.day).timestamp()) for d in dayset]
    by_day = {datetime.fromtimestamp(s).strftime("%Y-%m-%d"): s for s in slots}
    return slots, 86400, {(r["key"], by_day.get(r["day"])): r for r in rows}


def _last_answers(db: sqlite3.Connection) -> dict[str, tuple[int, bool]]:
    """{key: (time, up)} of the latest reading, a pulse or a collection."""
    last = {r["key"]: (r["ts"], bool(r["up"])) for r in db.execute(
        "SELECT s.key, s.ts, s.up FROM avail_samples s JOIN (SELECT key, MAX(ts) AS ts FROM avail_samples GROUP BY key) m ON s.key = m.key AND s.ts = m.ts")}
    for r in db.execute("SELECT r.key, r.t1, r.up FROM avail_runs r JOIN (SELECT key, MAX(t0) AS t0 FROM avail_runs GROUP BY key) m ON r.key = m.key AND r.t0 = m.t0"):
        if r["t1"] >= (last.get(r["key"]) or (0,))[0]:   # a pulse is fresher than the last collection
            last[r["key"]] = (r["t1"], bool(r["up"]))
    return last


def _grouped(rows) -> dict[str, list[tuple]]:
    out: dict[str, list[tuple]] = {}
    for key, *rest in rows:
        out.setdefault(key, []).append(tuple(rest))
    return out


def _cell(start: int, read, c: list[int] | None) -> tuple[dict, int, int]:
    """(one cell of the strip, seconds watched in it, seconds up): from the pulses where they cover it, else from the collections."""
    if c:
        flags = {**({"boot": True} if c[2] else {}), **({"planned": True} if c[3] else {})}
        return {"t": start, "pct": round(100 * c[1] / c[0], 1) if c[0] else None, **flags}, c[0], c[1]
    if read and read["n"]:
        return {"t": start, "pct": round(100 * read["up"] / read["n"], 1)}, read["n"] * QUARTER, read["up"] * QUARTER
    return {"t": start, "pct": None}, 0, 0


def _figures(reads: list, by_run: dict[int, list[int]], slots: list[int]) -> dict | None:
    """The strip of one thing and its figures; None when nothing was read over the period."""
    got = [_cell(s, r, by_run.get(i)) for i, (s, r) in enumerate(zip(slots, reads))]
    w, w_up, known = sum(g[1] for g in got), sum(g[2] for g in got), [r for r in reads if r]
    if not w and not by_run:
        return None
    ms_n = sum(r["ms_n"] for r in known)
    if by_run:   # seconds, in readings of a quarter of an hour (an outage of a minute still counts as one down)
        samples, down = max(1, round(w / QUARTER)) if w else 0, -(-(w - w_up) // QUARTER)
    else:
        samples, down = sum(r["n"] for r in known), sum(r["n"] - r["up"] for r in known)
    return {"uptime": round(100 * w_up / w, 2) if w else 100.0, "samples": samples, "down": down, "down_s": w - w_up,
            "ms": round(sum(r["ms_sum"] for r in known) / ms_n) if ms_n else None, "cells": [g[0] for g in got],
            "unseen": any(g[2] < g[1] and i not in by_run for i, g in enumerate(got))}   # down in a collection no pulse covers: known, not counted one by one


def _outages(fig: dict, events: list[dict], pulsed: bool, whole: bool, last_sample: int | None) -> dict:
    """How many outages and restarts, when the last ones began, and the latest of them. `whole`: every collection of the period is still
    kept one by one. The number is None when only a duration is known."""
    down, boots = [e for e in events if e["kind"] == "down"], [e for e in events if e["kind"] == "restart"]
    unseen = fig.pop("unseen")
    counted = not unseen if pulsed else whole
    if not pulsed and whole:
        fig["down_s"] = sum(e["s"] for e in down)
    last_down = down[-1]["t0"] if pulsed and down else last_sample
    return {"outages": len(down) if counted else None, "restarts": len(boots), "last_restart": boots[-1]["t0"] if boots else None,
            "last_down": last_down if fig["down"] else None, "planned_now": bool(events and events[-1]["open"] and events[-1]["kind"] == "planned"),
            "markable": pulsed, "events": events[:-outages.LISTED - 1:-1]}


def _never_read(off: dict[str, str], known: set[str], slots: list[int]) -> list[dict]:
    """The machines often off that the period holds no reading of: still listed, so that the setting can be taken back from the page."""
    return [{"key": f"machine:{ip}", "kind": "machine", "label": name, "machine": name, "target": ip, "seen": 0, "uptime": 100.0, "samples": 0, "down": 0,
             "down_s": 0, "ms": None, "cells": [{"t": s, "pct": None} for s in slots], "outages": 0, "restarts": 0, "last_restart": None,
             "last_down": None, "planned_now": False, "markable": True, "events": [], "last": None, "off": True}
            for ip, name in off.items() if f"machine:{ip}" not in known]


def report(db_path: str | Path, days: int = 30, now: float | None = None, off: dict[str, str] | None = None) -> dict:
    """Per thing: uptime % and mean response time over `days`, one cell per quarter of an hour (over 1 day) or per day, last state, and its
    outages (`outages`, `down_s` in seconds, `events` the latest first; see outages.py). Worst uptime first. Cells: {"t": start (s), "pct":
    0..100 or None when nothing was sampled}. A cell the pulses' runs cover comes from them (to the minute), else from the collections;
    `samples` and `down` count readings of QUARTER s either way. off: {ip: name} of the machines often off, flagged `off`."""
    now, off = now or time.time(), off or {}
    days = min(max(int(days), 1), DAY_DAYS)
    with _db(db_path) as db:
        items = {r["key"]: dict(r) for r in db.execute("SELECT key, kind, label, machine, target, seen FROM avail_items")}   # not by `seen`: it waits for a collection, the pulses do not
        last, marks = _last_answers(db), outages.read_marks(db)
        slots, width, cell = _slots(db, days, now)
        runs = _grouped(db.execute("SELECT key, t0, t1, up FROM avail_runs WHERE t1 >= ? ORDER BY key, t0", (slots[0],)))
        silent = _grouped(db.execute("SELECT key, ts, up FROM avail_samples WHERE ts >= ? AND key IN (SELECT key FROM avail_samples WHERE up = 0 AND ts >= ?) "
                                     "ORDER BY key, ts", (slots[0], slots[0])))
    out = []
    for key, it in items.items():
        mine, pulsed = runs.get(key, []), key in runs
        if pulsed:
            mine, events = outages.sort_out(mine, marks.get(key, []), marks.get(outages.machine_key(it["target"]), []), now)
        else:
            events = outages.from_samples([(ts, bool(up)) for ts, up in silent.get(key, [])], now)
        fig = _figures([cell.get((key, s)) for s in slots], _run_cells(mine, slots, width), slots)
        if fig is None:
            continue
        lt, seen_down = last.get(key), max((ts for ts, up in silent.get(key, []) if not up), default=None)
        out.append({**it, **_outages(fig, events, pulsed, days <= SAMPLE_DAYS, seen_down), **fig,
                    "last": {"ts": lt[0], "up": lt[1]} if lt else None,
                    **({"off": True} if it["kind"] == "machine" and it["target"] in off else {})})
    out += _never_read(off, {x["key"] for x in out}, slots)
    out.sort(key=lambda x: (x["uptime"], x["kind"], (x["label"] or "").lower()))
    return {"days": days, "step": "hour" if days == 1 else "day", "items": out}


def sampled_series(db_path: str | Path, prefix: str, hours: int, now: float | None = None) -> list[list[int]]:
    """[[time, items that answered, items sampled], ...] of the last `hours` for the keys starting with `prefix`, one per collection, oldest first."""
    now = now or time.time()
    with _db(db_path) as db:
        rows = db.execute("SELECT ts, SUM(up), COUNT(*) FROM avail_samples WHERE key LIKE ? AND ts >= ? GROUP BY ts ORDER BY ts",
                          (prefix + "%", int(now - min(max(int(hours), 1), SAMPLE_DAYS * 24) * 3600))).fetchall()
    return [list(r) for r in rows]


def reach_series(db_path: str | Path, hours: int, now: float | None = None) -> list[list[int]]:
    """The machines that answered per collection (the figures behind the « Reachable » and « Unreachable » tiles of the Machines page)."""
    return sampled_series(db_path, "machine:", hours, now)


def service_series(db_path: str | Path, hours: int, now: float | None = None) -> list[list[int]]:
    """The services whose backend answered per collection (the figures behind the tiles of the Services page)."""
    return sampled_series(db_path, "svc:", hours, now)
