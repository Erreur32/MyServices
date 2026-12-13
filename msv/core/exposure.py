"""Whether an NPM host can be reached from the Internet at all, and the « to check » points an admin accepted.

- dns_lan: the Cloudflare connector knows every record of its zones. A name whose records are DNS only and point to private addresses, or that has
  no record at all in a zone Cloudflare serves, answers nothing from the Internet: a host without access list is then not « open », only
  reachable from the local network. Nothing is resolved here: only what the connector read (it keeps whether an address is private, never the address).
- accepted: a point of « to check » the admin said is normal (services-meta.json, under the host's first domain, {check: signature}). It holds
  while the host stays the same (type, target, domains: signature()); when one of them changes, the point shows again.
- cloudflare_names: the records that lead to a followed machine or to the Internet link, matched by the fingerprint of their address
  (msv.core.address_print), CNAME chains followed inside the account's zones; for the DNS card of a machine's Network tab.
"""
from __future__ import annotations

# The points an admin may accept: settings and names. An outage (down, kuma), a certificate about to expire (cert) and the cleanup points
# (pause, obsolete) are facts of the moment or have their own action: never accepted for good.
ACCEPTABLE = ("open", "ssl", "tls", "closed", "dns", "dnsname", "dnsdiff", "dnslan", "dnsblock", "http", "nginx", "ip", "unident")
MAX_RECORDS = 1000   # connectors.cloudflare.MAX_RECORDS: a zone with more records was read in part, so a missing name proves nothing


def cloudflare_zones(services_status: list[dict] | None) -> list[dict]:
    """The Cloudflare zones whose records were read, once each, from the connector cards of the collection."""
    seen: dict[str, dict] = {}
    for c in services_status or []:
        for z in ((c.get("cloudflare") or {}).get("zones") or []) if isinstance(c, dict) else []:
            dns = z.get("dns") if isinstance(z, dict) else None
            if isinstance(dns, dict) and isinstance(dns.get("records"), list) and z.get("name"):
                seen.setdefault(str(z["name"]).lower(), z)
    return list(seen.values())


def _zone_of(name: str, zones: list[dict]) -> dict | None:
    """The most precise zone serving this name."""
    found = [z for z in zones if name == str(z["name"]).lower() or name.endswith("." + str(z["name"]).lower())]
    return max(found, key=lambda z: len(str(z["name"])), default=None)


def _records(name: str, zone: dict) -> list[dict]:
    """The records answering for this name: its own, else the closest wildcard of the zone."""
    records = zone["dns"]["records"]
    own = [r for r in records if str(r.get("name") or "").lower() == name]
    if own:
        return own
    labels, top = name.split("."), str(zone["name"]).lower()
    for i in range(1, len(labels)):
        parent = ".".join(labels[i:])
        wild = [r for r in records if str(r.get("name") or "").lower() == "*." + parent]
        if wild:
            return wild
        if parent == top:
            break
    return []


def _name_lan(name: str, zones: list[dict]) -> str | None:
    """« private », « none » or None (public, or not known) for one name."""
    zone = _zone_of(name.lower().rstrip("."), zones)
    if zone is None:
        return None
    found = _records(name.lower().rstrip("."), zone)
    if not found:
        return "none" if (zone["dns"].get("total") or 0) <= MAX_RECORDS else None
    return "private" if all(r.get("private") and not r.get("proxied") for r in found) else None


def dns_lan(domains: list[str] | None, zones: list[dict]) -> str | None:
    """« private » (every name points to a private address), « none » (no record: nothing answers from the Internet), or None when one name
    is public or not in a Cloudflare zone (then nothing is known, and the host keeps its « open » question)."""
    got = [_name_lan(d, zones) for d in domains or []]
    if not got or None in got:
        return None
    return "private" if "private" in got else "none"


def signature(r: dict) -> str:
    """What makes a host the same one for an accepted point: its type, its target and its domains."""
    return f'{r.get("type")}|{r.get("ip")}:{r.get("port")}|{",".join(sorted(str(d).lower() for d in r.get("domains") or []))}'


def accepted_of(r: dict, entry: dict | None) -> list[str]:
    """The points of this host the admin accepted, as long as the host is the same."""
    got = (entry or {}).get("accepted")
    if not isinstance(got, dict):
        return []
    sig = signature(r)
    return sorted(k for k, v in got.items() if k in ACCEPTABLE and v == sig)


def mark(rows: list[dict], services_status: list[dict] | None) -> None:
    """dns_lan on every enabled NPM proxy host whose names cannot be reached from the Internet (in place)."""
    zones = cloudflare_zones(services_status)
    for r in rows:
        r.pop("dns_lan", None)
        if zones and r.get("type") == "proxy" and (v := dns_lan(r.get("domains"), zones)):
            r["dns_lan"] = v


MAX_HOPS = 5   # CNAME after CNAME: a longer chain (or a loop) leads nowhere known


def _lead(r: dict, zones: list[dict], known: dict[str, str], hops: int = 0) -> str | None:
    """What a record leads to among the known addresses (a machine's address, or « wan »): an A or AAAA by its fingerprint, a CNAME by its target."""
    to = r.get("to")
    if not isinstance(to, str):
        return None
    if r.get("type") != "CNAME":
        return known.get(to)
    zone = _zone_of(to, zones)
    if zone is None or hops >= MAX_HOPS:
        return None
    return next((x for x in (_lead(t, zones, known, hops + 1) for t in _records(to, zone)) if x), None)


def cloudflare_names(zones: list[dict], known: dict[str, str]) -> list[dict]:
    """The Cloudflare records that lead to a known address, for a machine's Network tab: {name, type, proxied, to, via (the CNAME target)}.
    `known` maps the fingerprint of an address (msv.core.address_print) to what it is: a followed machine's address, or « wan » for the
    Internet link. A record leading elsewhere is left out: its address is not known here, and never kept."""
    out = []
    for z in zones:
        for r in z["dns"]["records"]:
            name = str(r.get("name") or "").lower()
            if name and (to := _lead(r, zones, known)):
                out.append({"name": name, "type": r.get("type"), "proxied": r.get("proxied") is True, "to": to,
                            **({"via": r["to"]} if r.get("type") == "CNAME" else {})})
    return out
