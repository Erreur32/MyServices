"""Secondary ports: a service reached through a domain keeps working when another of its ports goes silent.

Automatic: a row is « secondary » when it has no domain, its container has another row behind a followed NPM domain on the same machine, and its
port is not vital by nature. The role set by hand in the service settings (services-meta.json « port_roles ») wins, for any service. Silent, a
secondary port makes its service « to watch », not down. The mark depends on the rows and settings only, never on a state: the pulse may change
one between two collections. Readers: watcher.status, tile_history, the machine count (myservices) and front lib/status.ts."""

SECONDARY = "secondary"
# Ports that are the very role of a service, whatever web page it also has: SSH, mail, DNS, web, file shares, VPN, databases, MQTT, Wazuh agents
VITAL_PORTS = frozenset((22, 25, 53, 80, 110, 143, 443, 445, 465, 587, 853, 993, 995, 1194, 1514, 1515, 1883, 2049, 3306, 5432, 6379, 8883, 51820))


def role_key(r: dict) -> str:
    """Where the role of a row is kept: its first domain (several sites may share one address), else « ip:port »."""
    return r["domains"][0] if r.get("domains") else f'{r.get("ip")}:{r.get("port")}'


def _container(r: dict) -> tuple[str, str] | None:
    s = r.get("service") or {}
    where = r.get("machine") or r.get("host_ip") or r.get("ip")
    return (where, str(s["name"]).lower()) if where and s.get("kind") == "docker" and s.get("name") else None


def _main(r: dict) -> bool:
    """A row people reach the service by: an NPM proxy host, enabled, not paused nor set secondary by hand."""
    return (r.get("type") == "proxy" and bool(r.get("enabled")) and bool(r.get("domains")) and not r.get("paused")
            and r.get("port_role") != SECONDARY)


def _beside(r: dict, mains: set) -> bool:
    """The automatic rule: a port without domain, not vital, of a container reached by one of the main rows."""
    return (r.get("type") == "local" and not r.get("domains") and not r.get("vhost_domains")
            and r.get("port") not in VITAL_PORTS and _container(r) in mains)


def _put(r: dict, field: str, value) -> None:
    if value:
        r[field] = value
    else:
        r.pop(field, None)


def mark(rows: list[dict], roles: dict | None = None) -> None:
    """Sets « port_role » (chosen by hand) and « secondary » on the rows, and removes them from the others."""
    for r in rows:
        _put(r, "port_role", (roles or {}).get(role_key(r)))
    mains = {_container(r) for r in rows if _main(r)} - {None}
    for r in rows:
        role = r.get("port_role")
        _put(r, SECONDARY, role == SECONDARY if role else _beside(r, mains))


def silent(r: dict) -> bool:
    """A secondary port that does not answer."""
    return bool(r.get("secondary")) and (r.get("backend") or {}).get("up") is False
