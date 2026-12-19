"""Updates of the whole network in one answer, for the MCP tools and the REST API: MyServices itself, system packages of each machine,
MyServices agents, container images, services read by a connector (Hermes, Ollama) and programs installed by hand.

Nothing is asked here: every value comes from what the tasks already produced (data.json, health/stats.json, the agents' database,
the last release check). The admin's choices on programs installed by hand apply (a version ignored, a row hidden), as on the page.
"""
from __future__ import annotations

from msv.collect import installed

SECTIONS = ("myservices", "machines", "agents", "containers", "services", "tools")
TOOL_STATES = ("maj", "ok", "unknown", "err", "absent", "owner")


def _machine(h: dict) -> tuple[str, str | None]:
    """« nas · 10.0.0.2 » -> (nas, 10.0.0.2)."""
    name, _, ip = str(h.get("name") or h.get("id") or "?").partition(" · ")
    return name, ip or None


def machines(hosts: list[dict]) -> list[dict]:
    """Machines with system packages waiting or a restart required (Linux: apt and the like)."""
    out = []
    for h in hosts:
        apt = h.get("apt") or {}
        n, reboot = apt.get("upgradable") or 0, bool(h.get("reboot_required"))
        if not (n or reboot):
            continue
        name, ip = _machine(h)
        out.append({"machine": name, "ip": ip, "packages": n, "security": apt.get("security"),
                    "sample": [str(s)[:60] for s in (apt.get("sample") or [])[:10]], "reboot_required": reboot,
                    "reachable": bool(h.get("reachable")), "read_at": h.get("read_at")})
    return sorted(out, key=lambda x: (-(x["security"] or 0), -x["packages"], x["machine"].casefold()))


def agents(rows: list[dict]) -> list[dict]:
    """MyServices agents (not revoked) older than the script the server hands out."""
    return [{"machine": a.get("name"), "ip": a.get("ip"), "kind": a.get("kind"), "version": a.get("version"), "latest": a.get("latest_version"),
             "auto_update": bool(a.get("auto_update")), "update_requested": bool(a.get("update_requested")), "stuck": bool(a.get("update_stuck")), "refused": a.get("updates") is False,
             "state": a.get("state")}
            for a in rows if not a.get("revoked") and a.get("outdated")]


def containers(data: dict) -> list[dict]:
    """Containers whose image has a newer version, as told by the container tools (Dockhand, Dozzle, Portainer, Arcane)."""
    out = [row for c in data.get("containers") or [] if c.get("ok") and not c.get("stale") and not c.get("links_only")
           for row in _tool_container_updates(c)]
    return sorted(out, key=lambda x: (str(x["machine"]).casefold(), x["container"].casefold()))


def _tool_container_updates(c: dict) -> list[dict]:
    """The containers with a newer image in each environment of one container tool."""
    out = []
    for env in c.get("environments") or []:
        for u in env.get("updates") or []:
            if name := str(u.get("container") or "")[:80]:
                out.append({"container": name, "image": str(u.get("image") or "")[:120] or None,
                            "machine": env.get("name") or env.get("host"), "source": c.get("name")})
    return out


def services(data: dict, latest: dict) -> list[dict]:
    """Services read by a connector that knows its GitHub repository (installed.CONNECTOR_REPOS): version in use and latest release."""
    out = []
    for c in data.get("connectors") or []:
        repo = installed.CONNECTOR_REPOS.get(str(c.get("type")))
        if not repo:
            continue
        rel = latest.get(repo) or {}
        out.append({"service": c.get("name"), "type": c.get("type"), "version": c.get("version"), "latest": rel.get("version"),
                    "url": rel.get("url"), "repo": repo, "update": installed.newer(rel.get("version"), c.get("version"))})
    return out


def tool_rows(hosts: list[dict], prefs: dict, include_hidden: bool = False) -> list[dict]:
    """Every program installed by hand, machine by machine, with its state once the admin's choices apply (« maj » first)."""
    out = []
    for h in hosts:
        if not (h.get("tools") or {}).get("available"):
            continue
        name, ip = _machine(h)
        for i in h["tools"].get("items") or []:
            row = _tool_row(name, ip, h.get("id"), i, prefs)
            if include_hidden or not row["hidden"]:
                out.append(row)
    rank = {s: n for n, s in enumerate(TOOL_STATES)}
    return sorted(out, key=lambda x: (rank.get(x["state"], 9), x["machine"].casefold(), str(x["label"]).casefold()))


def _tool_row(name: str, ip: str, host_id, i: dict, prefs: dict) -> dict:
    """One program of one machine, as tool_rows gives it."""
    row = installed.row_key(host_id, i)
    return {"machine": name, "ip": ip, "host_id": host_id, "key": i.get("key"), "label": i.get("label"), "kind": i.get("kind"),
            "path": i.get("path"), "version": i.get("version"), "version_from": i.get("version_from") or "run", "read": i.get("read"),
            "owner_uid": i.get("owner_uid"), "others_write": i.get("others_write"),
            "latest": i.get("latest"), "latest_url": i.get("latest_url"),
            "state": installed.effective(i, host_id, prefs), "repo": i.get("repo"), "update_command": i.get("update"),
            "note": i.get("note") or None, "unit": i.get("unit"), "unit_state": i.get("unit_state"),
            "ignored_version": prefs.get("ignored", {}).get(row), "muted": i.get("key") in prefs.get("muted", []), "hidden": row in prefs.get("hidden", []),
            "agent_of": i.get("hub_label"), "hub": i.get("hub"), "compared_with": "server" if i.get("latest_from") == "hub" else "github"}


def hubs_of(rows: list[dict]) -> dict[str, dict]:
    """{server: its agents installed by hand}: how many, how many with an update, on which machines."""
    out: dict[str, dict] = {}
    for r in rows:
        if r.get("hub"):
            h = out.setdefault(r["hub"], {"label": r["agent_of"], "agents": 0, "updates": 0, "machines": []})
            h["agents"] += 1
            h["updates"] += r["state"] == "maj"
            h["machines"].append(r["machine"])
    return out


def unread_tool_machines(hosts: list[dict]) -> list[str]:
    """Machines reached whose programs installed by hand are not read (an agent older than the Linux agent 12, Windows, a box)."""
    return [_machine(h)[0] for h in hosts if h.get("reachable") and not (h.get("tools") or {}).get("available")]


def summary(out: dict) -> dict:
    counts = {"myservices": int(bool((out.get("myservices") or {}).get("update_available"))),
              "machines": len(out.get("machines") or []), "agents": len(out.get("agents") or []),
              "containers": len(out.get("containers") or []),
              "services": sum(1 for s in out.get("services") or [] if s["update"]),
              "tools": len(out.get("tools") or [])}
    return {"total": sum(counts.values()), **{k: v for k, v in counts.items() if k in out}}


def build(data: dict, health: dict, prefs: dict, agent_rows: list[dict] | None, myservices: dict | None,
          only: list[str] | None = None, include_hidden: bool = False) -> dict:
    """The updates of the network. `only`: some sections of SECTIONS. `agent_rows`: None when the agents cannot be read.
    A section left without data (no health report yet, no container tool) is an empty list, never an error."""
    hosts = health.get("hosts") or []
    want = [s for s in SECTIONS if not only or s in only]
    out: dict = {"generated": {"collect": data.get("generated"), "health": health.get("timestamp")}}
    if "myservices" in want:
        out["myservices"] = myservices or {}
    if "machines" in want:
        out["machines"] = machines(hosts)
    if "agents" in want:
        out["agents"] = agents(agent_rows or [])
    if "containers" in want:
        out["containers"] = containers(data)
    if "services" in want:
        out["services"] = services(data, health.get("tools_latest") or {})
    if "tools" in want:
        out["tools"] = [r for r in tool_rows(hosts, prefs, include_hidden) if r["state"] == "maj"]
    out["summary"] = summary(out)
    return {"summary": out.pop("summary"), **out}
