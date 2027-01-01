"""Shared part of the API: the app, its guards (allowed networks, session, CSRF, origin), the stores and the helpers the routes use."""
from __future__ import annotations

import ipaddress
import json
import os
import secrets
import time
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel
from starlette.middleware.gzip import GZipMiddleware

from msv.api import server as core
from msv.core import auth as auth_mod, models
from msv.core.auth import AuthError, Store, db_path

# The app lives at the root of the site: http://<host>:8090/ (page), /api/v1/ (API), /mcp, /agent/… Before 0.10.2 everything sat under /myservices/
# (and the page under /myservices/v2/): that old prefix is still understood, see LegacyPrefix below, so bookmarks, agents already installed on
# Windows PCs, API tokens and MCP clients keep working.
PREFIX = ""


LEGACY = "/myservices"


API = "/api/v1"


PNG = "image/png"


app = FastAPI(title="MyServices", version="2", docs_url=API + "/docs", redoc_url=None,
              openapi_url=API + "/openapi.json")


app.add_middleware(GZipMiddleware, minimum_size=1000)   # data.json (~200 Ko) et les longues listes : 5 à 10 fois moins d'octets sur le réseau


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    """Requête mal formée : champ et raison, JAMAIS la valeur envoyée (FastAPI la renverrait : mot de passe, jeton)."""
    errors = [{"loc": [str(x) for x in e.get("loc", [])], "msg": e.get("msg", "invalide"), "type": e.get("type", "")} for e in exc.errors()]
    return JSONResponse({"error": "requête invalide : " + "; ".join(f"{'.'.join(e['loc'])} ({e['msg']})" for e in errors), "detail": errors},
                        status_code=422, headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"})


SECURITY_HEADERS = {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin",
                    "X-Frame-Options": "SAMEORIGIN"}


# CSP : rien ne se charge hors de ce site. La page actuelle a du script et du style en ligne
# ('unsafe-inline', retiré avec le nouveau front) ; la page de connexion n'en a pas : politique stricte.
# Le nouveau front (/v2/, React compilé) n'a rien en ligne : politique stricte, comme la connexion.
# La carte (Archify) exporte en PNG / WebM : blob: en plus. La doc de l'API (Swagger, CDN) : sans CSP.
_CSP_BASE = ("default-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; "
             "frame-ancestors 'self'; form-action 'self'; font-src 'self' data:; ")


CSP = {"page": _CSP_BASE + "script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
       "login": _CSP_BASE + "script-src 'self'; style-src 'self'; img-src 'self' data:",
       # The React front: scripts stay strict. Styles may be inline, because the UniFi device cards (a custom element) build their face plate
       # with <style> tags and style attributes: with style-src 'self' alone they showed a bare text list.
       "front": _CSP_BASE + "script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
       "map": _CSP_BASE + "script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
                          "img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:"}


def csp_for(path: str) -> str | None:
    if path.startswith(API + "/docs"):
        return None
    if path in ("/", "/index.html"):   # the React front: strict scripts, inline styles for the UniFi cards
        return CSP["front"]
    if path.startswith("/login."):   # the sign-in page: strict policy
        return CSP["login"]
    if path.endswith("/carte.html"):
        return CSP["map"]
    return CSP["page"]


AUTH = os.environ.get("MYSERVICES_AUTH", "1") != "0"


COOKIE, CSRF_COOKIE = "ms_session", "ms_csrf"


# Accessibles sans session : page de connexion et ce qu'elle charge, connexion, santé du conteneur
PUBLIC = {"/healthz", "/agent/dns-scan.py", "/agent/backup-scan.py", "/agent/install.ps1", "/agent/agent.ps1", "/agent/install.sh", "/agent/agent.py", "/agent/npm-api.sh", "/login.html", "/login.js", "/login.css", "/favicon.svg",
          "/manifest.webmanifest", "/pwa-192.png", "/pwa-512.png", "/pwa-maskable-512.png",
          API + "/login", API + "/setup", API + "/password/forgot", API + "/password/reset"}


# Premier compte depuis la page (comme Uptime Kuma) : seulement tant qu'aucun compte n'existe, et dans les
# SETUP_WINDOW s après le démarrage (au-delà : redémarrer le conteneur). Réseau local seulement (guard).
SETUP_WINDOW = 30 * 60


STARTED = time.time()


STORE: Store | None = None


def store() -> Store:
    global STORE
    if STORE is None:
        STORE = Store(db_path(core.CFG))
        try:
            auth_mod.set_session_days(int(core.CFG.get("session_days", 14)))
        except (AuthError, ValueError, TypeError):
            pass  # valeur de config.json hors bornes : durée par défaut
    return STORE


def peer_of(request: Request) -> str:
    """The address at the other end of the connection: the visitor, or the reverse proxy in front."""
    return request.client.host if request.client else "?"


def ip_of(request: Request, proxies: tuple | None = None) -> str:
    """The visitor's address. X-Forwarded-For is read only when the connection comes from a declared proxy (core.trusted_proxies, or `proxies` to try a list),
    from the right (each proxy adds what it saw at the end) up to the first address that is not one: what is further left was written by
    the visitor. « ? » when that part cannot be read: allowed nowhere."""
    ip, proxies = peer_of(request), core.trusted_proxies() if proxies is None else proxies
    hops = [h.strip() for h in ",".join(request.headers.getlist("x-forwarded-for")).split(",") if h.strip()]
    while hops and _in(ip, proxies):
        ip = hops.pop()
        if _address(ip) is None:
            return "?"
    return ip


def _address(host: str | None):
    try:
        ip = ipaddress.ip_address(host or "")
    except ValueError:
        return None
    return getattr(ip, "ipv4_mapped", None) or ip


def _in(host: str | None, nets) -> bool:
    ip = _address(host)
    return ip is not None and any(ip in n for n in nets)


def over_https(request: Request) -> bool:
    """The browser came over https, directly or through a reverse proxy that says so. A header anyone can write: never proof of who asks."""
    return request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"


def behind_proxy(request: Request) -> bool:
    """The connection comes from a declared reverse proxy."""
    return _in(peer_of(request), core.trusted_proxies())


def client_allowed(host: str | None) -> bool:
    return _in(host, core.ALLOW)


def same_origin(request: Request) -> bool:
    """Requête d'écriture venue de cette page (pas d'un autre site) : Origin absent ou égal à l'hôte."""
    origin = request.headers.get("origin")
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    return not origin or origin.split("://", 1)[-1] == host


def deny(code: int, error: str) -> JSONResponse:
    return JSONResponse({"error": error}, status_code=code, headers=SECURITY_HEADERS)


MCP = "/mcp"


AGENT_ENROLL = API + "/agent/enroll"  # one-time code of an install command against the token of the agent: no session, the code is the proof
AGENT_REPORT = API + "/agent/report"  # seule route d'un agent : jeton msv_agent_, ni session ni CSRF
AGENT_PATHS = {AGENT_REPORT, AGENT_ENROLL, *(p for p in PUBLIC if p.startswith("/agent/"))}   # all a machine outside MYSERVICES_ALLOW may reach


TOKENS = None


AGENTS = None


def tokens_store():
    global TOKENS
    if TOKENS is None:
        from msv.core import tokens
        TOKENS = tokens.Tokens(db_path(core.CFG))
    return TOKENS


def agents_store():
    global AGENTS
    if AGENTS is None:
        from msv.machines import agents
        AGENTS = agents.Agents(db_path(core.CFG))
    return AGENTS


def reopen_stores() -> None:
    """The database was replaced (import): opened again at the next use, which adds the columns an older one lacks."""
    global STORE, TOKENS, AGENTS
    STORE = TOKENS = AGENTS = None
    core._ALERTS = None


def too_many_bad(ip: str) -> JSONResponse | None:
    """The refusal of an address that gave too many bad agent tokens or codes."""
    from msv.machines import agents
    if not agents_store().too_many_bad(ip):
        return None
    return JSONResponse({"error": "trop de jetons refusés : réessayer dans 15 minutes", "code": "TOO_MANY_BAD_TOKENS"},
                        status_code=429, headers={**SECURITY_HEADERS, "Retry-After": str(agents.BAD_WINDOW)})


def agent_guard(request: Request, raw: str) -> JSONResponse | None:
    """Jeton d'agent valable : la fiche est posée dans request.state.agent."""
    from msv.machines import agents
    store_, ip = agents_store(), ip_of(request)
    try:   # the token first: behind a proxy every agent has the same address, the wrong tokens of one must not keep the others out
        request.state.agent = store_.check(raw)
    except agents.AgentError as e:
        if str(e) in ("TOKEN_MISSING", "TOKEN_INVALID"):   # a revoked token is a known agent still retrying, not a guess
            if denied := too_many_bad(ip):
                return denied
            store_.note_bad(ip)
        return JSONResponse({"error": str(e), "code": str(e)}, status_code=401, headers=SECURITY_HEADERS)
    return None


def token_guard(request: Request, path: str, raw: str) -> JSONResponse | None:
    """Jeton d'API (routes REST) ou MCP (/mcp) : valable, bonne sorte, niveau suffisant pour la route."""
    from msv.core import tokens
    kind = "mcp" if path == MCP else "api"
    try:
        t = tokens_store().check(raw, kind, ip_of(request))
    except tokens.TokenError as e:
        return JSONResponse({"error": str(e), "code": str(e)}, status_code=401, headers=SECURITY_HEADERS)
    if kind == "api":
        need = tokens.api_route_level(request.method, path[len(API) + 1:])
        if need is None:
            return JSONResponse({"error": "route non ouverte aux jetons (session requise)", "code": "API_TOKEN_ROUTE_NOT_ALLOWED"},
                                status_code=403, headers=SECURITY_HEADERS)
        if not tokens.allows(t["level"], need):
            code = "API_TOKEN_READ_ONLY" if t["level"] == "read" else "API_TOKEN_LEVEL"
            return JSONResponse({"error": f"niveau « {need} » requis (jeton : {t['level']})", "code": code},
                                status_code=403, headers=SECURITY_HEADERS)
    role = "admin" if t["level"] == "admin" else "viewer"
    request.state.user = {"username": f"{kind}:{t['name']}", "role": role, "token": t}
    return None


TOO_MANY_FAILURES = "trop d'échecs : réessayer dans 15 minutes"   # sign-in and account checks blocked for the account or the address


@app.exception_handler(auth_mod.TooManyFailures)
def too_many_failures(_request: Request, _error: Exception) -> JSONResponse:
    """Every route that checks a password or a code (store().verify, otp_check): refused the same way."""
    return deny(429, TOO_MANY_FAILURES)


@app.middleware("http")
async def guard(request: Request, call_next):
    hosts = {ip_of(request), peer_of(request)}   # behind a declared proxy, both must be allowed: the header never opens more than the connection does
    if not all(client_allowed(h) or (request.url.path in AGENT_PATHS and agents_store().allows_ip(h)) for h in hosts):
        return deny(403, "réservé au réseau local")
    write = request.method not in ("GET", "HEAD", "OPTIONS")
    if write and not same_origin(request):
        return deny(403, "origine refusée")
    path = request.url.path
    request.state.user = None
    bearer = request.headers.get("authorization", "")
    if path == AGENT_REPORT:
        denied = agent_guard(request, bearer[7:].strip() if bearer.lower().startswith("bearer ") else "")
        if denied is not None:
            return denied
    elif AUTH and bearer.lower().startswith("bearer ") and (path.startswith(API + "/") or path == MCP):
        denied = token_guard(request, path, bearer[7:].strip())  # jeton : ni cookie ni CSRF, niveau relu à chaque fois
        if denied is not None:
            return denied
    elif AUTH and path == MCP:
        return deny(401, "MCP : jeton msv_mcp_ requis (Authorization: Bearer …)")
    elif AUTH and path not in PUBLIC and path != AGENT_ENROLL:
        user = store().session(request.cookies.get(COOKIE))
        if user is None:
            if "/api/" in path:
                return deny(401, "connexion requise")
            return RedirectResponse(f"/login.html?next={quote(path)}", status_code=302, headers=SECURITY_HEADERS)
        # Écriture : jeton CSRF de la session dans l'en-tête (le cookie seul ne suffit pas)
        if write and not secrets.compare_digest(request.headers.get("x-csrf-token", ""), user["csrf"]):
            return deny(403, "jeton CSRF absent ou faux : recharger la page")
        request.state.user = user
    response = await call_next(request)
    for k, v in SECURITY_HEADERS.items():
        response.headers.setdefault(k, v)
    csp = csp_for(path)
    if csp and response.headers.get("content-type", "").startswith("text/html"):
        response.headers.setdefault("Content-Security-Policy", csp)
    # Journal : écritures et refus seulement (la page interroge le statut toutes les 30 s)
    if request.method != "GET" or response.status_code >= 400:
        core.log(f"{ip_of(request)} {request.method} {request.url.path} {response.status_code}")
    return response


class LegacyPrefix:
    """Understands the old /myservices/… addresses (before 0.10.2 the whole app sat under /myservices/, the page under /myservices/v2/).
    - API, MCP and agent paths, and any write: answered as if asked at the root (the path is rewritten, no redirect), so agents installed on
      Windows PCs, API tokens, MCP clients and scripts keep working untouched; the guard then sees the root path, so access rules do not change.
    - Pages and files (GET / HEAD): redirected to the same address at the root (« /myservices/v2/ » -> « / »), so bookmarks lead to the new URLs.
    Runs before the guard, as the outermost middleware."""
    ALIASED = ("/api/", "/mcp", "/agent/")

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "") if scope["type"] == "http" else ""
        if scope["type"] != "http" or not (path == LEGACY or path.startswith(LEGACY + "/")):
            return await self.app(scope, receive, send)
        rest = path[len(LEGACY):] or "/"
        if rest.startswith(self.ALIASED) or scope["method"] not in ("GET", "HEAD"):
            scope = dict(scope, path=rest, raw_path=rest.encode())
            return await self.app(scope, receive, send)
        if rest == "/v2" or rest.startswith("/v2/"):
            rest = rest[3:] or "/"
        # One single leading slash and no backslash: a « //host » or « /\host » target would send the visitor to another site
        target = "/" + quote(rest.lstrip("/\\"), safe="/%:@!$&'()*+,;=~-._")
        qs = scope.get("query_string", b"")
        if qs:
            target += "?" + qs.decode("latin-1")
        await RedirectResponse(target, status_code=302, headers=SECURITY_HEADERS)(scope, receive, send)


app.add_middleware(LegacyPrefix)


@app.get("/healthz", include_in_schema=False)
def healthz():
    return {"ok": True}


def refresh_response(who: str) -> JSONResponse:
    st = core.status()
    if st["running"]:
        return JSONResponse(dict(st, error="passage déjà en cours"), status_code=409)
    if st["wait"]:
        return JSONResponse(dict(st, error=f"trop tôt, réessayer dans {st['wait']} s"), status_code=429)
    core.TASKS["collect"]["trigger"] = time.time()
    core.run_task("collect", f"bouton ⟳, {who}")
    return JSONResponse(core.status(), status_code=202)


def refresh_from(request: Request) -> JSONResponse:
    r = refresh_response(ip_of(request))
    if AUTH and r.status_code == 202:
        store().audit("passage demandé", (request.state.user or {}).get("username"), ip_of(request))
    return r


class HealthOut(BaseModel):
    generated: str | float | None = None
    overall: models.Level | None = None
    hosts: list[models.Health] = []
    skipped: int = 0


class BackupsOut(BaseModel):
    generated: str | float | None = None
    sets: list[models.Backup] = []
    skipped: int = 0


def read_produced(rel: str) -> dict | None:
    """Fichier produit lu en JSON ; None s'il manque ou n'est pas lisible (jamais d'erreur)."""
    try:
        d = json.loads((core.WEB / rel).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return d if isinstance(d, dict) else None


def typed(model: type[BaseModel], items) -> tuple[list, int]:
    """(éléments conformes au modèle, nombre d'éléments ignorés)."""
    ok, skipped = [], 0
    for it in items if isinstance(items, list) else []:
        try:
            ok.append(model.model_validate(it))
        except Exception:
            skipped += 1
    return ok, skipped


def machine_call(request: Request, action: str, detail: str, fn, write: bool = True):
    from msv.machines import machines_admin
    if denied := (admin_write(request) if write else admin_only(request)):
        return denied
    try:
        out = fn(machines_admin)
    except machines_admin.MachineError as e:
        return deny(400, str(e))
    if action:
        store().audit(action, request.state.user["username"], ip_of(request), detail)
    return out


def _netscan_file():
    return Path(core.CFG["state_dir"]) / "network-scan.json"


def session_admin(request: Request) -> JSONResponse | None:
    """Jetons : gérés seulement depuis une session admin (jamais par un jeton : pas d'escalade)."""
    if denied := admin_write(request):
        return denied
    if request.state.user.get("token"):
        return deny(403, "gestion des jetons : session requise")
    return None


def admin_only(request: Request) -> JSONResponse | None:
    if AUTH and (request.state.user or {}).get("role") != "admin":
        return deny(403, "réservé aux comptes admin")
    return None


def admin_write(request: Request, name: str | None = None) -> JSONResponse | None:
    """Garde des écritures sur les comptes : admin seulement, et pas sur son propre compte (rôle,
    désactivation, suppression : un admin ne se retire pas lui-même la main ; son mot de passe se change
    dans « Mon compte », avec l'actuel)."""
    if not AUTH:
        return deny(400, "comptes désactivés")
    if denied := admin_only(request):
        return denied
    if name is not None and name.casefold() == request.state.user["username"].casefold():
        return deny(400, "pas sur son propre compte : passer par un autre admin")
    return None


def find(rel: str) -> Path | None:
    """Produced file (volume) first, then a file of the page, then the compiled front (assets/, icons/…); never outside these folders."""
    for root in (core.WEB, core.STATIC, core.STATIC / "v2"):
        try:
            f = (root / rel).resolve()
            base = root.resolve()
        except OSError:
            continue
        if f.is_relative_to(base) and f.is_file():
            return f
    return None


HEALTH_STATS = "health/stats.json"   # the health report the tasks produce


def network_updates(only: list[str] | None = None, include_hidden: bool = False) -> dict:
    """Updates of the whole network (msv.core.updates) from what the tasks produced: one source for GET /api/v1/updates and the MCP tool."""
    import sqlite3
    from msv.collect import installed
    from msv.core import about, updates
    state_dir = Path(core.CFG["state_dir"])
    version = os.environ.get("MYSERVICES_VERSION", "dev")
    try:
        agent_rows = agents_store().listing()
    except (OSError, sqlite3.Error):
        agent_rows = None
    rel = about.cached(state_dir, version)
    mine = {"version": version, "latest": rel.get("tag"), "update_available": rel.get("available"), "url": rel.get("url")}
    return updates.build(read_produced(core.DATA_FILE) or {}, read_produced(HEALTH_STATS) or {},
                         installed.read_prefs(installed.prefs_file(state_dir)), agent_rows, mine, only, include_hidden)


def installed_tools(machine: str | None = None, state: str | None = None, query: str | None = None, include_hidden: bool = False) -> dict:
    """Programs installed by hand on every machine (msv.core.updates.tool_rows), filtered: one source for GET /api/v1/tools and the MCP tool."""
    from msv.collect import installed
    from msv.core import updates
    health = read_produced(HEALTH_STATS) or {}
    hosts = health.get("hosts") or []
    rows = updates.tool_rows(hosts, installed.read_prefs(installed.prefs_file(Path(core.CFG["state_dir"]))), include_hidden)
    m, q = (machine or "").casefold(), (query or "").casefold()
    rows = [r for r in rows if (not m or m in (r["machine"].casefold(), str(r["ip"]), str(r["host_id"]).casefold()))
            and (not state or r["state"] == state)
            and (not q or q in f'{r["label"]} {r["key"]} {r["path"]} {r["repo"]} {r["machine"]}'.casefold())]
    counts = {s: sum(1 for r in rows if r["state"] == s) for s in updates.TOOL_STATES}
    return {"generated": health.get("timestamp"), "count": len(rows), "by_state": {k: v for k, v in counts.items() if v},
            "tools": rows, "servers": updates.hubs_of(rows), "machines_not_read": updates.unread_tool_machines(hosts),
            "github": health.get("tools_github"),   # what GitHub answered at the last pass: token read or refused, quota left
            "readings": tools_readings(hosts)}


def _agent_rows() -> list[dict] | None:
    import sqlite3
    try:
        return agents_store().listing()
    except (OSError, sqlite3.Error):
        return None


def tools_readings(hosts: list[dict] | None = None) -> list[dict]:
    """For each machine whose programs installed by hand are read: how, when, and a « read again now » still waiting (installed.refresh_view)."""
    from msv.collect import installed
    if hosts is None:
        hosts = (read_produced(HEALTH_STATS) or {}).get("hosts") or []
    return installed.refresh_view(hosts, _agent_rows(), Path(core.CFG["state_dir"]))


def tools_refresh_state() -> dict:
    """What the page shows next to « Read again now »: each machine's reading, and the seconds before all of them may be asked again."""
    from msv.collect import installed
    return {"readings": tools_readings(), "wait": installed.refresh_wait(Path(core.CFG["state_dir"]), None), "gap": installed.REFRESH_GAP}


class RefreshRefused(ValueError):
    """A « read again now » that cannot be taken: unknown machine, or asked a moment ago (wait: seconds)."""
    def __init__(self, msg: str, wait: int = 0):
        super().__init__(msg)
        self.wait = wait


def refresh_refused_text(machine: str | None, wait: int) -> str:
    """The words of a refused « read again now », built from the request and the delay alone (never from the exception object)."""
    if wait:
        return f"relecture déjà demandée il y a peu : réessayer dans {int(wait)} s"
    return f"machine inconnue, ou dont les logiciels ne sont pas lus : {machine}"


def refresh_installed(machine: str | None, why: str) -> dict:
    """« Read again now » the programs installed by hand of one machine (name, IP or id) or of all of them: kept for the agents (told at their next
    report), then a health pass of that machine (or a full one) that reads again over SSH the machines it reads that way. A pass already
    running is waited for, never doubled. RefreshRefused when the machine is unknown or was asked less than REFRESH_GAP ago."""
    from msv.collect import installed
    hosts = (read_produced(HEALTH_STATS) or {}).get("hosts") or []
    ip = None
    if machine:
        m = machine.casefold()
        found = next((r for r in installed.refresh_view(hosts, None, Path(core.CFG["state_dir"]))
                      if m in (r["machine"].casefold(), r["ip"], str(r["id"]).casefold())), None)
        if not found:
            raise RefreshRefused(refresh_refused_text(machine, 0))
        ip = found["ip"]
    if wait := installed.ask_refresh(Path(core.CFG["state_dir"]), ip):
        raise RefreshRefused(refresh_refused_text(ip, wait), wait)
    if core.enabled("health"):
        core.run_chain(["health"], why, ("--only", ip) if ip else ())
    return {"ok": True, "machine": ip, **tools_refresh_state()}


AGENT_STATES = ("silencieux", "en attente", "actif")   # the order of the answer: the silent ones first
AGENT_KEEP = ("id", "name", "ip", "hostname", "kind", "os", "version", "latest_version", "outdated", "update_stuck", "auto_update", "updates",
              "state", "last_seen", "interval")   # never the token's hint, who created it, the address it last came from or the server's URL


def agents_overview(state: str | None = None, query: str | None = None) -> dict:
    """The MyServices agents for a read token (GET /api/v1/agents/overview and the MCP tool): state (actif, silencieux, en attente), version
    and the latest one, update stuck; revoked agents left out. Silent ones first."""
    q = (query or "").casefold()
    rows = [{k: a.get(k) for k in AGENT_KEEP} for a in agents_store().listing() if not a.get("revoked")]
    rows = [r for r in rows if (not state or r["state"] == state) and (not q or q in f'{r["name"]} {r["ip"]} {r["hostname"]} {r["os"]}'.casefold())]
    rank = {s: n for n, s in enumerate(AGENT_STATES)}
    rows.sort(key=lambda r: (rank.get(r["state"], 9), str(r["name"]).casefold()))
    summary = {s: sum(1 for r in rows if r["state"] == s) for s in AGENT_STATES}
    return {"count": len(rows), "by_state": {k: v for k, v in summary.items() if v}, "to_update": sum(1 for r in rows if r["outdated"]),
            "agents": rows}


def _containers_of(h: dict, with_states: bool) -> dict:
    dk = h.get("docker") or {}
    total, stopped = int(dk.get("total") or 0), int(dk.get("stopped") or 0)
    row = {"machine": h.get("name"), "ip": h.get("ip"), "total": total, "running": total - stopped, "stopped": stopped,
           "unhealthy": int(dk.get("unhealthy") or 0), "restarting": int(dk.get("restarting") or 0),
           "stopped_list": [{k: c.get(k) for k in ("name", "status", "image")} for c in dk.get("stopped_list") or [] if isinstance(c, dict)],
           "issues": dk.get("issues") or [], "top_cpu": [{k: c.get(k) for k in ("name", "cpu", "mem_pct")} for c in dk.get("top") or [] if isinstance(c, dict)]}
    if with_states:
        row["states"] = dk.get("states") or {}
    return row


def _docker_trouble(r: dict) -> bool:
    return bool(r["unhealthy"] or r["restarting"] or r["issues"])


def containers_overview(machine: str | None = None, problems_only: bool = False, with_states: bool = False) -> dict:
    """Docker on each machine from the health pass (GET /api/v1/containers and the MCP tool): counts, the stopped ones with their image,
    the problems seen, the busiest; `with_states` adds every container's « docker ps » status. Machines with a problem first."""
    health = read_produced(HEALTH_STATS) or {}
    m = (machine or "").casefold()
    rows = [_containers_of(h, with_states) for h in health.get("hosts") or [] if (h.get("docker") or {}).get("accessible")
            and (not m or m in f'{h.get("name")} {h.get("ip")}'.casefold())]
    if problems_only:
        rows = [r for r in rows if _docker_trouble(r)]
    rows.sort(key=lambda r: (not _docker_trouble(r), str(r["machine"]).casefold()))
    return {"generated": health.get("timestamp"), "machines": len(rows), "containers": sum(r["total"] for r in rows),
            "stopped": sum(r["stopped"] for r in rows), "unhealthy": sum(r["unhealthy"] for r in rows),
            "restarting": sum(r["restarting"] for r in rows), "hosts": rows}


def often_off() -> dict[str, str]:
    """{ip: name} of the machines set « often off », as last published."""
    return {m["ip"]: m.get("name") or m["ip"] for m in (read_produced(core.DATA_FILE) or {}).get("machine_list") or [] if m.get("off") and not m.get("disabled")}


def availability_overview(days: int = 30, query: str | None = None, kind: str | None = None, below: float | None = None,
                          limit: int = 200, cells: bool = False) -> dict:
    """Uptime of services, machines and probes (msv.collect.availability.report), worst first, for the MCP tool: without the cells of each
    day nor the list of the outages unless asked (they weigh most of the answer)."""
    from msv.collect import availability
    rep = availability.report(db_path(core.CFG), days, off=often_off())
    q = (query or "").casefold()
    items = [i for i in rep["items"] if (not kind or i.get("kind") == kind) and (below is None or (i["uptime"] < below and not i.get("off")))
             and (not q or q in f'{i.get("label")} {i.get("machine")} {i.get("target")} {i.get("key")}'.casefold())]
    keep = [{k: v for k, v in i.items() if cells or k not in ("cells", "events")} for i in items[:max(1, min(int(limit), 1000))]]
    return {"days": rep["days"], "step": rep["step"], "count": len(items), "items": keep}


def mqtt_sources() -> dict:
    """What the MQTT export publishes (msv.export.ha_mqtt.build), from what the tasks produced: one place for the passes and the page."""
    from msv.collect import tile_history
    data, health = read_produced(core.DATA_FILE) or {}, read_produced(HEALTH_STATS) or {}
    up = tile_history.services_points(data).get(tile_history.SERVICES_UP)
    tools = installed_tools(include_hidden=False)["tools"]
    try:
        agent_rows = agents_store().listing()
    except Exception:   # noqa: BLE001 - the agents' base unreadable: the rest is still published
        agent_rows = []
    return {"version": os.environ.get("MYSERVICES_VERSION", "dev"), "page_url": core.CFG.get("page_url") or "", "last_pass": data.get("generated"),
            "collector_running": core.enabled("collect"), "health_level": health.get("overall_level"), "health": health,
            "services": {"up": up[0], "total": up[1]} if up else None, "backups": (read_produced("backups.json") or {}).get("summary"),
            "updates": network_updates(), "tools": tools, "agents": agent_rows, "machines": data.get("machine_list") or [],
            "security": data.get("security") or []}


def mqtt_publish(trigger: str) -> dict | None:
    """One publication to the broker when the export is on (after a pass, or « Publish now »); None when it is off."""
    from msv.export import ha_mqtt
    if not core.CFG.get("mqtt_enabled") or not core.CFG.get("mqtt_host"):
        return None
    out = ha_mqtt.publish(core.CFG, Path(core.CFG["state_dir"]), mqtt_sources(), trigger)
    if not out.get("ok") and not out.get("skipped"):
        core.log(f"⚠ MQTT : {out.get('message')}")
    return out
