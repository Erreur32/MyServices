"""French singular or plural chosen from a count, instead of the lazy « appareil(s) »: 0 and 1 take the singular, more than 1 the plural.

Shared by msv/ and connectors/ (same rule as plural() in front/src/lib/summary.ts)."""
from __future__ import annotations


def is_plural(n: object) -> bool:
    """True when a count takes the plural; a value that is no number (« ? », None) is read as several."""
    try:
        return abs(float(n)) > 1
    except (TypeError, ValueError):
        return True


def agree(n: object, one: str, many: str | None = None) -> str:
    """The word alone agreed with n: agree(3, "lu") gives « lus »; many for an irregular form (« canal », « canaux »)."""
    if not is_plural(n):
        return one
    return many if many is not None else one + "s"


def plural(n: object, one: str, many: str | None = None) -> str:
    """The count and its word: plural(1, "appareil") gives « 1 appareil », plural(3, "appareil") « 3 appareils »."""
    return f"{n} {agree(n, one, many)}"
