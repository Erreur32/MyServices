"""MyServices MCP server (/mcp): "Streamable HTTP" transport, stateless, JSON answers.

An AI assistant (Claude Code, Claude Desktop, Cursor...) connects with a msv_mcp_ token:
  claude mcp add --transport http myservices http://<host>:8090/mcp \\
    --header "Authorization: Bearer msv_mcp_..."

Each request is authenticated and its level read again (tokens.check): nothing is kept between two calls, a revoked
token fails at once. Read tools show what the page shows; "run_collect" asks for a pass (level runs). The *_config
tools (level admin, off until switched on) run the same REST routes as the Settings page, through ctx["route"]: same
checks, same audit, same side effects. Each tool has a switch in Settings -> API and MCP. No secret or key path in answers.
"""
from __future__ import annotations

import json
import os
import time
from datetime import datetime
from pathlib import Path

from msv.core.updates import SECTIONS as UPDATE_SECTIONS

SETTINGS_PATH = "/machines/settings/{ip}"

PROTOCOL = "2025-06-18"
SUPPORTED = ("2025-06-18", "2025-03-26", "2024-11-05")


def _data(core) -> dict:
    try:
        return json.loads((Path(core.WEB) / "data.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _health(core) -> dict:
    try:
        return json.loads((Path(core.WEB) / "health" / "stats.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def t_status(core, args, ctx):
    d, st = _data(core), core.status()
    from msv.collect import tile_history
    seen = {(c["type"], c["name"]) for c in d.get("connectors", [])}
    health_connectors = [c for c in _health(core).get("connectors", []) if (c["type"], c["name"]) not in seen]   # Beszel is read by the health task, not by the collection
    return {"version": os.environ.get("MYSERVICES_VERSION", "dev"), "server_time": datetime.now().astimezone().isoformat(timespec="seconds"),
            "data_generated": d.get("generated"), "next_run": d.get("next_run"), "collect": st,
            "tasks": {name: {"enabled": core.enabled(name), "next": core.next_run(name), "ended": t["end"], "result": t["result"], "running": t["proc"] is not None}
                      for name, t in core.TASKS.items()},
            "machines": len(d.get("machine_list", [])), "services": tile_history.service_count(d.get("hosts", [])),
            "connectors": [{"type": c["type"], "name": c["name"], "ok": c["ok"], "message": c.get("message"), **{k: c[k] for k in ("standby", "direct") if c.get(k)}}
                           for c in [*d.get("connectors", []), *health_connectors]]}


def t_requests(core, args, ctx):
    """Application › Requests as data: the calls per connector and route since the counters started, the busiest first."""
    from connectors import reqstats
    q, limit = str(args.get("query") or "").casefold(), max(1, min(int(args.get("limit") or 200), 1000))
    snap = reqstats.snapshot()
    hours = max((snap["at"] - snap["since"]) / 3600, 1 / 60)
    rows = sorted(({**r, "avg_per_hour": round(r["total"] / hours, 1)} for r in snap["rows"] if q in f"{r['owner']} {r['route']}".casefold()),
                  key=lambda r: (-r["total"], r["owner"], r["route"]))
    owners: dict[str, int] = {}
    for r in rows:
        owners[r["owner"]] = owners.get(r["owner"], 0) + r["total"]
    return {"since": snap["since"], "at": snap["at"], "hours": round(hours, 2), "calls": sum(owners.values()), "by_connector": owners,
            "watch": snap["watch"], "pulses": core.pulse_cost(), "count": len(rows), "rows": rows[:limit]}


def _stopped_ok() -> dict:
    """{ip: containers the machine may leave stopped}, from the machines' settings; nothing when they cannot be read."""
    try:
        from msv.machines import machines_admin
        return {ip: m["stopped_ok"] for ip, m in machines_admin._meta().get("machines", {}).items() if m.get("stopped_ok")}   # the file alone: listing() also resolves every SSH alias
    except (ImportError, OSError, ValueError):
        return {}


def t_machines(core, args, ctx):
    from msv.collect import watcher
    q = str(args.get("query") or "").casefold()
    stopped_ok = _stopped_ok()
    problems: dict[str, list[dict]] = {}   # per machine: which services are behind « services_down »
    for r in _data(core).get("hosts", []):
        if (st := watcher.status(r)) in ("bad", "warn"):
            problems.setdefault(r.get("ip"), []).append({"name": watcher.label(r), "status": st})
    out = []
    for m in _data(core).get("machine_list", []):
        i = m.get("info") or {}
        if q and q not in f"{m['name']} {m['ip']} {m.get('role')}".casefold():
            continue
        out.append({"name": m["name"], "ip": m["ip"], "role": m.get("role"), "ping": m.get("ping"),
                    "off_on_purpose": bool(m.get("off")), "ssh": bool(m.get("ssh")), "ssh_ok": bool(m.get("info")),
                    "os": i.get("os"), "uptime_s": i.get("uptime_s"), "containers": i.get("docker"),
                    "services": m.get("services"), "services_down": m.get("down"), "problems": problems.get(m["ip"], []),
                    **({"stopped_ok": stopped_ok[m["ip"]]} if m["ip"] in stopped_ok else {})})
    return {"machines": out}


def t_services(core, args, ctx):
    from msv.collect import watcher
    q = str(args.get("query") or "").casefold()
    only = bool(args.get("problems_only"))
    want = args.get("status")
    limit = max(1, min(int(args.get("limit") or 100), 500))
    out = []
    for r in _data(core).get("hosts", []):
        st = watcher.status(r)
        if (only and st not in ("bad", "warn")) or (want and st != want):
            continue
        name = watcher.label(r)
        svc = r.get("service") or {}
        if q and q not in f"{name} {r.get('machine')} {svc.get('name')} {svc.get('image')} {r.get('category')}".casefold():
            continue
        out.append({"name": name, "type": r["type"], "status": st, "machine": r.get("machine"), "ip": r.get("ip"),
                    "port": r.get("port"), "category": r.get("category"), "container": svc.get("name"),
                    "image": svc.get("image"), "container_state": svc.get("state"), "stopped_on_purpose": bool(r.get("stopped")),
                    "http": (r.get("public") or {}).get("code"),
                    "error": (r.get("public") or {}).get("err") or (r.get("backend") or {}).get("err"),
                    "domains": r.get("domains") or [], "lan_only": r.get("dns_lan"),   # « private » or « none »: not reachable from the Internet
                    "public_wanted": bool(r.get("public_ok")), "accepted": r.get("accepted") or []})
    out.sort(key=lambda x: ({"bad": 0, "warn": 1, "ok": 2, "off": 3}.get(x["status"], 4), x["name"]))
    return {"count": len(out), "services": out[:limit]}


def _host_health(x: dict) -> dict:
    """One machine of health/stats.json for the assistant: the level and the controls behind it, SMART and Docker with their source."""
    keep = ("name", "level", "reachable", "source", "sources", "read_at", "reboot_required")
    out = {**{k: x.get(k) for k in keep}, "checks": x.get("checks") or {},   # the controls in warn or crit: why the level is not « ok »
           **({"kernel_errors": k["samples"]} if (k := x.get("kernel") or {}).get("has_errors") else {}),   # the journal lines behind a « kernel » warn
           "disks": [{"mount": d.get("mount"), "used_pct": d.get("used_pct")} for d in x.get("disks") or []]}
    sm = x.get("smart") or {}
    out["smart"] = ({"accessible": True, "source": sm.get("source") or x.get("source"),
                     "disks": [{"device": d.get("device"), "healthy": d.get("healthy"), "failed": d.get("failed"),
                                **{k: d[k] for k in ("level", "wear_pct", "days_left", "bad_sectors", "replaced", "hours", "temp") if d.get(k) is not None}}
                               for d in sm.get("disks") or []]}
                    if sm.get("accessible") else {"accessible": False, **{k: sm[k] for k in ("vm", "reason") if sm.get(k)}})   # reason: why, no tool or no right
    if sm.get("unread"):
        out["smart"]["unread"] = sm["unread"]
    dk = x.get("docker") or {}
    if dk.get("accessible"):
        out["docker"] = {"total": dk.get("total"), "stopped_on_purpose": [c.get("name") for c in dk.get("stopped_list") or []],
                         "unhealthy": dk.get("unhealthy"), "restarting": dk.get("restarting"), "exited": dk.get("exited"),
                         "issues": [f"{c.get('name')} ({c.get('status')})" if isinstance(c, dict) else c for c in dk.get("issues") or []]}
    if (t := x.get("temp") or {}).get("available"):
        out["temperature_c"] = t.get("celsius")
    if (n := (x.get("apt") or {}).get("upgradable")) is not None:
        out["updates"] = n
    return out


def t_health(core, args, ctx):
    h = _health(core)
    q = str(args.get("query") or "").casefold()
    return {"generated": h.get("timestamp"), "overall": h.get("overall_level"),
            "hosts": [_host_health(x) for x in h.get("hosts", []) if not q or q in str(x.get("name")).casefold()]}


def t_backups(core, args, ctx):
    """The Backups page as data: for each set its level, why it is not « ok », and every place (source, copy) with its age. Problems first."""
    try:
        d = json.loads((Path(core.WEB) / "backups.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"tracked": False, "message": "sauvegardes non suivies, ou pas encore lues par la tâche sauvegardes"}
    q = str(args.get("query") or "").casefold()
    only = bool(args.get("problems_only"))
    rank = {"crit": 0, "warn": 1, "ok": 2, "off": 3, "archive": 4}
    sets = []
    for s in d.get("sets", []):
        if only and s.get("level") not in ("crit", "warn"):
            continue
        if q and q not in f"{s.get('id')} {s.get('label')} {s.get('origin')}".casefold():
            continue
        sets.append({**{k: s.get(k) for k in ("id", "label", "origin", "level", "why", "schedule", "retention", "max_age_days", "offsite", "expect_offsite")},
                     "locations": [{**{k: loc.get(k) for k in ("host", "role", "level", "detail", "via", "path", "count", "age")},
                                    "newest": (loc.get("newest") or {}).get("name"), "newest_at": (loc.get("newest") or {}).get("mtime")}
                                   for loc in s.get("locations", [])]})
    sets.sort(key=lambda x: (rank.get(x["level"], 5), x["id"]))
    return {"tracked": True, "generated": d.get("generated"), "summary": d.get("summary"), "issues": d.get("issues"), "count": len(sets),
            "sets": sets[:max(1, min(int(args.get("limit") or 100), 300))],
            "local_dirs": local_dirs(d.get("hosts") or [], bool(args.get("include_covered")), q)}


def local_dirs(hosts: list[dict], covered: bool, q: str = "") -> list[dict]:
    """Backup folders found on the machines' own disks (Backups › Local backup folders): by default the ones no set lists yet and that hold
    something (summary.local_unlisted counts them), biggest first; `covered` adds the ones a set lists, with those sets."""
    rows = [_local_dir(h, x) for h in hosts for x in h.get("local") or [] if covered or (not x.get("covered") and x.get("size"))]
    rows = [r for r in rows if not q or q in f"{r['machine']} {r['host']} {r['path']}".casefold()]
    return sorted(rows, key=lambda r: (bool(r["covered_by"]), -(r["size"] or 0), str(r["machine"]), str(r["path"])))


def _local_dir(h: dict, x: dict) -> dict:
    """One local backup folder of a machine, as get_backups gives it."""
    return {"host": h.get("id"), "machine": h.get("label"), "path": x.get("path"), "size": x.get("size"), "age_days": x.get("age"),
            "newest_at": x.get("newest"), "newest_name": x.get("newest_name") or None, "readable": x.get("readable"), "covered_by": x.get("covered") or []}


def _f2b_stats(st: dict | None) -> dict | None:
    """The statistics of one fail2ban source, without the hour by hour series."""
    if not st:
        return None
    return {"bans_24h": sum(st.get("hours") or []), "bans_7d": sum(st.get("days") or []), **{k: st.get(k) for k in ("unique_1d", "unique_7d", "repeat", "failures_1d")},
            "by_jail": (st.get("by_jail") or [])[:15], "top_ips": (st.get("top_ips") or [])[:10], "by_domain": (st.get("by_domain") or [])[:10], "wide": st.get("wide")}


def _f2b_source(c: dict, limit: int) -> dict:
    """One fail2ban source of Security › Fail2ban: what it read, and whether its figures count (LogviewR's leave the totals when BanviewR is read)."""
    return {**{k: c.get(k) for k in ("connector", "name", "ok", "stale", "message", "f2b_off", "jails", "banned_now", "bans_24h", "threat_count", "problems", "firewall_error", "alerts_error")},
            "counted": not c.get("f2b_shadow"), "counted_by": c.get("f2b_shadow"),
            "threats": [{k: t.get(k) for k in ("kind", "ips", "jails", "bans", "asn", "domains")} for t in (c.get("threats") or [])[:limit]],
            "stats": _f2b_stats(c.get("stats")), "firewall": c.get("firewall"), "alerts": c.get("alerts")}


def t_fail2ban(core, args, ctx):
    """Security › Fail2ban as data: the machines' own fail2ban (agent or SSH), then each source (BanviewR; LogviewR only while it still reads Fail2ban) with its statistics and,
    for BanviewR, the firewall of each instance (what it can read, the ipset and nft sets, the problems it finds) and its own alerts (a stopped jail, a jail that sees nothing…)."""
    q, limit = str(args.get("query") or "").casefold(), max(1, min(int(args.get("limit") or 20), 50))
    machines = []
    for x in _health(core).get("hosts", []):
        f = (x.get("system") or {}).get("fail2ban")
        if f and (not q or q in str(x.get("name")).casefold()):
            machines.append({"machine": x.get("name"), "via": x.get("source"), "available": bool(f.get("available")), "readable": bool(f.get("access")) and not f.get("down"),
                             "banned_now": f.get("total") or 0, "rising": bool(f.get("rising")), "peak_24h": f.get("peak"), "usual": f.get("usual"), "jails": f.get("jails") or []})
    d = _data(core)
    reads = [c for c in d.get("security") or [] if c.get("connector") != "logviewr" or "jails" in c]   # LogviewR reads only logs since 0.50.0
    sources = [_f2b_source(c, limit) for c in reads if not q or q in f"{c.get('connector')} {c.get('name')}".casefold()]
    return {"generated": d.get("generated"), "machines": machines, "sources": sources}


def t_events(core, args, ctx):
    from msv.core import history
    from msv.core.auth import db_path
    hours = max(1, min(int(args.get("hours") or 24), 24 * 365))
    rows = history.query(db_path(core.CFG), since=time.time() - hours * 3600, kind=args.get("kind") or None,
                         machine=args.get("machine") or None, source=args.get("source") or None,
                         q=args.get("query") or None, limit=max(1, min(int(args.get("limit") or 100), 1000)))
    return {"hours": hours, "events": rows}


def t_updates(core, args, ctx):
    from msv.api.common import network_updates
    only = [s for s in args.get("only") or [] if s in UPDATE_SECTIONS] or None
    return network_updates(only, bool(args.get("include_hidden")))


def t_tools(core, args, ctx):
    from msv.api.common import installed_tools
    out = installed_tools(args.get("machine") or None, args.get("state") or None, args.get("query") or None, bool(args.get("include_hidden")))
    return {**out, "tools": out["tools"][:max(1, min(int(args.get("limit") or 200), 1000))]}


def t_tools_refresh(core, args, ctx):
    from msv.api.common import RefreshRefused, refresh_installed
    try:
        out = refresh_installed(str(args.get("machine") or "").strip() or None, f"relecture des logiciels installés (MCP, jeton {ctx['token']['name']})")
    except RefreshRefused as e:
        raise ToolError(str(e)) from e
    ctx["audit"]("logiciels : relecture demandée (MCP)")
    return out


def t_agents(core, args, ctx):
    from msv.api.common import agents_overview
    return agents_overview(args.get("state") or None, args.get("query") or None)


def t_containers(core, args, ctx):
    from msv.api.common import containers_overview
    return containers_overview(args.get("machine") or None, bool(args.get("problems_only")), bool(args.get("states")))


def t_availability(core, args, ctx):
    from msv.api.common import availability_overview
    below = args.get("below")
    return availability_overview(int(args.get("days") or 30), args.get("query") or None, args.get("kind") or None,
                                 float(below) if below is not None else None, int(args.get("limit") or 200), bool(args.get("cells")))


def t_run_collect(core, args, ctx):
    st = core.status()
    if st["running"]:
        return {"started": False, "reason": "passage déjà en cours", **st}
    if st["wait"]:
        return {"started": False, "reason": f"trop tôt, réessayer dans {st['wait']} s", **st}
    core.TASKS["collect"]["trigger"] = time.time()
    core.run_task("collect", f"MCP, jeton {ctx['token']['name']}")
    ctx["audit"]("passage demandé (MCP)")
    return {"started": True, **core.status()}


class ToolError(Exception):
    """A refusal to show the assistant as a tool error (isError), not a protocol error."""


# Settings reachable by the *_config tools: action -> (method, REST route under api/v1). Left out on purpose: showing a
# saved secret, moving NPM from npm-api.sh to its API (it reads a password on a machine), accounts, tokens, the configuration export and import, the container log, the app's SSH key.
CONFIG = {
    "connectors_config": {
        "list": ("GET", "/connectors/settings"),
        "test": ("POST", "/connectors/settings/{type_}/test"),
        "save": ("PUT", "/connectors/settings/{type_}"),
        "switch": ("PATCH", "/connectors/settings/{type_}/{name}"),
        "delete": ("DELETE", "/connectors/settings/{type_}/{name}"),
        "npm_script_check": ("POST", "/connectors/settings/npm/script/check"),
    },
    "backups_config": {
        "list": ("GET", "/backups/settings"),
        "discover": ("POST", "/backups/discover"),
        "ignore": ("PUT", "/backups/ignore"),   # a folder or cron line found but not to follow: {kind: folder|cron, value, host_id, ignored}
        "set_patterns": ("PUT", "/backups/patterns"),
        "follow_folders": ("PUT", "/backups/settings"),
        "update_set": ("PATCH", "/backups/settings/{set_id}"),
        "update_location": ("PATCH", "/backups/settings/{set_id}/locations/{index}"),
        "unfollow": ("DELETE", "/backups/settings/{set_id}"),
        "find_copies": ("POST", "/backups/copies/find"),
        "add_copy": ("POST", "/backups/settings/{set_id}/copies"),
        "remove_copy": ("DELETE", "/backups/settings/{set_id}/copies/{index}"),
        "veeam_test": ("POST", "/backups/veeam/test"),
        "veeam_discover": ("POST", "/backups/veeam/discover"),
        "veeam_follow": ("PUT", "/backups/veeam"),
        "remote_test": ("POST", "/backups/remote/test"),
        "remote_browse": ("POST", "/backups/remote/browse"),
        "remote_follow": ("PUT", "/backups/remote"),
        "synology_discover": ("POST", "/backups/synology/discover"),
        "synology_follow": ("PUT", "/backups/synology"),
        "pbs_discover": ("POST", "/backups/pbs/discover"),
        "pbs_follow": ("PUT", "/backups/pbs"),
        "agents_discover": ("GET", "/backups/agents/discover"),
        "agents_follow": ("PUT", "/backups/agents"),
        "vzdump_discover": ("POST", "/backups/vzdump/discover"),
        "vzdump_follow": ("PUT", "/backups/vzdump"),
        "ha_check": ("POST", "/backups/ha/check"),
        "ha_follow": ("PUT", "/backups/ha"),
    },
    "machines_config": {
        "list": ("GET", "/machines/settings"),
        "save": ("PUT", SETTINGS_PATH),
        "patch": ("PATCH", SETTINGS_PATH),
        "delete": ("DELETE", SETTINGS_PATH),
        "check": ("POST", "/machines/settings/{ip}/check"),
        "refresh": ("POST", "/machines/settings/{ip}/refresh"),
        "network_get": ("GET", "/network/settings"),
        "network_set": ("PUT", "/network/settings"),
    },
    "services_config": {
        "new_list": ("GET", "/services/new"),
        "new_follow": ("POST", "/services/new/follow"),
        "new_ignore": ("POST", "/services/new/ignore"),
        "accept": ("PUT", "/services/accepted"),
        "public_ignore_get": ("GET", "/services/public-ignore"),
        "public_ignore_set": ("PUT", "/services/public-ignore"),
        "watch_hidden_get": ("GET", "/services/watch-hidden"),
        "watch_hidden_set": ("POST", "/services/watch-hidden"),
        "security_ignore_get": ("GET", "/security/ignore"),
        "security_ignore_set": ("PUT", "/security/ignore"),
        "tools_prefs_get": ("GET", "/tools/prefs"),
        "tools_prefs_set": ("POST", "/tools/prefs"),
    },
    "settings_config": {
        "mail_get": ("GET", "/system/mail"),
        "mail_set": ("PUT", "/system/mail"),
        "mail_test": ("POST", "/system/mail/test"),
        "tasks_list": ("GET", "/tasks"),
        "task_schedule": ("PUT", "/system/tasks/{name}/schedule"),
        "task_run": ("POST", "/system/tasks/{name}/run"),
        "live_get": ("GET", "/system/live-checks"),
        "live_set": ("PUT", "/system/live-checks"),
        "updates_get": ("GET", "/about"),
        "updates_check": ("POST", "/about/check"),
        "updates_set": ("PUT", "/about/settings"),
        "alerts_list": ("GET", "/alerts"),
        "channel_add": ("POST", "/alerts/channels"),
        "channel_update": ("PATCH", "/alerts/channels/{cid}"),
        "channel_delete": ("DELETE", "/alerts/channels/{cid}"),
        "channel_test": ("POST", "/alerts/channels/{cid}/test"),
        "rule_add": ("POST", "/alerts/rules"),
        "rule_update": ("PATCH", "/alerts/rules/{rid}"),
        "rule_delete": ("DELETE", "/alerts/rules/{rid}"),
        "presets_add": ("POST", "/alerts/presets"),
    },
    "agents_config": {
        "list": ("GET", "/agents"),
        "create": ("POST", "/agents"),
        "auto_update": ("PATCH", "/agents/{aid}"),
        "update_now": ("POST", "/agents/{aid}/update"),
        "confirm_host": ("POST", "/agents/{aid}/confirm-host"),
        "revoke": ("DELETE", "/agents/{aid}"),
    },
}


def config_tool(name: str):
    """One *_config tool: "help" describes each action and its params, any other action runs its REST route."""
    def run(core, args, ctx):
        actions, action = CONFIG[name], args.get("action")
        if action == "help":
            return {"actions": {a: ctx["route_help"](*r) for a, r in actions.items()}}
        if action not in actions:
            raise ValueError(f"action inconnue {action!r} : l'action « help » les liste")
        params = args.get("params") or {}
        if not isinstance(params, dict):
            raise ValueError("params : objet attendu")
        status, out = ctx["route"](*actions[action], params)
        if status >= 400:
            raise ToolError(f"HTTP {status}: {(out or {}).get('error') or (out or {}).get('detail') or out}")
        if not isinstance(out, dict):
            return {"result": out}
        out.pop("changelog", None)   # /about carries the whole changelog (200 KB): useless to set anything
        return out
    return run


VALIDATE_TYPE = {"type": "string", "description": "un seul type de connecteur (proxmox, npm…)"}


def t_validate(core, args, ctx):
    """Test every saved connector (or one type) as the Settings page does, without saving anything; « help » describes it, like the *_config tools."""
    from concurrent.futures import ThreadPoolExecutor

    if args.get("action") == "help":
        return {"actions": {"run": {"summary": "essayer les connecteurs enregistrés, sans rien changer (action par défaut)",
                                    "params": {**OBJ, "properties": {"type": VALIDATE_TYPE}}}}}
    if args.get("action") not in (None, "run"):
        raise ValueError(f"action inconnue {args['action']!r} : l'action « help » les liste")

    from connectors import settings
    only = args.get("type") or None
    items = [i for i in settings.listing([]) if not only or i["type"] == only]

    def check(i):
        try:
            ok, msg = settings.check_saved(i["type"], i["name"])
        except settings.SettingsError as e:
            ok, msg = False, str(e)
        return {"type": i["type"], "name": i["name"], "enabled": i["enabled"], "ok": ok, "message": msg}
    with ThreadPoolExecutor(max_workers=4) as pool:
        out = list(pool.map(check, items))
    return {"checked": len(out), "failed": sum(not o["ok"] for o in out), "connectors": out}


OBJ = {"type": "object", "additionalProperties": False}


def config_schema(name: str) -> dict:
    return {**OBJ, "required": ["action"],
            "properties": {"action": {"type": "string", "enum": ["help", *CONFIG[name]]},
                           "params": {"type": "object", "description": "paramètres de l'action, listés par l'action « help »"}}}


CONFIG_HELP = " L'action « help » liste chaque action et ses paramètres (schéma JSON) ; essayer ou chercher avant d'enregistrer."
TOOLS = {
    "status": ("read", "État général : fraîcheur des données, passage en cours, nombre de machines et services, "
               "état de chaque connecteur.", {**OBJ, "properties": {}}, t_status),
    "get_requests": ("read", "Application › Requêtes : appels de chaque connecteur vers son service et lectures SSH, route par route, depuis le départ des compteurs "
                     "(démarrage du serveur ou remise à zéro) : total, moyenne par heure, dernière minute, dernière heure, durée, code HTTP, 429, reprises du "
                     "cache ; ce qui est à surveiller et le coût des pouls ; les plus demandés d'abord.",
                     {**OBJ, "properties": {"query": {"type": "string", "description": "texte cherché (connecteur ou route)"},
                                            "limit": {"type": "integer", "minimum": 1, "maximum": 1000}}}, t_requests),
    "list_machines": ("read", "Machines suivies : nom, IP, rôle, ping, accès SSH, système, conteneurs en marche, services en panne avec leur nom, "
                      "conteneurs autorisés à rester arrêtés.",
                      {**OBJ, "properties": {"query": {"type": "string", "description": "texte cherché (nom, IP, rôle)"}}}, t_machines),
    "list_services": ("read", "Services (proxy NPM, conteneurs, process) avec leur état ok / warn / bad / off, "
                      "l'état Docker du conteneur lié et « arrêté exprès » ; problèmes d'abord.",
                      {**OBJ, "properties": {"query": {"type": "string", "description": "texte cherché (nom, machine, image)"},
                                             "problems_only": {"type": "boolean", "description": "seulement warn et bad"},
                                             "status": {"type": "string", "enum": ["ok", "warn", "bad", "off"], "description": "un seul état"},
                                             "limit": {"type": "integer", "minimum": 1, "maximum": 500}}}, t_services),
    "get_health": ("read", "Santé des machines (disques, niveau global, contrôles en alerte avec leur niveau, lignes d'erreur noyau, SMART par disque, "
                   "Docker, source de lecture) relevée par la tâche santé.",
                   {**OBJ, "properties": {"query": {"type": "string", "description": "texte cherché dans le nom de la machine"}}}, t_health),
    "get_backups": ("read", "Page Sauvegardes : chaque jeu avec son niveau, pourquoi il n'est pas « ok », et chaque emplacement (source, copies) avec son âge ; problèmes d'abord. "
                            "local_dirs : dossiers de sauvegarde trouvés sur les disques des machines et suivis par aucun jeu (chemin, taille, âge, "
                            "fichier le plus récent), les plus gros d'abord.",
                    {**OBJ, "properties": {"query": {"type": "string", "description": "texte cherché (identifiant, nom, origine ; machine ou chemin pour local_dirs)"},
                                           "problems_only": {"type": "boolean", "description": "seulement warn et crit"},
                                           "include_covered": {"type": "boolean", "description": "local_dirs : ajouter les dossiers déjà suivis par un jeu (covered_by)"},
                                           "limit": {"type": "integer", "minimum": 1, "maximum": 300}}}, t_backups),
    "get_fail2ban": ("read", "Sécurité › Fail2ban : le Fail2ban de chaque machine (agent ou SSH : bannis, jails, hausse), puis chaque source LogviewR ou BanviewR "
                             "(jails, bannis, bannissements sur 24 h, menaces, statistiques sur 7 jours et, pour BanviewR, sur 30 jours : pays, opérateurs, lieux, "
                             "échecs par jail ; le pare-feu de chaque instance : iptables, ipset, nftables lisibles, ensembles et leurs entrées, problèmes). "
                             "counted=false : chiffres déjà comptés par une autre source (LogviewR quand BanviewR est lu).",
                     {**OBJ, "properties": {"query": {"type": "string", "description": "machine, ou type ou nom de la source (logviewr, banviewr)"},
                                            "limit": {"type": "integer", "minimum": 1, "maximum": 50, "description": "menaces par source (20 par défaut)"}}}, t_fail2ban),
    "list_events": ("read", "Historique : pannes, rétablissements, machines hors ligne, santé… sur les N dernières heures.",
                    {**OBJ, "properties": {"hours": {"type": "integer", "minimum": 1, "maximum": 8760},
                                           "kind": {"type": "string", "description": "genre (panne, retabli, hors_ligne…)"},
                                           "machine": {"type": "string", "description": "nom exact de la machine, tel que list_machines le donne"},
                                           "source": {"type": "string", "enum": ["watcher", "health"], "description": "watcher : services et machines ; health : santé"},
                                           "query": {"type": "string"},
                                           "limit": {"type": "integer", "minimum": 1, "maximum": 1000}}}, t_events),
    "get_updates": ("read", "Mises à jour de tout le réseau en un appel : MyServices lui-même, paquets système en attente et redémarrage requis par machine, "
                    "agents MyServices à mettre à jour, images de conteneurs plus récentes, services lus par connecteur (Hermes, Ollama), logiciels "
                    "installés à la main ; résumé chiffré d'abord. Rien n'est installé.",
                    {**OBJ, "properties": {"only": {"type": "array", "items": {"type": "string", "enum": list(UPDATE_SECTIONS)},
                                                    "description": "seulement ces sections"},
                                           "include_hidden": {"type": "boolean", "description": "compter aussi les logiciels masqués par l'admin"}}}, t_updates),
    "list_installed_tools": ("read", "Logiciels installés à la main (hors apt et Docker : croc, uv, beszel-agent, patchmon-agent…), machine par machine : "
                             "version, dernière version, état une fois les choix de l'admin appliqués (maj, ok, unknown, err, absent, owner), "
                             "service systemd, commande de mise à jour, serveur dont c'est l'agent (agent_of : Beszel, Dockhand, PatchMon, Pulse…) ; "
                             "agents regroupés par serveur ; machines dont ils ne sont pas lus.",
                             {**OBJ, "properties": {"machine": {"type": "string", "description": "nom, IP ou identifiant de la machine"},
                                                    "state": {"type": "string", "enum": ["maj", "ok", "unknown", "err", "absent", "owner"]},
                                                    "query": {"type": "string", "description": "texte cherché (nom, chemin, dépôt)"},
                                                    "include_hidden": {"type": "boolean"},
                                                    "limit": {"type": "integer", "minimum": 1, "maximum": 1000}}}, t_tools),
    "refresh_installed_tools": ("runs", "Relire maintenant les logiciels installés à la main d'une machine ou de toutes, sans attendre leurs 6 h : machines lues "
                                "en SSH aussitôt (environ 1 min), agents Linux 15 ou plus à leur prochain relevé (15 min au plus), agents plus anciens à la "
                                "fin de leurs 6 h ; dernières versions GitHub redemandées. 5 min entre deux demandes. Rend, par machine, la dernière "
                                "lecture (read_at) et l'heure attendue (expected_at) ; list_installed_tools les redonne ensuite (readings).",
                                {**OBJ, "properties": {"machine": {"type": "string", "description": "nom, IP ou identifiant ; absent : toutes les machines"}}},
                                t_tools_refresh),
    "list_agents": ("read", "Agents MyServices posés sur les machines : état (actif, silencieux, en attente du premier relevé), dernier relevé, "
                    "version et dernière version, à mettre à jour, mise à jour bloquée ; silencieux d'abord. Rien du jeton de l'agent.",
                    {**OBJ, "properties": {"state": {"type": "string", "enum": ["actif", "silencieux", "en attente"]},
                                           "query": {"type": "string", "description": "texte cherché (nom, IP, système)"}}}, t_agents),
    "list_containers": ("read", "Conteneurs Docker par machine, relevés par la tâche santé : en marche, arrêtés (nom, état, image), malades, "
                        "qui redémarrent, problèmes vus, les plus gourmands en processeur ; machines à problème d'abord.",
                        {**OBJ, "properties": {"machine": {"type": "string", "description": "nom ou IP de la machine"},
                                               "problems_only": {"type": "boolean", "description": "seulement les machines avec un conteneur malade, qui redémarre ou un problème"},
                                               "states": {"type": "boolean", "description": "ajouter l'état « docker ps » de chaque conteneur"}}}, t_containers),
    "get_availability": ("read", "Disponibilité des services, machines et sondes sur 1 à 90 jours : taux, nombre de coupures et leur durée, redémarrages, temps de "
                         "réponse moyen, dernier état ; les pires d'abord.",
                         {**OBJ, "properties": {"days": {"type": "integer", "minimum": 1, "maximum": 90},
                                                "query": {"type": "string", "description": "texte cherché (nom, machine, cible)"},
                                                "kind": {"type": "string", "enum": ["service", "machine", "kuma"], "description": "kuma : sonde Uptime Kuma"},
                                                "below": {"type": "number", "description": "seulement sous ce taux (en %)"},
                                                "limit": {"type": "integer", "minimum": 1, "maximum": 1000},
                                                "cells": {"type": "boolean", "description": "ajouter une case par jour (ou par quart d'heure sur 1 jour)"}}}, t_availability),
    "run_collect": ("runs", "Demande un passage de la collecte (comme le bouton ⟳ ; délai minimal entre deux).",
                    {**OBJ, "properties": {}}, t_run_collect),
    "connectors_config": ("admin", "Réglages des connecteurs : lister, essayer sans enregistrer, enregistrer (testé d'abord, collecte "
                          "coupée si le test échoue), allumer ou couper, supprimer." + CONFIG_HELP, config_schema("connectors_config"),
                          config_tool("connectors_config")),
    "backups_config": ("admin", "Réglages des sauvegardes : dossiers par SSH, Veeam, distant (SFTP…), Synology, PBS, agents, "
                       "vzdump, Home Assistant ; copies, seuils d'âge, arrêt du suivi, dossiers et lignes cron trouvés à ignorer." + CONFIG_HELP, config_schema("backups_config"),
                       config_tool("backups_config")),
    "machines_config": ("admin", "Machines : lister, ajouter ou modifier (accès SSH, rôle), changer un seul champ sans toucher aux autres (patch), retirer, vérifier (SSH, Docker, AdGuard, santé), "
                        "relire une seule machine, et régler la recherche réseau automatique." + CONFIG_HELP, config_schema("machines_config"),
                        config_tool("machines_config")),
    "settings_config": ("admin", "Réglages généraux : envoi d'e-mails (SMTP, essai), horaires des tâches, lancer une tâche maintenant, pouls et connecteurs rapides, "
                        "vérification des mises à jour, alertes (canaux, règles, préréglages)." + CONFIG_HELP, config_schema("settings_config"),
                        config_tool("settings_config")),
    "agents_config": ("admin", "Agents de santé : lister, créer (commande d'installation affichée une seule fois), mise à jour "
                      "automatique, mise à jour immédiate, nom de poste confirmé, révoquer (l'agent est effacé aussitôt)." + CONFIG_HELP, config_schema("agents_config"),
                      config_tool("agents_config")),
    "services_config": ("admin", "Services et sécurité : nouveaux services à suivre ou ignorer, point « À vérifier » d'un hôte dit normal (« public voulu », "
                        "« pas exposé », « c'est normal » ; il revient si l'hôte change), domaines jamais soumis à « public ? », services masqués de "
                        "« À surveiller », points de sécurité ignorés, logiciels installés à la main (version ignorée, notifications, ligne masquée)."
                        + CONFIG_HELP, config_schema("services_config"), config_tool("services_config")),
    "validate_config": ("admin", "Essayer tous les connecteurs enregistrés (ou un type) sans rien changer : ce qui échoue et pourquoi.",
                        {**OBJ, "properties": {"action": {"type": "string", "enum": ["run", "help"], "description": "run (par défaut) ou help"},
                                               "type": VALIDATE_TYPE}}, t_validate),
}
# Tools that change the configuration: off until an admin switches them on in Settings -> API and MCP
OFF_BY_DEFAULT = {"connectors_config", "backups_config", "machines_config", "services_config", "settings_config", "agents_config", "validate_config"}


def enabled(states: dict[str, bool], name: str) -> bool:
    return states.get(name, name not in OFF_BY_DEFAULT)


def tools_info(states: dict[str, bool]) -> list[dict]:
    """For the page: each tool, its level and its switch (on by default, except OFF_BY_DEFAULT)."""
    return [{"name": n, "level": t[0], "description": t[1], "enabled": enabled(states, n)} for n, t in TOOLS.items()]


def handle(msg: dict, ctx: dict, core, states: dict[str, bool]) -> dict | None:
    """Une requête JSON-RPC ; None pour une notification (pas de réponse)."""
    from msv.core import tokens
    mid, method, params = msg.get("id"), msg.get("method"), msg.get("params") or {}
    if mid is None:
        return None

    def ok(result):
        return {"jsonrpc": "2.0", "id": mid, "result": result}

    def err(code, text):
        return {"jsonrpc": "2.0", "id": mid, "error": {"code": code, "message": text}}

    level = ctx["token"]["level"]
    usable = {n: t for n, t in TOOLS.items() if enabled(states, n) and tokens.allows(level, t[0])}
    if method == "initialize":
        asked = params.get("protocolVersion")
        return ok({"protocolVersion": asked if asked in SUPPORTED else PROTOCOL,
                   "capabilities": {"tools": {"listChanged": False}},
                   "serverInfo": {"name": "myservices", "title": "MyServices", "version": "2"},
                   "instructions": "Inventaire et état d'un réseau domestique / homelab : machines, services, santé, "
                                   "historique, sauvegardes. Lecture, run_collect et refresh_installed_tools (niveau runs) ; réglages des connecteurs, sauvegardes et agents "
                                   "par les outils *_config (niveau admin, action « help » d'abord)."})
    if method == "ping":
        return ok({})
    if method == "tools/list":
        return ok({"tools": [{"name": n, "description": t[1], "inputSchema": t[2]} for n, t in usable.items()]})
    if method == "tools/call":
        name = params.get("name")
        if name not in TOOLS or not enabled(states, name):
            return err(-32602, f"outil inconnu ou désactivé : {name}")
        if name not in usable:
            return ok({"isError": True, "content": [{"type": "text", "text": f"MCP_TOKEN_LEVEL : niveau « {TOOLS[name][0]} » requis"}]})
        try:
            out = TOOLS[name][3](core, params.get("arguments") or {}, ctx)
        except ToolError as e:
            return ok({"isError": True, "content": [{"type": "text", "text": str(e)}]})
        except (ValueError, TypeError) as e:
            return ok({"isError": True, "content": [{"type": "text", "text": f"arguments invalides : {e}"}]})
        return ok({"content": [{"type": "text", "text": tokens.dumps(out)}], "structuredContent": out})
    return err(-32601, f"méthode inconnue : {method}")
