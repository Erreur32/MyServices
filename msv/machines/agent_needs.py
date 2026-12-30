"""What the Linux agent of a machine can stop reading, told in the answer to each report (« skip »).

The agent reads the machine; an application is read when a connector asks for it. A reading stops only when nothing uses it, or when a connector
that answered at the last collection gives as much; it starts again at the next report once that is no longer true.
  dns       no AdGuard Home or « local DNS » connector is set on that machine
  npm       no Nginx Proxy Manager connector is read by that agent
  pve       the Proxmox VE connector of that host answers
  fail2ban  BanviewR answers and follows that machine
An agent older than 25 ignores the list and keeps reading everything.
"""
from __future__ import annotations

import time
from datetime import datetime

from msv.api.api_link import machine_ip
from msv.machines.matching import norm_name

AGENT_DIR = "/opt/myservices-agent/"   # DIR of agent/install.sh: the npm-api.sh it set there is erased with the right to read NPM
DATA_MAX_AGE = 2 * 3600   # s: past this, the last collection no longer proves that a connector answers


def _answers(row: dict, connector: str) -> bool:
    return row.get("connector") == connector and bool(row.get("ok")) and not row.get("stale")


def _recent(data: dict, now: float) -> bool:
    try:
        return now - datetime.fromisoformat(str(data.get("generated"))).timestamp() < DATA_MAX_AGE
    except ValueError:
        return False


def _asks_dns(c: dict, ip: str) -> bool:
    return c.get("type") == "dns-agent" and c.get("ip") == ip or c.get("type") == "adguard" and not c.get("url") and ip in (c.get("ip"), c.get("agent"))


def _followed(data: dict) -> set[str]:
    """The fail2ban instances BanviewR just read: it writes each jail « instance/jail »."""
    return {norm_name(str(j).split("/")[0]) for r in data.get("security") or [] if _answers(r, "banviewr") for j in r.get("jails") or [] if "/" in str(j)}


def skip(ip: str, names: list, connectors: list[dict], data: dict | None, now: float | None = None) -> list[str]:
    """The readings to stop on the machine of this address. names: what it is called (its own host name, its name here); data: data.json."""
    out = []
    if not any(_asks_dns(c, ip) for c in connectors):
        out.append("dns")
    if not any(c.get("type") == "npm" and c.get("agent") == ip for c in connectors):
        out.append("npm")
    if data and _recent(data, time.time() if now is None else now):
        if any(_answers(r, "proxmox") and not r.get("via") and machine_ip(r) == ip for r in data.get("virtualization") or []):
            out.append("pve")
        if _followed(data) & ({norm_name(n) for n in names} - {None}):
            out.append("fail2ban")
    return out


def unused(skipped: list[str]) -> list[str]:
    """The root rights a machine can take back, out of what its agent leaves. Not Fail2ban: the agent reads it again when BanviewR is silent."""
    return [w for w in skipped if w != "fail2ban"]


def npm_reader(ip: str, connectors: list[dict], data: dict | None, now: float | None = None) -> str | None:
    """The connector that reads the NPM of this machine in place of its agent and answered at the last collection: only then is the right of
    the agent offered to be taken back. None as long as a connector runs the script the agent installed."""
    npm = [c for c in connectors if c.get("type") == "npm" and not c.get("agent")]
    if not data or not _recent(data, time.time() if now is None else now) or any(str(c.get("api") or "").startswith(AGENT_DIR) for c in npm):
        return None
    answers = {r.get("name") for r in data.get("connectors") or [] if r.get("type") == "npm" and r.get("ok") and not r.get("stale")}
    where = data.get("npm_instances") or {}
    return next((c["name"] for c in npm if c.get("name") in answers and where.get(c["name"]) == ip), None)
