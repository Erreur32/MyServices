"""Web analytics connectors, read only: Rybbit and Umami. Both count people (a script in the page), where the Nginx Proxy Manager logs count
requests, robots included; the Web traffic pages put the two side by side.

Read by the collection, for each site: the figures of the last 24 h (`visits` of the reading). Asked by the Visitors page
only when it is open: the same figures over another period with the visitors now and the curve (`visitors`), and what one site is made of
(`breakdown`: pages, sources, countries, devices). Both tools answer in the same shape. Routes checked in the code of Rybbit 2.10 and Umami 3.5.
"""
from __future__ import annotations

import re
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

from connectors.base import ConnectorError, Field
from connectors.status_kit import StatusConnector, fact, host_port, num, rows

VERIFY = Field("verify_tls", "Vérifier le certificat HTTPS", "bool", default=True, help="à décocher pour un certificat auto-signé")
DAY = 1440            # minutes
HOUR_S = 3600
MAX_SITES = 20
MAX_ROWS = 8          # lines kept of a breakdown
ASKED_ROWS = 100      # lines asked: from there the visits without a source can no longer be worked out
TOGETHER = 4          # sites read at the same time


def _whole(v) -> int:
    return int(num(v, 0))


def _bucket(text: str, hourly: bool) -> str | None:
    """« 2026-12-30 14:00:00 » or « 2026-12-30T14:00:00Z » -> « 2026-12-30T14 » (a day: « 2026-12-30 »); both tools are asked in UTC."""
    m = re.match(r"(\d{4}-\d\d-\d\d)(?:[T ](\d\d))?", str(text))
    if not m:
        return None
    return f"{m[1]}T{m[2] or '00'}" if hourly else m[1]


def curve(points: list[tuple[str, float]], minutes: int, now: float | None = None) -> list[dict]:
    """One point per hour (a day at most) or per day up to the current one, the empty ones at 0: {"t": epoch, "n": visitors}."""
    hourly = minutes <= DAY
    step, count = (HOUR_S, minutes // 60) if hourly else (24 * HOUR_S, minutes // DAY)
    seen: dict[str, float] = {}
    for text, n in points:
        if key := _bucket(text, hourly):
            seen[key] = seen.get(key, 0) + n
    last = int(now or time.time()) // step * step
    times = [last - (count - 1 - i) * step for i in range(count)]
    form = "%Y-%m-%dT%H" if hourly else "%Y-%m-%d"
    return [{"t": t, "n": int(seen.get(time.strftime(form, time.gmtime(t)), 0))} for t in times]


def ranked(items: list[tuple[str, float]]) -> list[dict]:
    """The biggest first; no name = none known (a visit without a source)."""
    return [{"name": n, "count": int(c)} for n, c in sorted(items, key=lambda x: -x[1]) if c > 0][:MAX_ROWS]


class Analytics(StatusConnector):
    """What the two have in common; a tool says how it opens (`headers`), its sites, and its four readings of a site."""
    counted = "sessions"   # what a breakdown counts
    every = 900   # counts over 24 h, one call per site: 15 minutes are enough

    def headers(self) -> dict:
        raise NotImplementedError

    def sites(self, h: dict) -> list[dict]:
        """[{"id", "name", "domain"}]"""
        raise NotImplementedError

    def figures(self, h: dict, site: str, minutes: int, compare: bool = False) -> dict:
        """{"visitors", "sessions", "pageviews", "bounce" (%), "duration" (s), "before" (visitors of the period before)}; None = not known.
        `compare`: the period before is wanted, even when it costs a call more."""
        raise NotImplementedError

    def live(self, h: dict, site: str) -> int | None:
        raise NotImplementedError

    def points(self, h: dict, site: str, minutes: int) -> list[tuple[str, float]]:
        raise NotImplementedError

    def visits_by(self, h: dict, site: str, minutes: int) -> dict[str, list[tuple[str, float]]]:
        """{"pages", "sources", "countries", "devices"}: (name, visits)"""
        raise NotImplementedError

    def _each(self, h: dict, fn) -> list[dict]:
        with ThreadPoolExecutor(TOGETHER) as pool:
            return list(pool.map(fn, self.sites(h)[:MAX_SITES]))

    def collect(self) -> dict:
        h = self.headers()
        sites = self._each(h, lambda s: {**s, **self.figures(h, s["id"], DAY)})
        busiest = max(sites, key=lambda s: s["pageviews"], default=None)
        facts = [fact("Sites", len(sites)), fact("Visiteurs (24 h)", f"{sum(s['visitors'] for s in sites)}"), fact("Pages vues (24 h)", f"{sum(s['pageviews'] for s in sites)}")]
        if busiest and busiest["pageviews"]:
            facts.append(fact("Le plus visité", f"{busiest['name']} ({busiest['pageviews']} pages)"))
        quiet = [f"site « {s['name']} » : aucune page vue en 24 h (script de suivi absent ?)" for s in sites if not s["pageviews"]]
        return {**self.out(None, facts, quiet), "visits": sites}

    def visitors(self, minutes: int) -> list[dict]:
        """Every site over this period, with the visitors now and its curve."""
        h = self.headers()
        return self._each(h, lambda s: {**s, **self.figures(h, s["id"], minutes, compare=True), "now": self.live(h, s["id"]), "curve": curve(self.points(h, s["id"], minutes), minutes)})

    def breakdown(self, site: str, minutes: int) -> dict:
        h = self.headers()
        found = self.visits_by(h, site, minutes)
        if len(found["sources"]) < ASKED_ROWS:   # both tools leave out the visits without a source: the rest of what they count
            known = sum(n for _, n in found["sources"])
            found["sources"].append(("", self.figures(h, site, minutes)[self.counted] - known))
        return {k: ranked(v) for k, v in found.items()}


class Rybbit(Analytics):
    """Rybbit (self-hosted). API key (Bearer, Settings → Account or Organization).
    Routes (GET): /api/organizations, /api/organizations/<id>/sites, /api/sites/<id> then /overview, /overview/time-series, /live-user-count, /metric."""
    type = "rybbit"
    label = "Rybbit"
    images = ("ghcr.io/rybbit-io/rybbit-client", "ghcr.io/rybbit-io/rybbit-backend")
    fields = (
        Field("url", "Adresse de Rybbit", "url", required=True, help="l'adresse de la page Rybbit (elle relaie /api vers le serveur)"),
        Field("api_key", "Clé d'API", "password", required=True, secret=True, help="Settings → Account → API keys"),
        Field("sites", "Sites à suivre (numéros, séparés par des virgules)", help="facultatif : tous les sites de vos organisations sinon"),
        VERIFY,
    )
    setup_fields = ("url", "api_key")
    guide = ("Dans Rybbit : Settings → Account → API keys → nouvelle clé (elle agit avec vos droits ; une clé d'organisation voit tous ses sites).",
             "MyServices ne fait que lire les statistiques de chaque site : visiteurs, pages, provenance, pays, appareils.")
    PARTS = {"pages": "pathname", "sources": "referrer", "countries": "country", "devices": "device_type"}

    def headers(self) -> dict:
        return {"Authorization": f"Bearer {self.conf.get('api_key', '')}"}

    def sites(self, h: dict) -> list[dict]:
        wanted = [s.strip() for s in str(self.conf.get("sites") or "").split(",") if s.strip()]
        if wanted:
            found = [{"siteId": s, **(self._one(h, s))} for s in wanted[:MAX_SITES]]
        else:
            orgs = self.get("/api/organizations", h)
            if not isinstance(orgs, (list, dict)):
                raise ConnectorError("réponse inattendue : l'adresse ne mène pas à l'API de Rybbit")
            found = []
            for o in rows(orgs)[:5]:
                found += rows(o.get("sites")) or rows(self.get(f"/api/organizations/{o.get('id')}/sites", h))
        out = []
        for s in found:
            sid = str(s.get("siteId") or s.get("id"))
            out.append({"id": sid, "name": s.get("name") or s.get("domain") or sid, "domain": s.get("domain")})
        return out

    def _one(self, h: dict, site: str) -> dict:
        """The name and the domain of a site given by its number; nothing when its sheet cannot be read."""
        d = self.get_opt(self._path(site), h)
        d = d.get("data", d) if isinstance(d, dict) else {}
        return {k: d[k] for k in ("name", "domain") if isinstance(d, dict) and d.get(k)}

    @staticmethod
    def _path(site: str, route: str = "", **query) -> str:
        return f"/api/sites/{urllib.parse.quote(site, safe='')}{route}" + (f"?{urllib.parse.urlencode(query)}" if query else "")

    @staticmethod
    def _window(minutes: int, end: int = 0) -> dict:
        return {"past_minutes_start": minutes + end, "past_minutes_end": end, "time_zone": "UTC"}

    def _overview(self, h: dict, site: str, window: dict) -> dict:
        d = self.get(self._path(site, "/overview", **window), h)
        d = d.get("data") if isinstance(d, dict) else None
        return d if isinstance(d, dict) else {}

    def figures(self, h: dict, site: str, minutes: int, compare: bool = False) -> dict:
        o = self._overview(h, site, self._window(minutes))
        before = self._overview(h, site, self._window(minutes, minutes)) if compare else None
        seen = _whole(o.get("sessions")) > 0   # without a visit, a rate of 0 % means nothing
        return {"visitors": _whole(o.get("users")), "sessions": _whole(o.get("sessions")), "pageviews": _whole(o.get("pageviews")),
                "bounce": round(num(o.get("bounce_rate"), 0)) if seen else None, "duration": round(num(o.get("session_duration"), 0)) if seen else None,
                "before": None if before is None else _whole(before.get("users"))}

    def live(self, h: dict, site: str) -> int | None:
        d = self.get_opt(self._path(site, "/live-user-count", minutes=5), h)
        return _whole(d.get("count")) if isinstance(d, dict) else None

    def points(self, h: dict, site: str, minutes: int) -> list[tuple[str, float]]:
        d = self.get_opt(self._path(site, "/overview/time-series", bucket="hour" if minutes <= DAY else "day", **self._window(minutes)), h)
        return [(str(x.get("time")), num(x.get("users"), 0)) for x in rows(d)]

    def visits_by(self, h: dict, site: str, minutes: int) -> dict[str, list[tuple[str, float]]]:
        out = {}
        for part, name in self.PARTS.items():
            d = self.get(self._path(site, "/metric", parameter=name, limit=ASKED_ROWS, **self._window(minutes)), h)
            inner = d.get("data") if isinstance(d, dict) else d   # {"data": {"data": [...], "totalCount": n}}
            out[part] = [(str(x.get("value") or ""), num(x.get("count"), 0)) for x in rows(inner)]
        return out


class Umami(Analytics):
    """Umami (self-hosted). A view-only account (login, then a Bearer token).
    Routes: POST /api/auth/login, GET /api/websites, /api/websites/<id>/stats, /pageviews, /active, /metrics."""
    type = "umami"
    counted = "visitors"
    label = "Umami"
    images = ("ghcr.io/umami-software/umami", "docker.umami.is/umami-software/umami", "umamisoftware/umami")
    fields = (
        Field("url", "Adresse d'Umami", "url", required=True, help="http://<IP>:3000"),
        Field("username", "Utilisateur", required=True, help="un compte « View only »"),
        Field("password", "Mot de passe", "password", required=True, secret=True),
        VERIFY,
    )
    setup_fields = ("url", "username", "password")
    guide = ("Dans Umami : Settings → Users → nouvel utilisateur « myservices », rôle « View only », puis donnez-lui accès aux sites à suivre.",
             "MyServices se connecte avec ce compte et ne fait que lire les statistiques : visiteurs, pages, provenance, pays, appareils.")
    PARTS = {"pages": ("path", "url"), "sources": ("referrer",), "countries": ("country",), "devices": ("device",)}   # the second name: Umami 2

    def headers(self) -> dict:
        try:
            login = self.ctx.http(self.base_url() + "/api/auth/login", method="POST", verify_tls=self.tls(),
                                  body={"username": self.conf.get("username", ""), "password": self.conf.get("password", "")})
        except ConnectorError as e:
            if str(e).startswith(("HTTP 401", "HTTP 403")):
                raise ConnectorError("accès refusé : utilisateur ou mot de passe d'Umami") from None
            raise
        token = login.get("token") if isinstance(login, dict) else None
        if not token:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à Umami")
        return {"Authorization": f"Bearer {token}"}

    def sites(self, h: dict) -> list[dict]:
        return [{"id": str(w.get("id")), "name": w.get("name") or w.get("domain") or "?", "domain": w.get("domain")} for w in rows(self.get("/api/websites?pageSize=50", h))]

    @staticmethod
    def _path(site: str, route: str, minutes: int = 0, **query) -> str:
        if minutes:
            end = int(time.time() * 1000)
            query = {"startAt": end - minutes * 60_000, "endAt": end, **query}
        return f"/api/websites/{urllib.parse.quote(site, safe='')}/{route}" + (f"?{urllib.parse.urlencode(query)}" if query else "")

    def figures(self, h: dict, site: str, minutes: int, compare: bool = False) -> dict:
        d = self.get(self._path(site, "stats", minutes), h)
        d = d if isinstance(d, dict) else {}

        def now(key: str) -> int:   # Umami 2 answers {"value": n, "prev": m}, Umami 3 a bare number
            v = d.get(key)
            return _whole(v.get("value") if isinstance(v, dict) else v)

        old, visits = d.get("visitors"), now("visits")
        before = old.get("prev") if isinstance(old, dict) else (d.get("comparison") or {}).get("visitors")
        return {"visitors": now("visitors"), "sessions": visits, "pageviews": now("pageviews"),
                "bounce": round(100 * min(1, now("bounces") / visits)) if visits else None, "duration": round(now("totaltime") / visits) if visits else None,
                "before": None if before is None else _whole(before)}

    def live(self, h: dict, site: str) -> int | None:
        d = self.get_opt(self._path(site, "active"), h)
        d = d[0] if isinstance(d, list) and d else d
        return _whole(d.get("visitors", d.get("x"))) if isinstance(d, dict) else None

    def points(self, h: dict, site: str, minutes: int) -> list[tuple[str, float]]:
        d = self.get_opt(self._path(site, "pageviews", minutes, unit="hour" if minutes <= DAY else "day", timezone="UTC"), h)
        return [(str(p.get("x")), num(p.get("y"), 0)) for p in rows(d.get("sessions") if isinstance(d, dict) else None)]

    def visits_by(self, h: dict, site: str, minutes: int) -> dict[str, list[tuple[str, float]]]:
        out = {}
        for part, names in self.PARTS.items():
            found = next((r for n in names if (r := rows(self.get_opt(self._path(site, "metrics", minutes, type=n, limit=ASKED_ROWS), h)))), [])
            out[part] = [(str(x.get("x") or ""), num(x.get("y"), 0)) for x in found]
        return out

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        return {"url": f"http://{ip}:{host_port(ports, 3000) or 3000}"}
