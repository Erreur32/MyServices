"""The outages of Availability, told apart: a real outage, a restart, a stop that was planned.

The runs of availability.py (key, t0, t1, up) are gathered into outages: runs of the same state with nothing else in between (MyServices
stopped for a while splits a run in two, not the outage). Each one is then one of:
  down      it did not answer: counted
  restart   the machine booted during it (watcher.restarts) or someone said so, and it lasted RESTART_MAX at most: counted as up, shown apart.
            Longer than that the machine was switched off, whatever its boot time says: an outage
  planned   someone said it was planned: left out of the time watched, neither up nor down
What people say is kept as spans in avail_marks, and read when the report is made: nothing is rewritten, so a mark can be taken back. A mark
on a machine also holds for its services, whose ports fall silent and come back a little apart.
"""
from __future__ import annotations

import sqlite3

DOWN, UP, REBOOT, PLANNED = 0, 1, 2, 3   # state of a run; PLANNED only exists in a report, never in the base
KINDS = {DOWN: "down", REBOOT: "restart", PLANNED: "planned"}
MARKS = {"planned": PLANNED, "restart": REBOOT}
RESTART_MAX = 1800   # s: no answer for longer is not a mere restart
SLACK = 180   # s around a mark of the machine, for its services
OPEN_FOR = 600   # s: an outage whose last pulse is this fresh is still going on
LISTED = 50   # outages sent per thing, the latest

Run = tuple[int, int, int]
Mark = tuple[int, int, int]   # t0, t1, state

SCHEMA = """
CREATE TABLE IF NOT EXISTS avail_marks (key TEXT NOT NULL, t0 INTEGER NOT NULL, t1 INTEGER NOT NULL, kind TEXT NOT NULL, by TEXT, at INTEGER NOT NULL,
  PRIMARY KEY (key, t0)) WITHOUT ROWID;
"""


def _gather(runs: list[Run]) -> list[list[Run]]:
    """The runs without an answer, those of one outage together."""
    out: list[list[Run]] = []
    before = UP
    for r in runs:
        if r[2] != UP:
            if r[2] == before:
                out[-1].append(r)
            else:
                out.append([r])
        before = r[2]
    return out


def _said(t0: int, t1: int, marks: list[Mark], slack: int = 0) -> int | None:
    return next((state for a, b, state in marks if a - slack <= t1 and b + slack >= t0), None)


def _state(group: list[Run], marks: list[Mark], machine_marks: list[Mark]) -> tuple[int, bool]:
    """(what this outage is, whether the mark of its machine says so)"""
    t0, t1 = group[0][0], group[-1][1]
    own = _said(t0, t1, marks)
    said = own if own is not None else _said(t0, t1, machine_marks, SLACK)
    state = group[0][2] if said is None else said
    if state == REBOOT and t1 - t0 > RESTART_MAX:
        state = DOWN
    return state, own is None and said is not None


def sort_out(runs: list[Run], marks: list[Mark], machine_marks: list[Mark], now: float) -> tuple[list[Run], list[dict]]:
    """The runs with their final state, and the outages, oldest first: {t0, t1, s (seconds without an answer), kind, open, machine}."""
    final = {r[0]: r for r in runs}
    events = []
    for g in _gather(runs):
        state, from_machine = _state(g, marks, machine_marks)
        for t0, t1, _ in g:
            final[t0] = (t0, t1, state)
        events.append({"t0": g[0][0], "t1": g[-1][1], "s": sum(t1 - t0 for t0, t1, _ in g), "kind": KINDS[state],
                       "open": g[-1] == runs[-1] and now - g[-1][1] < OPEN_FOR, "machine": from_machine})
    return [final[r[0]] for r in runs], events


def from_samples(samples: list[tuple[int, bool]], now: float) -> list[dict]:
    """The outages of a thing no pulse follows (an Uptime Kuma probe), from its collections: each lasts until the next reading that answers."""
    out: list[dict] = []
    was_up = True
    for ts, up in samples:
        if not up and was_up:
            out.append({"t0": ts, "t1": ts, "s": 0, "kind": "down", "open": False, "machine": False})
        if out and not (up and was_up):
            out[-1].update(t1=ts, s=ts - out[-1]["t0"])
        was_up = up
    if out and not was_up:
        out[-1]["open"] = now - out[-1]["t1"] < 2 * 3600
    return out


def read_marks(db: sqlite3.Connection) -> dict[str, list[Mark]]:
    out: dict[str, list[Mark]] = {}
    for key, t0, t1, kind in db.execute("SELECT key, t0, t1, kind FROM avail_marks ORDER BY key, t0"):
        out.setdefault(key, []).append((t0, t1, MARKS.get(kind, DOWN)))
    return out


def machine_key(target: str | None) -> str:
    """« 10.0.0.2:80 » -> « machine:10.0.0.2 », the machine a service is on."""
    return "machine:" + (target or "").rpartition(":")[0]


def write_mark(db: sqlite3.Connection, key: str, t0: int, t1: int, kind: str | None, by: str, now: float) -> None:
    """Says what an outage was (planned, restart), or takes it back (None). Raises ValueError with what is wrong."""
    if kind is not None and kind not in MARKS:
        raise ValueError("genre inconnu : planned ou restart")
    if t1 < t0:
        raise ValueError("fin avant le début")
    if kind == "restart" and t1 - t0 > RESTART_MAX:
        raise ValueError("trop long pour un redémarrage : 30 minutes au plus")
    if not db.execute("SELECT 1 FROM avail_runs WHERE key = ? AND up != 1 AND t0 <= ? AND t1 >= ?", (key, t1, t0)).fetchone():
        raise ValueError("coupure introuvable")
    db.execute("DELETE FROM avail_marks WHERE key = ? AND t0 <= ? AND t1 >= ?", (key, t1, t0))
    if kind:
        db.execute("INSERT INTO avail_marks (key, t0, t1, kind, by, at) VALUES (?, ?, ?, ?, ?, ?)", (key, t0, t1, kind, by, int(now)))
