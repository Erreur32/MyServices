"""MyServices restarted: how long it was stopped and why, said once as an event of the history (Historique).

While it runs, the pulse writes a heartbeat every pass (alive.json: time, version); a clean stop (docker stop, compose down, the
host shutting down) writes it a last time with « clean ». At the next start, restart_event() compares it with now: the stop lasted
from the last heartbeat to now, the host itself restarted when it booted after that heartbeat (/proc/uptime is the host's: one kernel
for the container and the machine), and a changed version is an update. The minutes in between stay « no reading » in Availability.
"""
from __future__ import annotations

import json
import time
from datetime import datetime
from pathlib import Path

from msv.core.plural import plural

KIND = "myservices_redemarre"


def beat(path: Path, version: str | None, clean: bool = False, now: float | None = None) -> None:
    """The heartbeat: written at every pulse pass and once more when stopping (clean)."""
    doc = {"ts": now or time.time(), "version": version or "", "clean": clean}
    tmp = path.with_suffix(".tmp")
    try:
        tmp.write_text(json.dumps(doc), encoding="utf-8")
        tmp.replace(path)
    except OSError:
        pass   # a convenience: a full disk must not stop the server


def last_beat(path: Path) -> dict | None:
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return doc if isinstance(doc, dict) and isinstance(doc.get("ts"), (int, float)) else None


def host_uptime() -> float | None:
    """Seconds since the host booted (the container shares its kernel)."""
    try:
        return float(Path("/proc/uptime").read_text().split()[0])
    except (OSError, ValueError, IndexError):
        return None


def _duration(s: float) -> str:
    m = round(s / 60)
    if m < 1:
        return plural(max(1, round(s)), "seconde")
    if m < 120:
        return plural(m, "minute")
    return plural(round(m / 60), "heure")


def restart_event(prev: dict | None, now: float, uptime: float | None, version: str | None, host: str) -> dict | None:
    """The event of this start, or None without an earlier heartbeat (first start of an install)."""
    if not prev:
        return None
    stopped = max(0.0, now - prev["ts"])
    rebooted = uptime is not None and now - uptime > prev["ts"]
    bits = [f"arrêté {_duration(stopped)}", f"la machine {host} a redémarré" if rebooted else "conteneur relancé"]
    if version and prev.get("version") and prev["version"] != version:
        bits.append(f"mis à jour {prev['version']} → {version}")
    if not prev.get("clean"):
        bits.append("arrêt brutal (sans arrêt propre)")
    return {"ts": datetime.fromtimestamp(now).astimezone().isoformat(timespec="seconds"), "kind": KIND, "key": "_myservices",
            "label": "MyServices", "machine": host, "target": None, "detail": ", ".join(bits)}
