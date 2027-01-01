"""BanviewR: fail2ban (jails, bans, repeat offenders) of every instance it follows, read-only, through its REST API.

An API token with the « read » scope (BanviewR → Tokens), sent as `Authorization: Bearer bvr_…`. Only GET routes are called: /api/health
(version, public), the global view (/api/all/jails, /history, /threats, /stats over 30 days: countries, network owners, places, failures per
jail) and, every 15 minutes (BanviewR allows 10 firewall audits a minute), the firewall of each instance (/api/hosts, /hosts/<id>/firewall:
what iptables, ipset and nftables BanviewR can read, how each jail bans, the problems it finds; /hosts/<id>/firewall/sets: the ipset and nft
sets). Its own alerts too (/api/all/alerts: a stopped jail, a jail that sees nothing, old filters…); the ones on sites, Cloudflare sending,
notifications and geolocation are kept by BanviewR for its signed-in admins, a token never gets them. Never a ban, an unban, a jail action or a set copy.
Every answer is `{success: true, result: {ok: true, …}}`. Addresses and jail names come from fail2ban; the network owner's name (geo.org) is
third-party text, so it is cut down like LogviewR's (connectors/logviewr.py origin_of) or left out.
The fields are the ones of the LogviewR connector, so the Security › Fail2ban page shows both the same way.
"""
from __future__ import annotations

import re
import time
from datetime import datetime

from connectors.base import Connector, ConnectorError, Field, Result
from connectors.logviewr import ASN_RE, COUNTRY_RE, IP_RE, ORG_UNSAFE, HISTORY_LIMIT, ban_stats
from msv.core.plural import plural

THREAT_HOURS = 24      # window of the repeat offenders
THREATS_MAX = 50
BANS_MAX = 200
STATS_DAYS = 30        # the long view of /all/stats (its own figures: no history row limit)
DOMAINS_SINCE = (0, 54, 0)   # BanviewR reads the domain of each ban (/all/domains, `domain` in the history) from this version on
DOMAINS_DAYS = (1, 7, 30)    # the windows of the bans by domain; 7 days is the one the other statistics use
DOMAIN_RE = re.compile(r"^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$")
VERSION_TTL = 3600           # s: BanviewR's version, read again once an hour
TOP = 10
FIREWALL_TTL = 900     # the firewall is read every 15 minutes at most
HOSTS_MAX = 20
ISSUES_MAX = 50
SETS_MAX = 100
ALERTS_MAX = 50
ALERT_NAMES = 5        # BanviewR gives the first ones, `count` has them all
# The alerts worth a look here. Left out: `firewall` (the problems of each firewall, already read with their fix), and agentOutdated (BanviewR's own upkeep)
ALERT_KINDS = frozenset(("cloudflareBanned", "jailsBlind", "jailsUnreadable", "filtersStale", "firewallAlign", "firewallUnread", "f2bDatabase", "f2bLog",
                         "recidiveBlind", "historyShort", "jailsStopped", "blocklist", "agentUpdate"))


def _result(got: object, key: str) -> list:
    """The list `key` of a BanviewR answer, empty when the shape is not the expected one."""
    res = got.get("result") if isinstance(got, dict) else None
    v = res.get(key) if isinstance(res, dict) else None
    return v if isinstance(v, list) else []


def _epoch(iso: object) -> float | None:
    try:
        return datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def _jail(v: object) -> str:
    return str(v or "?")[:60]


def _n(v: object) -> int:
    return v if isinstance(v, int) and not isinstance(v, bool) else 0


def _obj(got: object, key: str) -> dict:
    """The object `key` of a BanviewR answer, empty when the shape is not the expected one."""
    res = got.get("result") if isinstance(got, dict) else None
    v = res.get(key) if isinstance(res, dict) else None
    return v if isinstance(v, dict) else {}


def _text(v: object, most: int) -> str | None:
    """Third-party text (an owner's or a city's name) cleaned like LogviewR's, cut; None when empty"""
    t = " ".join(ORG_UNSAFE.sub("", str(v or "")).split())[:most]
    return t or None


def _country(v: object) -> str | None:
    code = str(v or "")
    return code.upper() if COUNTRY_RE.fullmatch(code) else None


def wide_stats(st: dict) -> dict | None:
    """/all/stats over STATS_DAYS days: totals, countries, network owners, places (with BanviewR's city database) and jails with their failures."""
    if not st:
        return None
    countries = [{"country": c, "bans": _n(r.get("bans")), "ips": _n(r.get("ips"))} for r in st.get("countries") or [] if isinstance(r, dict) and (c := _country(r.get("country")))]
    orgs = [{"org": o, "bans": _n(r.get("bans")), "ips": _n(r.get("ips"))} for r in st.get("orgs") or [] if isinstance(r, dict) and (o := _text(r.get("org"), 48))]
    places = [{"city": _text(r.get("city"), 48), "country": _country(r.get("country")), "bans": _n(r.get("bans")), "ips": _n(r.get("ips"))}
              for r in st.get("places") or [] if isinstance(r, dict)]
    jails = [{"jail": _jail(r.get("jail")), "bans": _n(r.get("bans")), "failures": _n(r.get("failures"))} for r in st.get("topJails") or [] if isinstance(r, dict)]
    first = st.get("firstBanAt")
    return {"days": STATS_DAYS, "bans": _n(st.get("totalBans")), "ips": _n(st.get("uniqueIps")), "countries": countries[:TOP], "orgs": orgs[:TOP],
            "places": [p for p in places if p["city"] or p["country"]][:TOP], "jails": jails[:20], "first_ban": first if isinstance(first, (int, float)) else None}


READABLE = ("iptables", "ipset", "nftables")


def _issue(r: dict) -> dict:
    return {"severity": "critical" if r.get("severity") == "critical" else "warning", "kind": str(r.get("kind") or "?")[:20], "jail": _jail(r["jail"]) if r.get("jail") else None,
            "target": str(r["target"])[:80] if r.get("target") else None, "ip": str(r["ip"]) if IP_RE.fullmatch(str(r.get("ip") or "")) else None,
            "fix": str(r["fix"])[:300] if r.get("fix") else None}


def _set(r: dict) -> dict:
    owner = r.get("owner") if isinstance(r.get("owner"), dict) else {}
    return {"name": str(r.get("name") or "?")[:60], "source": "nft" if r.get("source") == "nft" else "ipset", "table": str(r["table"])[:60] if r.get("table") else None,
            "family": r.get("family") if r.get("family") in ("ipv4", "ipv6") else None, "entries": _n(r.get("entries")), "hooked": bool(r.get("hooked")),
            "allows": bool(r.get("allows")), "owner": owner.get("kind") if owner.get("kind") in ("banviewr", "fail2ban", "docker") else "other",
            "owner_label": _jail(owner["label"]) if owner.get("label") else None}


def firewall_row(name: str, audit: dict, sets: dict) -> dict:
    """The firewall of one instance: what BanviewR can read, how each jail bans, its problems and its sets."""
    readable = {k: bool((audit.get("readable") or sets.get("readable") or {}).get(k)) for k in READABLE}
    jails = [{"jail": _jail(j.get("jail")), "banned": _n(j.get("banned")), "kinds": sorted({str(a.get("kind")) for a in j.get("actions") or [] if isinstance(a, dict) and a.get("kind") in (*READABLE, "other")})}
             for j in audit.get("jails") or [] if isinstance(j, dict)]
    issues = [_issue(r) for r in audit.get("issues") or [] if isinstance(r, dict)]
    return {"host": name, "readable": readable, "jails": jails[:50], "issues": issues[:ISSUES_MAX], "sets": [_set(r) for r in sets.get("sets") or [] if isinstance(r, dict)][:SETS_MAX]}


def alert_row(r: object, hosts: dict[int, str]) -> dict | None:
    """One alert of BanviewR, checked: a kind it is worth telling here, its level, its instance by name, the jails, filters or addresses concerned."""
    if not isinstance(r, dict) or r.get("kind") not in ALERT_KINDS or r.get("level") not in ("danger", "warn"):
        return None
    host = r.get("hostId")
    names = [t for n in r.get("names") or [] if (t := _text(n, 60))]
    ips = [str(ip) for ip in r.get("ips") or [] if IP_RE.fullmatch(str(ip))]
    return {"kind": r["kind"], "level": r["level"], "host": hosts.get(host, f"instance {host}") if isinstance(host, int) else None,
            "count": _n(r.get("count")), "names": names[:ALERT_NAMES], "ips": ips[:ALERT_NAMES]}


def origin(geo: object) -> dict:
    """{country, asn, org} from BanviewR's local GeoIP: strict country code and AS number, owner name cleaned and cut."""
    geo = geo if isinstance(geo, dict) else {}
    code, asn = str(geo.get("country") or ""), ASN_RE.fullmatch(str(geo.get("asn") or ""))
    org = " ".join(ORG_UNSAFE.sub("", str(geo.get("org") or "")).split())[:48]
    return {"country": code.upper() if COUNTRY_RE.fullmatch(code) else None, "asn": f"AS{asn.group(1)}" if asn else None, "org": org or None}


PATH_UNSAFE = re.compile(r"[^\w/.\-~%?=&+:@]")


def _path(v: object) -> str | None:
    """A path an attacker asked for (third-party text): only the characters of a URL path, cut; None when empty"""
    t = PATH_UNSAFE.sub("", str(v or ""))[:120]
    return t or None


def _domain(v: object) -> str | None:
    """A domain BanviewR read in the log lines of a ban, checked (lower case, a name, never an address); None for none or unread"""
    d = str(v or "").strip().lower()
    return d if DOMAIN_RE.fullmatch(d) else None


def version_tuple(v: str | None) -> tuple[int, ...]:
    """« 0.54.1 » -> (0, 54, 1); () when unreadable"""
    m = re.match(r"v?(\d+)\.(\d+)(?:\.(\d+))?", str(v or ""))
    return tuple(int(x or 0) for x in m.groups()) if m else ()


def domain_list(stats: dict) -> list[dict]:
    """The rows of /all/domains (result.stats.domains), checked: domain, bans, addresses, jails, paths, last ban, most banned addresses"""
    out = []
    for d in stats.get("domains") or []:
        name = _domain(d.get("domain")) if isinstance(d, dict) else None
        if not name:
            continue
        paths = [{"path": _path(x.get("path")), "bans": _n(x.get("bans"))} for x in d.get("paths") or [] if isinstance(x, dict) and _path(x.get("path"))]
        ips = [{"ip": str(x["ip"]), "count": _n(x.get("count")), "country": origin(x.get("geo"))["country"]}
               for x in d.get("topIps") or [] if isinstance(x, dict) and IP_RE.fullmatch(str(x.get("ip") or ""))]
        out.append({"domain": name, "bans": _n(d.get("bans")), "ips": _n(d.get("ips")), "jails": [_jail(j) for j in d.get("jails") or [] if isinstance(j, str)][:8],
                    "paths": paths[:3], "last": _epoch(d.get("lastBanAt")), "top_ips": ips[:5]})
    return out


def by_domain(windows: dict[int, list[dict]]) -> list[dict]:
    """The bans by domain over 1, 7 and 30 days, one row per domain. `hits` and `ips` are the 7-day figures, as the other statistics; the
    details (jails, paths, last ban, addresses) come from the widest window that has the domain."""
    rows: dict[str, dict] = {}
    for days in sorted(windows, reverse=True):
        for d in windows[days]:
            row = rows.setdefault(d["domain"], {"domain": d["domain"], "hits": 0, "ips": 0, **{k: d[k] for k in ("jails", "paths", "last", "top_ips")}})
            row[f"bans_{days}d"] = d["bans"]
            if days == 7:
                row["hits"], row["ips"] = d["bans"], d["ips"]
    return sorted(rows.values(), key=lambda r: (-r["ips"], -r["hits"], r["domain"]))


def ip_domains(events: list[dict], ip: str) -> list[dict]:
    """The domains one address went after, from the domain of each of its bans"""
    hits: dict[str, int] = {}
    for e in events:
        if e["ip"] == ip and e.get("domain"):
            hits[e["domain"]] = hits.get(e["domain"], 0) + 1
    return [{"domain": d, "hits": n} for d, n in sorted(hits.items(), key=lambda kv: (-kv[1], kv[0]))][:5]


def events_of(rows: list) -> list[dict]:
    """Ban history rows as the events ban_stats reads (timeofban, ip, jail, failures), with where the address comes from."""
    out = []
    for r in rows:
        t = _epoch(r.get("bannedAt")) if isinstance(r, dict) else None
        ip = str(r.get("ip") or "") if isinstance(r, dict) else ""
        if t is None or not IP_RE.fullmatch(ip):
            continue
        failures = r.get("failures")
        out.append({"timeofban": t, "ip": ip, "jail": _jail(r.get("jail")), "failures": failures if isinstance(failures, int) else 0,
                    "origin": origin(r.get("geo")), "domain": _domain(r.get("domain"))})
    return out


def threat(r: dict) -> dict | None:
    """An address of the window banned by two jails or more (it goes from one to the next), in the shape of LogviewR's active threats.
    A repeat offender of a single jail is not one: each new threat raises an alert, and recidive in one jail is fail2ban doing its work."""
    ip, bans = str(r.get("ip") or ""), r.get("bans")
    jails = sorted({_jail(j) for j in r.get("jails") or [] if isinstance(j, str)})
    if not IP_RE.fullmatch(ip) or not isinstance(bans, int) or len(jails) < 2:
        return None
    return {"key": f"ip:{ip}", "kind": "ip_escalation", "ips": [ip], "ip_count": 1, "jails": jails[:10],
            "bans": bans, "first": _epoch(r.get("firstBanAt")), "last": _epoch(r.get("lastBanAt")), "severity": None, "asn": origin(r.get("geo"))["asn"]}


def stats_of(events: list[dict], now: float) -> dict:
    """ban_stats over the week, then the origin of the most banned addresses, already known from the history (no extra call)."""
    stats = ban_stats(events, now)
    where = {e["ip"]: e["origin"] for e in events}
    for w in stats["top_ips"]:
        w.update(where.get(w["ip"]) or {"country": None, "asn": None, "org": None})
        if found := ip_domains(events, w["ip"]):   # BanviewR 0.54.0+: the domain read with each ban
            w["domains"] = found
    return stats


class BanviewR(Connector):
    type = "banviewr"
    label = "BanviewR"
    kinds = ("security",)
    images = ("ghcr.io/erreur32/banviewr",)
    tested = ("0",)
    fields = (
        Field("url", "URL de BanviewR", "url", required=True, help="ex. http://192.168.1.10:3025"),
        Field("token", "Jeton d'API en lecture", "password", required=True, secret=True,
              help="BanviewR → Jetons d'API : portée « read ». Montré une seule fois."),
        Field("verify_tls", "Vérifier le certificat HTTPS", "bool", default=True),
    )
    setup_fields = ("url", "token")
    guide = (
        "Dans BanviewR (compte admin) : Jetons d'API → nouveau jeton nommé « MyServices », portée « read » seulement.",
        "Copier le jeton (bvr_…) tout de suite : il n'est montré qu'une fois. MyServices ne fait que lire, jamais un bannissement.",
        "BanviewR n'écoute que sur 127.0.0.1 par défaut : il doit être joignable depuis MyServices (HOST dans son docker-compose, ou un proxy).",
    )

    def _get(self, path: str) -> object:
        try:
            return self.ctx.http(self.conf["url"].rstrip("/") + "/api" + path, headers={"Authorization": f"Bearer {self.conf['token']}"},
                                 verify_tls=self.conf.get("verify_tls", True) is not False)
        except ConnectorError as e:
            if str(e).startswith("HTTP 401"):
                raise ConnectorError("jeton refusé (jeton bvr_… ?)") from None
            if str(e).startswith("HTTP 403"):
                raise ConnectorError("accès refusé : le jeton doit avoir la portée « read »") from None
            raise

    def version(self) -> str | None:
        res = self._get("/health")
        v = res.get("result", {}).get("version") if isinstance(res, dict) and isinstance(res.get("result"), dict) else None
        return str(v) if v else None

    def _hosts(self) -> list[dict]:
        """The instances BanviewR follows, the ones with a usable id"""
        return [h for h in _result(self._get("/hosts"), "hosts") if isinstance(h, dict) and isinstance(h.get("id"), int)]

    def firewall(self) -> list[dict]:
        """The firewall of each instance BanviewR follows (reachable ones; an unreachable one says so)."""
        out = []
        for h in self._hosts()[:HOSTS_MAX]:
            name = str(h.get("name") or h["id"])[:60]
            if not (h.get("status") or {}).get("reachable"):
                out.append({"host": name, "error": "instance injoignable"})
                continue
            try:
                out.append(firewall_row(name, _obj(self._get(f"/hosts/{h['id']}/firewall"), "audit"), (self._get(f"/hosts/{h['id']}/firewall/sets") or {}).get("result") or {}))
            except ConnectorError as e:
                out.append({"host": name, "error": str(e)[:160]})
        return out

    def _host_names(self) -> dict[int, str]:
        """The name of each instance by its id; empty when the list is refused (the alerts then say « instance 1 »)"""
        try:
            return {h["id"]: str(h.get("name") or h["id"])[:60] for h in self._hosts()}
        except ConnectorError:
            return {}

    def alerts(self) -> list[dict]:
        """What BanviewR itself says deserves a look, worst first. The names of the instances are asked only when there is something to tell."""
        rows = _result(self._get("/all/alerts"), "alerts")
        hosts = self._host_names() if rows else {}
        return [a for r in rows if (a := alert_row(r, hosts))][:ALERTS_MAX]

    def _add_alerts(self, out: dict) -> None:
        """The alerts, or why they could not be read; an older BanviewR without them (404) says nothing."""
        try:
            out["alerts"] = self.alerts()
        except ConnectorError as e:
            if not str(e).startswith("HTTP 404"):
                out["alerts_error"] = str(e)[:160]

    def collect(self) -> dict:
        now = time.time()
        jails_answer = self._get("/all/jails")
        jails = [r for r in _result(jails_answer, "jails") if isinstance(r, dict)]
        down = [str(h.get("name"))[:60] for h in _result(jails_answer, "unreachable") if isinstance(h, dict)]
        week = [e for e in events_of(_result(self._get(f"/all/history?limit={HISTORY_LIMIT}"), "bans")) if now - e["timeofban"] < 7 * 86400]
        day = [e for e in week if now - e["timeofban"] < 86400]
        threats = [t for t in (threat(r) for r in _result(self._get(f"/all/threats?hours={THREAT_HOURS}"), "threats") if isinstance(r, dict)) if t]
        threats.sort(key=lambda t: -t["bans"])
        out = {"jails": [_jail(j.get("name")) for j in jails if j.get("name")],
               "banned_now": sum(j["currentlyBanned"] for j in jails if isinstance(j.get("currentlyBanned"), int)),
               "bans_24h": len(day), "bans": [{"ip": e["ip"], "jail": e["jail"], "time": e["timeofban"], "failures": e["failures"]} for e in day][:BANS_MAX],
               "threat_count": len(threats), "threats": threats[:THREATS_MAX], "stats": stats_of(week, now) if week else None}
        if out["stats"] is not None:
            out["stats"]["wide"] = wide_stats(_obj(self._get(f"/all/stats?days={STATS_DAYS}&slots=false"), "stats"))
            self._add_domains(out["stats"])
        try:   # a token limited to some instances, or an older BanviewR: no firewall, the rest stays read
            out["firewall"] = self.ctx.cached(f"banviewr-{self.name}-firewall", FIREWALL_TTL, self.firewall)
        except ConnectorError as e:
            out["firewall_error"] = str(e)[:160]
        self._add_alerts(out)
        if down:
            out["problems"] = [f"instance « {n} » injoignable : ses jails manquent" for n in down]
        return out

    def _add_domains(self, stats: dict) -> None:
        """Bans by domain, from BanviewR 0.54.0 on (its own reading of the log lines kept with each ban); an older one, or a refused call,
        leaves them to LogviewR (connectors.logviewr.add_log_domains)"""
        try:
            if version_tuple(self.ctx.cached(f"banviewr-{self.name}-version", VERSION_TTL, self.version)) < DOMAINS_SINCE:
                return
            rows = by_domain({days: domain_list(_obj(self._get(f"/all/domains?days={days}"), "stats")) for days in DOMAINS_DAYS})
        except ConnectorError:
            return
        stats["by_domain"], stats["domains_by"] = rows, "banviewr"

    def test(self) -> Result:
        try:
            v = self.version()
            data = self.collect()
        except ConnectorError as e:
            return Result(False, str(e))
        return Result(True, f"{plural(len(data['jails']), 'jail')}, {plural(data['bans_24h'], 'bannissement')} en 24 h", v)

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        web = next((h for h, c in ports if c == 3025), None)
        return {"url": f"http://{ip}:{web}"} if web else None
