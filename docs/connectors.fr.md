<p><a href="connectors.md">English</a> · <b>Français</b> · <a href="../README.fr.md">Retour au README</a></p>

# Connecteurs (plus de 80)

Un connecteur laisse MyServices lire un outil par son API, **en lecture seule** : donnez-lui une clé ou un compte qui ne peut rien modifier. Sources de données › Connecteurs › Mes connecteurs les liste, teste chacun (bouton **Tester**) et montre ce que la dernière collecte a lu. La sous-page **Détectés à relier** propose ceux qu'il a reconnus sur votre réseau, avec le formulaire déjà rempli ; **Lus par Agents et SSH** liste les outils qu'une machine suivie donne déjà.

| Famille | Connecteurs |
|---|---|
| **Web et proxys** | **Nginx Proxy Manager**, **Web-Check**, Traefik, Caddy, Apache (mod_status) |
| **Applis** | **Home Assistant**, **Netatmo**, **Tapo**, **Nextcloud**, Jellyfin, **Tautulli**, Overseerr / Jellyseerr, Sonarr / Radarr / Prowlarr…, Bazarr, qBittorrent, Transmission, ntfy |
| **DNS** | **AdGuard Home**, **Cloudflare**, Pi-hole, Technitium DNS, DNS local par l'agent (AdGuard Home, Pi-hole, dnsmasq, Unbound, BIND, CoreDNS) |
| **Supervision** | **Beszel**, **Uptime Kuma**, **Dozzle**, **Glances**, **LogviewR**, Prometheus, Healthchecks, Netdata, Pulse, **Speedtest Tracker**, Webmin, Umami, **Rybbit** |
| **Réseau** | **MynetworK** (UniFi et Freebox par lui), **UniFi Network** (direct), Tailscale / Headscale, OPNsense, NetAlertX, Box internet (UPnP IGD), FRITZ!Box, SFR Box, Livebox, Vodafone Station, Sagemcom F@st, Bbox, Swisscom Internet-Box, Compal Connect Box, Telekom Speedport, Technicolor Homeware, T-Mobile Home Internet, Hitron CODA, Verizon Fios, Arris SURFboard, Virgin Media Hub 5 / Ziggo SmartWifi, OpenWrt, MikroTik RouterOS, Asus (AsusWRT / Merlin), TP-Link Archer (ces quatre routeurs : pas encore testés sur un vrai routeur) |
| **Sécurité** | **Wazuh**, CrowdSec, BanviewR (Fail2ban : bannissements, statistiques sur 30 jours, pare-feu et ensembles ipset, ses propres alertes ; après la 0.74.1, son bilan du jour et les adresses bientôt bannies) |
| **Virtualisation et conteneurs** | **Dockhand**, Proxmox VE, Proxmox Datacenter Manager, VMware vCenter, VMware ESXi (sans vCenter), Portainer, Arcane, Unraid |
| **Stockage et sauvegardes** | Proxmox Backup Server, Veeam Backup & Replication, Veeam pour Microsoft 365, Backrest, borgmatic, UrBackup, TrueNAS, Synology DSM, dossier distant (FTP, FTPS, Samba) |
| **Énergie** | Onduleur (NUT) |
| **IA** | **Hermes Agent**, **GpuViewR**, **Ollama**, llama.cpp, **Open WebUI**, API compatible OpenAI (vLLM, LM Studio, LocalAI, KoboldCpp, LiteLLM) |
| **Vidéo et caméras** | **Frigate**, Shinobi, Reolink, ONVIF (la plupart des caméras IP), go2rtc, MediaMTX, Owncast |
| **Canaux** | Discord, Telegram (les webhooks se règlent dans Notifications, voir [Alertes](alerts.fr.md)) |

> **En gras : utilisés tous les jours sur le réseau de l'auteur.** Les autres ont été écrits d'après la documentation de chaque service et
> **essayés seulement contre des serveurs simulés** : ils devraient marcher, mais la plupart n'ont pas encore rencontré une vraie installation
> (Proxmox et Veeam attendent un testeur). Synology DSM a été confirmé par un utilisateur sous DSM 7.1 (ses tâches Hyper Backup restent à
> confirmer). Si l'un ne correspond pas à votre vrai service, dites-le dans une issue.

Écrire un connecteur : [CONNECTEURS.md](CONNECTEURS.md). Idées d'autres connecteurs : [IDEES-CONNECTEURS.md](IDEES-CONNECTEURS.md).
