"""Web servers and reverse proxies (Traefik, Caddy, Apache) and the ntfy notification server, read only, each by what it publishes for reading.

  Traefik  its API (api.insecure, or the dashboard router behind basic auth): GET /api/version, /api/overview, /api/http/routers, /api/http/services
  Caddy    its Prometheus metrics (the `metrics` handler or the admin endpoint's /metrics): reverse proxy upstreams up or down, last config reload.
           Never the admin API itself (:2019): it writes the configuration and has no account.
  Apache   mod_status, machine-readable: GET /server-status?auto (uptime, requests, busy and idle workers)
  ntfy     GET /v1/health, /v1/stats (and /v1/config for the version when it says it)
"""
from __future__ import annotations

import base64
import re

from connectors.base import ConnectorError, Field
from connectors.status_kit import StatusConnector, duration, fact, host_port, num, rows

VERIFY = Field("verify_tls", "Vérifier le certificat HTTPS", "bool", default=True, help="à décocher pour un certificat auto-signé")
USER = Field("username", "Compte (facultatif)", "text", help="seulement si la page est protégée par une authentification basique")
PASSWORD = Field("password", "Mot de passe (facultatif)", "password", secret=True)
BAD_LIST = 8   # names listed in the problems, at most


def _basic(conf: dict) -> dict:
    if not conf.get("username"):
        return {}
    pair = f"{conf['username']}:{conf.get('password', '')}".encode()
    return {"Authorization": "Basic " + base64.b64encode(pair).decode()}


def _text(raw) -> str:
    return raw.decode("utf-8", "replace") if isinstance(raw, (bytes, bytearray)) else str(raw or "")


def _trouble(kind: str, r: dict) -> str:
    name = r.get("name") or "?"
    why = next((str(e) for e in r.get("error") or [] if e), "")
    return f"{kind} « {name} » : {why[:120]}" if why else f"{kind} « {name} » en erreur"


class Traefik(StatusConnector):
    """Traefik: HTTP routers and services in error or warning, by its API (read only)."""
    type = "traefik"
    label = "Traefik"
    images = ("traefik",)
    fields = (
        Field("url", "Adresse de l'API Traefik", "url", required=True, help="http://<IP>:8080 (api.insecure) ou l'adresse du tableau de bord"),
        USER, PASSWORD, VERIFY,
    )
    setup_fields = ("url",)
    guide = ("Dans Traefik : activez l'API (api.insecure=true sur un port réservé au réseau local, ou le routeur api@internal derrière une authentification basique). MyServices ne lit que /api.",)

    def _get(self, path: str):
        return self.get(path, _basic(self.conf))

    def collect(self) -> dict:
        over = self._get("/api/overview")
        if not isinstance(over, dict) or "http" not in over:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à l'API Traefik")
        version = (self.get_opt("/api/version", _basic(self.conf)) or {}).get("Version")
        facts, troubled = self.overview_facts(over)
        return self.out(version, facts, self._problems() if troubled else [])

    @staticmethod
    def overview_facts(over: dict) -> tuple[list[dict], bool]:
        """The facts of /api/overview, and whether a router or service is in error or warning."""
        http = over.get("http") or {}
        rt, sv = http.get("routers") or {}, http.get("services") or {}
        count = lambda d, k: int(num(d.get(k), 0))   # noqa: E731
        errors, warnings = count(rt, "errors") + count(sv, "errors"), count(rt, "warnings") + count(sv, "warnings")
        facts = [fact("Routeurs HTTP", count(rt, "total")), fact("Services HTTP", count(sv, "total")),
                 fact("En erreur", errors, "bad" if errors else "ok"), fact("Avertissements", warnings, "warn" if warnings else None)]
        tcp = count((over.get("tcp") or {}).get("routers") or {}, "total")
        if tcp:
            facts.append(fact("Routeurs TCP", tcp))
        return facts, bool(errors or warnings)

    def _problems(self) -> list[str]:
        """The routers and services not enabled, with the reason Traefik gives."""
        problems = []
        for kind, path in (("routeur", "/api/http/routers"), ("service", "/api/http/services")):
            for r in rows(self.get_opt(path, _basic(self.conf)))[:200]:
                if r.get("status") not in (None, "enabled"):
                    problems.append(_trouble(kind, r))
        return problems[:BAD_LIST]

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        port = host_port(ports, 8080)
        return {"url": f"http://{ip}:{port}"} if port else None


PROM_LINE = re.compile(r'^([a-zA-Z_:][\w:]*)(?:\{([^}]*)\})?\s+(\S+)')


def labels(text: str) -> dict[str, str]:
    """« a="x",b="y\\"z" » -> {"a": "x", "b": 'y\\"z'}: read character by character (an escaped quote stays in its value)."""
    out, i, n = {}, 0, len(text)
    while (eq := text.find('="', i)) >= 0:
        key, j, val = text[i:eq].strip(" ,"), eq + 2, []
        while j < n and text[j] != '"':
            step = 2 if text[j] == "\\" else 1
            val.append(text[j:j + step])
            j += step
        out[key] = "".join(val)
        i = j + 1
    return out


def prometheus(text: str) -> list[tuple[str, dict, float]]:
    """Prometheus text format -> [(name, labels, value)]; comments and unreadable lines skipped."""
    out = []
    for line in text.splitlines():
        m = PROM_LINE.match(line)
        if m and not line.startswith("#") and (v := num(m[3])) is not None:
            out.append((m[1], labels(m[2] or ""), v))
    return out


class Caddy(StatusConnector):
    """Caddy: reverse proxy upstreams up or down and the last configuration reload, from its Prometheus metrics (read only)."""
    type = "caddy"
    label = "Caddy"
    images = ("caddy", "lucaslorentz/caddy-docker-proxy")
    fields = (
        Field("url", "Adresse des métriques de Caddy", "url", required=True, help="http://<IP>:<port>/metrics : le gestionnaire « metrics » d'un site réservé au réseau local"),
        USER, PASSWORD, VERIFY,
    )
    setup_fields = ("url",)
    guide = ("Dans le Caddyfile, un site réservé au réseau local qui publie les métriques : « :9180 { metrics } » (ou « metrics /metrics » dans un site existant, protégé). "
             "N'ouvrez jamais l'API d'administration de Caddy (:2019) au réseau : elle modifie la configuration et n'a pas de compte.",)

    def collect(self) -> dict:
        url = self.base_url()
        raw = self.ctx.http(url if url.endswith("/metrics") else url + "/metrics", headers={"Accept": "text/plain", **_basic(self.conf)},
                            verify_tls=self.tls(), binary=True)
        series = prometheus(_text(raw))
        if not any(n.startswith("caddy_") for n, _, _ in series):
            raise ConnectorError("réponse inattendue : l'adresse ne publie pas les métriques de Caddy")
        upstreams = {lab.get("upstream", "?"): v for n, lab, v in series if n == "caddy_reverse_proxy_upstreams_healthy"}
        down = sorted(u for u, v in upstreams.items() if v < 1)
        reload_ok = next((v for n, _, v in series if n == "caddy_config_last_reload_successful"), None)
        requests = sum(v for n, _, v in series if n == "caddy_http_requests_total")
        facts = [fact("Serveurs amont", len(upstreams)), fact("Amont en panne", len(down), "bad" if down else "ok")]
        if reload_ok is not None:
            facts.append(fact("Dernière config", "appliquée" if reload_ok >= 1 else "refusée", "ok" if reload_ok >= 1 else "bad"))
        if requests:
            facts.append(fact("Requêtes", int(requests)))
        problems = [f"serveur amont {u} en panne" for u in down[:BAD_LIST]]
        if reload_ok is not None and reload_ok < 1:
            problems.append("la dernière configuration a été refusée : Caddy tourne avec la précédente")
        return self.out(None, facts, problems)


def server_status(text: str) -> dict[str, str]:
    """mod_status ?auto -> {key: value} (« Total Accesses: 12 » -> {"Total Accesses": "12"})."""
    return {k.strip(): v.strip() for k, sep, v in (line.partition(":") for line in text.splitlines()) if sep and k.strip()}


class ApacheStatus(StatusConnector):
    """Apache httpd: uptime, requests and workers, by mod_status (read only). Its sites are already read over SSH or by the agent."""
    type = "apache"
    label = "Apache (mod_status)"
    images = ("httpd",)
    fields = (
        Field("url", "Adresse de la page d'état", "url", required=True, help="http://<IP>/server-status"),
        USER, PASSWORD, VERIFY,
    )
    setup_fields = ("url",)
    guide = ("Dans Apache : activez mod_status (a2enmod status) et autorisez l'adresse de MyServices dans <Location /server-status> (« Require ip … »). "
             "MyServices lit la version lisible par machine (?auto), sans les adresses des clients.",)

    def collect(self) -> dict:
        url = self.base_url()
        url = url if url.endswith("/server-status") else url + "/server-status"
        raw = self.ctx.http(url + "?auto", headers={"Accept": "text/plain", **_basic(self.conf)}, verify_tls=self.tls(), binary=True)
        st = server_status(_text(raw))
        if "BusyWorkers" not in st and "Total Accesses" not in st:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à mod_status d'Apache (?auto)")
        busy, idle = int(num(st.get("BusyWorkers"), 0)), int(num(st.get("IdleWorkers"), 0))
        full = busy > 0 and idle == 0
        facts = [fact("En marche depuis", duration(num(st.get("Uptime") or st.get("ServerUptimeSeconds")))),
                 fact("Workers occupés", f"{busy} / {busy + idle}", "bad" if full else "ok")]
        if (rps := num(st.get("ReqPerSec"))) is not None:
            facts.append(fact("Requêtes par seconde", f"{rps:.2f}".replace(".", ",")))
        if (total := num(st.get("Total Accesses"))) is not None:
            facts.append(fact("Requêtes", int(total)))
        version = (re.search(r"Apache/([\d.]+)", st.get("ServerVersion", "")) or [None, None])[1]
        problems = ["plus aucun worker libre : les requêtes attendent" if full else ""]
        return self.out(version, facts, problems)

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        port = host_port(ports, 80)
        return {"url": f"http://{ip}:{port}/server-status"} if port else None


class Ntfy(StatusConnector):
    """ntfy: the server answers, and how many messages it carries (read only)."""
    type = "ntfy"
    label = "ntfy"
    images = ("binwiederhier/ntfy",)
    fields = (
        Field("url", "Adresse de ntfy", "url", required=True, help="http://<IP>:<port> ou https://ntfy.mondomaine"),
        Field("token", "Jeton d'accès (facultatif)", "password", secret=True, help="seulement si le serveur refuse les visiteurs (auth-default-access: deny-all)"),
        VERIFY,
    )
    setup_fields = ("url",)
    guide = ("ntfy : rien à régler. Si votre serveur refuse les visiteurs, créez un jeton (ntfy token add <compte>) pour un compte sans droit d'écriture.",)

    def _auth(self) -> dict:
        tok = str(self.conf.get("token") or "")
        return {"Authorization": f"Bearer {tok}"} if tok else {}

    def collect(self) -> dict:
        health = self.get("/v1/health", self._auth())
        if not isinstance(health, dict) or "healthy" not in health:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à ntfy")
        ok = health.get("healthy") is True
        stats = self.get_opt("/v1/stats", self._auth()) or {}
        facts = [fact("État", "en bonne santé" if ok else "en difficulté", "ok" if ok else "bad")]
        if (n := num(stats.get("messages"))) is not None:
            facts.append(fact("Messages", int(n)))
        if (rate := num(stats.get("messages_rate"))) is not None:
            facts.append(fact("Messages par seconde", f"{rate:.2f}".replace(".", ",")))
        return self.out(None, facts, [] if ok else ["ntfy se dit en mauvaise santé (/v1/health)"])

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        port = host_port(ports, 80)
        return {"url": f"http://{ip}:{port}"} if port else None
