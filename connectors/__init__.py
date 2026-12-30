"""Registre des connecteurs : types connus et instances configurées.

Instances lues dans config.json :
  « connectors » : [{"type": "npm", "name": "lan", …réglages}, …]   (format v2)
  plus les anciennes clés, converties au vol pour ne rien casser : « npm » / « npm_api » (NPM),
  « discord_webhook » / « health_webhook » (Discord), « telegram_token » + « telegram_chat_id » (Telegram).
Instances tirées de services-meta.json (meta) : chaque machine avec SSH (Docker par SSH), ses process
en écoute (« process_hosts ») et son « adguard » (AdGuard par SSH).
Un nom est unique par type ; la première instance d'un type garde ses id bruts (historique du watcher).
"""
from __future__ import annotations

from connectors.adguard import AdGuard, LocalDns
from connectors.alerts import Discord, Telegram
from connectors.backup_apis import Veeam
from connectors.remote_folder import RemoteFolder
from connectors.base import Connector, ConnectorError, Context
from connectors.beszel import Beszel
from connectors.cloudflare import Cloudflare
from connectors.docker_ssh import DockerSSH
from connectors.home_assistant import HomeAssistantAPI
from connectors.dockhand import Dockhand
from connectors.dozzle import Dozzle
from connectors.homelab_infra import NUT, CrowdSec, OPNsense, PiHole, Portainer, Synology, Tailscale, Technitium, TrueNAS, UniFi
from connectors.homelab_backups import Backrest, Borgmatic, UrBackup, Veeam365
from connectors.homelab_downloads import Bazarr, Overseerr, QBittorrent, Transmission
from connectors.homelab_media import Arr, Frigate
from connectors.homelab_ai import Hermes, LlamaCpp, Ollama, OpenAICompatible, OpenWebUI
from connectors.homelab_stream import Go2rtc, MediaMTX, Owncast, Reolink, Shinobi
from connectors.homelab_web import ApacheStatus, Caddy, Ntfy, Traefik
from connectors.onvif import Onvif
from connectors.homelab_more import Arcane, Glances, GpuViewR, NetAlertX, Pulse, SpeedtestTracker, Tautulli, Wazuh, Webmin
from connectors.web_analytics import Rybbit, Umami
from connectors.homelab_virt import ProxmoxDatacenter, Unraid
from connectors.homelab_monitoring import Healthchecks, Jellyfin, Netdata, Prometheus
from connectors.logviewr import LogviewR
from connectors.banviewr import BanviewR
from connectors.mynetwork import MynetworK
from connectors.fritzbox import FritzBox
from connectors.sfrbox import SFRBox
from connectors.asus_router import AsusRouter
from connectors.liberty_gateway import LibertyGateway
from connectors.mikrotik import MikroTik
from connectors.openwrt import OpenWrt
from connectors.tplink_router import TplinkRouter
from connectors.livebox import Livebox
from connectors.vodafone_station import VodafoneStation
from connectors.sagemcom_fast import SagemcomFast
from connectors.bbox import BouyguesBbox
from connectors.swisscom_box import SwisscomBox
from connectors.connect_box import ConnectBox
from connectors.speedport import Speedport
from connectors.technicolor_gateway import TechnicolorGateway
from connectors.tmobile_home import TMobileHome
from connectors.hitron_coda import HitronCoda
from connectors.verizon_fios import VerizonFios
from connectors.arris_surfboard import ArrisSurfboard
from connectors.netatmo import Netatmo
from connectors.tapo import Tapo
from connectors.npm import NPM
from connectors.process import Process
from connectors.proxmox import ProxmoxBackup, ProxmoxVE
from connectors.vmware import VCenter
from connectors.esxi import Esxi
from connectors.nextcloud import Nextcloud
from connectors.upnp_box import UPnPBox
from connectors.uptime_kuma import UptimeKuma
from connectors.webcheck import WebCheck

TYPES: dict[str, type[Connector]] = {c.type: c for c in (DockerSSH, Process, NPM, AdGuard, LocalDns, Beszel, UptimeKuma, Dozzle, WebCheck, HomeAssistantAPI, Veeam, RemoteFolder, MynetworK, LogviewR, BanviewR, Dockhand, ProxmoxVE, ProxmoxBackup, VCenter, Esxi, Nextcloud, Cloudflare, Frigate, Arr, OPNsense, CrowdSec, PiHole, Technitium, TrueNAS, Synology, UniFi, Tailscale, NUT, Portainer, Prometheus, Healthchecks, Netdata, Jellyfin, Pulse, Arcane, Glances, GpuViewR, SpeedtestTracker, NetAlertX, Wazuh, Umami, Rybbit, Tautulli, Webmin, Bazarr, Overseerr, QBittorrent, Transmission, Backrest, Borgmatic, UrBackup, Veeam365, Unraid, ProxmoxDatacenter, Hermes, Ollama, LlamaCpp, OpenAICompatible, OpenWebUI, Shinobi, Reolink, Onvif, Go2rtc, MediaMTX, Owncast, Netatmo, UPnPBox, FritzBox, SFRBox, Livebox, VodafoneStation, SagemcomFast, BouyguesBbox, SwisscomBox, ConnectBox, LibertyGateway, Speedport, TechnicolorGateway, TMobileHome, HitronCoda, VerizonFios, ArrisSurfboard, OpenWrt, MikroTik, AsusRouter, TplinkRouter, Tapo, Traefik, Caddy, ApacheStatus, Ntfy, Discord, Telegram)}


RETIRED = {"windows-admin-center"}   # removed types: what an older config.json still holds is skipped, an unknown type would stop every connector


def declared(cfg: dict, meta: dict | None = None) -> list[dict]:
    """Réglages de toutes les instances, anciennes clés comprises, chacune avec son « type »."""
    out = [dict(c) for c in cfg.get("connectors") or [] if c.get("type") not in RETIRED]
    for ip, m in (meta or {}).get("machines", {}).items():
        if m.get("ssh"):  # machine lue par SSH : ses conteneurs
            out.append({"type": "docker", "name": ip, "ssh": m["ssh"], "ip": ip, "label": m.get("name", ip)})
        if cfg.get("apps_moved") is not None:   # its AdGuard Home is a connector of config.json since core/apps_migration.py
            continue
        if m.get("adguard") and m.get("ssh"):
            out.append({"type": "adguard", "name": ip, "ssh": m["ssh"], "target": m["adguard"], "ip": ip,
                        "label": m.get("name", ip)})
        elif m.get("adguard") and m.get("ssh") is False and not m.get("disabled"):   # SSH cut by hand: its agent sends the records
            out.append({"type": "adguard", "name": ip, "agent": True, "ip": ip, "label": m.get("name", ip)})
    machines = (meta or {}).get("machines", {})
    for ip, alias in (meta or {}).get("process_hosts", {}).items():  # services hors Docker (même hors machines)
        if alias:
            out.append({"type": "process", "name": ip, "ssh": alias, "ip": ip, "label": machines.get(ip, {}).get("name", ip)})
    npm = [dict(i, type="npm") for i in cfg.get("npm") or []]
    if not npm and cfg.get("npm_api"):
        npm = [{"type": "npm", "name": "NPM", "api": cfg["npm_api"]}]
    alerts = []
    if cfg.get("discord_webhook"):
        alerts.append({"type": "discord", "name": "alertes", "webhook": cfg["discord_webhook"], "scope": "all"})
    if cfg.get("health_webhook") and cfg.get("health_webhook") != cfg.get("discord_webhook"):
        alerts.append({"type": "discord", "name": "santé", "webhook": cfg["health_webhook"], "scope": "health"})
    if cfg.get("telegram_token") or cfg.get("telegram_chat_id"):
        alerts.append({"type": "telegram", "name": "telegram", "token": cfg.get("telegram_token", ""),
                       "chat_id": cfg.get("telegram_chat_id", "")})
    return out + npm + alerts


def _fault(conf: dict, cls: type[Connector] | None, seen: set) -> str:
    """Why an instance cannot run, empty when it can; `seen` remembers the names already met."""
    if cls is None:
        return f"connecteur « {conf.get('type')} » inconnu (types : {', '.join(sorted(TYPES))})"
    name = conf.get("name")
    if not name or (cls.type, name) in seen:
        return f"{cls.label} : chaque instance doit avoir un « name » unique"
    seen.add((cls.type, name))
    missing = cls.validate(conf)
    return f"{cls.label} {name} : {', '.join(missing)}" if missing else ""


def instances(cfg: dict, ctx: Context | None = None, kind: str | None = None, meta: dict | None = None, strict: bool = False) -> list[Connector]:
    """Instances prêtes, filtrées par apport (kind). Une instance mal réglée est ignorée (faults la signale) ; strict : ConnectorError."""
    ctx = ctx or Context(cache_dir=cfg.get("cache_dir"))  # cache : dossier du collecteur
    out, seen = [], set()
    for conf in declared(cfg, meta):
        cls = TYPES.get(conf.get("type", ""))
        if cls is not None and kind is not None and kind not in cls.kinds:
            continue  # seul ce qui est demandé est validé : une alerte mal réglée n'arrête pas la collecte
        fault = _fault(conf, cls, seen)
        if fault and strict:
            raise ConnectorError(fault)
        if not fault:
            out.append(cls(conf, ctx))
    return out


def faults(cfg: dict, meta: dict | None = None) -> list[tuple[str, str, str]]:
    """The instances that `instances` leaves out: (type, name, why), so that the collection can report them."""
    seen: set = set()
    found = ((c, _fault(c, TYPES.get(c.get("type", "")), seen)) for c in declared(cfg, meta))
    return [(str(c.get("type") or ""), str(c.get("name") or c.get("type") or ""), why) for c, why in found if why]


def for_image(image: str) -> list[type[Connector]]:
    """Types qui reconnaissent cette image Docker (« jc21/nginx-proxy-manager:latest »)."""
    base = image.split("@")[0].rsplit(":", 1)[0] if ":" in image.split("/")[-1] else image.split("@")[0]
    base = base.removeprefix("docker.io/").removeprefix("library/")
    return [c for c in TYPES.values() if any(base == i or base.endswith("/" + i) for i in c.images)]
