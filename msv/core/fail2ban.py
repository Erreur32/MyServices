"""LogviewR and BanviewR often read the same fail2ban: counted once. Since 2026-12-07 LogviewR reads only logs (BanviewR reads Fail2ban):
a LogviewR row without Fail2ban figures is never a source.

BanviewR reads every fail2ban instance it follows; LogviewR reads the one of its own machine, most often also followed by BanviewR. When a
BanviewR connector was read, the fail2ban figures of LogviewR stay on its card (« f2b_shadow ») but leave the totals, the statistics and the
alerts: nothing is counted twice. LogviewR keeps what is its own (the logs it reads).
"""
from __future__ import annotations

LEAD = "banviewr"
SHADOWED = "logviewr"


def _read(r: dict) -> bool:
    return bool(r.get("ok")) and not r.get("stale")


def mark_overlap(rows: list[dict]) -> None:
    """« f2b_shadow » on each LogviewR card when a BanviewR card was read this time (in place)."""
    lead = next((r for r in rows if r.get("connector") == LEAD and _read(r)), None)
    for r in rows:
        r.pop("f2b_shadow", None)
        if lead and r.get("connector") == SHADOWED:
            r["f2b_shadow"] = lead.get("label") or "BanviewR"


def counted(rows: list[dict] | None) -> list[dict]:
    """The fail2ban sources whose figures count: every one that reads Fail2ban (LogviewR reads only logs since 2026-12-07) but those another
    reads already."""
    return [r for r in rows or [] if not r.get("f2b_shadow") and (r.get("connector") != SHADOWED or "jails" in r)]
