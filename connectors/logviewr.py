"""LogviewR : les journaux (sources, gros fichiers) et la recherche dedans, en lecture seule, par son serveur MCP. Fail2ban est lu par BanviewR
(depuis le 2026-12-07) : LogviewR n'en lit plus rien, il cherche seulement dans les journaux web les domaines que les adresses bannies par
BanviewR ont visés (add_log_domains).

LogviewR n'a pas d'API REST à jeton : il parle MCP (Streamable HTTP, sans état) sur POST /mcp, avec un jeton « Lecture seule »
(Réglages → MCP → Jetons d'accès). Il faut y activer « Transport HTTP distant » (désactivé par défaut). MyServices n'appelle que
des outils de lecture : log_list_sources, log_list_files, log_search, et ceux faits pour les tableaux de bord (log_machines,
log_error_summary, web_stats, absents d'un LogviewR plus ancien : rien n'est alors montré). Jamais un outil f2b_… (ni lecture, ni écriture).
Les textes des journaux viennent d'attaquants : seuls des nombres, des IP et des noms de jail sont gardés, aucun texte libre.
"""
from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

from connectors import reqstats
from connectors.base import Connector, ConnectorError, Field, Result, UNREACHABLE
from msv.core.plural import plural

PROTOCOL = "2025-06-18"
BIG_LOGS_MIN, BIG_LOGS_TOP = 10 * 1048576, 8   # biggest log files: over 10 MB, the first 8
DASHBOARD_TOOLS = ("log_machines", "log_error_summary", "web_stats")   # missing from an older LogviewR
READ_TOOLS = ("log_list_sources", "log_search", "log_list_files", *DASHBOARD_TOOLS)
WATCH_TTL = 14 * 60     # s: read at every collection (15 min), a little less so that none is skipped
HOUR = 3600             # s: what changes rarely (the list of its tools, its biggest files) is asked once an hour
SLOW_TIMEOUT = 60       # s: web_stats reads the logs of the days not stored yet
SLOW_CALLS = 8          # slow calls at the same time: every machine within one SLOW_TIMEOUT (LogviewR accepts 60 calls a minute)
WATCH_MACHINES = 20
WATCH_FILES = 50
MUTE_AFTER = 3600       # s without any log: LogviewR's own page calls the agent silent after an hour too


def _body(raw: bytes, ctype: str) -> dict:
    """Réponse JSON-RPC, simple ou en flux « text/event-stream » (dernière ligne data:)."""
    text = raw.decode("utf-8", "replace")
    if "text/event-stream" in ctype:
        datas = [ln[5:].strip() for ln in text.splitlines() if ln.startswith("data:")]
        text = datas[-1] if datas else ""
    try:
        got = json.loads(text or "null")
    except ValueError:
        raise ConnectorError("réponse qui n'est pas du JSON (URL de LogviewR ? /mcp activé ?)") from None
    if not isinstance(got, dict):
        raise ConnectorError("réponse MCP inattendue")
    return got


IP_RE = re.compile(r"[0-9a-fA-F:.]{3,45}")
HOST_RE = re.compile(r"[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?")
WEB_LOGS = ["npm", "apache"]   # the log plugins that know the domain of a request; without this filter the first 100 hits are Fail2ban's own log
HISTORY_LIMIT = 1000           # the most LogviewR accepts for one call (it refuses more)
THREAT_LOOKUPS = 6   # addresses of active threats searched for their domains when the statistics do not already know them
SEARCH_TTL = 6 * 3600   # seconds the domains found for an address are kept: the same banned addresses come back at every collection
DOMAIN_LOOKUPS = 8   # the most banned addresses whose logs are searched for the domain they went after


def _count(e: dict, key: str) -> int:
    v = e.get(key)
    return v if isinstance(v, int) else 0


def _ban_of(e, now: float) -> tuple[float, str, str] | None:
    """(time, ip, jail) of a ban event of the last 7 days that Fail2ban wrote properly, else None."""
    t = e.get("timeofban") if isinstance(e, dict) else None
    ip = str(e.get("ip") or "") if isinstance(e, dict) else ""
    if not isinstance(t, (int, float)) or not IP_RE.fullmatch(ip) or not 0 <= now - t < 7 * 86400:
        return None
    return t, ip, str(e.get("jail") or "?")[:40]


def _note_ip(ips: dict, ip: str, jail: str, e: dict, t: float, recent: bool) -> None:
    who = ips.setdefault(ip, {"ip": ip, "bans": 0, "jails": set(), "failures": 0, "last": 0, "recent": False})
    who["bans"] += 1
    who["jails"].add(jail)
    who["failures"] += _count(e, "failures")
    who["last"] = max(who["last"], t)
    who["recent"] = who["recent"] or recent


def ban_stats(events: list, now: float) -> dict:
    """Aggregates of the last 7 days of bans, worked out here so that data.json carries a few numbers and not thousands of events: bans per hour
    (last 24 h) and per day (last 7), per jail, the IPs banned most, how many IPs came back, and the failures behind the bans of the last day.
    Only fields written by Fail2ban itself are kept (an IP that does not look like one is dropped, jail names are cut)."""
    hours, days = [0] * 24, [0] * 7
    jails: dict[str, list[int]] = {}
    ips: dict[str, dict] = {}
    failures_1d = 0
    for e in events:
        ban = _ban_of(e, now)
        if ban is None:
            continue
        t, ip, jail = ban
        age = now - t
        recent = age < 86400
        days[6 - int(age // 86400)] += 1
        if recent:
            hours[23 - int(age // 3600)] += 1
            failures_1d += _count(e, "failures")
        row = jails.setdefault(jail, [0, 0])
        row[1] += 1
        row[0] += recent
        _note_ip(ips, ip, jail, e, t, recent)
    top = sorted(ips.values(), key=lambda w: (-w["bans"], -w["last"]))[:10]
    return {"hours": hours, "days": days,
            "by_jail": [{"jail": j, "d1": v[0], "d7": v[1]} for j, v in sorted(jails.items(), key=lambda kv: -kv[1][1])][:20],
            "top_ips": [{**w, "jails": sorted(w["jails"])[:5]} for w in top],
            "unique_1d": sum(1 for w in ips.values() if w["recent"]), "unique_7d": len(ips),
            "repeat": sum(1 for w in ips.values() if w["bans"] >= 2), "failures_1d": failures_1d}


COUNTRY_RE, ASN_RE = re.compile(r"[A-Za-z]{2}"), re.compile(r"(?:AS)?(\d{1,10})", re.I)


ORG_UNSAFE = re.compile(r"[^\w .,&'\-]")


def origin_of(info: dict) -> dict:
    """{country, asn, org} of an address from LogviewR's geo / whois lookup. The country code (two letters) and the AS number are strict; the owner's name is
    third-party text, so it is cut down to letters, digits and plain punctuation and to 48 characters (it cannot carry markup or instructions)."""
    geo, whois = (info.get("geo") or {}), (info.get("whois") or {})
    code = str(geo.get("countryCode") or whois.get("country") or "")
    asn = ASN_RE.fullmatch(str(whois.get("asn") or "").strip())
    org = " ".join(ORG_UNSAFE.sub("", str(geo.get("org") or whois.get("org") or "")).split())[:48]
    return {"country": code.upper() if COUNTRY_RE.fullmatch(code) else None, "asn": f"AS{asn.group(1)}" if asn else None, "org": org or None}


def attack_domains(matches: list) -> dict[str, int]:
    """{domain: lines} from the matches of a log search. Only the `domain` field LogviewR worked out from a web log (NPM host, Apache vhost) is
    used, and only when it looks like a host name: the text of the log line is written by the attacker and is never kept."""
    counts: dict[str, int] = {}
    for m in matches:
        d = m.get("domain") if isinstance(m, dict) else None
        d = d.strip().lower().split(":")[0] if isinstance(d, str) else ""
        if d and HOST_RE.fullmatch(d):
            counts[d] = counts.get(d, 0) + 1
    return counts


def epoch(iso: object) -> float | None:
    """An ISO 8601 date in seconds; None when it is not one (BanviewR's connector uses it too)"""
    try:
        return datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def machine_row(m: dict, now: float) -> dict:
    """One machine of log_machines. `mute`: an active agent that sent nothing for an hour; the machine LogviewR runs on has no agent."""
    seen, status = epoch(m.get("lastSeenAt")), str(m.get("status") or "")[:20]
    return {"id": str(m.get("id") or "")[:64], "name": str(m.get("name") or "?")[:60], "status": status, "last_seen": seen,
            "agent": str(m["agentVersion"])[:20] if m.get("agentVersion") else None, "services": [str(s)[:40] for s in m.get("services") or []][:20],
            "mute": status == "active" and seen is not None and now - seen > MUTE_AFTER}


def error_rows(got: dict) -> dict:
    """log_error_summary: counts per file over its last `lines` lines (not a period: never compared from one reading to the next)."""
    if not got.get("enabled"):
        return {"enabled": False, "files": []}
    files = [{"machine": str(f.get("machine") or "?")[:60], "plugin": str(f.get("pluginId") or "?")[:40], "path": str(f.get("path") or "?")[:200],
              "errors": _count(f, "errors"), "warnings": _count(f, "warnings"), "s4xx": _count(f, "status4xx"), "s5xx": _count(f, "status5xx")}
             for f in got.get("files") or [] if isinstance(f, dict)]
    return {"enabled": True, "lines": _count(got, "linesPerFile"), "files": files[:WATCH_FILES]}


def add_domains(stats: dict, search) -> dict:
    """Adds `domains` to the most banned addresses of `stats` and `by_domain` (the domains attacked, with the addresses behind them).
    `search(ip)` returns the matches of a log search for that address; a search that fails leaves that address without domains."""
    per_domain: dict[str, dict] = {}
    for w in stats["top_ips"][:DOMAIN_LOOKUPS]:
        try:
            found = attack_domains(search(w["ip"]))
        except ConnectorError:
            found = {}
        w["domains"] = [{"domain": d, "hits": n} for d, n in sorted(found.items(), key=lambda kv: -kv[1])][:5]
        for d, n in found.items():
            row = per_domain.setdefault(d, {"domain": d, "hits": 0, "ips": 0})
            row["hits"] += n
            row["ips"] += 1
    stats["by_domain"] = sorted(per_domain.values(), key=lambda r: (-r["ips"], -r["hits"]))[:20]
    return stats


def _lookup_domains(ip: str, search) -> list[dict]:
    """The domains one address went after, from a log search; a failing search gives none."""
    try:
        found = attack_domains(search(ip))
    except ConnectorError:
        return []
    return [{"domain": d, "hits": n} for d, n in found.items()]


def add_threat_domains(threats: list[dict], stats: dict | None, search) -> list[dict]:
    """Adds `domains` (the domains the addresses of a threat went after) to each threat. Addresses the statistics already looked up are reused;
    at most THREAT_LOOKUPS others are searched."""
    known = {w["ip"]: w.get("domains") or [] for w in (stats or {}).get("top_ips", [])}
    budget = THREAT_LOOKUPS
    for t in threats:
        hits: dict[str, int] = {}
        for ip in t["ips"][:3]:
            if ip not in known and budget > 0:
                budget -= 1
                known[ip] = _lookup_domains(ip, search)
            for d in known.get(ip, []):
                hits[d["domain"]] = hits.get(d["domain"], 0) + d["hits"]
        t["domains"] = [d for d, _ in sorted(hits.items(), key=lambda kv: -kv[1])][:5]
    return threats


class LogviewR(Connector):
    type = "logviewr"
    label = "LogviewR"
    kinds = ("security",)
    images = ("ghcr.io/erreur32/logviewr", "erreur32/logviewr")
    tested = ("0",)
    fields = (
        Field("url", "URL de LogviewR", "url", required=True, help="ex. http://192.168.1.10:3000 (sans /mcp)"),
        Field("token", "Jeton MCP en lecture seule", "password", required=True, secret=True,
              help="LogviewR → Réglages → MCP → Jetons d'accès : portée « Lecture seule ». Montré une seule fois."),
        Field("verify_tls", "Vérifier le certificat HTTPS", "bool", default=True),
    )
    setup_fields = ("url", "token")
    limit = 130   # s: four short calls, then the slow ones together
    guide = (
        "Dans LogviewR : Réglages → MCP → Vue d'ensemble : activer « Transport HTTP distant ».",
        "Jetons d'accès : créer un jeton nommé « MyServices », portée « Lecture seule ».",
        "Copier le jeton tout de suite : il n'est montré qu'une fois. Un jeton « Lecture/écriture » est refusé par MyServices.",
    )

    _down = ""

    def _rpc(self, method: str, params: dict | None = None, rid: int = 1, timeout: float | None = None) -> dict:
        """One JSON-RPC call. With its own `timeout` (a slow tool), a call that fails does not stop the next ones."""
        if self._down:   # an instance lasts one pass: ten searches do not wait for a service that just did not answer
            raise ConnectorError(self._down)
        payload = {"jsonrpc": "2.0", "id": rid, "method": method}
        if params is not None:
            payload["params"] = params
        req = urllib.request.Request(
            self.conf["url"].rstrip("/") + "/mcp", data=json.dumps(payload).encode(), method="POST",
            headers={"Content-Type": "application/json", "Accept": "application/json, text/event-stream",
                     "Authorization": f"Bearer {self.conf['token']}", "User-Agent": "myservices"})
        ctx = None
        if self.conf.get("verify_tls", True) is False:
            import ssl
            ctx = ssl._create_unverified_context()  # NOSONAR S5527: opt-in per connector for a self-signed LAN certificate
        try:
            with reqstats.timed(self.ctx.owner, req.full_url), urllib.request.urlopen(req, timeout=timeout or self.ctx.timeout, context=ctx) as r:
                got = _body(r.read(), r.headers.get("Content-Type", ""))
        except urllib.error.HTTPError as e:
            hint = {401: " : jeton refusé", 403: " : accès refusé (réseau, ou transport HTTP distant coupé)", 404: " : /mcp introuvable"}.get(e.code, "")
            raise ConnectorError(f"HTTP {e.code}{hint}") from None
        except (OSError, ValueError) as e:
            why = f"{UNREACHABLE} ({getattr(e, 'reason', e)})"
            if timeout is None:
                self._down = why
            raise ConnectorError(why) from None
        if got.get("error"):
            raise ConnectorError(f"MCP : {str((got['error'] or {}).get('message') or got['error'])[:160]}")
        return got.get("result") or {}

    def version(self) -> str | None:
        if not hasattr(self, "_info"):
            self._info = self._rpc("initialize", {"protocolVersion": PROTOCOL, "capabilities": {},
                                                  "clientInfo": {"name": "myservices", "version": "1"}}).get("serverInfo") or {}
        v = self._info.get("version")
        # LogviewR declares its MCP server as a fixed « 1.0.0 », not the app version (0.x): shown only once it is the real one
        return str(v) if v and str(v) != "1.0.0" else None

    def _tool(self, name: str, args: dict | None = None, timeout: float | None = None):
        if name not in READ_TOOLS:  # garde-fou : jamais un outil d'écriture
            raise ConnectorError(f"outil « {name} » non autorisé")
        res = self._rpc("tools/call", {"name": name, "arguments": args or {}}, rid=2, timeout=timeout)
        texts = [c.get("text") or "" for c in res.get("content") or [] if isinstance(c, dict) and c.get("type") == "text"]
        if res.get("isError"):
            raise ConnectorError(f"{name} : {str(texts[0] if texts else 'erreur')[:160]}")
        # Tools that return attacker-written data (f2b_get_active_threats, f2b_lookup_ip, log_search) send a notice first
        # (« UNTRUSTED DATA: … ») and the JSON in the last block
        for text in reversed(texts):
            try:
                return json.loads(text)
            except ValueError:
                continue
        raise ConnectorError(f"{name} : réponse illisible")

    def _logs(self) -> dict:
        sources = (self._tool("log_list_sources") or {}).get("sources") or []
        return {"log_sources": len(sources), "big_logs": self.big_logs()}

    def collect(self) -> dict:
        out = self._logs()
        try:
            watch = self.ctx.cached(f"logviewr-watch-{self.name}-{self.conf['url']}", WATCH_TTL, self.watch)
        except ConnectorError as e:
            return {**out, "log_watch": {"problems": [str(e)[:160]]}}
        return {**out, "log_watch": watch} if watch else out

    def watch(self) -> dict:
        """What the dashboard tools say: machines and their agents, errors per file, Apache traffic of the day. {} with a LogviewR that has none
        of them. A tool that fails leaves the others, its reason in `problems`."""
        tools = self.ctx.cached(f"logviewr-tools-{self.name}-{self.conf['url']}", HOUR, self._dashboard_tools)
        if not tools:
            return {}
        out: dict = {"problems": []}
        if "log_machines" in tools:
            rows = self._attempt(out, "log_machines", timeout=self.ctx.timeout) or {}
            out["machines"] = [machine_row(m, time.time()) for m in rows.get("machines") or [] if isinstance(m, dict)][:WATCH_MACHINES]
        with ThreadPoolExecutor(SLOW_CALLS) as ex:
            errors = ex.submit(self._attempt, out, "log_error_summary", {"limit": WATCH_FILES}) if "log_error_summary" in tools else None
            web = list(ex.map(lambda m: self._apache(out, m), self._served(out))) if "web_stats" in tools else []
        if errors and (got := errors.result()):
            out["errors"] = error_rows(got)
        out["apache"] = [r for r in web if r]
        return out

    def _dashboard_tools(self) -> list[str]:
        return sorted({t.get("name") for t in self._rpc("tools/list").get("tools") or [] if isinstance(t, dict)} & set(DASHBOARD_TOOLS))

    @staticmethod
    def _served(out: dict) -> list[dict]:
        """The machines worth a web_stats, the slowest call: the ones in use where Apache writes logs, without the silent agents (nothing new there)"""
        return [m for m in out.get("machines") or [] if m["status"] in ("local", "active") and "apache" in m["services"] and not m["mute"]]

    def _attempt(self, out: dict, name: str, args: dict | None = None, timeout: float | None = None) -> dict | None:
        """The answer of one dashboard tool; None when it fails, told in out["problems"]."""
        try:
            got = self._tool(name, args, timeout=timeout or SLOW_TIMEOUT)
        except ConnectorError as e:
            out["problems"].append(str(e)[:160])
            return None
        return got if isinstance(got, dict) else None

    def _apache(self, out: dict, m: dict) -> dict | None:
        """Apache traffic of one machine today (UTC day); None without any request. Never added to the NPM traffic MyServices reads itself."""
        got = self._attempt(out, "web_stats", {"machineId": m["id"], "days": 1, "pluginId": "apache"}) or {}
        t = got.get("totals") if isinstance(got.get("totals"), dict) else {}
        if not _count(t, "requests"):
            return None
        return {"machine": m["name"], "partial": bool(got.get("partial")), "requests": _count(t, "requests"),
                "ips": _count(t, "uniqueIps"), "s4xx": _count(t, "status4xx"), "s5xx": _count(t, "status5xx")}

    def search_ip(self, ip: str) -> list:
        """The web log lines of one address (NPM, Apache), for the domain it went after: only the `domain` field is kept (attack_domains).
        A search is kept SEARCH_TTL, found or not; one that fails is asked again at the next collection."""
        key, now = f"logviewr-domains-{self.name}-{self.conf['url']}", time.time()
        kept = {k: v for k, v in self.ctx.cached(key, float("inf"), dict).items() if now - v["at"] < SEARCH_TTL}
        if ip not in kept:
            got = self._tool("log_search", {"query": ip, "pluginIds": WEB_LOGS, "maxResults": 100}) or {}
            kept[ip] = {"at": now, "domains": attack_domains(got.get("matches") or [])}
            self.ctx.cached(key, 0, lambda: kept)
        return [{"domain": d} for d, n in kept[ip]["domains"].items() for _ in range(n)]

    def big_logs(self) -> list[dict]:
        """The biggest log files LogviewR reads (size and date only, never the content), asked once an hour; empty with a LogviewR that lacks the tool."""
        try:
            return self.ctx.cached(f"logviewr-files-{self.name}-{self.conf['url']}", HOUR, self._big_logs)
        except ConnectorError:
            return []

    def _big_logs(self) -> list[dict]:
        files = (self._tool("log_list_files", {"minSizeBytes": BIG_LOGS_MIN, "limit": BIG_LOGS_TOP}) or {}).get("files") or []
        return [{"plugin": str(f.get("pluginId"))[:40], "path": str(f.get("path"))[:200], "size": f["size"], "modified": f.get("modified")}
                for f in files if isinstance(f, dict) and isinstance(f.get("size"), int)][:BIG_LOGS_TOP]

    def test(self) -> Result:
        try:
            v = self.version()
            data = self._logs()
        except ConnectorError as e:
            return Result(False, str(e))
        return Result(True, f"{plural(data['log_sources'], 'source de logs', 'sources de logs')}, {plural(len(data['big_logs']), 'gros journal', 'gros journaux')}", v)

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        web = next((h for h, c in ports if c in (3000, 8080, 5173)), None)
        return {"url": f"http://{ip}:{web}"} if web else None


def add_log_domains(rows: list[dict], conns: list) -> None:
    """The domains the addresses banned by BanviewR went after, searched in the web logs LogviewR reads (in place): `domains` on the most
    banned addresses and the threats, `by_domain` in the statistics. Nothing without a LogviewR or a BanviewR read; a search that fails
    leaves that address without domains."""
    lv = next((c for c in conns if getattr(c, "type", "") == "logviewr"), None)
    if lv is None:
        return
    for r in rows:
        if r.get("connector") != "banviewr" or not r.get("ok") or r.get("stale"):
            continue
        stats = r.get("stats")
        if stats and stats.get("top_ips") and stats.get("domains_by") != "banviewr":   # BanviewR 0.54.0+ reads them itself: its figures stay
            add_domains(stats, lv.search_ip)
        if r.get("threats"):
            r["threats"] = add_threat_domains(r["threats"], stats, lv.search_ip)
