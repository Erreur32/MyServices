"""What each Linux agent was asked to read of the backup folders, so that a folder just followed (or just allowed on the machine) is « not read
yet » instead of « refused ». The agent scans with the request of the server's previous answer: a report shows the folders told one report before.

Only the server decides what is asked, and only the machine decides what is allowed (/etc/myservices-agent/backup-dirs): nothing here widens it."""
from __future__ import annotations

import hashlib
import json
import os
import re
import threading
from pathlib import Path

from msv.core.config import CFG

DEFAULT_DIRS = ("/home/backup", "/var/backups", "/backup", "/backups")   # always allowed (install.sh, BACKUP_DEFAULT_DIRS of agent.py)
MAX_DIRS = 200   # folders kept of what an agent says: its report is not trusted to be short
_lock = threading.Lock()


def _path() -> Path:
    return Path(CFG["state_dir"]) / "agent-backup-reads.json"


def _load() -> dict:
    try:
        data = json.loads(_path().read_text(encoding="utf-8"))
    except (OSError, ValueError, KeyError):
        return {}
    return data if isinstance(data, dict) else {}


def digest(loc: dict) -> str:
    return hashlib.sha256(json.dumps(loc, sort_keys=True).encode()).hexdigest()[:12]


def _own_dirs(report: dict | None) -> list[str] | None:
    """The folders the agent says its machine allows besides the default ones; None when it does not say."""
    from msv.machines.agents import raw_options
    found = raw_options(report).get("backupDirs")
    return sorted({d for d in found if isinstance(d, str)})[:MAX_DIRS] if isinstance(found, list) else None


def outside(report: dict | None, path: str) -> bool:
    """True when the machine surely does not allow this folder: waiting for its next report would change nothing."""
    own = _own_dirs(report)
    if own is None:
        return False
    kept = re.split(r"[*?\[]", path, maxsplit=1)[0]   # the folder before the wildcards
    return not any((kept.rstrip("/") + "/").startswith(d.rstrip("/") + "/") for d in (*DEFAULT_DIRS, *own))


def unread(ip: str, locs: dict) -> set[str]:
    """The keys of the followed folders that the last report of this agent could not show yet. Empty for a machine never noted (Windows, SSH)."""
    rec = _load().get(ip)
    read = rec.get("read") if isinstance(rec, dict) else None
    return {k for k, loc in locs.items() if read.get(k) != digest(loc)} if isinstance(read, dict) else set()


def note(ip: str, report: dict, got: dict, locs: dict) -> bool:
    """Keep what this report could show (`got`: the folders it did read) and what its answer asks. True when the agent must read again at its next
    run although the request is the same: its machine allows other folders than before and one it may now read is missing."""
    own = _own_dirs(report)
    with _lock:
        data = _load()
        rec = data.get(ip) if isinstance(data.get(ip), dict) else {}
        told, same = rec.get("told"), "dirs" in rec and rec["dirs"] == own
        if not isinstance(told, dict):   # first report noted: what it shows was asked before
            told = {k: digest(loc) for k, loc in locs.items()}
        read = told if same else {k: v for k, v in told.items() if k in got}
        new = {"dirs": own, "told": {k: digest(loc) for k, loc in locs.items()}, "read": read}
        if new != rec:   # most reports change nothing: nothing written
            data[ip] = new
            path = _path()
            try:
                path.parent.mkdir(parents=True, exist_ok=True)
                tmp = path.with_suffix(".tmp")
                tmp.write_text(json.dumps(data), encoding="utf-8")  # NOSONAR S2083: path from the config, never from a request
                os.replace(tmp, path)  # NOSONAR S2083: same path from the config
            except OSError:
                pass   # not kept: the folder is said refused until the next scan, as before
    return not same and any(k not in got and not outside(report, str(loc.get("path") or "")) for k, loc in locs.items())
