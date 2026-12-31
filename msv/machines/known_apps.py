"""Applis connues : reconnaître un service sans configuration, d'après son image Docker, sa page web ou son port.

Quatre indices, du plus fiable au moins fiable :
  image   (« sure »)     conteneur lu par SSH : jc21/nginx-proxy-manager, adguard/adguardhome…
  process (« probable ») process lu par SSH hors Docker : beszel-agent, glances, sshd…
  page    (« probable ») titre HTML de la page (la sonde de la collecte le lit sans SSH)
  empreinte (« probable ») en-têtes HTTP (Server, X-Powered-By, cookies, en-têtes propres à l'appli) et balise generator de la page,
                         lus par la même sonde, sans SSH ; un simple serveur web (nginx, Apache, Caddy…) n'est que « possible »
  port    (« possible »)  port distinctif de l'appli ; les ports courants (80, 3000, 8080, 8090, 9000…) en sont absents

Une appli reconnue donne un nom, une catégorie (celles de services-meta.json), le type d'interface
(ui / api) et, si MyServices sait la lire, le connecteur proposé. Les images d'un connecteur viennent de
la classe du connecteur (connectors/*.py, `images`) : une seule liste à tenir à jour.
"""
from __future__ import annotations

import re
import urllib.parse
from dataclasses import dataclass

import connectors

CAT_SYSTEM = "Système"
CAT_SECURITY = "Sécurité"
CAT_MEDIA = "Médias"
CAT_INFRA = "Infra / virtualisation"
CAT_FILES = "Fichiers / sync"
CAT_WEB = "Web / perso"
CAT_NETWORK = "Réseau / DNS"

SURE, PROBABLE, POSSIBLE = "sure", "probable", "possible"


@dataclass(frozen=True)
class App:
    key: str
    label: str
    category: str
    ui: str = "ui"                  # interface web : "ui" (page) ou "api"
    images: tuple[str, ...] = ()    # images Docker (sans étiquette) ; complétées par celles du connecteur
    ports: tuple[int, ...] = ()     # ports habituels
    title: str = ""                 # regex du titre de la page (insensible à la casse)
    fp: str = ""                    # regex de l'empreinte HTTP (voir fingerprint() de myservices.py)
    weak_fp: bool = False           # l'empreinte ne dit que le serveur web, pas l'appli : confiance « possible »
    host: str = ""                  # regex du nom DNS de la machine (« unifi », « proxmox »…)
    connector: str | None = None    # type de connecteur à proposer (connectors.TYPES)
    proc: str = ""                  # regex of the process name (service read by SSH outside Docker)
    inner: tuple[int, ...] = ()     # container port that tells this app apart when its image is shared (Dozzle agent: same image, 7007)
    agent_of: str = ""              # key of the hub this agent reports to; an agent has no page and never proposes a connector
    api: str = ""                   # address of the API when it is not the page's ("http://{ip}:20212"): used by the connector proposal


APPS: tuple[App, ...] = (
    # Lues par un connecteur
    App("npm", "Nginx Proxy Manager", CAT_NETWORK, ports=(81,), title=r"nginx proxy manager", connector="npm"),
    App("adguard", "AdGuard Home", CAT_NETWORK, title=r"adguard home", proc=r"^adguardhome$", connector="adguard"),
    App("beszel", "Beszel", "Monitoring", title=r"^beszel\b", connector="beszel"),
    App("uptime-kuma", "Uptime Kuma", "Monitoring", ports=(3001,), title=r"uptime kuma", connector="uptime-kuma"),
    App("dozzle", "Dozzle", "Monitoring", title=r"^dozzle\b", connector="dozzle"),
    App("mynetwork", "MynetworK", CAT_NETWORK, title=r"mynetwork", connector="mynetwork"),
    App("logviewr", "LogviewR", "Monitoring", title=r"logviewr", connector="logviewr"),
    App("dockhand", "Dockhand", CAT_INFRA, title=r"dockhand", connector="dockhand"),
    App("web-check", "Web-Check", "Outils", title=r"web[ -]check", connector="web-check"),
    # Reconnues pour le nom et la catégorie, sans connecteur
    App("apache", "Apache", CAT_WEB, title=r"apache2? .*default page", images=("httpd",), connector="apache"),  # pas « Index of / » : nginx et Python l'affichent aussi
    App("syncthing", "Syncthing", CAT_FILES, ports=(8384,), title=r"syncthing", images=("syncthing/syncthing", "linuxserver/syncthing")),
    App("netdata", "Netdata", "Monitoring", ports=(19999,), title=r"netdata", images=("netdata/netdata",), connector="netdata"),
    App("portainer", "Portainer", CAT_INFRA, ports=(9443,), title=r"portainer", images=("portainer/portainer-ce", "portainer/portainer-ee"), connector="portainer"),
    App("healthchecks", "Healthchecks", "Monitoring", ports=(8000,), title=r"^healthchecks", images=("healthchecks/healthchecks", "linuxserver/healthchecks"), connector="healthchecks"),
    App("prometheus", "Prometheus", "Monitoring", title=r"prometheus", images=("prom/prometheus",), connector="prometheus"),
    App("grafana", "Grafana", "Monitoring", title=r"^grafana", images=("grafana/grafana", "grafana/grafana-oss")),
    App("webmin", "Webmin", CAT_SYSTEM, ports=(10000,), title=r"webmin", fp=r"^server: miniserv", connector="webmin"),
    App("sonarr", "Sonarr", CAT_MEDIA, ports=(8989,), title=r"^sonarr", images=("linuxserver/sonarr", "hotio/sonarr"), connector="arr"),
    App("radarr", "Radarr", CAT_MEDIA, ports=(7878,), title=r"^radarr", images=("linuxserver/radarr", "hotio/radarr"), connector="arr"),
    App("jellyfin", "Jellyfin", CAT_MEDIA, ports=(8096,), title=r"jellyfin", images=("jellyfin/jellyfin", "linuxserver/jellyfin"), connector="jellyfin"),
    App("plex", "Plex", CAT_MEDIA, ports=(32400,), title=r"^plex", images=("plexinc/pms-docker", "linuxserver/plex")),
    App("homeassistant", "Home Assistant", "Domotique", ports=(8123, 4357), title=r"home assistant", connector="home-assistant"),
    App("proxmox", "Proxmox VE", CAT_INFRA, ports=(8006,), title=r"proxmox virtual environment|^proxmox", host=r"^(proxmox|pve)", connector="proxmox"),
    App("pbs", "Proxmox Backup Server", CAT_INFRA, ports=(8007,), title=r"proxmox backup server", host=r"^(pbs|proxmox-?backup)", connector="proxmox-backup"),
    # IA locale : Ollama et LM Studio ont un port à eux ; llama.cpp (8080) et Open WebUI (3000 / 8080) partagent des ports trop courants, d'où le titre de la page
    App("ollama", "Ollama", "IA", ui="api", ports=(11434,), images=("ollama/ollama",), proc=r"^ollama\b", connector="ollama"),
    App("lmstudio", "LM Studio", "IA", ports=(1234,), connector="openai-compatible"),
    App("llamacpp", "llama.cpp", "IA", title=r"^llama\.cpp", images=("ghcr.io/ggml-org/llama.cpp", "ghcr.io/ggerganov/llama.cpp"), proc=r"^llama-server\b", connector="llamacpp"),
    App("vllm", "vLLM", "IA", ui="api", images=("vllm/vllm-openai",), proc=r"^vllm\b", connector="openai-compatible"),
    App("localai", "LocalAI", "IA", ui="api", images=("localai/localai", "quay.io/go-skynet/local-ai"), proc=r"^local-ai\b", connector="openai-compatible"),
    App("koboldcpp", "KoboldCpp", "IA", ports=(5001,), images=("koboldcpp/koboldcpp",), proc=r"^koboldcpp", connector="openai-compatible"),
    App("litellm", "LiteLLM", "IA", title=r"litellm", images=("ghcr.io/berriai/litellm",), connector="openai-compatible"),
    App("hermes", "Hermes Agent", "IA", ports=(8642, 19119), proc=r"^hermes\b", connector="hermes"),
    App("open-webui", "Open WebUI", "IA", title=r"open webui", images=("ghcr.io/open-webui/open-webui",), connector="open-webui"),
    # Veeam Backup & Replication : API REST 9419 (lue par Sauvegardes), service 9392, serveur de montage 9401. Ports d'après la doc Veeam, à confirmer sur un vrai serveur
    App("veeam", "Veeam Backup & Replication", CAT_INFRA, ports=(9419, 9392, 9401)),
    App("veeam-m365", "Veeam Backup for Microsoft 365", CAT_INFRA, connector="veeam-m365"),   # 4443 is too common to name it
    App("unifi", "UniFi", CAT_NETWORK, title=r"unifi", host=r"^(unifi|udm|ucg|usg)", images=("linuxserver/unifi-network-application", "jacobalberty/unifi"), connector="unifi"),  # MynetworK lit aussi UniFi
    App("synology", "Synology DSM", CAT_FILES, title=r"synology"),
    App("frigate", "Frigate", "Stream", title=r"^frigate", images=("ghcr.io/blakeblackshear/frigate", "blakeblackshear/frigate"), connector="frigate"),  # port 5000 : trop courant pour l'identifier seul
    # Video and cameras (the « Stream » category): camera recorders, camera gateways, stream relays, live broadcast
    App("agent-dvr", "Agent DVR", "Stream", title=r"agent ?dvr|ispy", images=("doitandbedone/ispyagentdvr", "mekayelanik/ispyagentdvr")),
    App("go2rtc", "go2rtc", "Stream", ports=(1984,), title=r"^go2rtc", images=("alexxit/go2rtc",), connector="go2rtc"),
    App("kerberos", "Kerberos.io", "Stream", title=r"kerberos", images=("kerberos/agent", "kerberos/kerberos")),
    App("mediamtx", "MediaMTX", "Stream", ui="api", images=("bluenviron/mediamtx", "aler9/rtsp-simple-server"), proc=r"^mediamtx\b", connector="mediamtx"),
    App("motioneye", "motionEye", "Stream", ports=(8765,), title=r"motioneye", images=("ccrisan/motioneye", "ghcr.io/motioneye-project/motioneye")),
    App("owncast", "Owncast", "Stream", title=r"owncast", images=("owncast/owncast", "gabekangas/owncast"), connector="owncast"),
    App("restreamer", "Restreamer", "Stream", title=r"restreamer", images=("datarhei/restreamer",)),
    App("scrypted", "Scrypted", "Stream", ports=(10443,), title=r"^scrypted", images=("koush/scrypted", "ghcr.io/koush/scrypted")),
    App("shinobi", "Shinobi", "Stream", title=r"^shinobi", images=("shinobisystems/shinobi", "registry.gitlab.com/shinobi-systems/shinobi", "migoller/shinobidocker"), connector="shinobi"),
    App("viseron", "Viseron", "Stream", title=r"^viseron", images=("roflcoopter/viseron", "roflcoopter/amd64-viseron")),
    App("zoneminder", "ZoneMinder", "Stream", title=r"zoneminder", images=("zoneminderhq/zoneminder", "dlandon/zoneminder.machine.learning")),
    App("myelectricaldata", "MyElectricalData", "Domotique", title=r"myelectricaldata"),
    # Reconnues par leur page ou leur empreinte HTTP (en-têtes, cookies), sans SSH
    App("pihole", "Pi-hole", CAT_NETWORK, title=r"pi-?hole", fp=r"x-pi-hole", images=("pihole/pihole",), connector="pihole"),
    App("nextcloud", "Nextcloud", CAT_FILES, title=r"nextcloud", fp=r"oc_sessionpassphrase|x-nextcloud", images=("nextcloud", "linuxserver/nextcloud"), connector="nextcloud"),
    App("vaultwarden", "Vaultwarden", "Outils", title=r"vaultwarden|bitwarden web vault", images=("vaultwarden/server",)),
    App("gitea", "Gitea", "Outils", title=r"gitea", fp=r"i_like_gitea", images=("gitea/gitea",)),
    App("gitlab", "GitLab", "Outils", title=r"gitlab", fp=r"_gitlab_session", images=("gitlab/gitlab-ce", "gitlab/gitlab-ee")),
    App("traefik", "Traefik", CAT_NETWORK, title=r"traefik", images=("traefik",), connector="traefik"),
    App("caddy", "Caddy", CAT_NETWORK, images=("caddy", "lucaslorentz/caddy-docker-proxy"), connector="caddy"),
    App("transmission", "Transmission", CAT_MEDIA, ports=(9091,), title=r"transmission", fp=r"x-transmission-session-id", connector="transmission"),
    App("qbittorrent", "qBittorrent", CAT_MEDIA, title=r"qbittorrent", connector="qbittorrent"),
    App("prowlarr", "Prowlarr", CAT_MEDIA, ports=(9696,), title=r"^prowlarr", images=("linuxserver/prowlarr", "hotio/prowlarr"), connector="arr"),
    App("lidarr", "Lidarr", CAT_MEDIA, ports=(8686,), title=r"^lidarr", images=("linuxserver/lidarr", "hotio/lidarr"), connector="arr"),
    App("bazarr", "Bazarr", CAT_MEDIA, ports=(6767,), title=r"^bazarr", connector="bazarr"),
    App("overseerr", "Overseerr / Jellyseerr", CAT_MEDIA, ports=(5055,), title=r"overseerr|jellyseerr", connector="overseerr"),
    App("navidrome", "Navidrome", CAT_MEDIA, ports=(4533,), title=r"navidrome", images=("deluan/navidrome",)),
    App("audiobookshelf", "Audiobookshelf", CAT_MEDIA, ports=(13378,), title=r"audiobookshelf", images=("advplyr/audiobookshelf",)),
    App("immich", "Immich", CAT_FILES, ports=(2283,), title=r"immich", images=("ghcr.io/immich-app/immich-server",)),
    App("paperless", "Paperless-ngx", CAT_FILES, title=r"paperless", images=("ghcr.io/paperless-ngx/paperless-ngx",)),
    App("nodered", "Node-RED", "Domotique", ports=(1880,), title=r"node-red", images=("nodered/node-red",)),
    App("esphome", "ESPHome", "Domotique", ports=(6052,), title=r"esphome", images=("esphome/esphome", "ghcr.io/esphome/esphome")),
    App("homebridge", "Homebridge", "Domotique", ports=(8581,), title=r"homebridge", images=("homebridge/homebridge",)),
    App("zigbee2mqtt", "Zigbee2MQTT", "Domotique", title=r"zigbee2mqtt", images=("koenkk/zigbee2mqtt",)),
    App("influxdb", "InfluxDB", "Monitoring", ports=(8086,), title=r"influxdb", images=("influxdb",)),
    App("alertmanager", "Alertmanager", "Monitoring", ports=(9093,), title=r"alertmanager", images=("prom/alertmanager",)),
    App("node-exporter", "Node Exporter", "Monitoring", ports=(9100,), ui="api", images=("prom/node-exporter",)),
    App("kibana", "Kibana", "Monitoring", ports=(5601,), title=r"kibana", images=("kibana", "docker.elastic.co/kibana/kibana")),
    App("rabbitmq", "RabbitMQ", CAT_INFRA, ports=(15672,), title=r"rabbitmq", images=("rabbitmq",)),
    App("vault", "HashiCorp Vault", CAT_INFRA, ports=(8200,), title=r"^vault", images=("hashicorp/vault", "vault")),
    App("consul", "Consul", CAT_INFRA, ports=(8500,), title=r"consul", images=("hashicorp/consul", "consul")),
    App("crowdsec", "CrowdSec", CAT_SECURITY, title=r"crowdsec", images=("crowdsecurity/crowdsec",), connector="crowdsec"),
    App("technitium", "Technitium DNS", CAT_NETWORK, ports=(5380,), title=r"technitium", images=("technitium/dns-server",), connector="technitium"),
    # The other DNS servers have no page and share port 53, which names none of them: image or process only
    App("bind9", "BIND", CAT_NETWORK, ui="none", images=("bind9", "sameersbn/bind"), proc=r"^named$", connector="dns-agent"),
    App("unbound", "Unbound", CAT_NETWORK, ui="none", images=("unbound", "mvance/unbound-rpi"), proc=r"^unbound$", connector="dns-agent"),
    App("coredns", "CoreDNS", CAT_NETWORK, ui="none", images=("coredns",), proc=r"^coredns$", connector="dns-agent"),
    App("headscale", "Headscale", CAT_NETWORK, title=r"headscale", images=("headscale/headscale",), connector="tailscale"),
    App("nut", "NUT (onduleur)", CAT_SYSTEM, ports=(3493,), ui="api", images=("upshift/nut-upsd", "instantlinux/nut-upsd"), connector="nut"),
    App("cockpit", "Cockpit", CAT_SYSTEM, title=r"cockpit|^login - .*\bcockpit", fp=r"cockpit"),
    App("openwrt", "OpenWrt (LuCI)", CAT_NETWORK, title=r"luci|openwrt", host=r"^openwrt"),
    App("truenas", "TrueNAS", CAT_FILES, title=r"truenas", host=r"^(truenas|freenas)", connector="truenas"),
    App("pfsense", "pfSense", CAT_NETWORK, title=r"pfsense", host=r"^pfsense"),
    App("opnsense", "OPNsense", CAT_NETWORK, title=r"opnsense", host=r"^opnsense", connector="opnsense"),
    # Agents: they report to a hub and answer on a port without a page; seen by their image, process or port
    App("dozzle-agent", "Dozzle (agent)", "Monitoring", ui="none", ports=(7007,), images=("amir20/dozzle",), inner=(7007,), agent_of="dozzle"),
    App("beszel-agent", "Beszel (agent)", "Monitoring", ui="none", ports=(45876,), images=("henrygd/beszel-agent",), proc=r"^beszel-agent", agent_of="beszel"),
    App("arcane-agent", "Arcane (agent)", CAT_INFRA, ui="none", ports=(3553,), images=("ghcr.io/getarcaneapp/agent",), agent_of="arcane"),
    App("hawser", "Hawser (agent Dockhand)", CAT_INFRA, ui="none", images=("ghcr.io/finsys/hawser",), proc=r"^hawser", agent_of="dockhand"),  # 2376 is Docker's TLS port: not distinctive
    App("portainer-agent", "Portainer (agent)", CAT_INFRA, ui="none", images=("portainer/agent",), agent_of="portainer"),  # 9001 is also MinIO's console
    App("munin-node", "Munin (node)", "Monitoring", ui="none", ports=(4949,), proc=r"munin"),   # reports to a Munin master, which MyServices does not read
    App("vmagent", "vmagent", "Monitoring", ui="api", ports=(8429,), images=("victoriametrics/vmagent",)),
    # Seen on real installs, without a connector
    App("arcane", "Arcane", CAT_INFRA, ports=(3552,), title=r"^arcane", connector="arcane"),
    App("glances", "Glances", "Monitoring", ports=(61208,), title=r"^glances", proc=r"^glances", connector="glances"),
    App("cadvisor", "cAdvisor", "Monitoring", title=r"^cadvisor", images=("gcr.io/cadvisor/cadvisor",)),
    App("victoriametrics", "VictoriaMetrics", "Monitoring", ports=(8428,), title=r"victoriametrics", images=("victoriametrics/victoria-metrics",)),
    App("tautulli", "Tautulli", CAT_MEDIA, ports=(8181,), title=r"^tautulli", connector="tautulli"),
    App("searxng", "SearXNG", "Dev / automatisation", title=r"searxng", images=("searxng/searxng",)),
    App("opengist", "Opengist", "Outils", ports=(6157,), title=r"opengist", images=("ghcr.io/thomiceli/opengist",)),
    App("sshwifty", "Sshwifty", "Bureau distant", title=r"sshwifty", images=("niruix/sshwifty",)),
    App("wallabag", "wallabag", CAT_WEB, title=r"wallabag", images=("wallabag/wallabag",)),
    App("convertx", "ConvertX", CAT_FILES, title=r"^convertx", images=("ghcr.io/c4illin/convertx",)),
    App("wazuh", "Wazuh", CAT_SECURITY, ports=(55000,), title=r"wazuh", connector="wazuh", api="https://{ip}:55000"),
    App("wazuh-dashboard", "Wazuh (tableau de bord)", CAT_SECURITY, images=("wazuh/wazuh-dashboard", "wazuh/wazuh-indexer")),
    App("anubis", "Anubis", CAT_SECURITY, title=r"making sure you're not a bot", images=("ghcr.io/techarohq/anubis",), proc=r"^anubis$"),
    App("adguardhome-sync", "AdGuard Home Sync", CAT_NETWORK, ui="api", images=("ghcr.io/bakito/adguardhome-sync",)),
    App("mcpo", "mcpo (MCP to OpenAPI)", "IA", ui="api", images=("ghcr.io/open-webui/mcpo",)),
    App("pulse", "Pulse", "Monitoring", ports=(7655,), title=r"^pulse\b", connector="pulse"),
    App("pulse-agent", "Pulse (agent)", "Monitoring", ui="none", images=("rcourtman/pulse-docker-agent", "ghcr.io/rcourtman/pulse-agent"),
        proc=r"^pulse-(agent|docker-agent|host-agent|sensor-proxy)", agent_of="pulse"),
    App("gpuviewr", "GpuViewR", "IA", title=r"^gpuviewr", connector="gpuviewr"),
    App("patchmon", "PatchMon", "Monitoring", title=r"^patchmon\b"),
    App("patchmon-agent", "PatchMon (agent)", "Monitoring", ui="none", proc=r"^patchmon-agent", agent_of="patchmon"),   # outbound to its server: no port
    App("gpuviewr-agent", "GpuViewR (agent)", "IA", ui="none", images=("ghcr.io/erreur32/gpuviewr-agent",), agent_of="gpuviewr"),   # outbound WebSocket: no port
    App("netalertx", "NetAlertX", CAT_NETWORK, ports=(20211, 20212), title=r"netalert", connector="netalertx", api="http://{ip}:20212"),
    App("speedtest-tracker", "Speedtest Tracker", CAT_NETWORK, title=r"speedtest tracker", connector="speedtest-tracker"),
    App("openspeedtest", "OpenSpeedTest", CAT_NETWORK, title=r"openspeedtest", images=("openspeedtest/latest",)),   # static page, nothing to read
    App("umami", "Umami", CAT_WEB, title=r"^umami\b", connector="umami"),
    # Seen on real installs without a match (2026-12-05): by image, page title, the title the image declares, or the container's own name
    App("actual", "Actual Budget", "Outils", title=r"^actual\b", images=("actualbudget/actual-server",)),
    App("comfyui", "ComfyUI", "IA", title=r"^comfyui", images=("yanwk/comfyui-boot", "comfyanonymous/comfyui")),
    App("kokoro", "Kokoro TTS", "IA", ui="api", title=r"^kokoro", images=("ghcr.io/remsky/kokoro-fastapi-cpu", "ghcr.io/remsky/kokoro-fastapi-gpu")),
    App("youtubedl-material", "YoutubeDL-Material", CAT_MEDIA, title=r"youtubedl-material", images=("tzahi12345/youtubedl-material",)),
    App("networking-toolbox", "Networking Toolbox", "Outils", title=r"networking toolbox", images=("lissy93/networking-toolbox",)),
    App("nextexplorer", "NextExplorer", CAT_FILES, title=r"^nextexplorer", images=("nxzai/explorer",)),
    App("myservices", "MyServices", "Monitoring", title=r"^myservices\b", images=("ghcr.io/erreur32/myservices",)),
    App("banviewr", "BanviewR", CAT_SECURITY, title=r"^banviewr", images=("ghcr.io/erreur32/banviewr",), connector="banviewr"),
    App("topviewr", "TopviewR", "Monitoring", title=r"^topviewr", images=("ghcr.io/erreur32/topviewr",)),
    App("tailscale-node", "Tailscale", CAT_NETWORK, ui="none", images=("tailscale/tailscale",), proc=r"^tailscaled$"),
    App("exim", "Exim", CAT_SYSTEM, ui="none", proc=r"^exim4?$"),
    App("go-hass-agent", "Go Hass Agent", "Domotique", ui="none", proc=r"^go-hass-agent$"),
    App("rybbit", "Rybbit", "Monitoring", title=r"rybbit", connector="rybbit"),
    App("wazuh-agent", "Wazuh (agent)", CAT_SECURITY, ui="none", images=("wazuh/wazuh-agent",), proc=r"^wazuh-(agentd|agent|modulesd|execd|logcollector)", agent_of="wazuh"),
    App("crowdsec-bouncer", "CrowdSec (bouncer)", CAT_SECURITY, ui="none", images=("fbonalair/traefik-crowdsec-bouncer",), proc=r"^crowdsec-\w+-bouncer", agent_of="crowdsec"),
    App("scrutiny", "Scrutiny", "Monitoring", title=r"^scrutiny", images=("ghcr.io/analogj/scrutiny",)),
    App("komodo", "Komodo", CAT_INFRA, ports=(9120,), title=r"^komodo", images=("ghcr.io/moghtech/komodo-core", "ghcr.io/moghtech/komodo")),
    App("komodo-periphery", "Komodo (periphery)", CAT_INFRA, ui="api", ports=(8120,), images=("ghcr.io/moghtech/komodo-periphery",), proc=r"^periphery", agent_of="komodo"),
    App("zabbix", "Zabbix", "Monitoring", title=r"zabbix", images=("zabbix/zabbix-web-nginx-mysql", "zabbix/zabbix-web-nginx-pgsql", "zabbix/zabbix-server-mysql", "zabbix/zabbix-server-pgsql")),
    App("zabbix-agent", "Zabbix (agent)", "Monitoring", ui="none", ports=(10050,), images=("zabbix/zabbix-agent2", "zabbix/zabbix-agent"), proc=r"^zabbix_agent", agent_of="zabbix"),
    App("checkmk", "Checkmk", "Monitoring", title=r"checkmk", images=("checkmk/check-mk-raw", "checkmk/check-mk-cloud")),
    App("checkmk-agent", "Checkmk (agent)", "Monitoring", ui="none", ports=(6556,), proc=r"^cmk-agent-ctl|^check_mk_agent", agent_of="checkmk"),
    App("netdata-child", "Netdata (enfant)", "Monitoring", ui="none", proc=r"^netdata\b"),   # a child streams to a parent; the parent page is Netdata itself
    App("telegraf", "Telegraf", "Monitoring", ui="api", images=("telegraf",), proc=r"^telegraf\b"),
    App("promtail", "Promtail", "Monitoring", ui="api", ports=(9080,), images=("grafana/promtail",), proc=r"^promtail"),
    App("alloy", "Grafana Alloy", "Monitoring", images=("grafana/alloy",), proc=r"^alloy\b"),
    App("ntfy", "ntfy", "Outils", title=r"^ntfy", images=("binwiederhier/ntfy",), connector="ntfy"),
    App("gotify", "Gotify", "Outils", title=r"^gotify", images=("gotify/server",)),
    App("myspeed", "MySpeed", CAT_NETWORK, ports=(5216,), title=r"^myspeed", images=("germannewsmaker/myspeed",)),
    App("readarr", "Readarr", CAT_MEDIA, title=r"^readarr", images=("linuxserver/readarr", "hotio/readarr"), connector="arr"),
    App("whisparr", "Whisparr", CAT_MEDIA, ports=(6969,), title=r"^whisparr", images=("hotio/whisparr", "ghcr.io/hotio/whisparr"), connector="arr"),
    App("deluge", "Deluge", CAT_MEDIA, ports=(8112,), title=r"^deluge", images=("linuxserver/deluge",)),
    App("sabnzbd", "SABnzbd", CAT_MEDIA, title=r"sabnzbd", images=("linuxserver/sabnzbd", "hotio/sabnzbd")),
    App("nzbget", "NZBGet", CAT_MEDIA, ports=(6789,), title=r"nzbget", images=("linuxserver/nzbget", "nzbgetcom/nzbget")),
    App("backrest", "Backrest", CAT_INFRA, ports=(9898,), title=r"^backrest", connector="backrest"),
    App("borgmatic", "borgmatic (Borg)", CAT_INFRA, ui="none", proc=r"^borgmatic", connector="borgmatic"),
    App("duplicati", "Duplicati", CAT_INFRA, title=r"duplicati", images=("linuxserver/duplicati", "duplicati/duplicati")),
    App("kopia", "Kopia", CAT_INFRA, ports=(51515,), title=r"^kopia", images=("kopia/kopia",)),
    App("urbackup", "UrBackup", CAT_INFRA, ports=(55414,), title=r"urbackup", connector="urbackup"),
    App("unraid", "Unraid", CAT_INFRA, title=r"^unraid|unraid webgui", host=r"^unraid", connector="unraid"),
    App("wac", "Windows Admin Center", CAT_INFRA, ports=(6600, 20443), title=r"windows admin center"),
    App("pdm", "Proxmox Datacenter Manager", CAT_INFRA, title=r"proxmox datacenter manager", connector="pdm"),
    App("xen-orchestra", "Xen Orchestra", CAT_INFRA, title=r"xen orchestra", images=("ronivay/xen-orchestra", "ezka77/xen-orchestra-ce")),
    App("libvirt", "KVM / libvirt", CAT_INFRA, ui="none", proc=r"^libvirtd|^virtqemud"),
    App("incus", "Incus", CAT_INFRA, ui="api", proc=r"^incusd"),
    App("lxd", "LXD", CAT_INFRA, ui="api", proc=r"^lxd\b"),
    App("code-server", "code-server", "Dev / automatisation", title=r"code-server", images=("codercom/code-server", "linuxserver/code-server")),
    App("openssh", "OpenSSH", CAT_SYSTEM, ui="none", proc=r"^sshd\b"),
    App("samba", "Samba", CAT_SYSTEM, ui="none", proc=r"^smbd\b"),   # 139 / 445 are Windows too: process only
    # Serveurs web : l'en-tête Server dit ce qui répond, pas l'appli derrière (confiance « possible », jamais prioritaire)
    App("nginx-web", "nginx", CAT_WEB, fp=r"^server: nginx", weak_fp=True),
    App("caddy-web", "Caddy", CAT_WEB, fp=r"^server: caddy", weak_fp=True),
    App("iis-web", "Microsoft IIS", CAT_WEB, fp=r"^server: microsoft-iis", weak_fp=True),
    App("lighttpd-web", "lighttpd", CAT_WEB, fp=r"^server: lighttpd", weak_fp=True),
    App("kestrel-web", "ASP.NET (Kestrel)", CAT_WEB, fp=r"^server: kestrel", weak_fp=True),
)


def _base(image: str) -> str:
    """« docker.io/jc21/nginx-proxy-manager:2.12 » -> « jc21/nginx-proxy-manager »"""
    name = image.split("@")[0]
    if ":" in name.split("/")[-1]:
        name = name.rsplit(":", 1)[0]
    return name.removeprefix("docker.io/").removeprefix("library/")


def images_of(app: App) -> tuple[str, ...]:
    cls = connectors.TYPES.get(app.connector or "")
    return app.images + (tuple(cls.images) if cls else ())


_BY_PORT: dict[int, list[App]] = {}
for _a in APPS:
    for _p in _a.ports:
        _BY_PORT.setdefault(_p, []).append(_a)
_TITLES = [(a, re.compile(a.title, re.I)) for a in APPS if a.title]
_HOSTS = [(a, re.compile(a.host, re.I)) for a in APPS if a.host]
_FPS = [(a, re.compile(a.fp, re.I | re.M)) for a in APPS if a.fp]
_PROCS = [(a, re.compile(a.proc, re.I)) for a in APPS if a.proc]
# Apps told apart by their container port come first: the Dozzle agent shares the Dozzle image
_BY_IMAGE = sorted(APPS, key=lambda a: not a.inner)


def _squash(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


_BY_NAME = {_squash(n): a for a in APPS if not a.agent_of for n in (a.key, a.label)}


def _declared(text: str) -> App | None:
    """The app a container names itself: the title its image declares (org.opencontainers.image.title, « llama.cpp ») matched like a page
    title, or its own name when it is exactly an app's (« umami »). Useful when the image is only an id (built locally, pulled by digest)."""
    for a, rx in _TITLES:
        if rx.search(text):
            return a
    return _BY_NAME.get(_squash(text))


def identify(image: str | None = None, title: str | None = None, port: int | None = None,
             name: str | None = None, fingerprint: str | None = None,
             proc: str | None = None, inner: int | None = None, declared: str | None = None) -> tuple[App, str] | None:
    """(appli, confiance) ou None. Image d'abord (avec le port du conteneur), puis nom du process, puis titre de page, puis empreinte HTTP,
    puis nom DNS de la machine, puis port (seulement s'il est sans ambiguïté). Un simple serveur web reconnu par son en-tête n'est que
    « possible » et cède au port."""
    if image:
        base = _base(image)
        for a in _BY_IMAGE:
            if a.inner and inner not in a.inner:
                continue
            if any(base == i or base.endswith("/" + i) for i in images_of(a)):
                return a, SURE
    if declared and (hit := _declared(declared)):
        return hit, PROBABLE
    if proc:
        for a, rx in _PROCS:
            if rx.search(proc):
                return a, PROBABLE
    if title:
        for a, rx in _TITLES:
            if rx.search(title):
                return a, PROBABLE
    weak = None
    if fingerprint:
        for a, rx in _FPS:
            if rx.search(fingerprint):
                if not a.weak_fp:
                    return a, PROBABLE
                weak = weak or a
    if name:
        for a, rx in _HOSTS:
            if rx.search(name):
                return a, PROBABLE
    if port is not None and len(_BY_PORT.get(port, [])) == 1:
        return _BY_PORT[port][0], POSSIBLE
    return (weak, POSSIBLE) if weak else None


def annotate(row: dict, keep_category: bool = False, app_key: str | None = None) -> None:
    """Ajoute row["app"] ({key, label, confidence, connector}) si l'appli est reconnue, et complète ce qui manque :
    nom « port N » -> nom de l'appli, catégorie « Autre » -> celle de l'appli, interface non sondée -> son type.
    Un simple port (« possible ») ne change rien d'autre que row["app"]. keep_category : catégorie réglée à la main.
    app_key : the app set by hand (services-meta.json « app »), taken as sure and marked « hand »."""
    fp = row.pop("fingerprint", None)
    forced = app_key in _BY_KEY
    hit = (_BY_KEY[app_key], SURE) if forced else _found(row, fp)
    if hit is None:
        return
    app, how = hit
    row["app"] = {"key": app.key, "label": app.label, "confidence": how, "connector": app.connector,
                  **({"agent_of": _BY_KEY[app.agent_of].label, "hub": app.agent_of} if app.agent_of else {}), **({"hand": True} if forced else {})}
    if how != POSSIBLE:
        _complete(row, app, keep_category)


def _found(row: dict, fp: str | None) -> tuple[App, str] | None:
    """The app a row's own clues name: image, page, port, fingerprint, program; for a container, then what it says of itself."""
    s = row.get("service") or {}
    proc = s.get("name") if s.get("kind") == "process" else None
    hit = identify(image=s.get("image"), title=row.get("page_title"), port=row.get("port"), fingerprint=fp, proc=proc, inner=s.get("inner"))
    if hit is None and s.get("kind") == "docker":   # nothing else said it: what the container says of itself
        hit = identify(declared=s.get("title")) or identify(declared=s.get("name"))
    return hit


def _complete(row: dict, app: App, keep_category: bool) -> None:
    """What a probable or sure app fills in: category « Autre », web interface not probed, name « port N »."""
    if not keep_category and row.get("category") == "Autre":
        row["category"] = app.category
    if row.get("web") is None:
        row["web"] = app.ui
    if row.get("name") == f"port {row.get('port')}":
        row["name"] = app.label


# Services Windows (nom ou nom affiché) qui révèlent une appli installée sur un PC lu par l'agent : (regex, clé de l'appli)
WINDOWS_SERVICES: tuple[tuple[str, str], ...] = (
    (r"plex media server|plexupdateservice", "plex"), (r"adguard ?home", "adguard"), (r"jellyfin", "jellyfin"), (r"^sonarr|\bsonarr\b", "sonarr"),
    (r"^radarr|\bradarr\b", "radarr"), (r"^prowlarr", "prowlarr"), (r"^lidarr", "lidarr"), (r"syncthing", "syncthing"), (r"^grafana", "grafana"),
    (r"^prometheus", "prometheus"), (r"netdata", "netdata"), (r"home ?assistant", "homeassistant"), (r"veeam backup service|veeamdeploymentservice", "veeam"),
    (r"portainer", "portainer"), (r"uptime ?kuma", "uptime-kuma"), (r"frigate", "frigate"), (r"crowdsec", "crowdsec"), (r"servermanagementgateway|windows admin center", "wac"),
)
WEB_PORTS = {"adguard": 3000, "plex": 32400, "jellyfin": 8096, "grafana": 3000, "prometheus": 9090, "sonarr": 8989, "radarr": 7878, "uptime-kuma": 3001}   # port web par défaut quand l'appli n'en déclare pas
_WIN = [(re.compile(rx, re.I), key) for rx, key in WINDOWS_SERVICES]
_BY_KEY = {a.key: a for a in APPS}


def choices() -> list[dict]:
    """The apps a service can be told it runs, by name: [{key, label}]."""
    return sorted(({"key": a.key, "label": a.label} for a in APPS if not a.agent_of), key=lambda a: a["label"].lower())


def apps_from_services(services: list[dict]) -> list[App]:
    """Applis reconnues d'après les services Windows en marche ([{"name", "display"}]), sans doublon, dans l'ordre de la liste."""
    found: dict[str, App] = {}
    for s in services or []:
        text = f"{s.get('name', '')} {s.get('display', '')}"
        for rx, key in _WIN:
            if key not in found and key in _BY_KEY and rx.search(text):
                found[key] = _BY_KEY[key]
    return list(found.values())


def is_linked(ctype: str, ip: str | None, declared: list[dict]) -> bool:
    """A connector of that type is already set for that machine: one of its text settings names the address."""
    return bool(ip) and any(c.get("type") == ctype and ip in " ".join(v for v in c.values() if isinstance(v, str)) for c in declared)


def still_proposed(proposals: list[dict], declared: list[dict]) -> list[dict]:
    """The proposals of the last collection, minus those set since (saved a moment ago): the lists change at once, not at the next run."""
    return [p for p in proposals if not is_linked(p.get("connector") or "", p.get("ip"), declared)]


def propose_windows(ip: str, machine: str | None, apps: list[App], ports: dict, declared: list[dict], with_linked: bool = False) -> list[dict]:
    """Connecteurs à proposer pour les applis vues par les services d'un PC Windows : la même forme que propose(). L'adresse est celle du port
    web connu de l'appli, ou son port par défaut ; une appli qui n'écoute pas là reste proposée (l'utilisateur corrige l'adresse)."""
    out = []
    for a in apps:
        if not a.connector:
            continue
        linked = is_linked(a.connector, ip, declared)
        if linked and not with_linked:
            continue
        port = next((p for p in a.ports if p in ports), None) or WEB_PORTS.get(a.key) or (a.ports[0] if a.ports else None)
        out.append({"connector": a.connector, "label": a.label, "confidence": SURE, "ip": ip, "port": port,
                    "url": f"http://{ip}:{port}" if port else f"http://{ip}", "machine": machine, "service": f"windows:{a.key}", "via": "service Windows",
                    **({"linked": linked} if with_linked else {})})
    return out


def run_state(r: dict) -> tuple[bool | None, str]:
    """Is the app behind this row running? Docker: from `docker ps -a` (« Up 2 days » runs; « Exited (0) 3 weeks ago », « Created »
    do not); a process seen listening runs; else the NPM backend check if any. (None, "") when nothing tells."""
    svc = r.get("service") or {}
    if svc.get("kind") == "docker" and svc.get("state"):
        st = str(svc["state"])
        return st.startswith("Up") and "(Paused)" not in st, st
    if svc.get("kind") == "process":
        return True, ""
    up = (r.get("backend") or {}).get("up")
    return (bool(up), "") if up is not None else (None, "")


def propose(rows: list[dict], declared: list[dict], with_linked: bool = False) -> list[dict]:
    """Un connecteur à proposer par appli reconnue sur une machine, sauf s'il est déjà réglé pour cette
    machine (une instance du même type dont un réglage texte contient son IP). Les plus sûres d'abord.
    with_linked : garde aussi celles déjà reliées, avec « linked » (le tableau des services détectés)."""
    order = {SURE: 0, PROBABLE: 1, POSSIBLE: 2}
    out, seen = [], set()
    # surest first, and for one app on one machine a running container before a stopped one (docker ps -a lists both)
    for r in sorted((r for r in rows if (r.get("app") or {}).get("connector")), key=lambda r: (order[r["app"]["confidence"]], run_state(r)[0] is False)):
        ctype, ip = r["app"]["connector"], r.get("ip")
        if not ip or (ctype, ip) in seen:
            continue
        seen.add((ctype, ip))
        linked = is_linked(ctype, ip, declared)
        if linked and not with_linked:
            continue
        scheme = r.get("web_scheme") or r.get("scheme") or "http"
        api = _BY_KEY[r["app"]["key"]].api.format(ip=ip) if r["app"]["key"] in _BY_KEY else ""
        url = api or f"{scheme}://{ip}:{r.get('port')}"
        running, state = run_state(r)
        out.append({"connector": ctype, "label": r["app"]["label"], "confidence": r["app"]["confidence"],
                    "ip": ip, "port": urllib.parse.urlsplit(url).port, "url": url,
                    "machine": r.get("machine"), "service": r.get("id"), "running": running, "state": state,
                    **({"linked": linked} if with_linked else {})})
    return out
