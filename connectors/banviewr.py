"""BanviewR: fail2ban (jails, bans, repeat offenders) of every instance it follows, read-only, through its REST API.

An API token with the « read » scope (BanviewR → Tokens), sent as `Authorization: Bearer bvr_…`. Only GET routes of the global view are called:
/api/health (version, public), /api/all/jails, /api/all/history and /api/all/threats. Never a ban, an unban or a jail action.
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
