"""Health of a physical disk, from `smartctl -H -A`: the disk's own verdict, its wear, its unreadable sectors.

The verdict alone (PASSED) comes too late: a worn SSD says PASSED until its last days. Pure functions, no command is run here.
"""
from __future__ import annotations

import re

WEAR_WARN, WEAR_CRIT = 80, 95          # % of its life an SSD has used
PACE_WEAR, PACE_DAYS = 50, 548         # half worn, and less than 18 months left at the pace so far: said early, time to buy another one
PACE_HOURS = 1000                      # under this, the pace means nothing
REALLOC_WARN = 10                      # replaced sectors: a few are normal on an old disk
RAW_MAX = 10 ** 6                      # above, the raw value packs several counters: not a number of sectors
NOT_PHYSICAL_RE = re.compile(r"^(zram|ram|loop|nbd|dm-|fd|mmcblk)")   # lsblk calls them « disk », they have no SMART

# Attributes whose normalised VALUE is the life left (100 new, 0 worn out), best first. Read by name: the same number means something else on another brand
LIFE_LEFT = ("Percent_Lifetime_Remain", "Percent_Lifetime_Used", "SSD_Life_Left", "Remaining_Lifetime_Perc", "Media_Wearout_Indicator", "Wear_Leveling_Count")
ATTR_RE = re.compile(r"^\s*(\d{1,3})\s+(\S+)\s+0x[0-9a-f]{4}\s+(\d{1,3})\s+(?:\S+\s+){5}(\d+)", re.I | re.M)   # skipped: worst, threshold, type, updated, when failed
BAD_SECTORS = {187: "uncorrect", 197: "pending", 198: "uncorrect"}
REFUSED_RE = re.compile(r"\bsudo:|a password is required|not allowed to execute", re.I)


def verdict(out: str) -> bool | None:
    """True: PASSED, False: failed, None: the output has no verdict. Only that line counts: the attribute table has a WHEN_FAILED column."""
    for ln in out.splitlines():
        low = ln.lower()
        if "overall-health" in low:      # ATA and NVMe
            return "passed" in low
        if "health status" in low:       # SCSI
            return "ok" in low
    return None


def _nvme(out: str, label: str) -> int | None:
    m = re.search(rf"^{label}:[ \t]+(\d[\d,.]*)", out, re.M)
    return int(re.sub(r"\D", "", m[1])) if m else None


def _ata(out: str) -> dict:
    rows = [(int(i), name, int(value), int(raw)) for i, name, value, raw in ATTR_RE.findall(out)]
    by_name = {name: value for _, name, value, _ in rows}
    raws = {i: raw for i, _, _, raw in rows}
    facts: dict = {"hours": raws.get(9), "temp": raws.get(194, raws.get(190))}
    for name in LIFE_LEFT:
        left = by_name.get(name)
        if left is not None and left <= 100 and (left > 0 or name.startswith("Percent_")):   # 0 elsewhere: a counter the maker left empty
            facts["wear_pct"] = 100 - left
            break
    facts["bad_sectors"] = max((raw for i, name, _, raw in rows if i in BAD_SECTORS and BAD_SECTORS[i] in name.lower() and raw < RAW_MAX), default=0)
    facts["replaced"] = next((raw for i, name, _, raw in rows if i == 5 and "realloc" in name.lower() and raw < RAW_MAX), 0)
    return facts


def facts_of(out: str) -> dict:
    """What the attributes say, only what is known: hours, temp, wear_pct, bad_sectors, replaced."""
    if "Percentage Used:" in out:
        facts = {"hours": _nvme(out, "Power On Hours"), "temp": _nvme(out, "Temperature"), "wear_pct": _nvme(out, "Percentage Used"),
                 "bad_sectors": _nvme(out, "Media and Data Integrity Errors")}
    else:
        facts = _ata(out) if ATTR_RE.search(out) else {}
    return {k: v for k, v in facts.items() if v is not None}


def days_left(wear: int | None, hours: int | None) -> int | None:
    """Days of running left if the disk keeps wearing as it did so far; None when it is too new to say."""
    if not wear or not hours or hours < PACE_HOURS:
        return None
    return max(0, round(hours / 24 * (100 - wear) / wear))


def judge(disk: dict) -> dict:
    """Adds `level` (ok, warn, crit), and `days_left` when the wear makes it matter."""
    wear, left = disk.get("wear_pct") or 0, days_left(disk.get("wear_pct"), disk.get("hours"))
    soon = wear >= PACE_WEAR and left is not None and left <= PACE_DAYS
    if soon:
        disk["days_left"] = left
    if disk["failed"] or wear >= WEAR_CRIT:
        disk["level"] = "crit"
    elif soon or wear >= WEAR_WARN or disk.get("bad_sectors") or (disk.get("replaced") or 0) >= REALLOC_WARN:
        disk["level"] = "warn"
    else:
        disk["level"] = "ok"
    return disk


def read_disk(device: str, out: str) -> dict | None:
    """One disk from the output of smartctl; None when it has no verdict (no SMART, or sudo refused)."""
    passed = verdict(out)
    return None if passed is None else judge({"device": device, "healthy": passed, "failed": not passed, **facts_of(out)})


def refused(out: str) -> bool:
    return bool(REFUSED_RE.search(out))


def targets(out: str) -> list[str]:
    """Disks to ask, from the list of lsblk: an NVMe namespace (nvme0n1) is asked through its controller (nvme0), virtual ones are left out."""
    seen: list[str] = []
    for dev in out.split():
        m = re.match(r"^(nvme\d+)n\d+$", dev)
        target = m.group(1) if m else dev
        if target not in seen and re.fullmatch(r"[A-Za-z0-9_-]{1,32}", target) and not NOT_PHYSICAL_RE.match(target):
            seen.append(target)
    return seen


def full_allowed(rules: str, target: str) -> bool:
    """The sudo rules of the account (`sudo -n -l`) let it read the attributes of this disk, not only the verdict."""
    return bool(re.search(r"NOPASSWD:\s+ALL\b", rules) or re.search(rf"smartctl\s+-H\s+-A\s+/dev/{re.escape(target)}(?![\w-])", rules))
