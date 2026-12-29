#!/usr/bin/env python3
"""MyServices : annuaire de tous les services du LAN + statut live.

Sources, toutes en LECTURE SEULE :
  - zéro, une ou plusieurs instances NPM (config.json : npm, voir npmapi.py) : proxy hosts,
    redirections, access lists ;
  - docker ps (local ou SSH) sur chaque machine inventoriée : conteneur, image,
    état/health, projet compose et labels OCI (titre, description, version, URL) ;
    les ports publiés qu'aucun host NPM ne proxifie deviennent des services « hors NPM » ;
  - ss -tlnp sur les process_hosts : process non-docker ;
  - titre HTML du backend (GET direct) : identifie les services web sans conteneur ;
  - services-meta.json (à la main, chemin : config.json meta) : catégorie/description/tags forcés + services
    ajoutés à la main (ni NPM ni docker) ;
  - AdGuard Home (machines.adguard) : réécritures et règles perso (AdGuardHome.yaml par
    docker exec), et réponse de chaque AdGuard pour chaque domaine NPM (requête DNS directe).

Écrit <web_dir>/data.json, lu par le front (/). Cron 30 min (état du
réseau, pas du monitoring : Uptime Kuma s'en charge) ; l'inventaire docker + infos machines
(session SSH) est mis en cache 2 h, le test des méthodes SSH 30 min. Une machine qui change
d'état au ping court-circuite ces deux caches.
advanced_config n'est JAMAIS recopié (peut contenir des secrets) : seuls des
drapeaux dérivés (garde ACL, Cloudflare) sont exportés.
"""
import fcntl
import html
import http.client
import contextlib
import json
import os
import re
import socket
import ssl
import struct
import statistics
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import connectors
from msv.collect import connector_hosts, dns_probe, dns_zones, netscan, readers, standby
from msv.core import address_print, docker_state, exposure, fail2ban
from msv.core.docker_state import allowed_names, intended_stop
import connectors.base as cbase
from connectors.adguard import agent_dns
from connectors.uptime_kuma import attach_monitors
from connectors.logviewr import add_log_domains
from connectors.docker_ssh import HOST_ADDR
from connectors import process
from connectors.process import host_ports
from msv.remote import esxi_ssh
from msv.remote import virt_ssh
from msv.remote import pve_ssh
from msv.machines import agents
from msv.collect import hostinfo
from msv.core import inventory_cache
from msv.api import api_link
from msv.machines import known_apps
from msv.machines import new_services
from msv.core import last_known as last_known_services
from msv.collect import favicons
from msv.collect import pulse
from msv.collect import side_ports
from msv.collect import webservers
from msv.collect import ptr
from msv.machines import matching
from connectors import mynetwork as mynetwork_conn
from msv.remote import npmapi

from msv.core.config import CFG, next_timer_run
from msv.remote.sshmux import SSH_MUX, ssh_run
from msv.core.plural import plural

OUT = os.path.join(CFG["web_dir"], "data.json")
META = CFG["meta"]
DOCKER_CACHE = os.path.join(CFG["cache_dir"], "docker.json")
DOCKER_CACHE_TTL = CFG["docker_cache_ttl"]
PROCESS_CACHE = os.path.join(CFG["cache_dir"], "process.json")   # listening ports (ss) per machine: read every other collection
PROCESS_CACHE_TTL = 30 * 60
SSH_CACHE = os.path.join(CFG["cache_dir"], "ssh.json")
SSH_CACHE_TTL = CFG["ssh_cache_ttl"]
CACHE_SLACK = CFG["cache_slack"]  # marge : un cache de 30 min doit être périmé au passage suivant (cron 30 min)
PROBE_TIMEOUT = CFG["probe_timeout"]
# Avancement lu par le bouton « Rafraîchir » de la page (refresh-api.py) ; posé par myservices.service
PROGRESS = os.environ.get("MYSERVICES_PROGRESS")
STEPS = 8
_progress_lock = threading.Lock()
_progress_last = [0.0]

NPM_ONLY: set = set()  # machines joignables seulement depuis NPM (pare-feu) : sondées via NPM
DISABLED: set = set()  # machines non suivies (services-meta.json : disabled)
AGENT_SERVED: set = set()  # machines whose fresh agent report carries the whole inventory (agents.serves_inventory): no SSH read for them
SSH_OFF: set = set()  # machines dont l'interrupteur SSH est coupé à la main (ssh: false) : jamais lues par SSH
MACHINES_OFF: set = set()  # machines éteintes volontairement : services « machine éteinte » tant que le ping échoue
MACHINE_FLAGS: dict = {}
ADGUARD: dict = {}  # IP du serveur DNS -> connecteur AdGuard Home
ADGUARD_SYNC: dict = {}  # IP -> conteneur adguardhome-sync (machines.adguard_sync)
SYNC_LOGS: dict = {}     # IP -> son journal envoyé par l'agent de la machine (None : lu par SSH)
NPM_IPS: dict = {}  # nom d'instance NPM -> IP vue du LAN (contrôle DNS des hosts à garde LAN)
META_RAW: dict = {}  # services-meta.json lu (connecteurs tirés des machines : docker, AdGuard)
CONNECTOR_STATUS: list = []  # état de chaque connecteur lu pendant le passage (data.json « connectors »)
CONNECTORS_STATE = Path(CFG["state_dir"]) / "connectors.json"  # échecs consécutifs, dernier résultat bon
LOGS = [c for c in connectors.instances(CFG, kind="logs") if hasattr(c, "link")]  # connecteurs « logs » (Dozzle) : liens vers les journaux des conteneurs
ROLE_FLAGS = ("gateway", "npm")  # rôles affichés par la page (passerelle, hôte NPM), recopiés tels quels dans data.json


def _load_config():
    """Machines, catégories et IP ignorées : lus dans services-meta.json (éditable à la main)."""
    try:
        with open(META) as f:
            cfg = json.load(f)
    except (OSError, ValueError) as e:
        sys.exit(f"{META} illisible : {e} (modèle : services-meta.example.json)")
    # Machine désactivée (Machines, « Machine suivie » coupée) : ni ping, ni SSH, ni santé ; elle reste connue
    # (nom, services NPM qui la visent) et compte comme éteinte voulue, donc aucune alerte.
    off_ips = {ip for ip, m in cfg.get("machines", {}).items() if m.get("disabled")}
    if off_ips:
        cfg = {**cfg, "machines": {ip: ({**m, "ssh": None, "health": False} if ip in off_ips else m) for ip, m in cfg["machines"].items()},
               "process_hosts": {ip: v for ip, v in cfg.get("process_hosts", {}).items() if ip not in off_ips}}
    machines = {ip: (m["name"], m.get("role", ""), m.get("ssh")) for ip, m in cfg.get("machines", {}).items()}
    global DISABLED, SSH_OFF
    DISABLED = off_ips
    SSH_OFF = {ip for ip, m in cfg.get("machines", {}).items() if m.get("ssh") is False}   # SSH coupé à la main : jamais lu par SSH
    global META_RAW, NPM_ONLY, MACHINES_OFF, MACHINE_FLAGS, ADGUARD, ADGUARD_SYNC
    META_RAW = cfg
    MACHINE_FLAGS = {ip: {k: True for k in ROLE_FLAGS if m.get(k)} for ip, m in cfg.get("machines", {}).items()}
    # AdGuard Home : connecteurs « dns » (machine avec SSH dans services-meta, ou API dans config.json)
    ADGUARD = {c.conf["ip"]: c for c in connectors.instances(CFG, kind="dns", meta=cfg) if c.conf.get("ip") and c.conf["ip"] not in off_ips}   # Technitium without it: figures only
    # adguard_sync absent = détecté dans l'inventaire docker (adguard_sync_detect), false = jamais lu
    ADGUARD_SYNC = {ip: m.get("adguard_sync") for ip, m in cfg.get("machines", {}).items()
                    if m.get("adguard_sync") is not False}
    NPM_ONLY = {ip for ip, m in cfg.get("machines", {}).items() if m.get("npm_only")}
    MACHINES_OFF = {ip for ip, m in cfg.get("machines", {}).items() if m.get("off")} | off_ips
    cats = [(n, re.compile(p, re.I)) for n, p in cfg.get("categories", [])]
    return machines, set(cfg.get("ignored_ips", [])), cfg.get("process_hosts", {}), cats


# IP -> (nom, rôle, alias ssh pour docker ps ; None = pas d'inventaire docker)
MACHINES, IGNORED_IPS, PROCESS_HOSTS, CATEGORIES = _load_config()

def read_npm():
    """Toutes les instances NPM (connecteurs « npm »), entrées marquées (_npm, _acl) et id uniques.

    Chaque instance est lue isolément (connectors.run_isolated) : en échec, son dernier résultat bon est
    réutilisé et marqué périmé (data.json « connectors »), le passage continue. Sans résultat bon
    antérieur, le passage s'arrête comme avant : sans les hosts d'une instance, le watcher les verrait
    tous « disparus », data.json reste celui du passage précédent (alerte « périmé »).
    La 1re instance garde les id NPM bruts (historique du watcher conservé quand on en ajoute
    une), les suivantes sont préfixées « nom/ ».
    """
    insts = [c for c in connectors.instances(CFG, kind="services") if c.type == "npm"]
    if not insts:  # NPM facultatif : annuaire docker, process et services manuels seulement
        return [], [], [], []
    state = cbase.load_state(CONNECTORS_STATE)
    with ThreadPoolExecutor(len(insts)) as ex:
        jobs = [ex.submit(cbase.run_isolated, c, state, 120) for c in insts]
    lists = {k: [] for k in npmapi.LISTS if k != "acls"}
    for n, (conn, job) in enumerate(zip(insts, jobs)):
        got, st = job.result()
        CONNECTOR_STATUS.append(st)
        if got is None:
            cbase.merge_state(CONNECTORS_STATE, state, [f"{c.type}/{c.name}" for c in insts])
            sys.exit(f"NPM {conn.name} : {st.message}")
        if not st.ok:
            print(f"⚠ NPM {conn.name} : {st.message} ; dernier résultat bon réutilisé ({plural(st.failures, 'passage')} en échec)",
                  file=sys.stderr)
        NPM_IPS[conn.name] = conn.lan_ip(MACHINES)
        acls = {a["id"]: a["name"] for a in got["acls"]}
        for k in lists:
            for x in got[k]:
                x = dict(x, _npm=conn.name, _acl=acls.get(x.get("access_list_id")))
                if n:
                    x["id"] = f'{conn.name}/{x["id"]}'
                lists[k].append(x)
    cbase.merge_state(CONNECTORS_STATE, state, [f"{c.type}/{c.name}" for c in insts])
    for ip in filter(None, NPM_IPS.values()):  # rôle « hôte NPM » affiché par la page
        if ip in MACHINE_FLAGS:
            MACHINE_FLAGS[ip]["npm"] = True
    return lists["hosts"], lists["redirects"], lists["dead"], lists["streams"]


def agent_reports() -> dict:
    """Derniers relevés des agents {IP: {"report", "seen", "fresh"}} ; vide si la base n'existe pas (installation sans agents)."""
    try:
        from msv.core.auth import db_path
        return agents.Agents(db_path(CFG)).fresh_reports()
    except Exception as e:  # base absente ou illisible : la collecte continue sans agents
        print(f"⚠ agents : {e}", file=sys.stderr)
        return {}


def _process_cached(ip: str) -> dict | None:
    """The ports read less than PROCESS_CACHE_TTL ago for this machine ({"ports", "hidden", "t"}), else None."""
    try:
        with open(PROCESS_CACHE, encoding="utf-8") as f:
            c = json.load(f).get(ip)
    except (OSError, ValueError, AttributeError):
        return None
    if not isinstance(c, dict) or time.time() - c.get("t", 0) > PROCESS_CACHE_TTL - CACHE_SLACK:
        return None
    return {"ports": {int(p): v for p, v in (c.get("ports") or {}).items()}, "hidden": c.get("hidden", 0), "t": c["t"]}


def _process_store(fresh: dict) -> None:
    """Keeps the ports just read ({ip: read}) next to the others, written whole (tmp then replace)."""
    try:
        with open(PROCESS_CACHE, encoding="utf-8") as f:
            all_ = json.load(f)
    except (OSError, ValueError):
        all_ = {}
    all_ = all_ if isinstance(all_, dict) else {}
    all_.update(fresh)
    tmp = PROCESS_CACHE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(all_, f)
    os.replace(tmp, PROCESS_CACHE)


def _process_read(conn, fresh: dict | None = None):
    """Connecteur « process » d'une machine : {port: process} ; état ajouté au passage. The listening ports change seldom: read over SSH
    every other collection (PROCESS_CACHE_TTL), the last reading in between; what was read goes into `fresh` for the cache
    (fresh None: read now, no cache)."""
    t0, warning, ip = time.time(), "", conn.conf.get("ip")
    try:
        if fresh is not None and (cached := _process_cached(ip)):
            read, age = cached, round((time.time() - cached["t"]) / 60)
        else:
            read, age = conn.collect(), None
            if fresh is not None:
                fresh[ip] = {"ports": read["ports"], "hidden": read.get("hidden", 0), "t": time.time()}
        got, hidden = read["ports"], read.get("hidden", 0)
        ok, msg = True, f"{plural(len(got), 'port')} en écoute" + (f" (relus il y a {age} min)" if age is not None else "")
        if hidden:   # ss sans root : les ports des autres comptes n'ont pas de nom
            warning = f"lecture partielle : {plural(hidden, 'port')} sans nom de processus, un accès root est nécessaire"
    except Exception as e:  # SSH coupé, ss absent, bug : machine sans process ce passage, comme avant
        got, ok, msg = {}, False, str(e)
    CONNECTOR_STATUS.append(cbase.Status(conn.type, conn.conf.get("label") or conn.name, ok, msg, extra={"ip": conn.conf.get("ip")},
                                         duration_s=round(time.time() - t0, 2), warning=warning))
    return got


def _docker_read(conn):
    """Connecteur Docker d'une machine : conteneurs (None = inaccessible) et réseaux, état ajouté au passage."""
    t0 = time.time()
    try:
        got = conn.collect()
    except Exception as e:  # bug du connecteur : la machine est vue « docker inaccessible », le passage continue
        got = {"containers": None, "internal": {}}
        print(f"⚠ docker {conn.conf.get('label')} : erreur interne ({type(e).__name__}: {e})", file=sys.stderr)
    n = got["containers"]
    msg = "pas de Docker sur cette machine" if got.get("absent") else plural(len(n), "conteneur") if n is not None else "docker inaccessible (SSH ou groupe docker)"
    CONNECTOR_STATUS.append(cbase.Status(conn.type, conn.conf.get("label") or conn.name, n is not None, msg, extra={"ip": conn.conf.get("ip")},
                                         duration_s=round(time.time() - t0, 2)))
    return got


def adopt_ssh(hinfo: dict) -> None:
    """Machines lues par SSH à ce passage (clé testée : relevé obtenu) sans interrupteur réglé : l'accès est enregistré tout seul
    (machines_admin.adopt_ssh), l'utilisateur peut le couper ensuite. Effet au prochain passage (Docker, santé). Mode manuel : rien."""
    if not CFG["auto_mode"]:
        return
    sshc = hostinfo.ssh_config()
    found = {ip: sshc[ip]["alias"] for ip, info in hinfo.items() if info and ip in sshc and MACHINES.get(ip, (0, 0, None))[2] is None}
    if not found:
        return
    try:
        from msv.machines import machines_admin
        for ip in machines_admin.adopt_ssh(found):
            print(f"SSH activé tout seul pour {MACHINES[ip][0]} ({ip}) : accès « {found[ip]} », clé testée", flush=True)
    # the collection goes on, the switch stays to turn on by hand
    except Exception as e:  # noqa: BLE001
        print(f"⚠ activation automatique du SSH impossible : {type(e).__name__}: {e}", flush=True)


def _inventory_targets(only: set | None = None) -> tuple[dict, dict]:
    """What the inventory reads over SSH: ({ip: Docker connector}, {ip: SSH alias for the machine info}); machines served by their agent are left out."""
    want = lambda ip: only is None or ip in only  # noqa: E731
    docks = {c.conf["ip"]: c for c in connectors.instances(CFG, kind="inventory", meta=META_RAW)
             if c.type == "docker" and want(c.conf["ip"]) and c.conf["ip"] not in AGENT_SERVED}
    sshc = hostinfo.ssh_config()   # known IP with an entry in ~/.ssh/config, plus the collecting machine locally
    infos = {ip: "local" if MACHINES.get(ip, (0, 0, None))[2] == "local" else sshc[ip]["alias"]
             for ip in MACHINES if want(ip) and ip not in DISABLED | SSH_OFF | AGENT_SERVED and (ip in sshc or MACHINES[ip][2] == "local")}
    return docks, infos


def _read_inventory(only: set | None = None) -> dict:
    """Lit par SSH l'inventaire Docker et les infos machines ; only : seulement ces IP (relecture d'une machine)."""
    docks, infos = _inventory_targets(only)
    with ThreadPoolExecutor(8) as ex:
        jobs = {ip: ex.submit(_docker_read, c) for ip, c in docks.items()}
        hi = {ip: ex.submit(hostinfo.host_info, alias) for ip, alias in infos.items()}
    got = {ip: job.result() for ip, job in jobs.items()}
    data = {ip: g["containers"] for ip, g in got.items()}
    data["_internal"] = {ip: g["internal"] for ip, g in got.items()}
    data["_hostinfo"] = {ip: j.result() for ip, j in hi.items()}
    return data


def docker_inventory(force: bool | set = False):
    """Inventaire Docker et machines, gardé DOCKER_CACHE_TTL (inventory_cache) : une machine marquée « stale » (accès SSH changé,
    état de ping changé) est seule relue, les autres restent en cache. force : True = tout relire ; ensemble d'IP = celles-là.
    A machine left out because its agent served it (never read, so absent from the cache) is read over SSH as soon as its agent is silent."""
    data = inventory_cache.refresh(DOCKER_CACHE, DOCKER_CACHE_TTL - CACHE_SLACK, _read_inventory, force)
    docks, infos = _inventory_targets()
    lost = {ip for ip in docks if ip not in data} | {ip for ip in infos if ip not in data.get("_hostinfo", {})}
    return inventory_cache.refresh(DOCKER_CACHE, DOCKER_CACHE_TTL - CACHE_SLACK, _read_inventory, lost) if lost else data


PING_TTL: dict = {}  # IP -> TTL de la dernière réponse au ping (128 Windows, 64 Linux / macOS, 255 matériel réseau)


def ping(ip):
    r = subprocess.run(["ping", "-c1", "-W1", ip], capture_output=True, text=True)
    if (ttl := hostinfo.ping_ttl(r.stdout)) is not None:
        PING_TTL[ip] = ttl
    return r.returncode == 0


def load_ssh_cache():
    try:
        with open(SSH_CACHE) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def ssh_methods(cache, ip, port, force):
    """hostinfo.auth_methods mis en cache SSH_CACHE_TTL (chaque test = un « Invalid user » dans auth.log). A machine served by its agent is not
    tested: the last known methods (or none) are shown."""
    c = cache.get(ip) or {}
    if ip in AGENT_SERVED or (not force and c.get("port") == port and time.time() - c.get("ts", 0) < SSH_CACHE_TTL - CACHE_SLACK):
        return c.get("methods")
    methods = hostinfo.auth_methods(ip, port)
    cache[ip] = {**c, "ts": time.time(), "port": port, "methods": methods}
    return methods


def with_kept_ports(ports: dict, seen: dict) -> dict:
    """Ports of an agent report plus the ones an earlier report showed and this one leaves out (Windows does not always list SMB 445,
    Hyper-V 2179): those are marked "kept", the collection keeps them while they answer."""
    return {**{port: {"name": name, "lan": True, "kept": True} for port, name in seen.items()}, **ports}


def webcheck_message(fresh: int, total: int, due: int) -> str:
    """Status line of the Web-Check connector: sites with a fresh result, and how many this pass checked again."""
    if not due:
        return f"{fresh}/{total} sites à jour, aucun à recontrôler à ce passage"
    return f"{fresh}/{total} sites à jour, {due} contrôlé{'s' if due > 1 else ''} à ce passage"


def agent_unreachable_backend(mode: str) -> tuple[dict, bool]:
    """A local row built from an agent's open ports (brave, HASS.Agent…) whose port the collector itself cannot reach (Windows firewall,
    a LAN-only rule…): shown as up, marked « filtré » (never a false « down »). `mode` (machine setting « agent_ports », PAGE) says whether
    it is also dropped : « reachable » (default) hides a port the collector has never reached itself ; « all » keeps it ; a port is never
    created at all under « none » (filtered earlier, in the row-building loop), so that case does not reach here."""
    return {"up": True, "via": "agent", "filtered": True}, mode != "all"


def probe_tcp(host, port):
    t = time.monotonic()
    try:
        with socket.create_connection((host, int(port)), timeout=PROBE_TIMEOUT):
            return {"up": True, "ms": round((time.monotonic() - t) * 1000)}
    except OSError as e:
        return {"up": False, "err": type(e).__name__}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


_opener = urllib.request.build_opener(_NoRedirect)
# Les noms purement LAN (ex. outil.lan) sont souvent servis avec un wildcard
# du type *.lan.exemple.fr, et beaucoup de backends LAN ont un cert auto-signé. Sans vérif
# uniquement pour ces sondes anonymes (GET /, aucun identifiant envoyé) ; signalé
# via cert_ok=false côté NPM.
_insecure = ssl.create_default_context()  # NOSONAR S5527: opt-in per connector for a self-signed LAN certificate
_insecure.check_hostname = False
_insecure.verify_mode = ssl.CERT_NONE  # NOSONAR S4830: opt-in per connector for a self-signed LAN certificate
_opener_insecure = urllib.request.build_opener(_NoRedirect, urllib.request.HTTPSHandler(context=_insecure))
_opener_title = urllib.request.build_opener(urllib.request.HTTPSHandler(context=_insecure))


def _get(opener, domain):
    req = urllib.request.Request(f"https://{domain}/", method="GET", headers={"User-Agent": "myservices-probe"})
    try:
        with opener.open(req, timeout=PROBE_TIMEOUT) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def probe_https(domain):
    """Code HTTP renvoyé par NPM pour ce domaine (pas de suivi de redirection)."""
    t = time.monotonic()
    cert_ok = True
    try:
        try:
            code = _get(_opener, domain)
        except urllib.error.URLError as e:
            if not isinstance(e.reason, ssl.SSLCertVerificationError):
                raise
            cert_ok = False
            code = _get(_opener_insecure, domain)
    except OSError as e:
        reason = getattr(e, "reason", e)
        out = {"code": None, "err": type(reason).__name__}
        if isinstance(reason, socket.gaierror):
            out["errno"] = reason.errno   # -2: the name is unknown, -3: no answer in time
        return out
    return {"code": code, "ms": round((time.monotonic() - t) * 1000), "cert_ok": cert_ok}


CF_SIGNED = b"<center>cloudflare</center>"   # the page of an answer Cloudflare makes itself; an origin behind it signs nginx, openresty, Apache…


def cloudflare_redirect(domain: str) -> str | None:
    """Where Cloudflare itself redirects this name (a redirect rule of the zone: the request never reaches the box), None for anything else.
    One anonymous GET /, the redirection not followed; only a 3xx page signed by Cloudflare counts, never one an origin sent through it."""
    req = urllib.request.Request(f"https://{domain}/", method="GET", headers={"User-Agent": "myservices-probe"})
    try:
        with _opener.open(req, timeout=PROBE_TIMEOUT):
            return None
    except urllib.error.HTTPError as e:
        with contextlib.suppress(OSError):
            if 300 <= e.code < 400 and (e.headers.get("Server") or "").lower() == "cloudflare" and CF_SIGNED in e.read(4096):
                return e.headers.get("Location") or None
        return None
    except OSError:
        return None


TITLE_RE = re.compile(rb"<title[^>]*>(.*?)</title>", re.I | re.S)


def _title(body):
    m = TITLE_RE.search(body)
    return re.sub(r"\s+", " ", html.unescape(m.group(1).decode("utf-8", "replace"))).strip()[:120] if m else None


def probe_follow(domain):
    """Redirection NPM suivie jusqu'au bout (comme curl -L) : page finale réellement servie."""
    req = urllib.request.Request(f"https://{domain}/", headers={"User-Agent": "myservices-probe", "Accept": "text/html,*/*"})
    try:
        try:
            with _opener_title.open(req, timeout=PROBE_TIMEOUT) as r:
                code, url, body = r.status, r.geturl(), r.read(65536)
        except urllib.error.HTTPError as e:
            code, url, body = e.code, e.geturl(), e.read(65536) if e.fp else b""
    except (http.client.HTTPException, OSError, ValueError) as e:
        return {"code": None, "err": type(getattr(e, "reason", e)).__name__}
    return {"code": code, "url": url, "title": _title(body)}


def _fetch(scheme, ip, port, host):
    headers = {"User-Agent": "myservices-probe", "Accept": "text/html,*/*"}
    if host:
        headers["Host"] = host
    req = urllib.request.Request(f"{scheme}://{ip}:{port}/", headers=headers)
    try:
        with _opener_title.open(req, timeout=PROBE_TIMEOUT) as r:
            return r.status, r.headers, r.read(65536)
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read(65536) if e.fp else b""


GENERATOR_RE = re.compile(rb"<meta[^>]{1,200}name=[\"']generator[\"'][^>]{0,200}content=[\"']([^\"']{1,80})", re.I)   # bounded: any page feeds it, and a crafted one took 5 s
FP_HEADERS = ("server", "x-powered-by", "x-generator", "www-authenticate")


def fingerprint(headers, body: bytes) -> str:
    """Empreinte HTTP d'un backend, en minuscules, une information par ligne : en-têtes utiles (Server, X-Powered-By…), noms des en-têtes
    présents (certaines applis ont les leurs : x-pi-hole, x-transmission-session-id), noms des cookies posés (sans leurs valeurs) et
    balise meta generator. Rien de la page n'est gardé."""
    h = headers or {}
    lines = [f"{k}: {h.get(k, '').strip()[:100]}" for k in FP_HEADERS if h.get(k)]
    lines.append("headers: " + " ".join(sorted({k.lower() for k in h.keys()})))
    cookies = [c.split("=", 1)[0].strip() for c in (h.get_all("Set-Cookie") if hasattr(h, "get_all") else []) or []]
    if cookies:
        lines.append("cookies: " + " ".join(cookies))
    m = GENERATOR_RE.search(body[:16384])
    if m:
        lines.append("generator: " + html.unescape(m.group(1).decode("utf-8", "replace")).strip())
    return "\n".join(lines).lower()


# Mail, DNS, SSH, munin-node and the agent ports of Wazuh: never sent an HTTP request (a mail server logs each one as a syntax error, then the TLS hello
# as a protocol error; Wazuh's enrolment port 1515 takes it for a wrong password, 1514 receives the agents' events;
# munin-node, 4949, logs a denied connection for every address it does not allow)
NOT_WEB_PORTS = frozenset((*netscan.SSH_PORTS, 25, 53, 110, 143, 465, 587, 993, 995, 1514, 1515, 4949))
BANNER_WAIT = 0.4   # s: a service that speaks first (SSH, SMTP, FTP, POP, IMAP) sends its banner at once on the LAN


def web_probed(r: dict) -> bool:
    """A row whose port gets the web probe: not a plain TCP row, not a port known to be something else than web."""
    return r["scheme"] != "tcp" and r["port"] not in NOT_WEB_PORTS


def not_web_at_once(ip, port) -> bool:
    """True when the server acts before the client: an HTTP server always waits for the request, so a banner, or a connection closed at once
    (a service that denies our address), means it is not web."""
    try:
        with socket.create_connection((ip, port), timeout=PROBE_TIMEOUT) as c:
            c.settimeout(BANNER_WAIT)
            c.recv(1)   # a banner, or nothing: closed by the server
            return True
    except ConnectionResetError:   # closed at once too, the hard way
        return True
    except OSError:   # refused, unreachable, or quiet until BANNER_WAIT (socket.timeout)
        return False


def probe_web(scheme, ip, port, host=None):
    """Interface web du backend : {"web": ui|api|none, "title", "scheme"}.

    ui   = page HTML (même derrière un login) ;
    api  = répond en HTTP mais sans page HTML (JSON, texte, 404 nu…) ;
    none = port ouvert mais pas du HTTP (SSH, SMB, DNS…) ; None si injoignable.
    Réessaie dans l'autre schéma (http <-> https) si le premier échoue ou si le
    serveur répond « plain HTTP request sent to HTTPS port ». Un serveur qui parle le premier
    (bannière SSH, SMTP…) ou qui raccroche aussitôt n'est pas du web : aucune requête ne lui est envoyée.
    """
    if not_web_at_once(ip, port):
        return {"web": "none", "title": None, "scheme": None}
    for sch in (scheme, "https" if scheme == "http" else "http"):
        try:
            code, headers, body = _fetch(sch, ip, port, host)
            ctype = (headers.get("Content-Type", "") if headers else "")
        except (http.client.HTTPException, OSError, ValueError):
            continue
        if code == 400 and b"sent to HTTPS port" in body:
            continue
        title = _title(body)
        is_html = "html" in ctype.lower() or re.search(rb"<(html|body|!doctype)", body[:4096], re.I)
        # Une page d'erreur HTML sans titre (404 nginx nu, etc.) n'est pas une interface
        ui = is_html and (title or code < 400) and not (code == 404 and (title or "").startswith("404"))
        return {"web": "ui" if ui else "api", "title": title, "scheme": sch, "code": code, "fp": fingerprint(headers, body)}
    return None


HOST_RE = re.compile(r"^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")
BLOCKED_IPS = {"0.0.0.0"}  # réponse d'AdGuard pour un nom bloqué (blocking_mode: default)
# AdGuard limite à 20 requêtes/s par /24 (ratelimit), limite partagée avec tout le LAN : au-delà il jette
# les paquets, pour nous comme pour les autres appareils. Requêtes en file, DNS_QPS par serveur.
DNS_QPS = CFG["dns_qps"]


def env_port_open(open_ports: set[int] | None, port: int) -> bool:
    """A port read in a host-network container's configuration (PORT, BIND) is a service only when the machine listens on it: an agent that only
    connects out (BanviewR's) keeps the PORT of its image and listens nowhere. Unknown (no fresh agent report) counts as open."""
    return open_ports is None or port in open_ports


def _on(alias, sh):
    """Commande shell sur la machine : en local pour la collectrice ("local"), sinon par SSH."""
    return ["bash", "-c", sh] if alias == "local" else ["ssh", *SSH_MUX, "-o", "BatchMode=yes", "-o", "ConnectTimeout=4", alias, sh]


def adguard_sync_detect(dock):
    """Conteneur adguardhome-sync de chaque machine (adguard_sync absent de services-meta) : cherché
    dans l'inventaire docker par image ou par nom. Machine sans ce conteneur : rien à lire."""
    for ip, name in list(ADGUARD_SYNC.items()):
        if name is None:
            found = [c["name"] for c in dock.get(ip) or [] if "adguardhome-sync" in f'{c["image"]} {c["name"]}']
            if found:
                ADGUARD_SYNC[ip] = found[0]
            else:
                del ADGUARD_SYNC[ip]


def _sync_time(ts):
    try:
        return datetime.strptime(ts, "%Y-%m-%dT%H:%M:%S.%f%z")
    except ValueError:
        return None


def _error_state(errors, times):
    """Errors of the sync log that still matter: only those after the last successful sync are « open » (a later success closes the older ones).
    errors: [(time, message)], times: the times of the successful syncs. Returns errors_open and the last error message."""
    last_ok = max(times, default=None)
    open_ = [e for e in errors if e[0] is None or last_ok is None or e[0] > last_ok]
    return {"errors_open": len(open_), "last_error": errors[-1][1] if errors else None}


def adguard_sync_state(alias, container, log=None):
    """Journal 24 h d'adguardhome-sync, envoyé par l'agent (log) ou lu par SSH. None = illisible.
    La config d'adguardhome-sync (mots de passe) n'est jamais lue."""
    if log is not None:
        return _sync_read(log, container)
    if not alias:
        return None
    cmd = _on(alias, f"docker logs --since 24h {container} 2>&1 | grep -E 'Sync done|ERROR'")
    try:
        r = ssh_run("adguard sync", alias, cmd, capture_output=True, text=True, timeout=20)
    except subprocess.TimeoutExpired:
        return None
    if r.returncode not in (0, 1):  # grep : 1 = aucune ligne
        return None
    return _sync_read(r.stdout, container)


def _sync_read(log, container):
    """Origine, dernière synchro réussie par réplique, intervalle entre deux synchros (médiane, d'après le journal :
    pas besoin de connaître son cron), nombre d'erreurs."""
    last, runs, origin, errors = {}, {}, None, []
    for line in log.splitlines():
        ts = line.split("\t", 1)[0]
        if "\tERROR\t" in line:
            errors.append((_sync_time(ts), line.split("\t", 4)[-1][:160] if line.count("\t") >= 4 else line[:160]))
        m = re.search(r'Sync done.*"to": "(?:https?://)?([\d.]+)', line)
        if m:
            last[m.group(1)] = ts
            runs.setdefault(m.group(1), []).append(_sync_time(ts))
            f = re.search(r'"from": "(?:https?://)?([\d.]+)', line)
            origin = f.group(1) if f else origin
    times = sorted(t for t in max(runs.values(), key=len, default=[]) if t)
    gaps = [(b - a).total_seconds() / 60 for a, b in zip(times, times[1:])]   # in time order
    return {"container": container, "origin": origin, "last_done": last, "errors_24h": len(errors), **_error_state(errors, times),
            "interval_min": round(statistics.median(gaps[-6:])) if gaps else None}   # the latest gaps: the cron may have been changed today


def _skip_name(data, pos):
    while data[pos]:
        if data[pos] >= 0xC0:
            return pos + 2
        pos += data[pos] + 1
    return pos + 1


DNS_REFUSED = 5   # response code of a server that will not answer us, whatever the name


def _rcode(data):
    return data[3] & 0x0F


def _dns_labels(name):
    return name.rstrip(".").split(".")


def _dns_query(name):
    """The packet that asks the IPv4 addresses of a name."""
    qid = (os.getpid() ^ hash(name)) & 0xFFFF
    return struct.pack(">HHHHHH", qid, 0x0100, 1, 0, 0, 0) + \
        b"".join(bytes([len(x)]) + x.encode("ascii", "replace") for x in _dns_labels(name)) + b"\0" + struct.pack(">HH", 1, 1)


def _dns_send(server, q, timeout):
    """The raw reply of a server to this packet; OSError when none comes."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(timeout)
        s.sendto(q, (server, 53))
        return s.recv(4096)


def dns_refuses(server, name, timeout=3):
    """The server answers, but only to refuse (REFUSED): a public resolver closed to this country, a server closed to this network."""
    q = _dns_query(name)
    try:
        data = _dns_send(server, q, timeout)
    except OSError:
        return False
    return len(data) > 3 and data[:2] == q[:2] and _rcode(data) == DNS_REFUSED


def dns_a(server, name, timeout=3, tries=2):
    """Adresses IPv4 renvoyées par ce serveur DNS ([] = aucune, NXDOMAIN compris), None = pas de réponse ou refus (REFUSED) :
    un serveur qui refuse ne dit rien du nom."""
    if not all(0 < len(x) < 64 for x in _dns_labels(name)):
        return []
    q = _dns_query(name)
    for _ in range(tries):
        try:
            data = _dns_send(server, q, timeout)
            if data[:2] != q[:2]:
                continue
            if _rcode(data) == DNS_REFUSED:
                return None
            pos, ips = len(q), []  # la question est renvoyée telle quelle
            for _ in range(struct.unpack(">H", data[6:8])[0]):
                pos = _skip_name(data, pos)
                typ, _cls, _ttl, ln = struct.unpack(">HHIH", data[pos:pos + 10])
                pos += 10
                if typ == 1 and ln == 4:
                    ips.append(socket.inet_ntoa(data[pos:pos + 4]))
                pos += ln
            return sorted(set(ips))
        except (OSError, struct.error, IndexError):
            continue
    return None


def dns_ask_all(server, names):
    """dns_a sur chaque nom, à DNS_QPS requêtes/s au plus."""
    out = {}
    for d in names:
        t = time.monotonic()
        out[d] = dns_a(server, d)
        time.sleep(max(0.0, 1 / DNS_QPS - (time.monotonic() - t)))
    return out


def _private(ip):
    return ip.startswith(("10.", "192.168.", "127.")) or re.match(r"172\.(1[6-9]|2\d|3[01])\.", ip) is not None


def _same_answer(a, b):
    """Deux réponses équivalentes : mêmes IP privées ; IP publiques comparées en bloc (Cloudflare en change à chaque requête)."""
    def norm(ips):
        return sorted({ip if _private(ip) or ip in BLOCKED_IPS else "publique" for ip in ips})
    return norm(a) == norm(b)


def _rule_host(rule):
    """Nom visé par une règle perso AdGuard de blocage (||nom^…) ; None pour une exception @@ ou une autre syntaxe."""
    m = re.match(r"\|\|([a-z0-9.*_-]+)\^", rule.lower())
    return m.group(1) if m else None


def _rewrite_hits(rewrite, name):
    """La réécriture AdGuard (nom exact ou *.domaine) s'applique à ce nom."""
    return name == rewrite or rewrite.startswith("*.") and name.endswith(rewrite[1:])


RESOLV_CONF = "/etc/resolv.conf"


def resolvers():
    """The DNS servers the container itself uses (resolv.conf): IPv4 nameservers and the search domains. Without AdGuard the DNS
    control asks them, so the page stays useful on any network."""
    servers, search = [], []
    try:
        with open(RESOLV_CONF, encoding="utf-8") as f:
            for line in f:
                parts = line.split()
                if len(parts) >= 2 and parts[0] == "nameserver" and re.match(r"^\d+\.\d+\.\d+\.\d+$", parts[1]):
                    servers.append(parts[1])
                elif parts and parts[0] in ("search", "domain"):
                    search.extend(parts[1:])
    except OSError:
        pass
    return servers, list(dict.fromkeys(search))


def machine_names_check(servers, search, asked):
    """Each followed machine's name asked to each server (bare, then with the search domains): ok when an answer holds its IP,
    « ailleurs » when it resolves to another address, « absent » when nothing answers. Resolved apart, so the NPM domains keep
    their own rules."""
    out = []
    for ip, m in sorted(MACHINES.items(), key=lambda x: x[1][0].lower()):
        if ip in DISABLED or not HOST_RE.match(m[0].lower()):
            continue
        got = _name_answers(m[0].lower(), search, servers, asked)
        # a home network: a bare name landing on a public address is no LAN name at all, not a wrong one; nor a loopback one (127.0.1.1,
        # the Debian /etc/hosts line a DNS server on that very machine answers its own name with)
        lan = [a for a in got if _private(a) and not a.startswith("127.")]
        if ip in got:
            state = "ok"
        elif lan:
            state = "ailleurs"
        else:
            state = "absent"
        out.append({"ip": ip, "name": m[0], "state": state, "answer": sorted(set(lan))})
    return out


def _name_answers(name, search, servers, asked):
    """Every address answered for a name, bare and with each search domain, by every server"""
    got = []
    for full in [name] + [f"{name}.{d}" for d in search]:
        for s in servers:
            got.extend(asked.get((s, full)) or [])
    return got


def mark_dns_ok(rows):
    """A name the DNS servers of the page answer is no missing DNS when the probe could not resolve it: its lookup was lost this pass."""
    for r in rows:
        p = r.get("public") or {}
        answers = ((r.get("dns") or {}).get("answers") or {}).get((r.get("domains") or [""])[0].lower()) or {}
        if p.get("err") == "gaierror" and any(answers.values()):
            p["dns_ok"] = True


def machine_addresses(info: dict | None) -> list[str]:
    """Every address of a machine's interfaces (« 192.168.1.2/24 », IPv4 then IPv6), from its info read over SSH or by its agent."""
    ifaces = (((info or {}).get("net") or {}).get("ifaces")) or []
    return [a for it in ifaces for a in (it.get("v4") or []) + (it.get("v6") or [])]


def wan_address(state: dict | None = None, devices: list | None = None) -> dict | None:
    """The public address of the Internet link, {"ip", "source": "freebox" | "unifi"}: the Freebox's from the MynetworK reading, else the UniFi
    gateway's (reading shared with the cards, kept 30 s); None when neither gives it. Never raises."""
    from msv.collect import bandwidth, unifi_cards
    try:
        if ip := bandwidth.freebox_wan_ip(cbase.load_state(CONNECTORS_STATE) if state is None else state):
            return {"ip": ip, "source": "freebox"}
        if ip := bandwidth.unifi_wan_ip(unifi_cards.read(CFG)["devices"] if devices is None else devices):
            return {"ip": ip, "source": "unifi"}
    except Exception:  # noqa: BLE001 - an address is never worth losing a collection
        pass
    return None


def cloudflare_names(services_status: list[dict], machines: set[str], wan: dict | None, npm_names: set[str]) -> list[dict]:
    """The Cloudflare names that lead to a followed machine or to the Internet link (« wan »), matched by the fingerprint of the address.
    A proxied name of the box that no NPM host carries gets « redirect » when Cloudflare itself redirects it: nothing to do behind the box."""
    known = {fp: ip for ip in machines if (fp := address_print.fingerprint(ip, CFG["cache_dir"]))}
    if wan and (fp := address_print.fingerprint(wan["ip"], CFG["cache_dir"])):
        known[fp] = "wan"
    names = exposure.cloudflare_names(exposure.cloudflare_zones(services_status), known)
    stray = [c for c in names if c["to"] == "wan" and c["proxied"] and not c["name"].startswith("*.") and c["name"] not in npm_names]
    if stray:
        with ThreadPoolExecutor(min(8, len(stray))) as ex:
            for c, where in zip(stray, ex.map(lambda c: cloudflare_redirect(c["name"]), stray)):
                if where:
                    c["redirect"] = where
    return names


def rewrites_to_machines(rewrites: list[dict], machines: set[str]) -> dict[str, list[dict]]:
    """The active AdGuard rewrites whose answer is the address of a followed machine: {ip: [{"domain", "on"}]}, for its DNS card."""
    out: dict[str, list[dict]] = {}
    for x in rewrites:
        if x["answer"] in machines:
            out.setdefault(x["answer"], []).append({"domain": x["domain"], "on": x["on"]})
    return out


def _disagree(ans, servers, name):
    got = [v for v in (ans[(s, name)] for s in servers) if v is not None]
    return any(not _same_answer(got[0], v) for v in got[1:])


def confirm_answers(ans, servers, names):
    """The names the servers disagree on are asked once more, a moment later: a server read while adguardhome-sync rewrites its configuration
    knows none of its names for a few seconds, and the collection starts on the same minutes as the sync. No answer keeps the first one."""
    doubtful = [d for d in names if _disagree(ans, servers, d)]
    if not doubtful:
        return
    time.sleep(DNS_CONFIRM_S)
    with ThreadPoolExecutor(len(servers)) as ex:
        again = {s: ex.submit(dns_ask_all, s, doubtful) for s in servers}
    ans.update({(s, d): v for s, f in again.items() for d, v in f.result().items() if v is not None})


def _dns_access(conn):
    """How a server is read (« via ») and where it is set: its connector, or the machine that declares it (page DNS, « Settings »)."""
    declared = any((c.get("type"), c.get("name")) == (conn.type, conn.name) for c in CFG.get("connectors") or [])
    via = "api"
    if conn.type == "dns-agent" or conn.type == "adguard" and not conn.conf.get("url"):
        via = "agent" if agent_dns(conn.conf.get("ip")) else "ssh"
    return {"via": via, "set": {"type": conn.type, "name": conn.name} if declared else None}


def _records(confs, report):
    """Every record of the servers read, with the servers that hold it: [{"domain", "answer", "on": [ip], "state"}], at most MAX_RECORDS."""
    held, active = {}, set()
    for ip, c in confs.items():
        for x in (c or {}).get("rewrites", []):
            held.setdefault((x["domain"], x["answer"]), set()).add(ip)
            if x["enabled"]:
                active.add((x["domain"], x["answer"]))
    state = {}   # the last one said wins: a wrong name before a missing host, before a difference
    for kind, items in (("direct", report["direct"]), ("diff", report["rewrites_diff"]), ("orphan", report["orphans"]), ("invalid", report["invalid"])):
        for x in items:
            state[(x["domain"], x["answer"])] = "waiting" if x.get("waiting") else kind
    return [{"domain": d, "answer": a, "on": sorted(on), "state": state.get((d, a), "npm" if (d, a) in active else "off")} for (d, a), on in sorted(held.items())[:MAX_RECORDS]]


def dns_check(rows):
    """Contrôle DNS, lecture seule : chaque domaine NPM (et chaque nom de machine suivie) est demandé à chaque serveur DNS,
    les AdGuard branchés, sinon les résolveurs du conteneur ; les réécritures AdGuard sont comparées entre instances et aux
    hosts NPM. Problèmes par ligne dans r["dns"]. None quand aucun serveur DNS n'est joignable."""
    resolv, search = ([], []) if ADGUARD else resolvers()
    servers = sorted(ADGUARD) or resolv
    if not servers:
        return None
    npm_rows = [r for r in rows if r["type"] in ("proxy", "redirect", "dead")]
    names = sorted({d.lower() for r in npm_rows if r["enabled"] for d in r["domains"]})
    machine_names = sorted({n for ip, m in MACHINES.items() if ip not in DISABLED and HOST_RE.match(m[0].lower())
                            for n in [m[0].lower()] + [f"{m[0].lower()}.{d}" for d in search]})
    with ThreadPoolExecutor(3 * len(servers) + len(ADGUARD_SYNC)) as ex:  # une file de requêtes par serveur DNS
        state = cbase.load_state(CONNECTORS_STATE)
        confs = {ip: ex.submit(cbase.run_isolated, c, state, 60) for ip, c in ADGUARD.items()}
        asked = {s: ex.submit(dns_ask_all, s, names + machine_names) for s in servers}
        speed = {s: ex.submit(dns_probe.latency_ms, s) for s in servers}
        syncs = {ip: ex.submit(adguard_sync_state, MACHINES[ip][2] if ip in MACHINES else None, c, SYNC_LOGS.get(ip)) for ip, c in ADGUARD_SYNC.items()}
    confs = {ip: f.result() for ip, f in confs.items()}
    cbase.save_state(CONNECTORS_STATE, state)
    CONNECTOR_STATUS.extend(st for ip, (_, st) in confs.items() if "status" not in ADGUARD[ip].kinds)   # Technitium: said once, by connector_rows
    # Illisible ce passage : pas de contrôle sur ses réécritures (comme avant), même si un résultat ancien existe
    confs = {ip: (data if st.ok and "rewrites" in (data or {}) else None) for ip, (data, st) in confs.items()}
    ans = {(s, d): v for s, f in asked.items() for d, v in f.result().items()}
    confirm_answers(ans, servers, names)
    # answered nothing at all: silent, or refusing every question?
    refused = {s for s in servers if names and all(ans[(s, d)] is None for d in names) and dns_refuses(s, names[0])}

    # Réécritures actives, toutes instances : {domain, answer, on: [machines qui l'ont]}
    rewrites = {}
    for ip, c in confs.items():
        for x in (c or {}).get("rewrites", []):
            if x["enabled"]:
                rewrites.setdefault((x["domain"], x["answer"]), []).append(MACHINES[ip][0] if ip in MACHINES else ip)
    rewrites = [{"domain": d, "answer": a, "on": on} for (d, a), on in sorted(rewrites.items())]
    blocked_by = {}  # nom -> règle perso qui le bloque
    for c in confs.values():
        for rule in (c or {}).get("user_rules", []):
            h = _rule_host(rule)
            for d in names:
                if h and (d == h or d.endswith("." + h)):
                    blocked_by.setdefault(d, rule)
    for r in npm_rows:
        if not r["enabled"]:
            continue
        # behind Cloudflare with the visitor's address taken back (CF-Connecting-IP), its access list filters real addresses: public by design
        private = r.get("lan_only") and not r.get("public_ok") and not r.get("cloudflare")
        per, issues = {}, []
        for d in (x.lower() for x in r["domains"]):
            a = {s: ans[(s, d)] for s in servers}
            per[d] = a
            got = [v for v in a.values() if v is not None]
            if not HOST_RE.match(d):
                issues.append(["nom", d])
            if got and all(not v for v in got):
                issues.append(["absent", d])
            if d in blocked_by or any(BLOCKED_IPS & set(v) for v in got):
                issues.append(["bloque", d])
            if len(got) > 1 and not all(_same_answer(got[0], v) for v in got[1:]):
                issues.append(["ecart", d])
            if private and any(ip != NPM_IPS.get(r["npm"]) and ip not in BLOCKED_IPS for v in got for ip in v):
                issues.append(["hors_lan", d])
        r["dns"] = {"answers": per, "issues": issues, "rule": {d: blocked_by[d] for d in per if d in blocked_by},
                    "rewrites": [x for x in rewrites if any(_rewrite_hits(x["domain"], d) for d in per)]}
    sync = {ip: _sync_origin(f.result() or {"container": ADGUARD_SYNC[ip], "unreadable": True}, servers) for ip, f in syncs.items()}
    report = _rewrites_report(confs, npm_rows, set(NPM_IPS.values()), {ip for ip, c in ADGUARD.items() if c.type == "technitium"})
    report["answers_diff"] = [{"domain": d} for d in sorted({d for r in npm_rows for k, d in (r.get("dns") or {}).get("issues", []) if k == "ecart"})]
    mark_waiting(report, sync)
    spare_waiting(npm_rows, report.pop("answers_diff"))
    return {
        "npm_ip": next(iter(NPM_IPS.values()), None),
        "npm_ips": NPM_IPS,
        "resolver": None if ADGUARD else {"servers": resolv, "search": search},   # no DNS tool wired: the container's own resolvers
        "servers": {ip: ({"name": MACHINES[ip][0] if ip in MACHINES else ADGUARD[ip].conf.get("label", ip),
                          "container": ADGUARD[ip].conf.get("target") or ADGUARD[ip].conf.get("url"),
                          "tool": ADGUARD[ip].type,   # adguard, technitium, or dns-agent (Pi-hole, dnsmasq, Unbound, BIND, CoreDNS read by the agent): the page names and draws each one
                          "readable": confs[ip] is not None,
                          "found": (confs[ip] or {}).get("tools"),   # what the agent read there: pihole, unbound, coredns…
                          **_dns_access(ADGUARD[ip]),
                          "rewrites": len(confs[ip]["rewrites"]) if confs[ip] else None,
                          "user_rules": len(confs[ip]["user_rules"]) if confs[ip] else None}
                         if ip in ADGUARD else {"name": MACHINES[ip][0] if ip in MACHINES else "résolveur du conteneur", "resolver": True, "readable": False, "rewrites": None, "user_rules": None})
                        | {"silent": sum(1 for d in names if ans[(ip, d)] is None), "refused": ip in refused, "ms": speed[ip].result()} for ip in servers},
        "machines": machine_names_check(servers, search, ans),
        "rewrites_to": rewrites_to_machines(rewrites, set(MACHINES)),   # rewrites pointing to a followed machine, for its Network tab
        "sync": sync,
        "zones": dns_zones.zones(servers, names, DNS_ZONES),
        "records": _records(confs, report),
        **report,
    }


DNS_DIFF_SEEN = os.path.join(CFG["cache_dir"], "dns-diff-seen.json")
DNS_ZONES = os.path.join(CFG["cache_dir"], "dns-zones.json")
DNS_CONFIRM_S = 5   # seconds before asking again the names the servers disagree on
MAX_RECORDS = 3000   # records published for the page
SYNC_UNKNOWN_MIN = 60   # minutes a difference waits when adguardhome-sync is there but its log does not tell its rhythm yet (restarted, fewer than two runs)
SYNC_GRACE_MIN = 3   # minutes added to the sync interval before a difference counts: the run itself takes a moment


def mark_waiting(report, sync, now=None):
    """A difference between two AdGuard instances is not a warning yet: adguardhome-sync may simply not have copied it. Each
    difference gets `since` (first seen, kept in a small cache file) and `waiting` (true until one sync interval plus a grace
    has passed since then). Without adguardhome-sync nothing replicates, so nothing waits."""
    now = now or time.time()
    gaps = [s.get("interval_min") or SYNC_UNKNOWN_MIN for s in sync.values()]
    wait_s = (max(gaps) + SYNC_GRACE_MIN) * 60 if gaps else 0
    items = {f"rw:{x['domain']}:{x['answer']}:{x['only']}": x for x in report["rewrites_diff"]}
    items.update({f"rule:{x['rule']}:{x['only']}": x for x in report["user_rules_diff"]})
    items.update({f"answer:{x['domain']}": x for x in report.get("answers_diff", [])})
    try:
        with open(DNS_DIFF_SEEN, encoding="utf-8") as f:
            seen = json.load(f)
    except (OSError, ValueError):
        seen = {}
    kept = {k: seen.get(k, now) for k in items}   # a difference that went away is forgotten
    for k, x in items.items():
        x["since"], x["waiting"] = kept[k], now - kept[k] < wait_s
    if kept != seen:
        try:
            tmp = DNS_DIFF_SEEN + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(kept, f)
            os.replace(tmp, DNS_DIFF_SEEN)
        except OSError:
            pass   # no cache: the difference is simply shown as waiting again at the next pass


def spare_waiting(rows, answers_diff):
    """A domain whose servers disagree only since the last sync turn is no problem yet: neither the different answers, nor the public
    address the replica still gives for a LAN host."""
    waiting = {x["domain"] for x in answers_diff if x.get("waiting")}
    for r in rows:
        if r.get("dns"):
            r["dns"]["waiting"] = [d for d in r["dns"].get("answers", {}) if d in waiting]
            r["dns"]["issues"] = [i for i in r["dns"]["issues"] if i[0] not in ("ecart", "hors_lan") or i[1] not in waiting]


def _sync_origin(s, servers):
    """Origine absente du journal : la seule instance AdGuard qui n'est pas une réplique, sinon inconnue."""
    if not s.get("origin"):
        rest = [ip for ip in servers if ip not in s.get("last_done", {})]
        s["origin"] = rest[0] if len(rest) == 1 and s.get("last_done") else None
    return s


def _only_here(sets, zoned):
    """Sorted (entry, ip) of what a server holds and another one of its kind (whole zones or not) misses."""
    def missed(ip, entry):
        return any(entry not in held for other, held in sets.items() if (other in zoned) == (ip in zoned))
    return sorted((entry, ip) for ip, held in sets.items() for entry in held if missed(ip, entry))


def _npm_names(npm_rows):
    """{domain of an NPM host: whether one of its hosts is enabled}."""
    names = {}
    for r in npm_rows:
        for d in r["domains"]:
            names[d.lower()] = names.get(d.lower(), False) or bool(r["enabled"])
    return names


def _rewrites_report(confs, npm_rows, npm_ips, zoned=frozenset()):
    """Réécritures : écarts entre instances, puis rapprochement avec NPM (toutes instances confondues).
    zoned: the servers that hold whole zones (Technitium), compared with each other only: they are no copy of an AdGuard."""
    ok = {ip: c for ip, c in confs.items() if c is not None}
    sets = {ip: {(x["domain"], x["answer"], x["enabled"]) for x in c["rewrites"]} for ip, c in ok.items()}
    rsets = {ip: set(c["user_rules"]) for ip, c in ok.items()}
    npm_state = _npm_names(npm_rows)
    orphans, direct, invalid = [], [], []
    for d, a, e in sorted(set().union(*sets.values()) if sets else set()):
        if not e:
            continue
        if not HOST_RE.match(d):
            invalid.append({"domain": d, "answer": a})
        if a not in npm_ips and a.lower() not in npm_state:
            direct.append({"domain": d, "answer": a})  # vers une machine, sans NPM : information seulement
            continue
        hit = [v for n, v in npm_state.items() if _rewrite_hits(d, n)]
        if not hit:
            orphans.append({"domain": d, "answer": a, "why": "aucun host NPM"})
        elif not any(hit):
            orphans.append({"domain": d, "answer": a, "why": "host NPM désactivé"})
    return {
        "rewrites_diff": [{"domain": d, "answer": a, "enabled": e, "only": ip} for (d, a, e), ip in _only_here(sets, zoned)],
        "user_rules_diff": [{"rule": x, "only": ip} for x, ip in _only_here(rsets, zoned)],
        "orphans": orphans, "direct": direct, "invalid": invalid,
    }


def categorize(*texts):
    blob = " ".join(t for t in texts if t)
    for name, rx in CATEGORIES:
        if rx.search(blob):
            return name
    return "Autre"


def load_meta():
    try:
        with open(META) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"services": {}, "extra": []}


def row(kind, ident, ip, port, **kw):
    mach = MACHINES.get(ip)
    base = {"type": kind, "id": ident, "domains": [], "enabled": True, "scheme": "http", "ip": ip, "port": port,
            "machine": mach[0] if mach else None, "machine_role": mach[1] if mach else None}
    base.update(kw)
    return base


_ADV_LOCATION_ROOT = re.compile(r"location\s+/\s*\{([^}]*)\}")
_ADV_PROXY_PASS = re.compile(r"^\s*proxy_pass\s+(https?)://(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?\s*;", re.M)


def advanced_target(adv):
    """(scheme, ip, port) when the `location / { ... }` of a host's advanced config sends the traffic to a literal IPv4
    address with `proxy_pass`: NPM then ignores the forward host and port of the host, so that is the real backend."""
    for body in _ADV_LOCATION_ROOT.findall(adv or ""):
        m = _ADV_PROXY_PASS.search(body)
        if m:
            return m.group(1), m.group(2), int(m.group(3) or (443 if m.group(1) == "https" else 80))
    return None


def attach_vhost_domains(rows, hinfo):
    """Real domain names declared by Apache (ServerName / ServerAlias) and nginx (server_name) on a machine, put on the
    local row that serves their port: r["vhost_domains"] and r["vhost_server"]. NPM domains stay in r["domains"]."""
    local = {}
    for r in rows:
        if r["type"] == "local":
            local.setdefault((r.get("ip"), r.get("port")), []).append(r)
    for ip, info in hinfo.items():
        for server, key in (("apache", "vhosts"), ("nginx", "nginx_vhosts")):
            for v in (info or {}).get(key, []):
                for r in local.get((ip, v["port"]), []):
                    have = r.setdefault("vhost_domains", [])
                    have += [n for n in v["names"] if n not in have]
                    r["vhost_server"] = server


def nginx_rows(hinfo, used):
    """One local row for each port an nginx server block listens on that no other source claimed yet (`used` is updated)."""
    out = []
    for ip, info in hinfo.items():
        for port in sorted({v["port"] for v in (info or {}).get("nginx_vhosts", [])}):
            if (ip, port) in used:
                continue
            used.add((ip, port))
            names = [n for v in info["nginx_vhosts"] if v["port"] == port for n in v["names"][:1]]
            out.append(row("local", f"{ip}:{port}", ip, port, name=f"nginx :{port}",
                           service={"kind": "nginx", "name": "nginx" + (" · " + ", ".join(names) if names else ""), "match": "port"}))
    return out


def forward_target(h, ip, port, adv):
    """(scheme, ip, port, declared) of an NPM host: the forward target, or the `proxy_pass` of its advanced config when that overrides it
    (declared is then the forward target NPM shows, else None)."""
    real = advanced_target(adv)
    if real and real[1:] != (ip, port):
        return real[0], real[1], real[2], f"{ip}:{port}"
    return h["forward_scheme"], ip, port, None


def docker_service(c, how):
    svc = {"kind": "docker", "name": c["name"], "image": c["image"], "inner": c.get("inner"),
           "state": c["status"], "compose": c["compose"], "title": c["title"],
           "description": c["description"], "version": c["version"], "url": c["url"], "match": how}
    if c.get("target"):  # relay (Anubis): what it forwards to, resolved later by webservers.add_behind
        svc["target"] = c["target"]
    if LOGS:  # connecteur Dozzle : lien vers les journaux du conteneur (aucun journal lu ici)
        svc["logs_url"] = LOGS[0].link(c["name"])
    return svc


def machine_stopped_ok(ip) -> list:
    """The containers the machine may leave stopped (« stopped_ok » of its services-meta.json entry)."""
    return META_RAW.get("machines", {}).get(ip, {}).get("stopped_ok") or []


def stopped_on_purpose(row: dict, stopped_ok=None) -> str:
    """The docker status of the row's container when it is stopped on purpose (see docker_state), else ""."""
    svc = row.get("service") or {}
    state = svc.get("state") or ""
    ok = svc.get("kind") == "docker" and intended_stop(svc.get("name") or "", state, allowed_names(stopped_ok))
    return state if ok else ""


WEBCHECK_CACHE = os.path.join(CFG["cache_dir"], "webcheck.json")
WEBCHECK_MAX_AGE = 23 * 3600  # chaque site au plus une fois par jour


def webcheck_rows(rows):
    """Connecteur Web-Check : contrôles légers (certificat, HSTS, en-têtes, security.txt) des hosts NPM
    joignables en HTTPS, au plus une fois par jour et par site, quelques sites par passage (les plus
    anciens d'abord). Résultat (cache) dans r["webcheck"] de chaque host contrôlé."""
    try:
        wc = next((c for c in connectors.instances(CFG, kind="services") if c.type == "web-check"), None)
    except connectors.ConnectorError:
        return  # déjà signalé par read_npm (même registre)
    if wc is None:
        return
    targets = {}
    for r in rows:
        if r["type"] in ("proxy", "redirect") and r.get("enabled") and (r.get("public") or {}).get("code"):
            d = next((x for x in r["domains"] if not x.startswith("*.")), None)
            if d:
                targets.setdefault(d.lower(), []).append(r)
    try:
        with open(WEBCHECK_CACHE) as f:
            cache = json.load(f)
    except (OSError, ValueError):
        cache = {}
    now = time.time()
    due = sorted((d for d in targets if now - cache.get(d, {}).get("ts", 0) > WEBCHECK_MAX_AGE),
                 key=lambda d: cache.get(d, {}).get("ts", 0))[:int(wc.conf.get("per_run") or 10)]
    t0, err = time.time(), None
    with ThreadPoolExecutor(3) as ex:  # 3 sites à la fois : Web-Check lance 4 contrôles par site
        for d, fut in [(d, ex.submit(wc.check_site, d)) for d in due]:
            try:
                cache[d] = {"ts": now, "data": fut.result()}
            except connectors.ConnectorError as e:
                err = str(e)
            except Exception as e:  # bug du connecteur : le passage continue, sans ce site
                err = f"erreur interne du connecteur ({type(e).__name__}: {e})"
    for d in list(cache):  # sites retirés de NPM : oubliés
        if d not in targets:
            del cache[d]
    os.makedirs(os.path.dirname(WEBCHECK_CACHE), exist_ok=True)
    with open(WEBCHECK_CACHE, "w") as f:
        json.dump(cache, f)
    for d, rs in targets.items():
        if d in cache:
            for r in rs:
                r["webcheck"] = dict(cache[d]["data"], checked=round(cache[d]["ts"]), domain=d)
    fresh = sum(1 for d in targets if d in cache)
    CONNECTOR_STATUS.append(cbase.Status(wc.type, wc.name, err is None, err or webcheck_message(fresh, len(targets), len(due)),
                                         duration_s=round(time.time() - t0, 2)))


def uptime_rows(rows):
    """Connecteurs Uptime Kuma : chaque sonde rattachée au service qu'elle surveille (même domaine que
    son URL, ou même IP:port), dans r["uptime"] : état, temps de réponse, jours de certificat."""
    try:
        kumas = [c for c in connectors.instances(CFG, kind="services") if c.type == "uptime-kuma"]
    except connectors.ConnectorError:
        return  # déjà signalé par read_npm (même registre)
    if not kumas:
        return
    state, read = cbase.load_state(CONNECTORS_STATE), []
    for c in kumas:
        data, st = readers.recent(c, state, CFG)   # read by the server's reader a moment ago: no second call
        if st is None:
            data, st = cbase.run_isolated(c, state, 60)
            read.append(f"{c.type}/{c.name}")
        CONNECTOR_STATUS.append(st)
        attach_monitors(rows, (data or {}).get("monitors", []), c.name, st.stale)
    cbase.merge_state(CONNECTORS_STATE, state, read)


def _read_all(conns: list, state: dict) -> dict:
    """{« type/name »: its finished reading}, every connector at the same time."""
    with ThreadPoolExecutor(min(8, len(conns) or 1)) as ex:
        return {f"{c.type}/{c.name}": ex.submit(cbase.run_isolated, c, state, 60) for c in conns}


def _agents_heard() -> tuple[list[dict], set[str]]:
    """(machines of the last health pass, addresses whose agent just reported), as standby.py wants them."""
    hosts = standby.last_hosts(Path(CFG["web_dir"]) / "health" / "stats.json")
    return hosts, {ip for ip, a in agent_reports().items() if a["fresh"]} if hosts else set()


def _in_reserve(conns: list, state: dict, heard: tuple[list[dict], set[str]]) -> dict:
    """{« type/name »: (card, status)} of the connectors whose data another source already reads (standby.py): not asked this time."""
    by = {f"{c.type}/{c.name}": (c, standby.reader(c, state, *heard)) for c in conns}
    return {key: (standby.card(who), standby.status(c, who, state)) for key, (c, who) in by.items() if who}


DNS_KEYS = ("rewrites", "user_rules")   # shown by the DNS page, not repeated on the card of the connector


def connector_rows(kinds: tuple[str, ...]) -> dict[str, list[dict]]:
    """Connecteurs de plusieurs apports (status : Home Assistant ; network : MynetworK ; security : LogviewR ; containers : Dockhand ;
    virtualization : Proxmox) : état de chaque instance et ses données, pour data.json, par apport ; une instance injoignable garde son
    dernier relevé, marqué périmé. Every instance of every kind is read at the same time: the pass lasts as long as the slowest
    service, not the sum of them all (with many connectors, one slow controller no longer delays the others)."""
    out: dict[str, list[dict]] = {k: [] for k in kinds}
    try:
        per_kind = [(k, c) for k in kinds for c in connectors.instances(CFG, kind=k)]
    except connectors.ConnectorError:
        return out  # déjà signalé par read_npm (même registre)
    if not per_kind:
        return out
    state = cbase.load_state(CONNECTORS_STATE)
    shared = {f"{c.type}/{c.name}": readers.recent(c, state, CFG) for _, c in per_kind}   # read by the server's reader a moment ago: no second call
    direct = [c for _, c in per_kind if shared[f"{c.type}/{c.name}"][1] is None]
    doubles = [c for c in direct if c.type in cbase.STANDBY_TYPES]   # after the others: what those just read may spare them
    heard = _agents_heard() if readers.on(CFG) and any(c.type in cbase.STANDBY_TYPES for _, c in per_kind) else None
    jobs = _read_all([c for c in direct if c not in doubles], state)
    if heard:
        shared.update(_in_reserve(doubles, state, heard))
    jobs.update(_read_all([c for c in doubles if shared[f"{c.type}/{c.name}"][1] is None], state))
    for k, c in per_kind:   # statuses and rows in the declared order, whatever the order the answers came in
        key = f"{c.type}/{c.name}"
        data, st = jobs[key].result() if key in jobs else shared[key]
        if heard and st.ok and not st.standby:
            st.direct = standby.direct(c, state, *heard)
        CONNECTOR_STATUS.append(st)
        out[k].append({"connector": c.type, "name": c.name, "label": c.label, "ok": st.ok, "stale": st.stale, "message": st.message,
                       "version": st.version, "url": c.conf.get("url"), **{x: v for x, v in (data or {}).items() if x not in DNS_KEYS}, "instance": c.name})   # instance: data may carry its own « name »
    cbase.merge_state(CONNECTORS_STATE, state, list(jobs))
    return out


def progress(step, label, done=None, total=None):
    """Écrit l'étape en cours (JSON atomique) ; les compteurs de sondes sont limités à 2 écritures/s."""
    if not PROGRESS:
        return
    with _progress_lock:
        now = time.time()
        if done is not None and done < total and now - _progress_last[0] < 0.5:
            return
        _progress_last[0] = now
        tmp = PROGRESS + ".tmp"
        with open(tmp, "w") as f:
            json.dump({"step": step, "steps": STEPS, "label": label, "done": done, "total": total, "ts": now}, f)
        os.replace(tmp, PROGRESS)


def published(url: str, inside: str = "") -> str:
    """URL d'une intégration donnée à la page, seulement si son fichier existe déjà (sinon la page le
    demanderait pour rien : 404 dans la console). URL absolue (autre site) : gardée telle quelle."""
    if not url or "://" in url or url.startswith("/"):
        return url
    return url if (Path(CFG["web_dir"]) / url / inside).exists() else ""


def main():
    progress(1, "lecture NPM (hosts, redirections, ACL)" if CFG["npm"] or CFG["npm_api"] else "pas de NPM configuré")
    hosts, redirects, dead, streams = read_npm()
    # Ping d'abord : une machine qui change d'état invalide les caches SSH et docker
    progress(2, "ping des machines")
    with ThreadPoolExecutor(8) as ex:
        pings = dict(zip(MACHINES, ex.map(lambda ip: False if ip in DISABLED else ping(ip), MACHINES)))
    ssh_cache = load_ssh_cache()
    changed = {ip for ip, up in pings.items() if ip in ssh_cache and ssh_cache[ip].get("ping") not in (None, up)}
    if changed:
        print("état ping changé, caches ignorés : " + ", ".join(sorted(changed)), file=sys.stderr)
    reports, agent_ports = agent_reports(), {}
    AGENT_SERVED.clear()
    AGENT_SERVED.update(ip for ip, a in reports.items() if a["fresh"] and agents.serves_inventory(a["report"]) and ip not in DISABLED)
    progress(3, "inventaire Docker et machines (SSH, cache 2 h)")
    dock = docker_inventory(force=changed)  # machines dont l'état de ping a changé : relues seules
    # Machine hôte -> {IP interne docker: conteneur} : un NPM ne joint que les réseaux docker de SA
    # machine (172.x se répètent d'une machine à l'autre), d'où une recherche par hôte d'instance
    internal = dock.pop("_internal", {})
    hinfo = dock.pop("_hostinfo", {})
    adopt_ssh(hinfo)
    # Linux machines followed by their agent: the same inventory as over SSH (machine info, Docker, ports), where SSH read nothing
    for ip, a in reports.items():
        if a["fresh"] and (inv := agents.linux_inventory(a["report"])):
            if not hinfo.get(ip) and inv["info"]:
                hinfo[ip] = inv["info"]
                if inv["info"].get("uptime_s") is not None and isinstance(a.get("seen"), (int, float)):
                    inv["info"]["boot"] = int(a["seen"]) - inv["info"]["uptime_s"]   # the report was sent then, not parsed now
            if dock.get(ip) is None and inv["containers"] is not None:
                dock[ip] = inv["containers"]
            if not internal.get(ip) and inv["internal"]:
                internal[ip] = inv["internal"]
            if inv["ports"]:
                agent_ports[ip] = inv["ports"]
            if dock.get(ip) and (states := agents.docker_states(a["report"])) is not None:   # the report's `docker ps -a`: real states now, inventory kept
                dock[ip], roster_changed = docker_state.refresh_states(dock[ip], states)
                if roster_changed:   # a container came or went since the inventory: this machine is read again next time (`changed` is the ping set)
                    inventory_cache.mark_stale(DOCKER_CACHE, ip)
    # Vhosts Apache : (ip, port, nom) -> vhost ; Apache sert des fichiers locaux derrière NPM
    vhost_by = {}
    for ip, info in hinfo.items():
        for v in (info or {}).get("vhosts", []):
            for n in v["names"]:
                vhost_by[(ip, v["port"], n.lower())] = v

    def apache_service(ip, port, domains):
        info = hinfo.get(ip) or {}
        if not info.get("apache"):
            return None
        ports = set(info.get("apache_listen", [])) | {v["port"] for v in info.get("vhosts", [])}
        if port not in ports:
            return None
        v = next((vhost_by[(ip, port, d.lower())] for d in domains if (ip, port, d.lower()) in vhost_by), None)
        match = "vhost"
        # Nom déclaré nulle part : Apache répond avec le 1er vhost chargé sur ce port (ordre alphabétique
        # de sites-enabled, celui de hostinfo) ; seulement si tout est lisible, sinon le vrai vhost peut manquer
        if not v and domains and not info.get("vhosts_unreadable"):
            v = next((x for x in info.get("vhosts", []) if x["port"] == port and x["names"]), None)
            match = "défaut"
        if v:
            return {"kind": "apache", "name": f'apache2 · {v["names"][0]}' + (" (défaut)" if match == "défaut" else ""),
                    "vhost": v["names"][0], "aliases": v["names"][1:], "docroot": v["docroot"], "conf": v["conf"], "match": match}
        return {"kind": "apache", "name": "apache2", "match": "port",
                "note": "vhost non trouvé (config non lisible : " + ", ".join(info.get("vhosts_unreadable", [])) + ")"
                if info.get("vhosts_unreadable") else "vhost non trouvé"}
    progress(4, "process hors Docker")
    fresh_ports = {}
    with ThreadPoolExecutor(4) as ex:
        jobs = {ip: ex.submit(_process_read, c, fresh_ports)
                for ip, c in ((c.conf["ip"], c) for c in connectors.instances(CFG, kind="inventory", meta=META_RAW)
                              if c.type == "process" and c.conf["ip"] not in agent_ports)}   # a fresh agent report has the ports: no SSH read
    procs = {ip: j.result() for ip, j in jobs.items()}
    for ip, ports in agent_ports.items():
        procs[ip] = procs.get(ip) or ports
    if fresh_ports:
        try:
            _process_store(fresh_ports)
        except OSError as e:   # no cache: the ports are simply read again next time
            print(f"⚠ cache des ports non écrit : {e}", file=sys.stderr)
    # PC Windows lus par leur agent : ports à l'écoute et système viennent de son dernier relevé frais (rien lu par SSH)
    agent_sys, agent_apps, agent_fresh = {}, {}, {}
    for ip, a in reports.items():
        if a["fresh"]:
            agent_fresh[ip] = a["report"]
            agent_sys[ip] = agents.system_of(a["report"])
            if agent_sys[ip]:
                agent_sys[ip]["hardware"] = agents.hardware_of(a["report"])
            if not procs.get(ip):
                procs[ip] = agents.ports_of(a["report"])
            wdock = agents.docker_of(a["report"])           # Docker du PC (docker.exe) : même forme que la lecture par SSH
            if wdock is not None and not dock.get(ip):
                dock[ip] = wdock
            apps = known_apps.apps_from_services(agents.services_of(a["report"]))
            agent_apps[ip] = apps
            if agent_sys[ip]:
                agent_sys[ip].update(docker=len(wdock) if wdock is not None else None, apps=[{"key": x.key, "label": x.label} for x in apps])
    agent_listen = {ip: lp for ip in agent_fresh if (lp := agents.listening_ports(agent_fresh[ip]))}   # ports of the fresh reports, for silent ports (by_agent)
    agent_open = {ip: op for ip in agent_fresh if (op := agents.open_ports(agent_fresh[ip])) is not None}   # every open port, for the host-network containers
    meta = load_meta()
    # Machine hôte de MyServices (« host » : true) sans process lus par SSH : ses ports en écoute, lus sur place
    # (premier démarrage : de quoi remplir la page avant toute clé SSH ; les conteneurs reconnus passent devant)
    for ip, m in META_RAW.get("machines", {}).items():
        if m.get("host") and not procs.get(ip):
            procs[ip] = {p: dict(v, port_only=True) for p, v in host_ports().items()}

    # Index docker : (ip, port hôte) -> conteneur ; par nom pour les conteneurs en réseau host
    by_port, by_name = {}, {}
    for ip, conts in dock.items():
        for c in conts or []:
            by_name.setdefault(ip, {})[c["name"].lower()] = c
            for hp, inner in c["ports"]:
                by_port[(ip, hp)] = dict(c, inner=inner)
            for hp in c.get("listen") or []:   # host network: port read in its configuration (Anubis BIND)
                by_port.setdefault((ip, hp), dict(c, inner=hp))

    rows, used = [], set()
    for h in hosts:
        ip, port = h["forward_host"], h["forward_port"]
        if ip in IGNORED_IPS:
            continue
        adv = h.get("advanced_config") or ""
        scheme, ip, port, declared = forward_target(h, ip, port, adv)   # the advanced config may override the forward target: probe and match the real one
        svc = via = cname = None
        hip = ip  # machine où chercher le service (l'hôte NPM quand la cible n'existe que vu de lui)
        npm_host = NPM_IPS.get(h["_npm"])
        seen_by_npm = internal.get(npm_host, {}).get(ip)
        if npm_host and ip.startswith("127."):  # boucle locale DU CONTENEUR NPM, pas de la collectrice
            via, how = npm_host, "boucle locale du conteneur NPM"
        elif ip != npm_host and seen_by_npm == HOST_ADDR:  # service de l'hôte NPM via son pont docker
            via = hip = npm_host
            how = "service de l'hôte (pont docker)"
            if (hip, port) in by_port:   # a container of the host (published port, or host network) reached through the bridge
                svc = docker_service(by_port[(hip, port)], "port (pont docker)")
        elif seen_by_npm and seen_by_npm != HOST_ADDR:  # conteneur sur un réseau docker interne de l'hôte NPM
            via, cname, how = npm_host, seen_by_npm, "réseau docker interne"
            c = by_name.get(via, {}).get(cname.lower())
            svc = docker_service(c, "IP interne") if c else {"kind": "docker", "name": cname, "match": "IP interne"}
        elif (ip, port) in by_port:
            svc = docker_service(by_port[(ip, port)], "port")
        if svc is None and cname is None:
            # Conteneurs en réseau host (pas de port publié) : rattachés si le 1er label du
            # domaine et le nom du conteneur sont préfixes l'un de l'autre (ad -> adguardhome)
            label = re.sub(r"[^a-z0-9]", "", h["domain_names"][0].split(".")[0].lower())
            named = [c for n, c in by_name.get(hip, {}).items()
                     if len(label) >= 2 and (n.startswith(label) or label.startswith(n))]
            cands = [c for c in named if "host" in c["network"] and c["status"].startswith("Up")]
            if len(cands) == 1:
                svc = docker_service(cands[0], "nom")
            else:
                # Conteneurs arrêtés (Created/Exited, sans port publié) : même règle de nom ;
                # plusieurs conteneurs d'un même projet compose = la pile entière
                stopped = [c for c in named if not c["status"].startswith("Up")]
                if len(stopped) == 1:
                    svc = docker_service(stopped[0], "nom (arrêté)")
                elif stopped and len({c["compose"] for c in stopped}) == 1 and stopped[0]["compose"]:
                    st = {c["status"].split(" ")[0] for c in stopped}
                    svc = dict(docker_service(stopped[0], "nom (arrêté)"), name=f'{label} ({stopped[0]["compose"]})',
                               image=", ".join(sorted(c["name"] for c in stopped)),
                               state=st.pop() if len(st) == 1 else "arrêtés")
        if svc is None:
            svc = apache_service(hip, port, h["domain_names"])
        if svc is None and port in procs.get(hip, {}):
            svc = {"kind": "process", "name": procs[hip][port]["name"]}
        used.add((ip, port))
        used.add((hip, port))  # service de l'hôte NPM vu par son pont : pas de doublon « hors NPM » sur son IP
        rows.append(row(
            "proxy", h["id"], ip, port,
            npm=h["_npm"],
            domains=h["domain_names"],
            enabled=bool(h["enabled"]),
            scheme=scheme,
            forward_declared=declared,
            service=svc,
            acl_id=h["access_list_id"],
            acl=h["_acl"],
            acl_adv=bool(re.search(r"acl_lan|\$acl_\w+\s*=\s*0|^\s*deny\s", adv, re.M)),
            cloudflare="CF-Connecting-IP" in adv,
            lan_only=bool(h["access_list_id"]) or "acl_lan" in adv,  # garde LAN : le nom doit résoudre vers NPM en local
            closes_root=bool(re.search(r"location\s+/\s*\{\s*return\s+444\s*;", adv)),  # / fermé exprès (444)
            ssl=bool(h["certificate_id"]),
            ssl_forced=bool(h["ssl_forced"]),
            hsts=bool(h["hsts_enabled"]),
            http2=bool(h["http2_support"]),
            websocket=bool(h["allow_websocket_upgrade"]),
            block_exploits=bool(h["block_exploits"]),
            caching=bool(h["caching_enabled"]),
            locations=len(h.get("locations") or []),
            advanced=bool(adv.strip()),
            nginx_online=(h.get("meta") or {}).get("nginx_online"),
            nginx_err=(h.get("meta") or {}).get("nginx_err"),
            created=h["created_on"],
            modified=h["modified_on"],
        ))
        if ip in NPM_ONLY:
            rows[-1].update(internal=True, machine_role=rows[-1]["machine_role"] + " · joignable seulement depuis NPM")
        if via:
            mach = MACHINES.get(via)
            rows[-1].update(machine=mach[0], machine_role=f"{mach[1]} · {how}", internal=True, host_ip=via)
    for r in redirects:
        rows.append({
            "type": "redirect",
            "id": r["id"],
            "npm": r["_npm"],
            "domains": r["domain_names"],
            "enabled": bool(r["enabled"]),
            "target": f'{r.get("forward_scheme", "")}://{r.get("forward_domain_name")}',
            "target_host": (urllib.parse.urlsplit(f'//{r.get("forward_domain_name") or ""}').hostname or "").lower(),
            "http_code": r.get("forward_http_code"),
            "ssl": bool(r.get("certificate_id")),
            "ssl_forced": bool(r.get("ssl_forced")),
            "created": r["created_on"],
            "modified": r["modified_on"],
        })
    for r in dead:  # hosts « 404 » : NPM répond 404 pour ces domaines
        rows.append({
            "type": "dead",
            "id": r["id"],
            "npm": r["_npm"],
            "domains": r["domain_names"],
            "enabled": bool(r["enabled"]),
            "ssl": bool(r.get("certificate_id")),
            "ssl_forced": bool(r.get("ssl_forced")),
            "service": {"kind": "npm", "name": "page 404 de NPM"},
            "created": r["created_on"],
            "modified": r["modified_on"],
        })
    # Redirection : service = celui du proxy host NPM visé (www.exemple.fr -> exemple.fr -> Apache),
    # redirections en chaîne suivies ; cible hors NPM = page finale (probe_follow) plus bas
    proxy_by = {d.lower(): r for r in rows if r["type"] == "proxy" for d in r["domains"]}
    redir_by = {d.lower(): r for r in rows if r["type"] == "redirect" for d in r["domains"]}
    for r in rows:
        if r["type"] != "redirect":
            continue
        dom, seen = r["target_host"], set()
        while dom in redir_by and dom not in seen:
            seen.add(dom)
            dom = redir_by[dom]["target_host"]
        p = proxy_by.get(dom)
        if p:
            r.update(target_proxy=p["id"], target_ip=p.get("host_ip") or p["ip"],
                     machine=p["machine"], machine_role=p["machine_role"])
            if p.get("service"):
                r["service"] = dict(p["service"], match="redirection", via=dom)
    for r in streams:  # streams TCP/UDP : port d'entrée NPM -> ip:port
        ip, port = r.get("forwarding_host"), r.get("forwarding_port")
        rows.append(row(
            "stream", r["id"], ip, port,
            npm=r["_npm"],
            name=f'stream :{r.get("incoming_port")}',
            enabled=bool(r.get("enabled")),
            incoming_port=r.get("incoming_port"),
            tcp=bool(r.get("tcp_forwarding")),
            udp=bool(r.get("udp_forwarding")),
            created=r.get("created_on"),
            modified=r.get("modified_on"),
        ))

    # Hors NPM : ports docker publiés non proxifiés, process LAN des process_hosts, ajouts manuels
    for ip, conts in dock.items():
        for c in conts or []:
            for hp, inner in [*c["ports"], *((p, p) for p in c.get("listen") or [] if env_port_open(agent_open.get(ip), p))]:
                if (ip, hp) not in used:
                    used.add((ip, hp))
                    rows.append(row("local", f"{ip}:{hp}", ip, hp, name=c["name"],
                                    service=docker_service(dict(c, inner=inner), "port")))
    seen_by_agent = last_known_services.agent_ports(OUT)
    for ip, ports in procs.items():
        from_agent = ip in agent_listen
        conf = META_RAW.get("machines", {}).get(ip, {}) if from_agent else {}
        if conf.get("agent_ports") == "none":
            continue   # réglage de la machine : ses ports ne deviennent jamais des services
        if from_agent:
            ports = with_kept_ports(ports, seen_by_agent.get(ip, {}))
        ignored = {x.casefold() for x in conf.get("agent_ignore") or []}
        for port, p in ports.items():
            if p["lan"] and (ip, port) not in used and p["name"].casefold() not in ignored:
                used.add((ip, port))
                rows.append(row("local", f"{ip}:{port}", ip, port, name=p["name"], agent_port=from_agent, **({"_kept": True} if p.get("kept") else {}),
                                service=None if p.get("port_only") else {"kind": "process", "name": p["name"]}))
                if process.internal_bind(p.get("addr"), ip):   # bound to a bridge or container address: the collector cannot reach it, the process is up (seen by ss)
                    rows[-1].update(internal=True, listen_addr=p["addr"], ssh_active=True,
                                    machine_role=" · ".join(filter(None, (rows[-1]["machine_role"], f'{p["name"]} écoute seulement sur {p["addr"]}'))))
    for ip, info in hinfo.items():
        if not (info and info.get("apache")):
            continue
        for port in sorted(set(info.get("apache_listen", [])) | {v["port"] for v in info.get("vhosts", [])}):
            if (ip, port) not in used:
                used.add((ip, port))
                names = [n for v in info["vhosts"] if v["port"] == port for n in v["names"][:1]]
                rows.append(row("local", f"{ip}:{port}", ip, port, name=f"apache2 :{port}",
                                service={"kind": "apache", "name": "apache2" + (" · " + ", ".join(names) if names else ""),
                                         "match": "port"}))
                addr = info.get("apache_listen_addr", {}).get(str(port))
                if process.internal_bind(addr, ip):  # lié à une IP interne : pas de sonde depuis le collecteur
                    rows[-1].update(internal=True, listen_addr=addr, ssh_active=True,  # apache2 actif (systemctl, via SSH)
                                    machine_role=rows[-1]["machine_role"] + f" · Apache écoute seulement sur {addr}")
    rows.extend(nginx_rows(hinfo, used))
    attach_vhost_domains(rows, hinfo)
    webservers.add_behind(rows, dock, internal, procs, hinfo)
    seen = {(r.get("ip"), int(r["port"])) for r in rows if r.get("ip") and r.get("port")}   # a service detected at the same ip:port wins: no double row
    for x in meta.get("extra", []):
        if (x["ip"], int(x["port"])) in seen:
            continue
        rows.append(row("local", f'{x["ip"]}:{x["port"]}', x["ip"], x["port"], name=x["name"],
                        scheme=x.get("scheme", "http"), manual=True,
                        service={"kind": "manuel", "name": x["name"]}))

    # Surcharges manuelles : par domaine, puis ip:port, puis nom de conteneur
    public_ignore = meta.get("public_ignore") or []
    def meta_for(r):
        s = r.get("service") or {}
        keys = r["domains"] + [f'{r.get("ip")}:{r.get("port")}', s.get("name", "")]
        return next((meta.get("services", {})[k] for k in keys if k in meta.get("services", {})), {})
    for r in rows:
        r["_meta"] = meta_for(r)
        if r["_meta"].get("pause"):  # « ne plus sonder » : aucune sonde tant que la pause est posée
            r["paused"] = r["_meta"]["pause"]
        mip = r.get("host_ip") or r.get("ip")
        if mip in MACHINES_OFF and not pings.get(mip):  # éteinte volontairement : rien à sonder
            r["machine_off"] = True
        if reason := stopped_on_purpose(r, machine_stopped_ok(mip)):  # son conteneur est arrêté exprès : rien à sonder
            r["stopped"] = reason
    probed = [i for i, r in enumerate(rows) if not r.get("paused") and not r.get("machine_off") and not r.get("stopped")]
    # IP docker internes : joignables seulement depuis NPM, pas de sonde directe depuis le collecteur
    direct = [i for i in probed if rows[i].get("ip") and not rows[i].get("internal")]
    named = [i for i in probed if rows[i]["domains"]]
    redir = [i for i in named if rows[i]["type"] == "redirect" and rows[i]["enabled"]]
    total, done = 2 * len(direct) + len(named) + len(redir), [0]

    def tick(_f):
        with _progress_lock:
            done[0] += 1
        progress(5, "sondes TCP, HTTPS et web (1er passage)", done[0], total)

    progress(5, "sondes TCP, HTTPS et web (1er passage)", 0, total)
    with ThreadPoolExecutor(48) as ex:
        backend = {i: ex.submit(probe_tcp, rows[i]["ip"], rows[i]["port"]) for i in direct}
        public = {i: ex.submit(probe_https, rows[i]["domains"][0]) for i in named}
        web = {i: ex.submit(probe_web, rows[i]["scheme"], rows[i]["ip"], rows[i]["port"], rows[i]["domains"][0] if rows[i]["domains"] else None)
               for i in direct if web_probed(rows[i])}   # tcp and NOT_WEB_PORTS: no web page, the TCP probe says it all
        follow = {i: ex.submit(probe_follow, rows[i]["domains"][0]) for i in redir}
        for f in (*backend.values(), *public.values(), *web.values(), *follow.values()):
            f.add_done_callback(tick)
    backend = {i: f.result() for i, f in backend.items()}
    public = {i: f.result() for i, f in public.items()}
    web = {i: f.result() for i, f in web.items()}
    follow = {i: f.result() for i, f in follow.items()}
    progress(6, "confirmation des sondes lentes (2e passage, évite les fausses alertes)")
    # 2e essai, peu parallèle : à 48 sondes simultanées, DNS et sites derrière
    # Cloudflare/Anubis dépassent le délai et donnent de fausses erreurs
    with ThreadPoolExecutor(4) as ex:
        rb = {i: ex.submit(probe_tcp, rows[i]["ip"], rows[i]["port"]) for i, v in backend.items() if not v["up"]}
        rp = {i: ex.submit(probe_https, rows[i]["domains"][0]) for i, v in public.items() if v.get("err")}
        rf = {i: ex.submit(probe_follow, rows[i]["domains"][0]) for i, v in follow.items() if not v["code"]}
        rw = {i: ex.submit(probe_web, rows[i]["scheme"], rows[i]["ip"], rows[i]["port"],
                           rows[i]["domains"][0] if rows[i]["domains"] else None)
              for i, v in web.items() if v is None and backend[i]["up"]}
    for src, dst in ((rb, backend), (rp, public), (rw, web), (rf, follow)):
        for i, f in src.items():
            dst[i] = f.result()
    last_known = last_known_services.previous_rows(OUT)
    for i, r in enumerate(rows):
        if i in backend:
            r["backend"] = backend[i]
        elif r.get("ssh_active"):
            r["backend"] = {"up": True, "internal": True, "via": "ssh"}
        elif r.get("internal"):
            r["backend"] = {"up": None, "internal": True}
        if r.pop("_kept", False) and r.get("backend", {}).get("up") is False:
            r["_drop"] = True   # left out of the report and not answering: closed for real, whatever the setting
        elif r.get("agent_port") and r.get("backend", {}).get("up") is False:
            mode = META_RAW.get("machines", {}).get(r["ip"], {}).get("agent_ports") or "reachable"
            r["backend"], r["_drop"] = agent_unreachable_backend(mode)
        if i in public:
            r["public"] = public[i]
        if i in follow:
            r["follow"] = follow[i]
        w = web.get(i)
        if w is None and r.get("backend", {}).get("up"):
            w = {"web": "none"}
        r["web"] = w["web"] if w else None
        r["web_scheme"] = w.get("scheme") if w else None
        r["page_title"] = w.get("title") if w else (r.get("follow") or {}).get("title")
        if w and w.get("fp"):
            r["fingerprint"] = w["fp"]  # lu par known_apps.annotate puis retiré : seule l'appli reconnue est écrite dans data.json
        s = r.get("service") or {}
        if not s and r["page_title"]:
            r["service"] = s = {"kind": "web", "name": r["page_title"]}
        prev = last_known.get((r["type"], str(r["id"])))
        same_target = last_known_services.mark_target_change(r, prev)   # target changed: dated, and the old name is not kept
        if not s and same_target and prev["service"] and r["enabled"] and not r.get("backend", {}).get("up"):
            r["service"] = s = {**prev["service"], "stale": True}  # backend muet : dernière identification connue
            c = by_name.get(r.get("host_ip") or r["ip"], {}).get(str(s.get("name") or "").lower()) if s.get("kind") == "docker" else None
            if c:   # the container is still there (stopped, no published port any more): its state now, not the remembered one
                s["state"] = c["status"]
                if reason := stopped_on_purpose(r, machine_stopped_ok(r.get("host_ip") or r["ip"])):   # « Created », clean exit: an intended stop, not a failure
                    r["stopped"] = reason
        m = r.pop("_meta") or meta_for(r)
        r["category"] = m.get("category") or categorize(" ".join(r["domains"]), r.get("name"), s.get("name"),
                                                         s.get("image"), s.get("title"), r["page_title"])
        known_apps.annotate(r, keep_category=bool(m.get("category")), app_key=m.get("app"))
        r["description"] = m.get("description") or s.get("description") or None
        r["tags"] = m.get("tags", [])
        if "web" in m:  # surcharge manuelle : "ui" / "api" / "none"
            r["web"] = m["web"]
        if pulse.read_by_agent(r, agent_listen):   # silent port: its state comes from the agent report, no connection (pulse.port_of)
            r["by_agent"] = True
        r["direct_ok"] = bool(m.get("direct_ok"))  # UI hors NPM voulue : exclue du compteur
        r["public_ok"] = bool(m.get("public"))  # site public voulu : pas d'ACL attendue
        if new_services.public_ignored(r["domains"], public_ignore):  # domaines jamais soumis à « public ? » (réglage Services)
            r["public_ignored"] = True
        new_services.apply_hand(r, m)
        if acc := exposure.accepted_of(r, m):   # « to check » points said normal, while the host stays the same
            r["accepted"] = acc
    rows = [r for r in rows if not r.pop("_drop", False)]
    side_ports.mark(rows, meta.get("port_roles"))

    try:
        favicons.refresh(rows, Path(CFG["cache_dir"]).expanduser() / "favicons", favicons.SniOpener(_insecure), PROBE_TIMEOUT,
                         {k: v for k, v in NPM_IPS.items() if v})   # NPM by its LAN address, asked with the domain when the backend says nothing
    except OSError as e:   # an icon is never worth losing a collection
        print(f"favicons: {e}", file=sys.stderr)
    webcheck_rows(rows)
    uptime_rows(rows)

    progress(7, "DNS : réponses de chaque serveur, réécritures AdGuard")
    adguard_sync_detect(dock)
    SYNC_LOGS.update((ip, agents.sync_log(agent_fresh.get(ip), c)) for ip, c in ADGUARD_SYNC.items())
    dns = dns_check(rows)   # AdGuard when wired, else the resolvers of the container
    mark_dns_ok(rows)

    progress(8, "machines : SSH et écriture de data.json")
    sshc = hostinfo.ssh_config()
    extras, notes = hostinfo.sshlist_entries()  # accès et notes du script sshlist (config.json : sshlist)
    for ip, e in extras.items():
        sshc.setdefault(ip, e)
    machines_out = []
    ptr_of = {ip: ptr.wanted(ip, machine_addresses(hinfo.get(ip))) for ip in MACHINES if ip not in DISABLED}
    ptr_names = ptr.lookup([a for v in ptr_of.values() for a in v])   # all at once, at most ptr.WAIT_S, kept 24 h
    for ip, (name, role, _) in MACHINES.items():
        info, sc = hinfo.get(ip), sshc.get(ip)
        rs = [r for r in rows if (r.get("host_ip") or r.get("ip")) == ip]
        machines_out.append({
            "ip": ip, "name": name, "role": role,
            "ping": pings[ip],
            "off": ip in MACHINES_OFF,
            "disabled": ip in DISABLED,
            "ttl": PING_TTL.get(ip),  # indice du système pour une machine sans SSH (suggestion, jamais une certitude)
            "detected": hostinfo.detected_flags(ip, info, META_RAW.get("machines", {}).get(ip, {}), (agent_sys.get(ip) or {}).get("hardware")),
            "icon": META_RAW.get("machines", {}).get(ip, {}).get("icon") or None,  # icône choisie dans Machines (absent = automatique)
            "local": MACHINES[ip][2] == "local",
            "ssh": {"alias": sc["alias"], "port": sc["port"], "user": sc["user"], "identity": sc["identity"],
                    "key_fp": hostinfo.key_fingerprint(sc["identity"]), "host_key": hostinfo.host_key(ip, sc["port"]),
                    "methods": ssh_methods(ssh_cache, ip, sc["port"], ip in changed),
                    "note": notes.get(f'{sc["user"]}@{ip}:{sc["port"]}') or sc.get("note")} if sc and ip not in DISABLED | SSH_OFF else None,
            "info": info,
            "ptr": {a: ptr_names.get(a) for a in ptr_of.get(ip, [])},   # reverse DNS of its main address and its global ones
            "web": webservers.machine_web(ip, dock.get(ip), internal.get(ip), procs.get(ip), info),   # web servers: Docker, service or binary
            "containers": webservers.container_list(dock.get(ip)) if ip in dock else None,   # every container, with or without a service
            "agent": ({**agent_sys[ip], "via": "agent"} if agent_sys.get(ip) else None),  # système lu par l'agent (info = lu par SSH)
            "services": len(rs), "npm": sum(1 for r in rs if r["type"] != "local"),
            "down": sum(1 for r in rs if r.get("enabled") and not r.get("paused") and not r.get("machine_off") and not r.get("stopped")
                        and (r.get("backend") or {}).get("up") is False and not side_ports.silent(r)),
        })

    for ip, up in pings.items():
        ssh_cache.setdefault(ip, {})["ping"] = up
    with open(SSH_CACHE, "w") as f:
        json.dump(ssh_cache, f)

    # Avant « out » : ces lectures ajoutent leur état à CONNECTOR_STATUS, que « connectors » (ci-dessous) recopie ;
    # lues dans le dictionnaire, après « connectors », leur état manquait et la page disait « pas encore lu »
    services_status, network, security, containers, virtualization = connector_rows(("status", "network", "security", "containers", "virtualization")).values()
    exposure.mark(rows, services_status)   # names Cloudflare points to private addresses only: not reachable from the Internet
    wan = wan_address()
    npm_names = {d.lower() for r in rows if r.get("enabled") and r.get("npm") for d in r.get("domains") or []}
    cf_names = cloudflare_names(services_status, set(MACHINES), wan, npm_names)
    fail2ban.mark_overlap(security)   # LogviewR and BanviewR read the same fail2ban: counted once
    with contextlib.suppress(connectors.ConnectorError):   # the domains BanviewR's banned addresses went after, from the web logs LogviewR reads
        add_log_domains(security, connectors.instances(CFG, kind="security"))
    wazuh_os = {ip: w["os"] for st in services_status if st.get("connector") == "wazuh" for ip, w in (st.get("machines") or {}).items() if w.get("os")}
    for m in machines_out:   # system name known only by Wazuh (no SSH, no agent): lets the page pick the right logo
        if m["ip"] in wazuh_os and not (m["info"] or {}).get("os") and not (m["agent"] or {}).get("os"):
            m["os_hint"] = wazuh_os[m["ip"]]
    # An API without version (Dockhand…): the one of the container behind the connector URL, when its image says it
    urls = {}
    with contextlib.suppress(connectors.ConnectorError):
        urls = {(c.type, c.name): c.conf.get("url") for c in connectors.instances(CFG)}
    for card in (*services_status, *network, *security, *containers, *virtualization):
        if not card.get("version"):
            card["version"] = api_link.app_version(card.get("url"), rows)
    # A wrong setting skips its instance only: reported here, on its card and by the alerts, the other connectors keep working
    CONNECTOR_STATUS.extend(cbase.Status(kind, name, False, why) for kind, name, why in connectors.faults(CFG, META_RAW))
    for st in CONNECTOR_STATUS:
        if st.type == "dozzle" and st.ok:   # its own reading returns no figure: the containers given a « logs » link are its badge
            st.found = [{"name": "conteneurs reliés", "count": sum(1 for r in rows if (r.get("service") or {}).get("logs_url"))}]
        if not st.version and (v := api_link.app_version(urls.get((st.type, st.name)), rows)):
            st.version, st.version_tested = v, None   # not read by the API: no « untested » warning
    linked = api_link.by_machine([*services_status, *network, *security, *containers, *virtualization], {m["ip"] for m in machines_out})
    services_status += [fb for row in network if row.get("connector") == "mynetwork" and (fb := mynetwork_conn.freebox_status(row))]   # Freebox read through MynetworK
    # Proxmox hosts read by their agent or SSH (after api_link: SSH is not an API badge), unless a connector just read them
    pve_ssh.place(virtualization, rows, {m["ip"] for m in machines_out})
    pve_taken = pve_ssh.answering(virtualization)
    pve_agent = pve_ssh.agent_rows(agent_fresh, machines_out, pve_taken)
    virtualization = pve_ssh.in_reserve(virtualization, pve_agent + pve_ssh.rows(machines_out, sshc, pve_taken | {r["ip"] for r in pve_agent}))
    # ESXi hosts read by SSH, unless a vCenter connector already lists them (by IP or by name) or the ESXi connector reads them by their API
    vc_hosts = {x for c in virtualization if c.get("connector") == "vcenter" for n in c.get("nodes") or [] for x in (n.get("ip"), n.get("name"))}
    vc_hosts |= {api_link.host_ip(c.get("url")) for c in virtualization if c.get("connector") == "esxi"}
    virtualization += esxi_ssh.rows(machines_out, sshc, {m["ip"] for m in machines_out if m["ip"] in vc_hosts or m["name"] in vc_hosts})
    virtualization += virt_ssh.rows(machines_out, sshc)   # KVM / libvirt, Incus / LXD, VirtualBox read by SSH
    names = {m["ip"]: m["name"] for m in machines_out}
    read_already = {(c.get("ip"), c.get("connector")) for c in virtualization}
    proxmox_hosts = {m["ip"] for m in machines_out if (m.get("info") or {}).get("proxmox")}
    for ip, rep in agent_fresh.items():   # Windows PCs read by their agent: Hyper-V VMs, last Veeam Agent and Windows Server Backup
        if ip not in proxmox_hosts:       # Linux: KVM, Incus, LXD
            virtualization += [r for r in virt_ssh.agent_rows(rep, names.get(ip, ip), ip) if (ip, r["connector"]) not in read_already]
        if (hv := agents.hyperv_of(rep, names.get(ip, ip))) is not None:
            virtualization.append({"connector": "hyperv", "name": names.get(ip, ip), "label": "Hyper-V", "ok": True, "stale": False,
                                   "message": "lu par l'agent Windows", "version": None, "url": None, "via": "agent", "ip": ip, **hv})
        services_status += [agents.windows_backup_card(b, names.get(ip, ip)) for b in agents.windows_backups_of(rep)]
    for m in machines_out:   # machine lue par l'API d'un connecteur (Home Assistant…) : la page le sait, elle ne dit plus « sans SSH »
        if m["ip"] in linked:
            m["api"] = linked[m["ip"]]
    # Matching layer: the same machine as seen by MynetworK / UniFi, Beszel, Proxmox and Dockhand (Beszel: its last result, no new call)
    cstate = cbase.load_state(CONNECTORS_STATE)
    beszel = [{"name": k.split("/", 1)[1], "systems": (v.get("last") or {}).get("systems", [])}
              for k, v in cstate.items() if k.startswith("beszel/") and isinstance(v, dict)]
    unifi = [s for s in services_status if s.get("connector") == "unifi" and s.get("unifi")]   # UniFi read directly, not through MynetworK
    links = matching.link(machines_out, network + unifi, virtualization, containers, beszel, services_status)
    for m in machines_out:
        m["links"] = links["machines"].get(m["ip"])
    declared_now = connectors.declared(CFG, META_RAW)
    detected_apps = known_apps.propose(rows, declared_now, with_linked=True) + [   # applis reconnues, reliées ou non : « proposals » garde les non reliées
        p for ip, apps in agent_apps.items()
        for p in known_apps.propose_windows(ip, (MACHINES.get(ip) or [None])[0], apps, procs.get(ip) or {}, declared_now, with_linked=True)]
    # Not proposed when already covered: read over SSH without a connector (but Proxmox and ESXi, better read by their API), a
    # connector whose address is a name served by NPM (its backend is this machine), or Dozzle (one server shows every host's logs)
    by_ssh = {(v.get("connector"), v.get("ip")) for v in virtualization if v.get("via") == "ssh" and v.get("connector") not in ("proxmox", "esxi")}
    backend = {d.lower(): r.get("ip") for r in rows if r["type"] == "proxy" for d in r.get("domains") or []}
    by_name = {(c.get("type"), backend.get((urllib.parse.urlsplit(str(c.get("url") or "")).hostname or "").lower()))
               for c in declared_now if c.get("url")}
    one = {c.get("type") for c in declared_now} & {"dozzle"}
    for p in detected_apps:
        if p["linked"]:
            continue
        if (p["connector"], p["ip"]) in by_ssh:
            p.update(linked=True, via="ssh")
        elif (p["connector"], p["ip"]) in by_name or p["connector"] in one:
            p["linked"] = True
    conn_out = [{**{k: v for k, v in vars(st).items() if k != "extra"}, **{k: st.extra[k] for k in ("ip", "host") if st.extra.get(k)}}
                for st in CONNECTOR_STATUS]
    connector_hosts.add_host_ips(conn_out, {d.lower() for r in rows if r.get("ip") for d in r.get("domains") or []}, set(MACHINES))   # a name NPM does not carry: its DNS answer, if it is a known machine
    out = {
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "next_run": next_timer_run("myservices.timer"),
        "page": {"health_url": published(CFG["health_url"], "stats.json"), "backups_url": published(CFG["backups_url"]),
                 **{k: CFG[k] for k in ("links", "stale_min")},
                 "map": bool(os.environ.get("MYSERVICES_ARCHIFY")) and os.path.exists(os.environ["MYSERVICES_ARCHIFY"])},
        "docker_cache_age": round(time.time() - json.load(open(DOCKER_CACHE))["ts"]),
        "docker_unreachable": [MACHINES[ip][0] for ip, c in dock.items() if c is None],
        "machines": {ip: {"name": m[0], "role": m[1], **MACHINE_FLAGS[ip]} for ip, m in MACHINES.items()},
        "npm_instances": NPM_IPS,
        "connectors": conn_out,  # ip : la machine visée (deux machines peuvent porter le même nom) ; host : celui de son URL ; host_ip : ce nom résolu
        "categories": [n for n, _ in CATEGORIES] + ["Autre"],
        "hosts": rows,
        "proposals": [p for p in detected_apps if not p["linked"]],
        "detected_apps": detected_apps,
        "services_status": services_status,
        "network": network,
        "security": security,
        "security_ignore": meta.get("security_ignore") or [],   # findings the admin no longer wants on the Security page
        "containers": containers,
        "virtualization": virtualization,
        "dns": dns,
        "cloudflare_names": cf_names,
        "wan": wan,   # public address of the Internet link (Freebox through MynetworK, else UniFi), for a machine's Network tab
        "machine_list": machines_out,
        "unlinked": links["unlinked"],   # seen by a tool (MynetworK, Proxmox, Dockhand, Beszel), not followed here
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = f"{OUT}.{os.getpid()}.tmp"
    with open(tmp, "w") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, OUT)
    print(f"{len(rows)} entrées -> {os.path.normpath(OUT)}", file=sys.stderr)


if __name__ == "__main__":
    from msv.core import app_user
    app_user.drop_root()   # docker compose exec : root -> compte 10001 (sa config SSH, fichiers de /data restés à lui)
    # Un seul passage à la fois (cron + lancement manuel) : sinon on sort sans rien faire
    os.makedirs(os.path.dirname(DOCKER_CACHE), exist_ok=True)
    lock = open(os.path.join(os.path.dirname(DOCKER_CACHE), "run.lock"), "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("passage déjà en cours, ignoré", file=sys.stderr)
        sys.exit(0)
    main()
