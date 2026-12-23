"""Secondary ports: a container reached through a domain keeps working when another of its ports goes silent.

A row is « secondary » when it has no domain, its container has another row behind a followed NPM domain on the same machine, and its port is
not vital by nature. Silent, it makes its service « to watch », not down. The mark depends on the rows only, never on their state: the pulse
may change a state between two collections. Readers: watcher.status, tile_history, the machine count (myservices) and front lib/status.ts."""

# Ports that are the very role of a service, whatever web page it also has: SSH, mail, DNS, web, file shares, VPN, databases, MQTT, Wazuh agents
VITAL_PORTS = frozenset((22, 25, 53, 80, 110, 143, 443, 445, 465, 587, 853, 993, 995, 1194, 1514, 1515, 1883, 2049, 3306, 5432, 6379, 8883, 51820))


def _container(r: dict) -> tuple[str, str] | None:
    s = r.get("service") or {}
    where = r.get("machine") or r.get("host_ip") or r.get("ip")
    return (where, str(s["name"]).lower()) if where and s.get("kind") == "docker" and s.get("name") else None


def _main(r: dict) -> bool:
    """A row people reach the service by: an NPM proxy host, enabled and not paused."""
    return r.get("type") == "proxy" and bool(r.get("enabled")) and bool(r.get("domains")) and not r.get("paused")


def mark(rows: list[dict]) -> None:
    """Sets « secondary » on the rows that are."""
    mains = {_container(r) for r in rows if _main(r)} - {None}
    for r in rows:
        if (r.get("type") == "local" and not r.get("domains") and not r.get("vhost_domains")
                and r.get("port") not in VITAL_PORTS and _container(r) in mains):
            r["secondary"] = True


def silent(r: dict) -> bool:
    """A secondary port that does not answer."""
    return bool(r.get("secondary")) and (r.get("backend") or {}).get("up") is False
