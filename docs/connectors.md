<p><b>English</b> · <a href="connectors.fr.md">Français</a> · <a href="../README.md">Back to the README</a></p>

# Connectors (more than 80)

A connector lets MyServices read a tool through its API, **read-only**: give it a key or account that cannot change anything. Data sources › Connectors › My connectors lists them, tests each (button **Test**), and shows what the last collection read. The **Found, to link** sub-page proposes the ones it recognised on your network, with the form already filled; **Read by agents and SSH** lists the tools a followed machine already gives.

| Family | Connectors |
|---|---|
| **Web and proxies** | **Nginx Proxy Manager**, **Web-Check**, Traefik, Caddy, Apache (mod_status) |
| **Apps** | **Home Assistant**, **Netatmo**, **Tapo**, **Nextcloud**, Jellyfin, **Tautulli**, Overseerr / Jellyseerr, Sonarr / Radarr / Prowlarr…, Bazarr, qBittorrent, Transmission, ntfy |
| **DNS** | **AdGuard Home**, **Cloudflare**, Pi-hole, Technitium DNS, Local DNS through the agent (AdGuard Home, Pi-hole, dnsmasq, Unbound, BIND, CoreDNS) |
| **Monitoring** | **Beszel**, **Uptime Kuma**, **Dozzle**, **Glances**, **LogviewR**, Prometheus, Healthchecks, Netdata, Pulse, **Speedtest Tracker**, Webmin, Umami, **Rybbit** |
| **Network** | **MynetworK** (UniFi and Freebox through it), **UniFi Network** (direct), Tailscale / Headscale, OPNsense, NetAlertX, Internet box (UPnP IGD), FRITZ!Box, SFR Box, Livebox, Vodafone Station, Sagemcom F@st, Bbox, Swisscom Internet-Box, Compal Connect Box, Telekom Speedport, Technicolor Homeware, T-Mobile Home Internet, Hitron CODA, Verizon Fios, Arris SURFboard, Virgin Media Hub 5 / Ziggo SmartWifi, OpenWrt, MikroTik RouterOS, Asus (AsusWRT / Merlin), TP-Link Archer (these four routers: not tested on a real router yet) |
| **Security** | **Wazuh**, CrowdSec, BanviewR (Fail2ban: bans, 30-day statistics, firewall and ipset sets, its own alerts; after 0.74.1, its verdict of the day and the addresses about to be banned) |
| **Virtualization and containers** | **Dockhand**, Proxmox VE, Proxmox Datacenter Manager, VMware vCenter, VMware ESXi (without vCenter), Portainer, Arcane, Unraid |
| **Storage and backups** | Proxmox Backup Server, Veeam Backup & Replication, Veeam for Microsoft 365, Backrest, borgmatic, UrBackup, TrueNAS, Synology DSM, remote folder (FTP, FTPS, Samba) |
| **Power** | UPS (NUT) |
| **AI** | **Hermes Agent**, **GpuViewR**, **Ollama**, llama.cpp, **Open WebUI**, OpenAI-compatible API (vLLM, LM Studio, LocalAI, KoboldCpp, LiteLLM) |
| **Video and cameras** | **Frigate**, Shinobi, Reolink, ONVIF (most IP cameras), go2rtc, MediaMTX, Owncast |
| **Channels** | Discord, Telegram (webhooks are set in Notifications, see [Alerts](alerts.md)) |

> **In bold: used every day on the author's own network.** The others were written from each service's documentation and **tried against
> simulated servers only**: they should work, but most have not met a real installation yet (Proxmox and Veeam are waiting for a tester).
> Synology DSM was confirmed by a user on DSM 7.1 (its Hyper Backup tasks are still to confirm). If one does not match your real service,
> please say so in an issue.

Writing a connector: [CONNECTEURS.md](CONNECTEURS.md) (in French). Ideas for more: [IDEES-CONNECTEURS.md](IDEES-CONNECTEURS.md).
