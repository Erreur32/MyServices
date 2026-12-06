"""BanviewR: fail2ban (jails, bans, repeat offenders) of every instance it follows, read-only, through its REST API.

An API token with the « read » scope (BanviewR → Tokens), sent as `Authorization: Bearer bvr_…`. Only GET routes are called: /api/health
(version, public), the global view (/api/all/jails, /history, /threats, /stats over 30 days: countries, network owners, places, failures per
jail) and, every 15 minutes (BanviewR allows 10 firewall audits a minute), the firewall of each instance (/api/hosts, /hosts/<id>/firewall:
what iptables, ipset and nftables BanviewR can read, how each jail bans, the problems it finds; /hosts/<id>/firewall/sets: the ipset and nft
sets). Never a ban, an unban, a jail action or a set copy.
Every answer is `{success: true, result: {ok: true, …}}`. Addresses and jail names come from fail2ban; the network owner's name (geo.org) is
third-party text, so it is cut down like LogviewR's (connectors/logviewr.py origin_of) or left out.
The fields are the ones of the LogviewR connector, so the Security › Fail2ban page shows both the same way.
"""
from __future__ import annotations

import time
from datetime import datetime

from connectors.base import Connector, ConnectorError, Field, Result
from connectors.logviewr import ASN_RE, COUNTRY_RE, IP_RE, ORG_UNSAFE, HISTORY_LIMIT, ban_stats
from msv.core.plural import plural

THREAT_HOURS = 24      # window of the repeat offenders
THREATS_MAX = 50
BANS_MAX = 200
STATS_DAYS = 30        # the long view of /all/stats (its own figures: no history row limit)
TOP = 10
FIREWALL_TTL = 900     # the firewall is read every 15 minutes at most
HOSTS_MAX = 20
ISSUES_MAX = 50
SETS_MAX = 100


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


def origin(geo: object) -> dict:
    """{country, asn, org} from BanviewR's local GeoIP: strict country code and AS number, owner name cleaned and cut."""
    geo = geo if isinstance(geo, dict) else {}
    code, asn = str(geo.get("country") or ""), ASN_RE.fullmatch(str(geo.get("asn") or ""))
    org = " ".join(ORG_UNSAFE.sub("", str(geo.get("org") or "")).split())[:48]
    return {"country": code.upper() if COUNTRY_RE.fullmatch(code) else None, "asn": f"AS{asn.group(1)}" if asn else None, "org": org or None}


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
                    "origin": origin(r.get("geo"))})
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

    def firewall(self) -> list[dict]:
        """The firewall of each instance BanviewR follows (reachable ones; an unreachable one says so)."""
        out = []
        for h in [h for h in _result(self._get("/hosts"), "hosts") if isinstance(h, dict) and isinstance(h.get("id"), int)][:HOSTS_MAX]:
            name = str(h.get("name") or h["id"])[:60]
            if not (h.get("status") or {}).get("reachable"):
                out.append({"host": name, "error": "instance injoignable"})
                continue
            try:
                out.append(firewall_row(name, _obj(self._get(f"/hosts/{h['id']}/firewall"), "audit"), (self._get(f"/hosts/{h['id']}/firewall/sets") or {}).get("result") or {}))
            except ConnectorError as e:
                out.append({"host": name, "error": str(e)[:160]})
        return out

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
        try:   # a token limited to some instances, or an older BanviewR: no firewall, the rest stays read
            out["firewall"] = self.ctx.cached(f"banviewr-{self.name}-firewall", FIREWALL_TTL, self.firewall)
        except ConnectorError as e:
            out["firewall_error"] = str(e)[:160]
        if down:
            out["problems"] = [f"instance « {n} » injoignable : ses prisons manquent" for n in down]
        return out

    def test(self) -> Result:
        try:
            v = self.version()
            data = self.collect()
        except ConnectorError as e:
            return Result(False, str(e))
        return Result(True, f"{plural(len(data['jails']), 'prison')}, {plural(data['bans_24h'], 'bannissement')} en 24 h", v)

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        web = next((h for h, c in ports if c == 3025), None)
        return {"url": f"http://{ip}:{web}"} if web else None
