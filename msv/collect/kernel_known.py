"""Kernel messages marked as known and harmless by the user (Machines: « Always ignore » on a kernel line, or the machine's settings).

A known message is kept as a pattern: the journal line without its time, host and « kernel: », every run of digits (with the hex
letters around it) replaced by « # », spaces collapsed. A kernel line is known when its own pattern holds one of the stored ones,
case ignored: the same firmware message at another boot, on another GPE number or with another table date still matches, a disk
or memory error never does (its words differ).
"""
import re

MAX_KNOWN = 50   # patterns per list (one machine, or every machine)
MIN_LEN, MAX_LEN = 8, 200   # a pattern shorter than this would hide too much (« error # »)

_HEX_RUN = re.compile(r"[0-9a-fx]+", re.I)   # a run of hex letters (and the x of 0x): with a digit in it, a number, an address, a version or a date
_SPACES = re.compile(r"\s+")


def pattern(text: str) -> str:
    """The stable part of a kernel line (or of a pattern typed by hand): what is stored and compared."""
    t = str(text or "").strip()
    at = t.find("kernel:")   # « déc. 07 16:05:28 host kernel: » : the time and host change, the message does not
    msg = t if at < 0 else t[at + 7:]
    return _SPACES.sub(" ", _HEX_RUN.sub(lambda m: "#" if any(c.isdigit() for c in m.group()) else m.group(), msg)).strip()[:MAX_LEN]


def matcher(known) -> "callable":
    """A test « is this kernel line known? » for a list of patterns (stored ones are already patterns, typed ones are made so)."""
    pats = [p.casefold() for p in (pattern(k) for k in known or ()) if len(p) >= MIN_LEN]
    if not pats:
        return lambda _line: False
    return lambda line: any(p in pattern(line).casefold() for p in pats)


def clean(items) -> list[str]:
    """A list of patterns as saved: each made a pattern, long enough, no repeats, MAX_KNOWN at most. ValueError says what is wrong."""
    if not isinstance(items, list) or any(not isinstance(x, str) for x in items):
        raise ValueError("messages noyau connus : une liste de textes")
    out = list(dict.fromkeys(p for p in (pattern(x) for x in items) if p))
    if short := [p for p in out if len(p) < MIN_LEN]:
        raise ValueError(f"message noyau connu trop court (il cacherait trop de choses) : « {short[0]} »")
    if len(out) > MAX_KNOWN:
        raise ValueError(f"messages noyau connus : {MAX_KNOWN} au plus")
    return out
