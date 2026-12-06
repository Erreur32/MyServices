"""Export to Home Assistant over MQTT Discovery: Home Assistant creates the devices and their entities by itself, no YAML.

One device « MyServices » for the whole network, one device per machine of the health report (via_device MyServices). Updates are native
`update` entities with no install command: Home Assistant lists them in Settings › Updates and can never run one. Read only: MyServices
subscribes to nothing but its own test topic.

Everything is retained (configurations and states), so Home Assistant has the values again after a restart; a sensor not refreshed within
EXPIRE seconds turns « unavailable » (MyServices stopped). What was published before and is no longer (a group turned off, a machine gone)
is removed by an empty retained message. The topics published and a fingerprint of each payload are kept in <state_dir>/mqtt-state.json.
"""
from __future__ import annotations

import hashlib
import json
import re
import secrets
import threading
import time
from pathlib import Path

from msv.export.mqtt import Client, MqttError
from msv.core import fail2ban
from msv.core.plural import plural

GROUPS = ("collector", "machines", "services", "tools", "backups", "agents", "security")
EXPIRE = 1800            # s: a sensor not refreshed for that long becomes unavailable in Home Assistant (a pass runs every 15 min)
KEEP_RUNS = 10           # publications kept for the settings page
DEFAULT_PREFIX, DEFAULT_BASE = "homeassistant", "myservices"
NODE = "myservices"
_TOPIC = re.compile(r"^[A-Za-z0-9_/-]{1,80}$")
LOCK = threading.Lock()


def slug(s: object) -> str:
    """An id Home Assistant accepts in a topic and an entity id: lower case, letters, digits and « _ »."""
    return re.sub(r"[^a-z0-9_]+", "_", str(s).lower()).strip("_")[:60] or "x"


# ───────────── Settings ─────────────

def settings(cfg: dict) -> dict:
    """The page's settings, without the password (only whether it is set)."""
    groups = cfg.get("mqtt_groups")
    return {"enabled": bool(cfg.get("mqtt_enabled")), "host": cfg.get("mqtt_host") or "", "port": int(cfg.get("mqtt_port") or 1883),
            "tls": bool(cfg.get("mqtt_tls")), "user": cfg.get("mqtt_user") or "", "password_set": bool(cfg.get("mqtt_password")),
            "prefix": cfg.get("mqtt_prefix") or DEFAULT_PREFIX, "base": cfg.get("mqtt_base") or DEFAULT_BASE,
            "groups": [g for g in groups if g in GROUPS] if isinstance(groups, list) else list(GROUPS)}


def check(host: str, port: int, prefix: str, base: str, groups: list[str]) -> None:
    if host and not re.fullmatch(r"[A-Za-z0-9.:\[\]-]{1,253}", host):
        raise ValueError("adresse du broker invalide")
    if not 1 <= int(port) <= 65535:
        raise ValueError("port entre 1 et 65535")
    for name, topic in (("préfixe Discovery", prefix), ("sujet de base", base)):
        if not _TOPIC.match(topic) or topic.startswith("/") or topic.endswith("/") or "//" in topic:
            raise ValueError(f"{name} invalide : lettres, chiffres, « _ », « - » et « / »")
    if prefix == base:
        raise ValueError("le sujet de base doit différer du préfixe Discovery")
    if unknown := [g for g in groups if g not in GROUPS]:
        raise ValueError(f"groupe inconnu : {', '.join(unknown)}")


def client_for(cfg: dict) -> Client:
    s = settings(cfg)
    if not s["host"]:
        raise MqttError("adresse du broker vide")
    return Client(s["host"], s["port"], s["user"], cfg.get("mqtt_password") or "", s["tls"], client_id=f"myservices-{secrets.token_hex(3)}")


def test(cfg: dict) -> dict:
    """Connects, then checks that MyServices may write: a message on <base>/test must come back. Never retained."""
    s = settings(cfg)
    topic, nonce = f"{s['base']}/test", secrets.token_hex(8)
    with client_for(cfg) as c:
        c.subscribe(topic)
        c.publish(topic, nonce)
        if c.wait_for(topic, 4) != nonce.encode():
            return {"ok": False, "message": f"connecté, mais l'écriture sur {s['base']}/# n'a pas été relue : droits du compte (ACL) à vérifier"}
    return {"ok": True, "message": f"connecté à {s['host']}:{s['port']}, écriture permise sur {s['base']}/#"}


# ───────────── What Home Assistant receives ─────────────

def _device_main(version: str, page_url: str) -> dict:
    return {"identifiers": [NODE], "name": "MyServices", "manufacturer": "MyServices", "model": "Supervision du réseau", "sw_version": version,
            **({"configuration_url": page_url} if page_url else {})}


def _device_machine(host: dict) -> dict:
    name = str(host.get("name") or host.get("id")).partition(" · ")[0]
    return {"identifiers": [f"{NODE}_{slug(host.get('id'))}"], "name": name, "manufacturer": "MyServices", "model": "Machine suivie",
            "via_device": NODE}


class Out:
    """The messages of one publication: discovery configurations and states, by topic."""

    def __init__(self, prefix: str, base: str):
        self.prefix, self.base = prefix, base
        self.configs: dict[str, str] = {}
        self.states: dict[str, str] = {}

    def entity(self, component: str, node: str, obj: str, name: str, device: dict, state_topic: str, **extra) -> None:
        uid = f"{node}_{obj}"
        conf = {"name": name, "unique_id": uid, "object_id": uid, "state_topic": state_topic, "device": device,
                "availability_topic": f"{self.base}/status", **extra}
        if component in ("sensor", "binary_sensor"):
            conf["expire_after"] = EXPIRE
        self.configs[f"{self.prefix}/{component}/{node}/{obj}/config"] = json.dumps(conf, ensure_ascii=False, sort_keys=True)

    def state(self, topic: str, value: dict) -> None:
        self.states[topic] = json.dumps(value, ensure_ascii=False, sort_keys=True)


def _sensor(out: Out, node: str, device: dict, topic: str, key: str, name: str, **extra) -> None:
    out.entity("sensor", node, key, name, device, topic, value_template=f"{{{{ value_json.{key} }}}}", **extra)


def _binary(out: Out, node: str, device: dict, topic: str, key: str, name: str, **extra) -> None:
    out.entity("binary_sensor", node, key, name, device, topic, value_template=f"{{{{ value_json.{key} }}}}", payload_on="ON", payload_off="OFF", **extra)


def _update(out: Out, node: str, device: dict, obj: str, name: str, installed: str | None, latest: str | None, url: str | None = None,
            summary: str | None = None) -> None:
    where = "global" if node == NODE else f"machine/{node.removeprefix(NODE + '_')}"
    topic = f"{out.base}/{where}/update/{obj}"
    out.entity("update", node, obj, name, device, topic, entity_category="diagnostic")
    out.state(topic, {"installed_version": installed, "latest_version": latest or installed, "title": name,
                      **({"release_url": url} if url else {}), **({"release_summary": summary} if summary else {})})


def onoff(v: object) -> str:
    return "ON" if v else "OFF"


def release_version(v: object) -> str | None:
    """« v0.40.0-430881b2… » (the image's version, with its commit) or « v0.40.0 » as « 0.40.0 »; None for a dev build."""
    m = re.match(r"v?(\d+(?:\.\d+)*(?:-(?:rc|beta|alpha)\.?\d*)?)", str(v or ""))
    return m.group(1) if m else None


def _g_collector(out: Out, src: dict, dev: dict, topic: str) -> dict:
    upd = src.get("updates") or {}
    _sensor(out, NODE, dev, topic, "last_pass", "Dernier passage", device_class="timestamp")
    _binary(out, NODE, dev, topic, "collector", "Collecte programmée", device_class="running")
    _sensor(out, NODE, dev, topic, "health", "Santé du réseau", icon="mdi:heart-pulse")
    _sensor(out, NODE, dev, topic, "updates", "Mises à jour disponibles", icon="mdi:package-up", state_class="measurement")
    mine = upd.get("myservices") or {}
    if installed := release_version(mine.get("version")):   # a dev build (« dev ») has no release to compare with
        _update(out, NODE, dev, "myservices", "MyServices", installed, release_version(mine.get("latest")), mine.get("url"))
    return {"last_pass": src.get("last_pass"), "collector": onoff(src.get("collector_running")), "health": src.get("health_level") or "na",
            "updates": (upd.get("summary") or {}).get("total", 0)}


def _g_machines(out: Out, src: dict, dev: dict, topic: str) -> dict:
    hosts = (src.get("health") or {}).get("hosts") or []
    if not hosts:
        return {}
    _sensor(out, NODE, dev, topic, "machines_online", "Machines en ligne", icon="mdi:server-network", state_class="measurement")
    _sensor(out, NODE, dev, topic, "machines_total", "Machines suivies", icon="mdi:server", entity_category="diagnostic")
    return {"machines_online": sum(1 for h in hosts if h.get("reachable")), "machines_total": len(hosts)}


def _g_services(out: Out, src: dict, dev: dict, topic: str) -> dict:
    svc = src.get("services")
    if not svc:
        return {}
    _sensor(out, NODE, dev, topic, "services_down", "Services tombés", icon="mdi:alert-circle", state_class="measurement")
    _sensor(out, NODE, dev, topic, "services_up", "Services en ligne", icon="mdi:check-network", state_class="measurement")
    return {"services_down": svc["total"] - svc["up"], "services_up": svc["up"], "services_total": svc["total"]}


def _g_backups(out: Out, src: dict, dev: dict, topic: str) -> dict:
    bk = src.get("backups")
    if not bk:
        return {}
    _sensor(out, NODE, dev, topic, "backups_late", "Sauvegardes en retard", icon="mdi:backup-restore", state_class="measurement")
    return {"backups_late": int(bk.get("warn") or 0) + int(bk.get("crit") or 0), "backups_total": bk.get("sets") or 0}


def _g_agents(out: Out, src: dict, dev: dict, topic: str) -> dict:
    _sensor(out, NODE, dev, topic, "agents_outdated", "Agents à mettre à jour", icon="mdi:robot", state_class="measurement")
    return {"agents_outdated": len((src.get("updates") or {}).get("agents") or [])}


def _g_security(out: Out, src: dict, dev: dict, topic: str) -> dict:
    """Fail2ban as Security counts it (a fail2ban read by LogviewR and BanviewR once): bans over 24 h, active threats, firewall problems
    BanviewR finds. Nothing when no fail2ban source is linked."""
    rows = fail2ban.counted(src.get("security"))
    if not rows:
        return {}
    _sensor(out, NODE, dev, topic, "bans_24h", "Bannissements fail2ban (24 h)", icon="mdi:shield-lock", state_class="measurement")
    _sensor(out, NODE, dev, topic, "threats", "Menaces actives", icon="mdi:shield-alert", state_class="measurement")
    st = {"bans_24h": sum(int(r.get("bans_24h") or 0) for r in rows), "threats": sum(len(r.get("threats") or []) for r in rows)}
    hosts = [h for r in rows for h in r.get("firewall") or []]
    if hosts:
        _sensor(out, NODE, dev, topic, "firewall_issues", "Problèmes du pare-feu", icon="mdi:wall-fire", state_class="measurement")
        st["firewall_issues"] = sum(len(h.get("issues") or []) for h in hosts)
    return st


GLOBAL_PARTS = {"collector": _g_collector, "machines": _g_machines, "services": _g_services, "backups": _g_backups, "agents": _g_agents,
                "security": _g_security}


def _global(out: Out, src: dict, groups: set[str]) -> None:
    """The device « MyServices »: one state topic with the values of the groups published."""
    dev, topic = _device_main(src.get("version") or "dev", src.get("page_url") or ""), f"{out.base}/global/state"
    st: dict = {}
    for group, part in GLOBAL_PARTS.items():
        if group in groups:
            st |= part(out, src, dev, topic)
    if st:
        out.state(topic, st)


def _measures(h: dict) -> dict:
    """Processor, memory, fullest disk and temperature, when read."""
    res, temp, st = h.get("res") or {}, h.get("temp") or {}, {}
    if res.get("available"):
        st |= {"cpu": res.get("cpu_pct"), "mem": res.get("mem_pct")}
    if disks := [d["used_pct"] for d in h.get("disks") or [] if isinstance(d.get("used_pct"), (int, float))]:
        st["disk"] = max(disks)
    if temp.get("available") and temp.get("celsius") is not None:
        st["temp"] = temp["celsius"]
    return st


def _docker(docker: dict) -> dict:
    """Containers running, unhealthy, stopped and restarting, with the names of the stopped ones (an attribute in Home Assistant)."""
    if not docker.get("accessible"):
        return {}
    stopped = int(docker.get("stopped") or 0)
    return {"containers": int(docker.get("total") or 0) - stopped, "containers_unhealthy": int(docker.get("unhealthy") or 0),
            "containers_stopped": stopped, "containers_restarting": int(docker.get("restarting") or 0),
            "containers_stopped_names": [str(c.get("name")) for c in docker.get("stopped_list") or [] if isinstance(c, dict)][:LIST_MAX]}


def _system(h: dict) -> dict:
    """Packages waiting, failed system services (systemd, or Windows through the agent; their names as an attribute) and failed SSH logins
    over 24 h: only on a machine read now."""
    if not h.get("reachable"):
        return {}
    st, apt, ssh = {}, h.get("apt") or {}, h.get("ssh_auth") or {}
    if apt.get("available") is not False:
        st["packages"] = apt.get("upgradable") or 0
    failed, read_by = (h.get("systemd") or {}).get("failed"), set(h.get("sources") or [h.get("source")])
    if isinstance(failed, list) and (failed or read_by & {"ssh", "agent"}):   # Beszel alone: an empty list may mean « not read »
        st |= {"systemd_failed": len(failed), "systemd_units": [str(u.get("unit")) for u in failed if isinstance(u, dict)][:LIST_MAX]}
    if ssh.get("available"):
        st["ssh_failed"] = int(ssh.get("failed_24h") or 0)
    return st


def _services(row: dict | None) -> dict:
    """The services of the machine, as the Machines page counts them: running and down."""
    if not row or row.get("services") is None:
        return {}
    down = int(row.get("down") or 0)
    return {"services_running": int(row["services"]) - down, "services_down": down}


def _machine_state(h: dict, svc: dict | None = None) -> dict:
    """The values of one machine that exist in its health report (a value never read is left out, not sent as 0)."""
    ip, read_at = str(h.get("name") or "").partition(" · ")[2], h.get("read_at")
    return {"online": onoff(h.get("reachable")), "level": h.get("level") or "na", "reboot": onoff(h.get("reboot_required")),
            **({"ip": ip} if ip else {}), **({"read_at": read_at} if read_at else {}),
            **_measures(h), **_docker(h.get("docker") or {}), **_system(h), **_services(svc)}


DOCKER_ICON = "mdi:docker"
MEASURES = (("cpu", "Processeur", {"unit_of_measurement": "%", "icon": "mdi:cpu-64-bit"}),
            ("mem", "Mémoire", {"unit_of_measurement": "%", "icon": "mdi:memory"}),
            ("disk", "Disque le plus plein", {"unit_of_measurement": "%", "icon": "mdi:harddisk"}),
            ("temp", "Température", {"unit_of_measurement": "°C", "device_class": "temperature"}),
            ("containers", "Conteneurs en marche", {"icon": DOCKER_ICON}),
            ("packages", "Paquets à mettre à jour", {"icon": "mdi:package-up"}),
            ("containers_unhealthy", "Conteneurs malades", {"icon": DOCKER_ICON}),
            ("containers_stopped", "Conteneurs arrêtés", {"icon": DOCKER_ICON, "attrs": "containers_stopped_names"}),
            ("containers_restarting", "Conteneurs qui redémarrent", {"icon": "mdi:restart-alert"}),
            ("systemd_failed", "Services système en échec", {"icon": "mdi:alert-octagon", "attrs": "systemd_units"}),
            ("ssh_failed", "Échecs de connexion SSH (24 h)", {"icon": "mdi:shield-alert"}),
            ("services_running", "Services en marche", {"icon": "mdi:check-network"}),
            ("services_down", "Services tombés", {"icon": "mdi:alert-circle"}))
LIST_MAX = 30   # names sent as an attribute, at most


def _tool(out: Out, node: str, dev: dict, t: dict) -> None:
    """A program installed by hand as an update entity; a version ignored in MyServices is shown as the one installed (nothing to do)."""
    ignored = bool(t.get("ignored_version")) and t["ignored_version"] == t.get("latest")
    summary = f"agent de {t['agent_of']}" if t.get("agent_of") else None
    if ignored:
        summary = f"version {t.get('latest')} ignorée dans MyServices"
    _update(out, node, dev, f"tool_{slug(t.get('key'))}", str(t.get("label")), t["version"], t["version"] if ignored else t.get("latest"),
            t.get("latest_url"), summary)


def _machine_values(out: Out, node: str, dev: dict, h: dict, svc: dict | None = None) -> None:
    """A machine's state topic and its sensors: only the values its health report has. A list of names (`attrs`) becomes an attribute of its sensor."""
    topic, st = f"{out.base}/machine/{slug(h.get('id'))}/state", _machine_state(h, svc)
    out.state(topic, st)
    _binary(out, node, dev, topic, "online", "En ligne", device_class="connectivity")
    _binary(out, node, dev, topic, "reboot", "Redémarrage requis", device_class="problem", entity_category="diagnostic")
    _sensor(out, node, dev, topic, "level", "Santé", icon="mdi:heart-pulse")
    if "ip" in st:
        _sensor(out, node, dev, topic, "ip", "Adresse IP", icon="mdi:ip-network", entity_category="diagnostic")
    if "read_at" in st:
        _sensor(out, node, dev, topic, "read_at", "Dernière lecture", device_class="timestamp", entity_category="diagnostic")
    for key, name, extra in MEASURES:
        if key in st:
            extra = dict(extra)
            if attrs := extra.pop("attrs", None):
                extra |= {"json_attributes_topic": topic, "json_attributes_template": f'{{{{ {{"noms": value_json.{attrs}}} | tojson }}}}'}
            _sensor(out, node, dev, topic, key, name, state_class="measurement", **extra)


def _agents_by_ip(rows: list[dict]) -> dict:
    """The agent of each address that has sent its version: an agent never installed (no version) is left out, and of several the most recent report wins."""
    out: dict = {}
    for a in rows:
        if a.get("revoked") or not a.get("version"):
            continue
        cur = out.get(a.get("ip"))
        if cur is None or (a.get("last_seen") or 0) > (cur.get("last_seen") or 0):
            out[a.get("ip")] = a
    return out


def _machine(out: Out, h: dict, groups: set[str], tools: list[dict], agent: dict | None, svc: dict | None = None) -> None:
    node, dev = f"{NODE}_{slug(h.get('id'))}", _device_machine(h)
    if "machines" in groups:
        _machine_values(out, node, dev, h, svc)
    if "tools" in groups:
        for t in tools:
            if t.get("version"):
                _tool(out, node, dev, t)
    if "agents" in groups and agent:
        _update(out, node, dev, "agent", "Agent MyServices", agent.get("version"), agent.get("latest_version"))


def build(src: dict, prefix: str = DEFAULT_PREFIX, base: str = DEFAULT_BASE, groups: list[str] | None = None) -> Out:
    """Every message of one publication. `src`: version, page_url, last_pass, collector_running, health_level, health (stats.json),
    services {up, total}, backups (summary), updates (msv.core.updates.build), tools (tool rows), agents (agent rows),
    machines (data.json machine_list: services and down per address), security (data.json security: the fail2ban sources)."""
    out, want = Out(prefix, base), set(groups if groups is not None else GROUPS)
    _global(out, src, want)
    by_host: dict[str, list[dict]] = {}
    for t in src.get("tools") or []:
        by_host.setdefault(str(t.get("host_id")), []).append(t)
    agents = _agents_by_ip(src.get("agents") or [])
    services = {m.get("ip"): m for m in src.get("machines") or [] if isinstance(m, dict)}
    for h in (src.get("health") or {}).get("hosts") or []:
        ip = str(h.get("name") or "").partition(" · ")[2]
        _machine(out, h, want, by_host.get(str(h.get("id")), []), agents.get(ip), services.get(ip))
    return out


# ───────────── Publishing ─────────────

def _state_file(state_dir: Path) -> Path:
    return Path(state_dir) / "mqtt-state.json"


def read_state(state_dir: Path) -> dict:
    try:
        got = json.loads(_state_file(state_dir).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        got = {}
    return {"topics": got.get("topics") if isinstance(got.get("topics"), dict) else {}, "runs": got.get("runs") if isinstance(got.get("runs"), list) else []}


def _write_state(state_dir: Path, st: dict) -> None:
    f = _state_file(state_dir)
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(st, ensure_ascii=False), encoding="utf-8")
    tmp.replace(f)


def _print(payload: str) -> str:
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def _note(st: dict, trigger: str, sent: int, changed: int, result: str, ok: bool) -> None:
    st["runs"] = [{"at": time.time(), "trigger": trigger, "sent": sent, "changed": changed, "result": result, "ok": ok}, *st["runs"]][:KEEP_RUNS]


def publish(cfg: dict, state_dir: Path, src: dict, trigger: str) -> dict:
    """One publication: availability, configurations, states, then removal of what is no longer published. Skipped while one runs."""
    if not LOCK.acquire(blocking=False):
        return {"ok": False, "skipped": True, "message": "publication déjà en cours"}
    try:
        s, st = settings(cfg), read_state(state_dir)
        out = build(src, s["prefix"], s["base"], s["groups"])
        msgs = {f"{s['base']}/status": "online", **out.configs, **out.states}
        gone = [t for t in st["topics"] if t not in msgs]
        changed = sum(1 for t, p in msgs.items() if st["topics"].get(t) != _print(p)) + len(gone)
        try:
            with client_for(cfg) as c:
                for t, p in msgs.items():
                    c.publish(t, p, retain=True)
                for t in gone:
                    c.publish(t, "", retain=True)   # empty and retained: Home Assistant removes the entity, the broker forgets the value
        except MqttError as e:
            _note(st, trigger, 0, 0, str(e), False)
            _write_state(state_dir, st)
            return {"ok": False, "message": str(e)}
        st["topics"] = {t: _print(p) for t, p in msgs.items()}
        result = plural(len(out.configs), "entité publiée", "entités publiées") + (f", {plural(len(gone), 'retirée')}" if gone else "")
        _note(st, trigger, len(msgs) + len(gone), changed, result, True)
        _write_state(state_dir, st)
        return {"ok": True, "message": result, "entities": len(out.configs), "removed": len(gone)}
    finally:
        LOCK.release()


def remove_all(cfg: dict, state_dir: Path) -> dict:
    """« Remove from Home Assistant »: an empty retained message on every topic published, then « offline »."""
    with LOCK:
        st = read_state(state_dir)
        s = settings(cfg)
        topics = [t for t in st["topics"] if t != f"{s['base']}/status"]
        with client_for(cfg) as c:
            for t in topics:
                c.publish(t, "", retain=True)
            c.publish(f"{s['base']}/status", "offline", retain=True)
        st["topics"] = {}
        _note(st, "retrait", len(topics) + 1, len(topics), f"{plural(len(topics), 'message retiré', 'messages retirés')} de Home Assistant", True)
        _write_state(state_dir, st)
        return {"ok": True, "message": f"{plural(len(topics), 'message retiré', 'messages retirés')} de Home Assistant"}
