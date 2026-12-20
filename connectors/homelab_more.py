"""More read-only "service status" connectors: Proxmox and Docker dashboards (Pulse, Arcane), machine and GPU monitors (Glances, GpuViewR),
network (NetAlertX, Speedtest Tracker), security (Wazuh), web analytics (Umami, Rybbit), media (Tautulli) and Webmin.

Routes come from each project's documentation or OpenAPI file (GpuViewR: our own repo), checked against fake servers only, except the public
routes answered by the author's instances (Arcane /api/version, Speedtest Tracker /api/healthcheck, Glances /api/4). Tolerant field by field;
no secret in error messages.
"""
from __future__ import annotations

import base64
import ipaddress
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from connectors import reqstats
from connectors.base import ConnectorError, Field, Result
from connectors.status_kit import StatusConnector, container_env, duration, fact, host_port, num, rows, size
from msv.core.plural import agree, plural

VERIFY_TLS_LABEL = "Vérifier le certificat HTTPS"
API_TOKEN_LABEL = "Jeton d'API"
API_KEY_LABEL = "Clé d'API"
PASSWORD_LABEL = "Mot de passe"

CONTAINER, DEVICE = "conteneur", "appareil"   # words agreed with a count (msv.core.plural)
AGENTS_DISCONNECTED = ("agent déconnecté", "agents déconnectés")
AGENTS_NEVER = ("agent jamais connecté", "agents jamais connectés")

VULN_SEVERITY = "vulnerability.severity"
VULN_RANK = {"Critical": 0, "High": 1, "Medium": 2}   # the order of the CVE listed for a machine
HTTP_401 = "HTTP 401"
HTTP_403 = "HTTP 403"
HTTP_404 = "HTTP 404"

VERIFY = Field("verify_tls", VERIFY_TLS_LABEL, "bool", default=True, help="à décocher pour un certificat auto-signé")
DAY_MS = 86_400_000



def _data(v):
    """{"data": x} -> x (many APIs wrap their answer), anything else unchanged."""
    return v["data"] if isinstance(v, dict) and "data" in v and len(v) <= 4 else v


class Pulse(StatusConnector):
    """Pulse (Proxmox, Docker and host monitoring) as a source of the Virtualization tab: Proxmox nodes, VMs and LXC containers with
    their load, plus what Pulse says needs attention. API token (X-API-Token, scope monitoring:read). Routes (GET): /api/version
    (public), /api/state/summary, /api/resources?type=agent,vm,system-container&source=proxmox (paged, 100 a page; code source of
    Pulse v6, internal/unifiedresources). Its rows are put in the shape of Proxmox VE's /cluster/resources, read by the same code."""
    type = "pulse"
    label = "Pulse"
    kinds = ("virtualization",)
    images = ("rcourtman/pulse", "ghcr.io/rcourtman/pulse")
    fields = (
        Field("url", "Adresse de Pulse", "url", required=True, help="http://<IP>:7655"),
        Field("token", API_TOKEN_LABEL, "password", required=True, secret=True, help="Settings → Security → API tokens, portée monitoring:read"),
        VERIFY,
    )
    setup_fields = ("url", "token")
    guide = ("Dans Pulse : Settings → Security → API tokens → nouveau jeton avec la seule portée « monitoring:read ».",
             "MyServices ne fait que des GET (version, résumé de l'état, liste des nœuds, VM et conteneurs Proxmox).")
    PAGES = 20

    def _h(self) -> dict:
        return {"X-API-Token": str(self.conf.get("token", ""))}

    def _version(self) -> dict:
        if getattr(self, "_ver", None) is None:
            ver = self.get("/api/version")
            if not isinstance(ver, dict) or "version" not in ver:
                raise ConnectorError("réponse inattendue : l'adresse ne mène pas à Pulse")
            self._ver = ver
        return self._ver

    def version(self) -> str | None:
        return str(self._version().get("version")).lstrip("v")

    def collect(self) -> dict:
        from connectors.proxmox import resources
        ver = self._version()
        found, page = [], 1
        while page <= self.PAGES:
            got = self.get(f"/api/resources?type=agent,vm,system-container&source=proxmox&limit=100&page={page}", self._h())
            found += rows(got)
            if page >= int(num(((got or {}).get("meta") or {}).get("totalPages") if isinstance(got, dict) else None, 1)):
                break
            page += 1
        out = resources([r for r in (_pulse_row(x) for x in found) if r])
        s = self.get_opt("/api/state/summary", self._h())
        out["problems"] = [f"« {a.get('name') or a.get('id') or '?'} » ({a.get('type') or '?'}) : {(a.get('topReason') or {}).get('code') or a.get('verdict')}"
                           for a in rows((s or {}).get("attention") if isinstance(s, dict) else None) if a.get("verdict") in ("critical", "attention")]
        if ver.get("updateAvailable") is True:
            out["problems"].append(f"mise à jour de Pulse disponible : {ver.get('latestVersion') or '?'}")
        return out

    def test(self) -> Result:
        try:
            d = self.collect()
        except ConnectorError as e:
            return Result(False, str(e))
        t = d["totals"]
        return Result(True, f"{plural(len(d['nodes']), 'nœud')}, {t['vm']} VM, {plural(t['lxc'], CONTAINER)} LXC, {t['running']} en marche", self.version())

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        return {"url": f"http://{ip}:{host_port(ports, 7655) or 7655}"}


def _arcane_container(c: dict) -> dict:
    upd = c.get("updateInfo") if isinstance(c.get("updateInfo"), dict) else {}
    names = c.get("names") if isinstance(c.get("names"), list) else []
    return {"name": str(names[0]).lstrip("/") if names else c.get("id"), "state": c.get("state"),
            "health": "unhealthy" if "unhealthy" in str(c.get("status") or "").lower() else None,
            "update": upd.get("hasUpdate") is True, "image": c.get("image"), "newer": upd.get("latestVersion") or None}


def _last_page(got, page: list, start: int, size: int) -> bool:
    total = (got.get("pagination") or {}).get("totalItems") if isinstance(got, dict) else None
    return not page or len(page) < size or (isinstance(total, int) and start >= total)


def _metric(r: dict, key: str) -> dict:
    m = (r.get("metrics") or {}).get(key) if isinstance(r.get("metrics"), dict) else None
    return m if isinstance(m, dict) else {}


def _pulse_row(r: dict) -> dict | None:
    """One Pulse resource as a row of Proxmox VE's /cluster/resources (cpu as a fraction, memory and disk in bytes). A missing
    reading stays missing, never 0 (Pulse: « do not replace an absent metric with zero »)."""
    px = r.get("proxmox") if isinstance(r.get("proxmox"), dict) else {}
    t = r.get("type")
    if t == "agent":
        return _pulse_node(r, px)
    if t not in ("vm", "system-container"):
        return None
    status = px.get("runtimeStatus") or ("running" if r.get("status") in ("online", "warning") else "stopped")
    return {**_pulse_load(r, px), "type": "qemu" if t == "vm" else "lxc", "vmid": px.get("vmid"), "name": r.get("name"),
            "node": px.get("nodeName") or r.get("parentName"), "status": status, "template": 1 if px.get("template") else 0,
            "tags": ";".join(r.get("tags") or [])}


def _pulse_node(r: dict, px: dict) -> dict | None:
    if not px.get("nodeName") and "proxmox" not in (r.get("sources") or []):
        return None   # a host agent outside Proxmox
    return {**_pulse_load(r, px), "type": "node", "node": px.get("nodeName") or r.get("name"),
            "status": "online" if r.get("status") in ("online", "warning") else "offline"}


def _pulse_load(r: dict, px: dict) -> dict:
    cpu, mem, disk = _metric(r, "cpu"), _metric(r, "memory"), _metric(r, "disk")
    pct = num(cpu.get("percent"), num(cpu.get("value")))
    return {"cpu": pct / 100 if pct is not None else None, "mem": num(mem.get("used")), "maxmem": num(mem.get("total")),
            "disk": num(disk.get("used")), "maxdisk": num(disk.get("total")), "uptime": r.get("uptime") or px.get("uptime"), "maxcpu": px.get("cpus")}


class Arcane(StatusConnector):
    """Arcane (Docker manager): its environments (local Docker, remote agents) as a container source, like Dockhand: containers
    running, stopped, unhealthy, image updates found by Arcane. API key (X-Api-Key). Routes (GET): /api/version (public),
    /api/agents (Arcane 3: the environments, paged), /api/agents/<id>/containers (paged list: state, status « (unhealthy) »,
    updateInfo.hasUpdate), /api/agents/<id>/containers/counts when the list is unreadable. Arcane 2 (same routes under
    /api/environments) is still read when /api/agents is missing."""
    type = "arcane"
    label = "Arcane"
    kinds = ("containers",)
    images = ("ghcr.io/getarcaneapp/manager", "ghcr.io/getarcaneapp/arcane", "ghcr.io/ofkm/arcane")
    fields = (
        Field("url", "Adresse d'Arcane", "url", required=True, help="http://<IP>:3552"),
        Field("api_key", API_KEY_LABEL, "password", required=True, secret=True, help="Settings → API Keys"),
        VERIFY,
    )
    setup_fields = ("url", "api_key")
    guide = ("Dans Arcane : Settings → API Keys → nouvelle clé « MyServices », avec les droits de lecture "
             "environments:list, environments:read et containers:list.",
             "MyServices ne fait que des GET (version, environnements, liste des conteneurs et leurs mises à jour d'image).")
    PAGE = 200

    def _h(self) -> dict:
        return {"X-Api-Key": str(self.conf.get("api_key", ""))}

    def _version(self) -> dict:
        if getattr(self, "_ver", None) is None:
            ver = self.get("/api/version")
            if not isinstance(ver, dict) or "currentVersion" not in ver:
                raise ConnectorError("réponse inattendue : l'adresse ne mène pas à Arcane")
            self._ver = ver
        return self._ver

    def version(self) -> str | None:
        return str(self._version()["currentVersion"]).lstrip("v")

    def _envs(self) -> tuple[str, list[dict]]:
        """Base path of the environments and their first page: /api/agents on Arcane 3, /api/environments on Arcane 2."""
        if getattr(self, "_env_base", None) is None:
            got = self.get_opt(f"/api/agents?start=0&limit={self.PAGE}", self._h())
            self._env_base = ("/api/agents", got) if got is not None else ("/api/environments", self.get_opt("/api/environments", self._h()))
        base, got = self._env_base
        if got is None:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à Arcane")
        return base, rows(got)[:50]

    def _containers(self, base, eid) -> list[dict] | None:
        """Every container of one environment ({name, state, health, update, image, newer}), None when the list is unreadable."""
        out, start = [], 0
        while True:
            got = self.get_opt(f"{base}/{eid}/containers?start={start}&limit={self.PAGE}&includeInternal=true", self._h())
            if got is None:
                return None
            page = rows(got)
            out += [_arcane_container(c) for c in page]
            start += len(page)
            if _last_page(got, page, start, self.PAGE):
                return out

    def collect(self) -> dict:
        ver = self._version()
        base, envs_rows = self._envs()
        envs = []
        for e in envs_rows:
            eid, name = e.get("id"), e.get("name") or e.get("id") or "?"
            api = str(e.get("apiUrl") or "")
            host = None if not api or "localhost" in api or "127.0.0.1" in api else api   # local Docker: Arcane's own machine (matching.py)
            if str(e.get("status", "online")).lower() not in ("online", "connected", "ok", ""):
                envs.append(container_env(eid, name, host, [], available=False))
                continue
            got = self._containers(base, eid)
            if got is None:   # list unreadable (older Arcane): counts only
                c = _data(self.get_opt(f"{base}/{eid}/containers/counts", self._h())) or {}
                env = container_env(eid, name, host, [])
                env["containers"].update({"total": int(num(c.get("totalContainers"), 0)), "running": int(num(c.get("runningContainers"), 0)),
                                          "stopped": int(num(c.get("stoppedContainers"), 0))})
                envs.append(env)
            else:
                envs.append(container_env(eid, name, host, got))
        out = {"environments": envs, "updates": sum(len(e["updates"]) for e in envs)}
        if ver.get("updateAvailable") is True:
            out["app_update"] = ver.get("newestVersion") or "?"
        return out

    def test(self) -> Result:
        try:
            d = self.collect()
        except ConnectorError as e:
            return Result(False, str(e))
        total = sum(e["containers"]["total"] for e in d["environments"])
        msg = f"{plural(len(d['environments']), 'environnement')}, {plural(total, CONTAINER)}" + (f", {plural(d['updates'], 'mise à jour', 'mises à jour')} d'image" if d["updates"] else "")
        if d.get("app_update"):
            msg += f" ; mise à jour d'Arcane disponible : {d['app_update']}"
        return Result(True, msg, self.version())

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        return {"url": f"http://{ip}:{host_port(ports, 3552) or 3552}"}


GLANCES_OFF_RETRY = 3600   # a plugin switched off in Glances is asked again after an hour, not at every pass
_glances_off: dict[tuple[str, str], float] = {}   # (url, plugin) -> when to ask again ; kept by the server process between passes
_glances_plugins: dict[str, tuple[float, set | None]] = {}   # url -> (when to ask again, its plugins), kept the same way
_glances_api: dict[str, str] = {}   # url -> the API prefix that answered last time: asked first, so a Glances 5 is not asked /api/4 at every pass


class Glances(StatusConnector):
    """Glances: processor, memory, load, fullest disk and active alerts of one machine. No account by default (optional web password).
    Routes (GET): /api/4/status, quicklook, load, fs, system, uptime, alert (/api/5 and /version for Glances 5, /api/3 for Glances 3)."""
    type = "glances"
    label = "Glances"
    images = ("nicolargo/glances",)
    fields = (
        Field("url", "Adresse de Glances", "url", required=True, help="http://<IP>:61208"),
        Field("username", "Utilisateur (si Glances a un mot de passe)", help="facultatif : option --password de Glances"),
        Field("password", PASSWORD_LABEL, "password", secret=True),
        VERIFY,
    )
    setup_fields = ("url",)
    guide = ("Glances lancé en mode web (-w) répond sans compte sur le réseau local : l'adresse suffit.",
             "Si Glances est protégé (--password), donnez l'utilisateur et le mot de passe. MyServices ne fait que des GET.")

    def _plugins(self, api: str, h) -> set | None:
        """The plugins this Glances has, asked once an hour: a route that does not exist is then never called. None when it does not say."""
        at, names = _glances_plugins.get(self.conf["url"], (0, None))
        if at > time.time():
            return names
        try:
            got = self.get(f"{api}/pluginslist", h)
        except ConnectorError:
            got = None
        names = set(got) if isinstance(got, list) else None
        _glances_plugins[self.conf["url"]] = (time.time() + GLANCES_OFF_RETRY, names)
        return names

    def _api(self, h) -> tuple[str, dict | None]:
        """(API prefix, version answer): Glances 4 (/api/4/status), Glances 5 (/api/5/version, no /status any more), else Glances 3."""
        tries = (("/api/4", "status"), ("/api/5", "version"))
        known = _glances_api.get(self.conf["url"])
        for api, route in sorted(tries, key=lambda t: t[0] != known):
            try:
                answer = self.get(f"{api}/{route}", h)
            except ConnectorError as e:
                if not str(e).startswith(HTTP_404):
                    raise
                continue
            _glances_api[self.conf["url"]] = api
            return api, answer
        _glances_api.pop(self.conf["url"], None)
        return "/api/3", None   # Glances 3: no /status route

    def collect(self) -> dict:
        h = None
        if self.conf.get("password"):
            h = {"Authorization": "Basic " + base64.b64encode(f"{self.conf.get('username') or 'glances'}:{self.conf['password']}".encode()).decode()}
        api, st = self._api(h)
        ql = self.get(f"{api}/quicklook", h)
        if not isinstance(ql, dict) or "cpu" not in ql:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à Glances")
        plugins = self._plugins(api, h)
        def opt(plugin: str):   # a plugin can be switched off in Glances (--disable-plugin), or absent (no sensors in a container): its route answers 404, or 400 « Unknown plugin »
            off = (self.conf["url"], plugin)
            if _glances_off.get(off, 0) > time.time() or (plugins is not None and plugin not in plugins):
                return None
            try:
                return self.get(f"{api}/{plugin}", h)
            except ConnectorError as e:
                if not str(e).startswith((HTTP_404, "HTTP 400")):
                    raise
                _glances_off[off] = time.time() + GLANCES_OFF_RETRY
                return None
        load = opt("load") or {}
        system = opt("system") or {}
        fs = [f for f in rows(opt("fs")) if num(f.get("percent")) is not None]
        disks = _real_disks(fs)   # one row per disk: Glances in a container lists every file mounted into it
        fullest = max(disks, key=lambda d: num(d[1].get("percent"), 0), default=None)
        cpu, mem = num(ql.get("cpu")), num(ql.get("mem"))
        facts = [fact("Processeur", f"{cpu:.0f} %" if cpu is not None else "?", "bad" if (cpu or 0) >= 90 else None),
                 fact("Mémoire", f"{mem:.0f} %" if mem is not None else "?", "bad" if (mem or 0) >= 90 else "warn" if (mem or 0) >= 80 else None)]
        if isinstance(load, dict) and num(load.get("min5")) is not None:
            facts.append(fact("Charge (5 min)", f"{num(load['min5']):.2f} / {int(num(load.get('cpucore'), 0)) or '?'} cœurs"))
        if fullest:
            name, f = fullest
            p = num(f.get("percent"), 0)
            facts.append(fact("Disque le plus plein", f"{name} {p:.0f} % ({size(f.get('free'))} libres)",
                              "bad" if p >= 95 else "warn" if p >= 90 else None))
        if isinstance(system, dict) and system.get("hr_name"):
            facts.insert(0, fact("Système", system["hr_name"]))
        problems = [f"disque {name} plein à {num(f.get('percent'), 0):.0f} %" for name, f in disks if num(f.get("percent"), 0) >= 90]
        alerts = opt("alert")
        for a in (alerts.get("data") if isinstance(alerts, dict) else alerts) or []:   # version 4 and 5 give objects, version 3 a list (begin, end, state, type…)
            a = a if isinstance(a, dict) else dict(zip(("begin", "end", "state", "type"), a)) if isinstance(a, list) else {}
            if a.get("end") in (-1, None) and str(a.get("state", "")).upper() in ("WARNING", "CRITICAL"):
                problems.append(f"alerte Glances {a.get('type', '?')} : {str(a['state']).lower()}")
        out = self.out((st or {}).get("version") if isinstance(st, dict) else None, facts, problems)
        out["host"] = _glances_host(cpu, mem, load, fs, opt("sensors"))
        return out

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        return {"url": f"http://{ip}:{host_port(ports, 61208) or 61208}"}


SKIP_MOUNTS = ("/snap/", "/var/lib/docker/", "/run/", "/boot/efi", "/dev/", "/proc/", "/sys/")
# Glances in a container sees the host disks through the files mounted into it: the disk is then named after its device
NOT_A_DISK = ("/etc/", "/usr/", "/glances", "/app/", "/config", "/var/run/")


def _disk_name(mnt: str, dev) -> str:
    """How a Glances mount is shown: as on the host (« /rootfs/mnt/media » -> « /mnt/media », Glances in a container sees the host
    under /rootfs), or the device for a file mounted into the container."""
    if mnt.startswith(NOT_A_DISK):
        return str(dev)
    if mnt == "/rootfs" or mnt.startswith("/rootfs/"):
        return mnt.removeprefix("/rootfs") or "/"
    return mnt


def _real_disks(fs: list[dict]) -> list[tuple[str, dict]]:
    """[(name, row)]: one row per device, its best mount (a real folder before a file mounted into the container, then the shortest);
    snaps, Docker layers and system mounts left out."""
    best: dict = {}
    for f in fs:
        mnt, dev = str(f.get("mnt_point") or ""), f.get("device_name") or f.get("mnt_point")
        rank = (mnt.startswith(NOT_A_DISK), len(mnt))
        if not mnt.startswith(SKIP_MOUNTS) and "/var/lib/docker/" not in mnt and (dev not in best or rank < best[dev][0]):
            best[dev] = (rank, f)
    return [(_disk_name(str(f.get("mnt_point") or ""), dev), f) for dev, (_, f) in best.items()]


def _glances_host(cpu, mem, load, fs: list[dict], sensors) -> dict:
    """The machine Glances runs on, in the shape of a Beszel system (health.py, source « API »): processor, memory, load,
    real disks (bind mounts and snaps left out), hottest processor sensor."""
    gb = 1024 ** 3
    disks = []
    for name, f in _real_disks([f for f in fs if num(f.get("size"))]):
        total = num(f.get("size"))
        used = num(f.get("used"), total * num(f.get("percent"), 0) / 100)
        disks.append({"mount": name, "size_gb": round(total / gb, 1), "used_gb": round(used / gb, 1), "used_pct": round(num(f.get("percent"), 0))})
    temps = [num(t.get("value")) for t in rows(sensors) if t.get("type") == "temperature_core" and num(t.get("value")) is not None]
    load = load if isinstance(load, dict) else {}
    out = {"status": "up", "via": "Glances", "cpu": cpu, "mem_pct": mem, "disks": disks,
           "load": [num(load.get(k), 0) for k in ("min1", "min5", "min15")] if num(load.get("min1")) is not None else None,
           "cores": int(num(load.get("cpucore"), 0)) or None, "temp": max(temps) if temps else None}
    return {k: v for k, v in out.items() if v is not None}


class GpuViewR(StatusConnector):
    """GpuViewR (our own GPU monitor): hub version, machines online, GPUs, hottest and busiest GPU. Read-only API token (gvk_…, Bearer),
    switched on in GpuViewR (Settings → API). Routes (GET): /api/v1/health, /api/v1/hosts (ips, hostname since 0.13), /api/v1/gpus,
    /api/v1/llm (models, port, alias), /api/v1/gpus/stats/all (0.13; else /gpus/stats per GPU), /api/v1/processes?host= (what takes
    each GPU, one call per machine online). See Docs/API.md of GpuViewR."""
    type = "gpuviewr"
    label = "GpuViewR"
    images = ("ghcr.io/erreur32/gpuviewr", "erreur32/gpuviewr")
    fields = (
        Field("url", "Adresse de GpuViewR", "url", required=True, help="http://<IP>:<port>"),
        Field("token", "Jeton d'API (gvk_…)", "password", required=True, secret=True, help="Réglages → API : activer l'API, puis créer un jeton"),
        VERIFY,
    )
    setup_fields = ("url", "token")
    guide = ("Dans GpuViewR : Réglages → API → activer l'API en lecture seule, puis créer un jeton (gvk_…, montré une seule fois).",
             "Le jeton ne peut que lire. MyServices ne fait que des GET (état du hub, machines, GPU).")

    def collect(self) -> dict:
        h = {"Authorization": f"Bearer {self.conf.get('token', '')}"}
        try:
            health = self.get("/api/v1/health", h)
        except ConnectorError as e:
            if str(e).startswith(HTTP_403) or "accès refusé" in str(e):
                raise ConnectorError("accès refusé : API désactivée dans GpuViewR (Réglages → API) ou jeton à vérifier") from None
            raise
        if not isinstance(health, dict) or "hosts_total" not in health:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à GpuViewR")
        hosts = rows((self.get("/api/v1/hosts", h) or {}).get("hosts"))
        gpus = rows((self.get("/api/v1/gpus", h) or {}).get("gpus"))
        names = {x.get("id"): x.get("label") or x.get("name") or x.get("hostname") or x.get("id") for x in hosts}
        off = [x for x in hosts if x.get("status") == "offline"]
        total, online = int(num(health.get("hosts_total"), 0)), int(num(health.get("hosts_online"), 0))
        facts = [fact("Machines", f"{online}/{total} en ligne", "bad" if off else "ok" if total else None), fact("GPU", len(gpus) or int(num(health.get("gpu_count"), 0)))]
        hot = max(gpus, key=lambda g: num(g.get("temperature"), 0), default=None)
        if hot:
            t = num(hot.get("temperature"), 0)
            facts.append(fact("GPU le plus chaud", f"{t:.0f} °C ({hot.get('name', '?')})", "bad" if t >= 85 else "warn" if t >= 80 else None))
        busy = max(gpus, key=lambda g: num(g.get("utilization"), 0), default=None)
        if busy and num(busy.get("utilization")) is not None:
            facts.append(fact("GPU le plus occupé", f"{num(busy['utilization']):.0f} %"))
        problems = [f"machine « {names.get(x.get('id')) or '?'} » hors ligne" for x in off]
        problems += [f"GPU {g.get('name', '?')} ({names.get(g.get('host_id')) or g.get('host_id', '?')}) à {num(g.get('temperature'), 0):.0f} °C"
                     for g in gpus if num(g.get("temperature"), 0) >= 85]
        out = self.out(health.get("version"), facts, problems)
        # each machine with its GPUs, for its detail in the Machines tab (matching.py: by its name, GpuViewR gives no address)
        llm = rows((self.get_opt("/api/v1/llm", h) or {}).get("processes"))   # AI models running, whole fleet in one call
        fleet = self.get_opt("/api/v1/gpus/stats/all?range=24h", h)           # every GPU's 24 h in one call (GpuViewR 0.13+)
        day = {(str(x.get("host_id")), x.get("gpu_index", 0)): x for x in rows((fleet or {}).get("stats") if isinstance(fleet, dict) else None)} if fleet else None
        out["machines"] = [{"name": names[x.get("id")], "hostname": x.get("hostname"), "online": x.get("status") != "offline",
                            # LAN addresses sent by the agent (0.13+), then the one it connects from: the machine is found by address
                            "ips": [i for i in [*(x.get("ips") or []), x.get("remote_addr")] if isinstance(i, str) and i],
                            "gpus": [self._gpu(g, h, day) for g in gpus if g.get("host_id") == x.get("id")],
                            "models": [{"model": p.get("llm_model") or p.get("process_name"), "alias": p.get("llm_alias"), "port": p.get("llm_port"),
                                        "runtime": p.get("llm_runtime"), "state": p.get("llm_state"),
                                        "gpu": p.get("gpu_index"), "mem_mb": num(p.get("used_memory"), 0) + num(p.get("gtt_memory"), 0)}
                                       for p in llm if p.get("host_id") == x.get("id")],
                            "processes": self._processes(x, h) if x.get("status") != "offline" else []} for x in hosts]
        if health.get("update_available") is True:
            out["app_update"] = health.get("latest_version") or "?"
            out["problems"].append(f"mise à jour de GpuViewR disponible : {health.get('latest_version') or '?'}")
        return out

    def _gpu(self, g: dict, h: dict, fleet: dict | None) -> dict:
        """Latest reading of one GPU and its last 24 h (min / average / max): from the fleet call, else one call for this GPU (older GpuViewR)."""
        if fleet is not None:
            st = fleet.get((str(g.get("host_id")), g.get("gpu_index", 0))) or {}
        else:
            q = urllib.parse.urlencode({"host": g.get("host_id"), "gpu": g.get("gpu_index", 0), "range": "24h"})
            st = (self.get_opt(f"/api/v1/gpus/stats?{q}", h) or {}).get("stats") or {}
        day = {k: round(num(st.get(k)), 1) for k in ("temp_max", "util_avg", "util_max", "mem_max", "pow_avg") if num(st.get(k)) is not None}
        extra = {"index": g.get("gpu_index"), "driver": g.get("driver_version"), "fan": num(g.get("fan_speed")), "power_limit": num(g.get("power_limit")),
                 "temp_limit": num(g.get("temp_limit")), "shared": g.get("memory_shared") is True or None}
        return {"name": g.get("name"), "temp": num(g.get("temperature")), "util": num(g.get("utilization")),
                "mem_used": num(g.get("memory_used")), "mem_total": num(g.get("memory_total")), "power": num(g.get("power")),
                **{k: v for k, v in extra.items() if v is not None}, **({"day": day} if day else {})}

    def _processes(self, host: dict, h: dict) -> list[dict]:
        """What takes the GPUs of one machine (latest agent snapshot), biggest first: name, GPU, memory in MiB, AI runtime and model if any."""
        got = self.get_opt(f"/api/v1/processes?{urllib.parse.urlencode({'host': host.get('id')})}", h)
        procs = rows((got or {}).get("processes") if isinstance(got, dict) else None)
        out = [{"name": p.get("process_name"), "gpu": p.get("gpu_index"), "mem_mb": num(p.get("used_memory"), 0) + num(p.get("gtt_memory"), 0),
                **({"runtime": p["llm_runtime"]} if p.get("llm_runtime") else {}), **({"model": p["llm_model"]} if p.get("llm_model") else {})}
               for p in procs if p.get("process_name")]
        return sorted(out, key=lambda p: -p["mem_mb"])[:12]


class SpeedtestTracker(StatusConnector):
    """Speedtest Tracker: last test (download, upload, ping, provider, age), failed or below thresholds. API token with the « results:read »
    ability (Bearer). Routes (GET): /api/healthcheck (public), /api/v1/results/latest."""
    type = "speedtest-tracker"
    label = "Speedtest Tracker"
    images = ("linuxserver/speedtest-tracker", "ghcr.io/alexjustesen/speedtest-tracker")
    fields = (
        Field("url", "Adresse de Speedtest Tracker", "url", required=True, help="http://<IP>:<port>"),
        Field("token", API_TOKEN_LABEL, "password", required=True, secret=True, help="/admin/api-tokens, capacité « Read results »"),
        Field("max_age_h", "Dernier test trop ancien après (heures)", "number", default=48),
        VERIFY,
    )
    setup_fields = ("url", "token")
    guide = ("Dans Speedtest Tracker : menu du compte → API Tokens (/admin/api-tokens) → nouveau jeton avec la seule capacité « Read results ».",
             "MyServices ne fait que lire le dernier résultat : il ne lance jamais de test.")

    def collect(self) -> dict:
        hc = self.get("/api/healthcheck")
        if not isinstance(hc, dict) or "message" not in hc:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à Speedtest Tracker")
        try:
            r = _data(self.get("/api/v1/results/latest", {"Authorization": f"Bearer {self.conf.get('token', '')}"}))
        except ConnectorError as e:
            if str(e).startswith(HTTP_404):
                return self.out(None, [fact("Dernier test", "aucun")], ["aucun test enregistré"])
            raise
        if not isinstance(r, dict) or "status" not in r:
            raise ConnectorError("réponse inattendue de /api/v1/results/latest")
        mbit = lambda b, o: num(b) / 1e6 if num(b) is not None else num(o) * 8 / 1e6 if num(o) is not None else None   # noqa: E731
        down, up = mbit(r.get("download_bits"), r.get("download")), mbit(r.get("upload_bits"), r.get("upload"))
        detail = r.get("data") if isinstance(r.get("data"), dict) else {}
        try:
            at = datetime.fromisoformat(str(r.get("created_at")).replace("Z", "+00:00"))
            age = time.time() - (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).timestamp()
        except ValueError:
            age = None
        failed = str(r.get("status")).lower() == "failed"
        tone = "bad" if failed else "warn" if r.get("healthy") is False else None
        facts = [fact("Descendant", f"{down:.0f} Mbit/s" if down is not None else "?", tone),
                 fact("Montant", f"{up:.0f} Mbit/s" if up is not None else "?"),
                 fact("Ping", f"{num(r.get('ping'), 0):.0f} ms" if num(r.get("ping")) is not None else "?")]
        if age is not None:
            facts.append(fact("Dernier test", f"il y a {duration(age)}", "warn" if age > num(self.conf.get("max_age_h"), 48) * 3600 else None))
        if detail.get("isp"):
            facts.append(fact("Fournisseur", detail["isp"]))
        problems = []
        if failed:
            problems.append("dernier test en échec")
        elif r.get("healthy") is False:
            problems.append("dernier test sous les seuils réglés dans Speedtest Tracker")
        if age is not None and age > num(self.conf.get("max_age_h"), 48) * 3600:
            problems.append(f"aucun test depuis {duration(age)}")
        return self.out(None, facts, problems)

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        port = host_port(ports, 80)
        https = host_port(ports, 443)
        return {"url": f"http://{ip}:{port}"} if port else {"url": f"https://{ip}:{https}", "verify_tls": False} if https else None


class NetAlertX(StatusConnector):
    """NetAlertX: devices known, connected, new and down. API token (API_TOKEN setting, Bearer) on the API server (GRAPHQL_PORT, 20212 by
    default, not the web page's 20211). Routes (GET): /devices/totals, /devices/by-status?status=down."""
    type = "netalertx"
    label = "NetAlertX"
    images = ("jokobsk/netalertx", "ghcr.io/jokob-sk/netalertx", "ghcr.io/netalertx/netalertx")
    fields = (
        Field("url", "Adresse de l'API NetAlertX", "url", required=True, help="http://<IP>:20212 (port de l'API, pas celui de la page)"),
        Field("token", API_TOKEN_LABEL, "password", required=True, secret=True, help="Settings → Core → API_TOKEN"),
        VERIFY,
    )
    setup_fields = ("url", "token")
    guide = ("Dans NetAlertX : Settings → Core → « API token » (API_TOKEN) : copiez-le ou définissez-en un.",
             "L'API répond sur son propre port (GRAPHQL_PORT, 20212 par défaut), pas sur celui de la page (20211). MyServices ne fait que des GET.")

    def collect(self) -> dict:
        h = {"Authorization": f"Bearer {self.conf.get('token', '')}"}
        t = self.get("/devices/totals", h)
        t = t if isinstance(t, list) else _data(t) if isinstance(_data(t), list) else None
        if not t or len(t) < 5:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à l'API de NetAlertX")
        total, connected, _fav, new, down = (int(num(x, 0)) for x in t[:5])
        facts = [fact("Appareils", total), fact("Connectés", connected), fact("Nouveaux", new, "warn" if new else None),
                 fact("Absents (alerte)", down, "bad" if down else "ok")]
        problems = []
        if down:
            try:
                devs = rows(self.get("/devices/by-status?status=down", h))
                problems = [f"« {d.get('devName') or d.get('devLastIP') or d.get('devMac') or '?'} » absent" for d in devs]
            except ConnectorError:
                problems = [f"{plural(down, DEVICE)} {agree(down, 'absent')}"]
        if new:
            problems.append(f"{new} {agree(new, 'nouvel', 'nouveaux')} {agree(new, DEVICE)} à valider dans NetAlertX")
        return self.out(None, facts, problems)

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        return {"url": f"http://{ip}:{host_port(ports, 20212) or 20212}"}


def _first_key(agg: dict | None) -> str | None:
    """Key of the first bucket of an indexer terms aggregation."""
    return next((str(x.get("key")) for x in rows((agg or {}).get("buckets"))), None)


def _os_of_policy(sca: list[dict]) -> str | None:
    """Windows version named by a CIS benchmark (« CIS Microsoft Windows 11 Enterprise Benchmark »), when syscollector has no system name."""
    for p in sca:
        m = re.search(r"Windows (Server \d{4}|1[01]|[78](?:\.1)?)", str(p.get("name") or ""))
        if m:
            return f"Microsoft Windows {m.group(1)}"
    return None


def _os_name(os: object) -> str | None:
    """System name of a Wazuh agent (« Microsoft Windows 11 Pro »), Windows 10 corrected to 11 by the build (10.0.<build>.x) ; None when unknown."""
    from msv.machines.winname import windows_name
    if not isinstance(os, dict) or not os.get("name"):
        return None
    build = str(os.get("version") or "").split(".")[2:3]
    return windows_name(str(os["name"]).strip(), build[0] if build else None)


WAZUH_API, WAZUH_INDEXER = "API Wazuh", "Indexeur Wazuh (facultatif)"   # the two accesses of Wazuh, each with its own users


class Wazuh(StatusConnector):
    """Wazuh (server API, 55000): version, agents active / disconnected / never connected. Read-only API user (Basic, then a JWT).
    Routes: POST /security/user/authenticate, GET /, /agents/summary/status, /agents?status=disconnected.
    With the indexer set (9200, its own read-only user): the security alerts of the last 24 h, the serious ones (level 13 and more:
    level 12 holds routine rules such as a system user logging in) named. Route: POST /wazuh-alerts-*/_search (counts only, no alert read).
    Per machine (« machines », by the IP of its Wazuh agent, shown on the machine page): the configuration score of each SCA policy
    and what syscollector saw (hardware, packages, listening ports), read for the active agents and kept an hour; with the indexer,
    the vulnerabilities by severity and the worst CVE (POST /wazuh-states-vulnerabilities-*/_search), kept half an hour.
    Routes: /agents?select=…, /sca/<id>, /syscollector/<id>/hardware|packages|ports."""
    type = "wazuh"
    label = "Wazuh"
    images = ("wazuh/wazuh-manager",)
    fields = (
        Field("url", "Adresse de l'API Wazuh", "url", required=True, group=WAZUH_API, help="https://<IP>:55000, pas l'adresse du tableau de bord"),
        Field("username", "Utilisateur de l'API", required=True, group=WAZUH_API, help="créé dans Server management → Security → Users, rôle « readonly »"),
        Field("password", "Mot de passe de l'API", "password", required=True, secret=True, group=WAZUH_API),
        Field("indexer_url", "Adresse de l'indexeur", "url", group=WAZUH_INDEXER, help="https://<IP>:9200 ; vide : ni alertes ni failles"),
        Field("indexer_username", "Utilisateur de l'indexeur", group=WAZUH_INDEXER,
              help="créé dans Indexer management → Security → Internal users, « Backend roles » : readall"),
        Field("indexer_password", "Mot de passe de l'indexeur", "password", secret=True, group=WAZUH_INDEXER),
        Field("verify_tls", VERIFY_TLS_LABEL, "bool", default=False, help="à laisser décoché : certificat auto-signé par défaut chez Wazuh"),
    )
    setup_fields = ("url", "username", "password")
    guide = ("Utilisateur de l'API (agents, conformité, inventaire) : dans le tableau de bord Wazuh, menu ☰ → Server management → Security → Users → "
             "créer l'utilisateur « myservices », avec un mot de passe et le rôle « readonly ».",
             "Ici, cadre « API Wazuh » : l'adresse https://<IP>:55000, puis cet utilisateur et son mot de passe.",
             "Utilisateur de l'indexeur (facultatif : alertes des dernières 24 h et failles) : menu ☰ → Indexer management → Security → Internal users → "
             "créer l'utilisateur « myservices », avec un mot de passe, et écrire readall dans son champ « Backend roles ». "
             "Ne pas passer par Roles → Mapped users : Wazuh le refuse.",
             "Ici, cadre « Indexeur Wazuh » : l'adresse https://<IP>:9200, puis cet utilisateur et son mot de passe.",
             "Cliquer sur « Tester », puis enregistrer. La page Sécurité › Wazuh apparaît après la collecte.",
             "Bon à savoir : Wazuh a deux listes d'utilisateurs séparées, il en faut donc un dans chacune (le même nom convient). MyServices ne fait que lire : "
             "des nombres, le nom des règles graves et des CVE, jamais le détail d'une alerte.")
    SERIOUS = 13   # rule level from which an alert counts as serious (12 holds routine ones, « System user successfully logged »)
    MAX_AGENTS = 50   # per-agent reads (SCA, inventory) beyond: left out, a big fleet is not what MyServices is for
    INVENTORY_TTL, VULNS_TTL = 3600, 1800
    VULNS_LISTED = 200   # CVE listed per machine (critical, high, medium): the machine page shows them all

    def collect(self) -> dict:
        basic = base64.b64encode(f"{self.conf.get('username', '')}:{self.conf.get('password', '')}".encode()).decode()
        try:
            auth = self.ctx.http(self.base_url() + "/security/user/authenticate", method="POST", headers={"Authorization": f"Basic {basic}"},
                                 verify_tls=self.tls())
        except ConnectorError as e:
            msg = str(e)
            if msg.startswith((HTTP_401, HTTP_403)):
                raise ConnectorError("accès refusé : utilisateur ou mot de passe de l'API Wazuh") from None
            if msg.startswith(HTTP_404):   # the dashboard (what NPM usually publishes) answers, not the API
                raise ConnectorError("pas d'API Wazuh à cette adresse (le tableau de bord ?) : l'API répond sur le port 55000, https://<IP>:55000") from None
            if "closed connection" in msg and self.base_url().startswith("http:"):
                raise ConnectorError("l'API Wazuh ne répond qu'en https : https://<IP>:55000") from None
            raise
        token = ((auth or {}).get("data") or {}).get("token") if isinstance(auth, dict) else None
        if not token:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à l'API Wazuh")
        h = {"Authorization": f"Bearer {token}"}
        info = _data(self.get("/", h)) or {}
        conn = ((_data(self.get("/agents/summary/status", h)) or {}).get("connection")) or {}
        disc, never = int(num(conn.get("disconnected"), 0)), int(num(conn.get("never_connected"), 0))
        facts = [fact("Agents", f"{int(num(conn.get('active'), 0))}/{int(num(conn.get('total'), 0))} actifs", "bad" if disc else "ok"),
                 fact("Déconnectés", disc, "bad" if disc else None), fact("Jamais connectés", never, "warn" if never else None)]
        problems = []
        if disc:
            try:
                lost = rows((_data(self.get("/agents?status=disconnected&select=name&limit=20", h)) or {}).get("affected_items"))
                problems = [f"agent « {a.get('name') or a.get('id') or '?'} » déconnecté" for a in lost]
            except ConnectorError:
                problems = [plural(disc, *AGENTS_DISCONNECTED)]
        if never:
            problems.append(plural(never, *AGENTS_NEVER))
        agents = self.agents(h)
        read = {a["id"] for a in agents if a.get("status") == "active"}
        read = set(sorted(read)[:self.MAX_AGENTS])
        machines = {a["ip"]: {"agent": a.get("name"), "status": a.get("status"), **({"os": a["os"]} if a.get("os") else {}), **(self.inventory(h, a["id"]) if a["id"] in read else {})} for a in agents}
        summary = {"active": int(num(conn.get("active"), 0)), "disconnected": disc, "never": never, "total": int(num(conn.get("total"), 0))}
        alerts = None
        if str(self.conf.get("indexer_url") or "").strip():
            alerts = self.alerts(facts, problems)
            self.vulnerabilities(agents, machines, facts)
        return {**self.out(str(info.get("api_version") or "").lstrip("v") or None, facts, problems), "machines": machines, "agents": summary,
                **({"alerts": alerts} if alerts else {})}

    def agents(self, h: dict) -> list[dict]:
        """The Wazuh agents with a usable IP (the manager itself, 000, left out): [{id, name, ip, status}]."""
        got = rows((_data(self.get_opt("/agents?select=id,name,ip,status,os.name,os.version&limit=500", h)) or {}).get("affected_items"))
        out = []
        for a in got:
            try:
                ip = str(ipaddress.ip_address(str(a.get("ip") or "")))
            except ValueError:
                continue
            if a.get("id") != "000" and not ipaddress.ip_address(ip).is_loopback:
                out.append({"id": str(a.get("id")), "name": a.get("name"), "ip": ip, "status": a.get("status"), "os": _os_name(a.get("os"))})
        return out

    def inventory(self, h: dict, aid: str) -> dict:
        """SCA scores and syscollector of an active agent, kept INVENTORY_TTL s (a disconnected agent's data is old: not read)."""
        return self.ctx.cached(f"wazuh-{self.conf.get('url')}-{aid}", self.INVENTORY_TTL, lambda: self._inventory(h, aid))

    def _inventory(self, h: dict, aid: str) -> dict:
        sca = [{"name": p.get("name") or p.get("policy_id"), "score": int(num(p.get("score"), 0)), "pass": int(num(p.get("pass"), 0)),
                "fail": int(num(p.get("fail"), 0))} for p in rows((_data(self.get_opt(f"/sca/{aid}", h)) or {}).get("affected_items"))]
        so = next(iter(rows((_data(self.get_opt(f"/syscollector/{aid}/os", h)) or {}).get("affected_items"))), {})
        hw = next(iter(rows((_data(self.get_opt(f"/syscollector/{aid}/hardware", h)) or {}).get("affected_items"))), {})
        cpu, ram = hw.get("cpu") or {}, hw.get("ram") or {}
        pk = _data(self.get_opt(f"/syscollector/{aid}/packages?limit=1", h)) or {}
        ports = rows((_data(self.get_opt(f"/syscollector/{aid}/ports?state=listening&limit=100", h)) or {}).get("affected_items"))
        loop = ("127.", "::1", "localhost")   # listening on the machine only: not reachable from the network
        listen = sorted({(int(num((p.get("local") or {}).get("port"), 0)), str(p.get("protocol") or ""), str(p.get("process") or ""),
                          str((p.get("local") or {}).get("ip") or "").startswith(loop)) for p in ports})
        osn = _os_name(so.get("os")) or _os_of_policy(sca)
        return {"sca": sca, **({"os": osn} if osn else {}),
                "hardware": {"cpu": cpu.get("name"), "cores": cpu.get("cores"), "ram_gb": round(num(ram.get("total"), 0) / 1024 ** 2, 1) or None} if hw else None,
                "packages": pk.get("total_affected_items") if isinstance(pk.get("total_affected_items"), int) else None,
                "ports": [{"port": p, "proto": pr, "process": pc or None, **({"local": True} if lo else {})} for p, pr, pc, lo in listen if p][:80]}

    def indexer(self, path: str, body: dict) -> dict:
        url = str(self.conf.get("indexer_url")).strip().rstrip("/")
        basic = base64.b64encode(f"{self.conf.get('indexer_username', '')}:{self.conf.get('indexer_password', '')}".encode()).decode()
        got = self.ctx.http(url + path, method="POST", body=body, headers={"Authorization": f"Basic {basic}"}, verify_tls=self.tls())
        return got if isinstance(got, dict) else {}

    def vulnerabilities(self, agents: list[dict], machines: dict, facts: list) -> None:
        """Vulnerabilities by severity and the CVE of each machine (critical, high and medium, up to VULNS_LISTED, the worst first), kept VULNS_TTL s; nothing on an error
        (the alerts above already tell an indexer that does not answer)."""
        body = {"size": 0, "aggs": {"agents": {"terms": {"field": "agent.id", "size": 500}, "aggs": {
            "sev": {"terms": {"field": VULN_SEVERITY, "size": 5}},
            "worst": {"filter": {"terms": {VULN_SEVERITY: ["Critical", "High", "Medium"]}}, "aggs": {"cve": {"terms": {"field": "vulnerability.id", "size": self.VULNS_LISTED}, "aggs": {
                "sev": {"terms": {"field": VULN_SEVERITY, "size": 1}}, "pkg": {"terms": {"field": "package.name", "size": 1}}}}}}}}}}
        try:
            got = self.ctx.cached(f"wazuh-vulns-all-{self.conf.get('indexer_url')}", self.VULNS_TTL,
                                  lambda: self.indexer("/wazuh-states-vulnerabilities-*/_search", body))
        except ConnectorError:
            return
        ip_of = {a["id"]: a["ip"] for a in agents}
        critical = 0
        for b in rows(((got.get("aggregations") or {}).get("agents") or {}).get("buckets")):
            ip = ip_of.get(str(b.get("key")))
            if not ip:
                continue
            sev = {str(s.get("key")).lower(): int(num(s.get("doc_count"), 0)) for s in rows((b.get("sev") or {}).get("buckets"))}
            worst = [{"id": c.get("key"), "severity": _first_key(c.get("sev")), "package": _first_key(c.get("pkg"))} for c in rows(((b.get("worst") or {}).get("cve") or {}).get("buckets"))]
            worst.sort(key=lambda c: (VULN_RANK.get(c["severity"] or "", 3), str(c["id"])))
            machines.setdefault(ip, {})["vulns"] = {**{k: sev.get(k, 0) for k in ("critical", "high", "medium", "low")}, "worst": worst}
            critical += sev.get("critical", 0)
        facts.append(fact("Vulnérabilités critiques", critical, "bad" if critical else "ok"))

    def alerts(self, facts: list, problems: list) -> dict | None:
        """The alerts of the last 24 h from the indexer: how many, how many serious, the serious rules by name, and per hour (all and serious,
        for the Security › Wazuh chart). An indexer that does not answer is told in the facts (None), the agents above stay read."""
        serious_f = {"range": {"rule.level": {"gte": self.SERIOUS}}}
        body = {"size": 0, "track_total_hits": True, "query": {"range": {"timestamp": {"gte": "now-24h"}}},
                "aggs": {"serious": {"filter": serious_f,
                                     "aggs": {"rules": {"terms": {"field": "rule.description", "size": 10}, "aggs": {"level": {"max": {"field": "rule.level"}}}}}},
                         "hours": {"date_histogram": {"field": "timestamp", "fixed_interval": "1h", "min_doc_count": 0,
                                                      "extended_bounds": {"min": "now-24h", "max": "now"}},
                                   "aggs": {"serious": {"filter": serious_f}}}}}
        try:
            got = self.indexer("/wazuh-alerts-*/_search", body)
        except ConnectorError as e:
            why = "accès refusé (utilisateur de l'indexeur)" if str(e).startswith((HTTP_401, HTTP_403)) else str(e)
            facts.append(fact("Alertes 24 h", "illisibles", "warn"))
            problems.append(f"alertes Wazuh illisibles : {why}")
            return None
        aggs = got.get("aggregations") or {}
        total = int(num(((got.get("hits") or {}).get("total") or {}).get("value"), 0))
        serious = aggs.get("serious") or {}
        n = int(num(serious.get("doc_count"), 0))
        facts += [fact("Alertes 24 h", total), fact("Graves (24 h)", n, "bad" if n else "ok")]
        rules = [{"name": str(b.get("key")), "count": int(num(b.get("doc_count"), 0)), "level": int(num((b.get("level") or {}).get("value"), 0))}
                 for b in rows((serious.get("rules") or {}).get("buckets"))]
        problems += [f"alerte « {r['name']} » : {r['count']} fois en 24 h (niveau {r['level']})" for r in rules[:5]]
        hours = [{"t": int(num(b.get("key"), 0) // 1000), "n": int(num(b.get("doc_count"), 0)), "serious": int(num((b.get("serious") or {}).get("doc_count"), 0))}
                 for b in rows((aggs.get("hours") or {}).get("buckets"))]
        return {"total": total, "serious": n, "level": self.SERIOUS, "rules": rules, "hours": hours[-25:]}

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        return {"url": f"https://{ip}:{host_port(ports, 55000) or 55000}", "verify_tls": False}


class _Analytics(StatusConnector):
    """Shared by web analytics connectors: one line per site over the last 24 h, a site without any visit is worth a look (tracking script lost)."""
    every = 900   # counts over 24 h, one call per site: 15 minutes are enough

    def sites_out(self, sites: list[tuple[str, float, float]], version=None) -> dict:
        visitors, views = sum(v for _, v, _ in sites), sum(p for _, _, p in sites)
        quiet = [n for n, _, p in sites if not p]
        facts = [fact("Sites", len(sites)), fact("Visiteurs (24 h)", f"{visitors:.0f}"), fact("Pages vues (24 h)", f"{views:.0f}")]
        busiest = max(sites, key=lambda s: s[2], default=None)
        if busiest and busiest[2]:
            facts.append(fact("Le plus visité", f"{busiest[0]} ({busiest[2]:.0f} pages)"))
        return self.out(version, facts, [f"site « {n} » : aucune page vue en 24 h (script de suivi absent ?)" for n in quiet])


def _count(v) -> float:
    """Umami 2 answers {"value": n, "prev": m}, Umami 3 a bare number."""
    return num(v.get("value"), 0) if isinstance(v, dict) else num(v, 0)


class Umami(_Analytics):
    """Umami (self-hosted): visitors and page views of each site over 24 h. A view-only account (login, then a Bearer token).
    Routes: POST /api/auth/login, GET /api/websites, /api/websites/<id>/stats."""
    type = "umami"
    label = "Umami"
    images = ("ghcr.io/umami-software/umami", "docker.umami.is/umami-software/umami", "umamisoftware/umami")
    fields = (
        Field("url", "Adresse d'Umami", "url", required=True, help="http://<IP>:3000"),
        Field("username", "Utilisateur", required=True, help="un compte « View only »"),
        Field("password", PASSWORD_LABEL, "password", required=True, secret=True),
        VERIFY,
    )
    setup_fields = ("url", "username", "password")
    guide = ("Dans Umami : Settings → Users → nouvel utilisateur « myservices », rôle « View only », puis donnez-lui accès aux sites à suivre.",
             "MyServices se connecte avec ce compte et ne fait que lire les statistiques des dernières 24 h.")

    def collect(self) -> dict:
        try:
            login = self.ctx.http(self.base_url() + "/api/auth/login", method="POST", verify_tls=self.tls(),
                                  body={"username": self.conf.get("username", ""), "password": self.conf.get("password", "")})
        except ConnectorError as e:
            if str(e).startswith((HTTP_401, HTTP_403)):
                raise ConnectorError("accès refusé : utilisateur ou mot de passe d'Umami") from None
            raise
        token = login.get("token") if isinstance(login, dict) else None
        if not token:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à Umami")
        h = {"Authorization": f"Bearer {token}"}
        end = int(time.time() * 1000)
        sites = []
        for w in rows(self.get("/api/websites?pageSize=50", h))[:20]:
            st = self.get(f"/api/websites/{w.get('id')}/stats?startAt={end - DAY_MS}&endAt={end}", h) or {}
            sites.append((w.get("name") or w.get("domain") or "?", _count(st.get("visitors")), _count(st.get("pageviews"))))
        return self.sites_out(sites)

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        return {"url": f"http://{ip}:{host_port(ports, 3000) or 3000}"}


class Rybbit(_Analytics):
    """Rybbit (self-hosted): users and page views of each site over 24 h. API key (Bearer, Settings → Account or Organization).
    Routes (GET): /api/organizations, /api/organizations/<id>/sites, /api/sites/<id>/overview."""
    type = "rybbit"
    label = "Rybbit"
    images = ("ghcr.io/rybbit-io/rybbit-client", "ghcr.io/rybbit-io/rybbit-backend")
    fields = (
        Field("url", "Adresse de Rybbit", "url", required=True, help="l'adresse de la page Rybbit (elle relaie /api vers le serveur)"),
        Field("api_key", API_KEY_LABEL, "password", required=True, secret=True, help="Settings → Account → API keys"),
        Field("sites", "Sites à suivre (numéros, séparés par des virgules)", help="facultatif : tous les sites de vos organisations sinon"),
        VERIFY,
    )
    setup_fields = ("url", "api_key")
    guide = ("Dans Rybbit : Settings → Account → API keys → nouvelle clé (elle agit avec vos droits ; une clé d'organisation voit tous ses sites).",
             "MyServices ne fait que lire le résumé des dernières 24 h de chaque site.")

    def collect(self) -> dict:
        h = {"Authorization": f"Bearer {self.conf.get('api_key', '')}"}
        wanted = [s.strip() for s in str(self.conf.get("sites") or "").split(",") if s.strip()]
        if wanted:
            found = [{"siteId": s, "name": s} for s in wanted]
        else:
            orgs = self.get("/api/organizations", h)
            if not isinstance(orgs, (list, dict)):
                raise ConnectorError("réponse inattendue : l'adresse ne mène pas à l'API de Rybbit")
            found = []
            for o in rows(orgs)[:5]:
                found += rows(o.get("sites")) or rows(self.get(f"/api/organizations/{o.get('id')}/sites", h))
        sites = []
        for s in found[:20]:
            sid = s.get("siteId") or s.get("id")
            o = _data(self.get(f"/api/sites/{sid}/overview?past_minutes_start=1440&past_minutes_end=0", h)) or {}
            sites.append((s.get("name") or s.get("domain") or str(sid), num(o.get("users"), 0), num(o.get("pageviews"), 0)))
        return self.sites_out(sites)


class Tautulli(StatusConnector):
    """Tautulli (Plex statistics): Plex reachable, streams in progress, Tautulli update. API key (query string, as Tautulli requires).
    Commands (GET /api/v2): get_tautulli_info, server_status, get_activity, update_check."""
    type = "tautulli"
    label = "Tautulli"
    images = ("tautulli/tautulli", "linuxserver/tautulli", "ghcr.io/tautulli/tautulli")
    fields = (
        Field("url", "Adresse de Tautulli", "url", required=True, help="http://<IP>:8181"),
        Field("api_key", API_KEY_LABEL, "password", required=True, secret=True, help="Settings → Web Interface → API key"),
        VERIFY,
    )
    setup_fields = ("url", "api_key")
    guide = ("Dans Tautulli : Settings → Web Interface → cocher « Enable API », puis copier la clé d'API.",
             "MyServices ne fait que lire (état de Plex, lectures en cours, mise à jour).")

    def cmd(self, name: str):
        d = self.get(f"/api/v2?apikey={urllib.parse.quote(str(self.conf.get('api_key', '')))}&cmd={name}")
        resp = d.get("response") if isinstance(d, dict) else None
        if not isinstance(resp, dict):
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à Tautulli")
        if resp.get("result") != "success":
            raise ConnectorError("accès refusé : clé d'API de Tautulli à vérifier" if "api" in str(resp.get("message", "")).lower() else f"Tautulli : {resp.get('message') or 'erreur'}")
        return resp.get("data") or {}

    def collect(self) -> dict:
        info = self.cmd("get_tautulli_info")
        plex = self.cmd("server_status")
        act = self.cmd("get_activity")
        connected = plex.get("connected") is True
        streams = int(num(act.get("stream_count"), 0))
        facts = [fact("Plex", "joignable" if connected else "injoignable", "ok" if connected else "bad"), fact("Lectures en cours", streams),
                 fact("Transcodages", int(num(act.get("stream_count_transcode"), 0)))]
        problems = [] if connected else ["Tautulli ne joint plus Plex"]
        try:
            upd = self.cmd("update_check")
            if upd.get("update") is True:
                facts.append(fact("Mise à jour", "disponible", "warn"))
                problems.append("mise à jour de Tautulli disponible")
        except ConnectorError:
            pass   # update check off (Docker images often disable it)
        return self.out(str(info.get("tautulli_version") or "").lstrip("v") or None, facts, problems)

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        return {"url": f"http://{ip}:{host_port(ports, 8181) or 8181}"}


class Webmin(StatusConnector):
    """Webmin: reachable and version only. Webmin has no read API without an account allowed to make RPC calls, so MyServices reads the
    « Server: MiniServ/x » header of the sign-in page, without any account."""
    type = "webmin"
    label = "Webmin"
    images = ()
    fields = (
        Field("url", "Adresse de Webmin", "url", required=True, help="https://<IP>:10000"),
        Field("verify_tls", VERIFY_TLS_LABEL, "bool", default=False, help="certificat auto-signé par défaut chez Webmin"),
    )
    setup_fields = ("url",)
    guide = ("Aucun compte à créer : MyServices lit seulement la version de Webmin dans l'en-tête de la page de connexion.",)

    def collect(self) -> dict:
        req = urllib.request.Request(self.base_url() + "/", headers={"User-Agent": "myservices"}, method="GET")
        ctx = None if self.tls() else ssl._create_unverified_context()  # NOSONAR S5527: opt-in per connector for a self-signed LAN certificate
        try:
            with reqstats.timed(self.ctx.owner, req.full_url), urllib.request.urlopen(req, timeout=self.ctx.timeout, context=ctx) as r:
                server = r.headers.get("Server", "")
        except urllib.error.HTTPError as e:
            server = e.headers.get("Server", "") if e.headers else ""
        except (OSError, ValueError) as e:
            raise ConnectorError(f"injoignable ({getattr(e, 'reason', e.__class__.__name__)})") from None
        m = re.match(r"MiniServ/([\w.]+)", server)
        if not m:
            raise ConnectorError("réponse inattendue : l'adresse ne mène pas à Webmin (pas d'en-tête MiniServ)")
        return self.out(m.group(1), [fact("Page de connexion", "joignable", "ok"), fact("Serveur", f"MiniServ {m.group(1)}")], [])
