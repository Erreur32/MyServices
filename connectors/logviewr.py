"""LogviewR : fail2ban (jails, bannissements, menaces) et recherche dans les journaux, en lecture seule, par son serveur MCP.

LogviewR n'a pas d'API REST à jeton : il parle MCP (Streamable HTTP, sans état) sur POST /mcp, avec un jeton « Lecture seule »
(Réglages → MCP → Jetons d'accès). Il faut y activer « Transport HTTP distant » (désactivé par défaut). MyServices n'appelle que
des outils de lecture : f2b_list_jails, f2b_get_metrics, f2b_get_ban_history, f2b_get_active_threats, log_list_sources.
Jamais f2b_ban_ip, f2b_unban_ip, f2b_jail_start, f2b_jail_stop (écriture) : un jeton « read » les refuserait de toute façon.
Les textes des journaux viennent d'attaquants : seuls des nombres, des IP et des noms de prison sont gardés, aucun texte libre.
"""
from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.request

from connectors.base import Connector, ConnectorError, Field, Result
from msv.core.plural import plural

PROTOCOL = "2025-06-18"
BIG_LOGS_MIN, BIG_LOGS_TOP = 10 * 1048576, 8   # biggest log files: over 10 MB, the first 8
READ_TOOLS = ("f2b_list_jails", "f2b_get_metrics", "f2b_get_ban_history", "f2b_get_active_threats", "log_list_sources", "log_search", "f2b_lookup_ip", "log_list_files")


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
ORIGIN_LOOKUPS = 10   # the most banned addresses whose country and network are asked
THREAT_LOOKUPS = 6   # addresses of active threats searched for their domains when the statistics do not already know them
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


def add_origins(stats: dict, lookup) -> dict:
    """Adds `country` and `asn` to the most banned addresses of `stats`. `lookup(ip)` returns LogviewR's answer; one that fails leaves that address without."""
    for w in stats["top_ips"][:ORIGIN_LOOKUPS]:
        try:
            w.update(origin_of(lookup(w["ip"]) or {}))
        except ConnectorError:
            w.update({"country": None, "asn": None, "org": None})
    return stats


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


def cluster(c: dict) -> dict:
    """An active threat (LogviewR ThreatCluster) reduced to safe fields: kind, IPs, jails, numbers and the AS number. The whois
    organisation name is left out: free text written by third parties."""
    ips = [str(i) for i in c.get("ips") or [] if isinstance(i, str) and re.fullmatch(r"[0-9a-fA-F:.]{3,45}", i)]
    return {"key": str(c.get("clusterKey") or "")[:80], "kind": c.get("kind") if c.get("kind") in ("ip_escalation", "asn_campaign") else "autre",
            "ips": ips[:20], "ip_count": len(ips), "jails": [str(j)[:40] for j in c.get("jails") or [] if isinstance(j, str)][:10],
            "bans": c.get("totalBans") if isinstance(c.get("totalBans"), int) else None,
            "first": c.get("firstSeen") if isinstance(c.get("firstSeen"), (int, float)) else None,
            "last": c.get("lastSeen") if isinstance(c.get("lastSeen"), (int, float)) else None,
            "severity": c.get("severity") if isinstance(c.get("severity"), (int, float)) else None,
            "asn": str(c["asn"])[:20] if isinstance(c.get("asn"), (str, int)) and re.fullmatch(r"(AS)?\d{1,10}", str(c["asn"])) else None}


def _threat_rows(threats: object) -> list:
    """The active threats of f2b_get_active_threats: a list, or the first list of an object ({threats: […]})."""
    if isinstance(threats, list):
        return threats
    if not isinstance(threats, dict):
        return []
    return next((v for v in threats.values() if isinstance(v, list)), [])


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
    guide = (
        "Dans LogviewR : Réglages → MCP → Vue d'ensemble : activer « Transport HTTP distant ».",
        "Jetons d'accès : créer un jeton nommé « MyServices », portée « Lecture seule ».",
        "Copier le jeton tout de suite : il n'est montré qu'une fois. Un jeton « Lecture/écriture » est refusé par MyServices.",
    )

    def _rpc(self, method: str, params: dict | None = None, rid: int = 1) -> dict:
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
            with urllib.request.urlopen(req, timeout=self.ctx.timeout, context=ctx) as r:
                got = _body(r.read(), r.headers.get("Content-Type", ""))
        except urllib.error.HTTPError as e:
            hint = {401: " : jeton refusé", 403: " : accès refusé (réseau, ou transport HTTP distant coupé)", 404: " : /mcp introuvable"}.get(e.code, "")
            raise ConnectorError(f"HTTP {e.code}{hint}") from None
        except (OSError, ValueError) as e:
            raise ConnectorError(f"injoignable ({getattr(e, 'reason', e)})") from None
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

    def _tool(self, name: str, args: dict | None = None):
        if name not in READ_TOOLS:  # garde-fou : jamais un outil d'écriture
            raise ConnectorError(f"outil « {name} » non autorisé")
        res = self._rpc("tools/call", {"name": name, "arguments": args or {}}, rid=2)
        texts = [c.get("text") or "" for c in res.get("content") or [] if isinstance(c, dict) and c.get("type") == "text"]
        if res.get("isError"):
            raise ConnectorError(f"{name} : {str(texts[0] if texts else 'erreur')[:160]}")
        # Tools that return attacker-written data (f2b_get_active_threats, f2b_lookup_ip, log_search) send a notice first
        # (« UNTRUSTED DATA: … ») and the JSON in a second block: the first block that parses is the payload
        for text in texts:
            try:
                return json.loads(text)
            except ValueError:
                continue
        raise ConnectorError(f"{name} : réponse illisible")

    def collect(self) -> dict:
        sources = (self._tool("log_list_sources") or {}).get("sources") or []
        own = {"log_sources": len(sources), "big_logs": self.big_logs()}
        try:   # fail2ban cut in LogviewR (or no fail2ban on its machine): the card stays read, with its logs
            return {**self.fail2ban(), **own}
        except ConnectorError as e:
            return {"jails": [], "bans_24h": 0, "bans": [], "threat_count": 0, "threats": [], "metrics": None, "stats": None,
                    "f2b_off": str(e)[:200], **own}

    def fail2ban(self) -> dict:
        """What LogviewR reads of the fail2ban of its machine: jails, bans, active threats, metrics and a week of statistics."""
        jails = self._tool("f2b_list_jails")
        names = [j if isinstance(j, str) else (j or {}).get("name") for j in (jails or {}).get("jails") or []]
        events = (self._tool("f2b_get_ban_history", {"days": 1, "limit": 1000}) or {}).get("events") or []
        threats = self._tool("f2b_get_active_threats")
        metrics = self._tool("f2b_get_metrics")
        def search(ip):
            return (self._tool("log_search", {"query": ip, "pluginIds": WEB_LOGS, "maxResults": 100}) or {}).get("matches") or []
        try:   # a week of history for the statistics; an older LogviewR that refuses it just has no statistics
            week = (self._tool("f2b_get_ban_history", {"days": 7, "limit": HISTORY_LIMIT}) or {}).get("events") or []
            stats = add_origins(add_domains(ban_stats(week, time.time()), search),
                                lambda ip: self._tool("f2b_lookup_ip", {"ip": ip}))
        except ConnectorError:
            stats = None
        bans = [{"ip": e.get("ip"), "jail": e.get("jail"), "time": e.get("timeofban"), "failures": e.get("failures")}
                for e in events if isinstance(e, dict)]
        raw = _threat_rows(threats)
        return {"jails": [n for n in names if n], "bans_24h": len(bans), "bans": bans[:200],
                "threat_count": len(raw), "threats": add_threat_domains([cluster(c) for c in raw if isinstance(c, dict)][:50], stats, search),
                "metrics": metrics if isinstance(metrics, dict) else None, "stats": stats}

    def big_logs(self) -> list[dict]:
        """The biggest log files LogviewR reads (size and date only, never the content); empty with a LogviewR that lacks the tool."""
        try:
            files = (self._tool("log_list_files", {"minSizeBytes": BIG_LOGS_MIN, "limit": BIG_LOGS_TOP}) or {}).get("files") or []
        except ConnectorError:
            return []
        return [{"plugin": str(f.get("pluginId"))[:40], "path": str(f.get("path"))[:200], "size": f["size"], "modified": f.get("modified")}
                for f in files if isinstance(f, dict) and isinstance(f.get("size"), int)][:BIG_LOGS_TOP]

    def test(self) -> Result:
        try:
            v = self.version()
            data = self.collect()
        except ConnectorError as e:
            return Result(False, str(e))
        if data.get("f2b_off"):
            return Result(True, f"fail2ban non lu ({data['f2b_off'][:80]}), {plural(data['log_sources'], 'source de logs', 'sources de logs')}", v)
        return Result(True, f"{plural(len(data['jails']), 'jail')}, {plural(data['bans_24h'], 'bannissement')} en 24 h", v)

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        web = next((h for h, c in ports if c in (3000, 8080, 5173)), None)
        return {"url": f"http://{ip}:{web}"} if web else None
