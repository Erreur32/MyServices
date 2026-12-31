// Icônes des applis reconnues (copiées de MynetworK, public/svg) : seulement celles que le scan sait nommer.
// Les machines portent le nom lisible de l'appli (« Proxmox VE »), pas sa clé : la table part du nom.
const FILES: Record<string, string> = {
  "nginx proxy manager": "nginx-proxy-manager", "adguard home": "adguard-home", beszel: "beszel", "uptime kuma": "uptime-kuma",
  dozzle: "dozzle", docker: "docker", nginx: "nginx", apache: "apache", anubis: "anubis", caddy: "caddy", traefik: "traefik", syncthing: "syncthing", grafana: "grafana", plex: "plex",
  "home assistant": "home-assistant", "proxmox ve": "proxmox", proxmox: "proxmox", unifi: "unifi",
  "proxmox backup server": "proxmox", "proxmox backup": "proxmox", dockhand: "dockhand", logviewr: "logviewr", banviewr: "banviewr", mynetwork: "mynetwork",
  frigate: "frigate", opnsense: "opnsense", "pi-hole": "pihole", pihole: "pihole", portainer: "portainer", truenas: "truenas", "synology dsm": "synology", synology: "synology",
  "unifi network": "unifi", sonarr: "sonarr", radarr: "radarr", "sonarr / radarr / prowlarr…": "sonarr", tailscale: "tailscale", "tailscale / headscale": "tailscale",
  jellyfin: "jellyfin", netatmo: "netatmo", tapo: "tapo", netdata: "netdata", prometheus: "prometheus",
  "web-check": "web-check", webcheck: "web-check", veeam: "veeam", "veeam backup & replication": "veeam",
  "windows admin center": "windows-admin-center.png", "vmware vcenter": "vcenter", vcenter: "vcenter", "vmware esxi": "vmware-esxi", esxi: "vmware-esxi", vmware: "vmware-esxi",
  cloudflare: "cloudflare", nextcloud: "nextcloud", freebox: "freebox", "box internet (upnp igd)": "upnp-box", openwrt: "openwrt", "mikrotik routeros": "mikrotik", "routeur asus (asuswrt / merlin)": "upnp-box", "tp-link archer (routeur)": "tp-link", "fritz!box": "fritzbox", "sfr box": "sfrbox", livebox: "livebox", "vodafone station": "vodafone-station", "sagemcom f@st": "sagemcom-fast", "bbox bouygues": "bbox", "swisscom internet-box": "swisscom-box", "compal connect box": "connect-box", "virgin media hub 5 / ziggo smartwifi": "connect-box", "telekom speedport": "speedport", "passerelle technicolor (homeware)": "technicolor-gateway", "t-mobile home internet": "tmobile-home-internet", "hitron coda": "hitron-coda", "verizon fios router": "verizon-fios", "arris surfboard": "arris-surfboard", healthchecks: "healthchecks", crowdsec: "crowdsec", "technitium dns": "technitium", technitium: "technitium",
  "onduleur (nut)": "nut", nut: "nut", "network ups tools": "nut", "western digital": "wd", "wd my cloud": "wd", mycloud: "wd",
  pulse: "pulse", "pulse (agent)": "pulse", arcane: "arcane", "arcane (agent)": "arcane", glances: "glances", gpuviewr: "gpuviewr.png", "gpuviewr (agent)": "gpuviewr.png",   // GpuViewR's own favicon
  netalertx: "netalertx", "speedtest tracker": "speedtest-tracker", openspeedtest: "openspeedtest", umami: "umami", rybbit: "rybbit",
  wazuh: "wazuh", "wazuh (agent)": "wazuh", "wazuh (tableau de bord)": "wazuh", webmin: "webmin", tautulli: "tautulli", scrutiny: "scrutiny",
  zabbix: "zabbix", "zabbix (agent)": "zabbix", checkmk: "checkmk", "checkmk (agent)": "checkmk", searxng: "searxng", victoriametrics: "victoriametrics",
  wallabag: "wallabag", ntfy: "ntfy", myspeed: "myspeed", "dozzle (agent)": "dozzle", "beszel (agent)": "beszel", "portainer (agent)": "portainer",
  "hawser (agent dockhand)": "dockhand", "crowdsec (bouncer)": "crowdsec", "netdata (enfant)": "netdata",
  qbittorrent: "qbittorrent", transmission: "transmission", bazarr: "bazarr", "overseerr / jellyseerr": "overseerr", overseerr: "overseerr", jellyseerr: "jellyseerr", lidarr: "lidarr", prowlarr: "prowlarr",
  readarr: "readarr", whisparr: "whisparr", deluge: "deluge", sabnzbd: "sabnzbd", nzbget: "nzbget",
  backrest: "backrest", "borgmatic (borg)": "borg", borgmatic: "borg", borg: "borg", urbackup: "urbackup", duplicati: "duplicati", kopia: "kopia",
  "veeam backup for microsoft 365": "veeam", "veeam agent": "veeam", "sauvegarde windows server": "hyper-v",
  unraid: "unraid", "proxmox datacenter manager": "proxmox", "xen orchestra": "xen-orchestra", "kvm / libvirt": "kvm", libvirt: "kvm",
  incus: "incus", lxd: "lxd", virtualbox: "virtualbox", "hyper-v": "hyper-v",
  ollama: "ollama", "llama.cpp": "llama-cpp", "hermes agent": "hermes-agent", hermes: "hermes-agent",
  "open webui": "open-webui", vllm: "vllm", localai: "localai", "api compatible openai": "openai", "lm studio": "openai", litellm: "openai", koboldcpp: "openai",
  shinobi: "shinobi.png", reolink: "reolink", onvif: "onvif", go2rtc: "go2rtc.png", owncast: "owncast", zoneminder: "zoneminder.png", motioneye: "motioneye", "agent dvr": "agent-dvr.png",
  scrypted: "scrypted.png", "kerberos.io": "kerberos", kerberos: "kerberos", restreamer: "restreamer",
};

/** File of public/icons: SVG by default, or the given name when it has its own extension (a PNG favicon) */
const iconUrl = (f: string) => `${import.meta.env.BASE_URL}icons/${f.includes(".") ? f : `${f}.svg`}`;

// Whole names only, for the same reason as DNS_HOSTS below: « Exim », « Vault » or « Samba » inside another name would give the wrong logo
const EXACT: Record<string, string> = {
  "node exporter": "prometheus", alertmanager: "alertmanager", cadvisor: "cadvisor.png", "munin (node)": "munin", telegraf: "influxdb", promtail: "loki", "grafana alloy": "alloy", kibana: "kibana", vmagent: "victoriametrics",
  patchmon: "patchmon", "patchmon (agent)": "patchmon", topviewr: "topviewr", myservices: "myservices", influxdb: "influxdb", rabbitmq: "rabbitmq", consul: "consul", "hashicorp vault": "vault",
  "go hass agent": "go-hass-agent.png", "node-red": "nodered", esphome: "esphome", homebridge: "homebridge", zigbee2mqtt: "zigbee2mqtt",
  exim: "exim.png", openssh: "ssh", samba: "samba", pfsense: "pfsense", "openwrt (luci)": "openwrt", unbound: "unbound", coredns: "coredns", headscale: "headscale", "microsoft iis": "windows-server",
  gitea: "gitea", gitlab: "gitlab", vaultwarden: "vaultwarden", immich: "immich", "paperless-ngx": "paperless-ngx", navidrome: "navidrome", audiobookshelf: "audiobookshelf", "actual budget": "actual-budget", comfyui: "comfyui",
};

/** Adresse de l'icône de la première appli reconnue qui en a une, sinon null */
export function appIcon(apps: readonly string[] | undefined): string | null {
  for (const a of apps ?? []) {
    const f = FILES[a.toLowerCase()] ?? EXACT[a.toLowerCase()];
    if (f) return iconUrl(f);
  }
  return null;
}

/** Logos of the programs installed by hand, by the key of the catalog (TOOLS of msv/collect/installed.py); an agent carries the logo of its server */
const TOOLS: Record<string, string> = {
  croc: "croc.png", "beszel-agent": "beszel", hawser: "dockhand", "patchmon-agent": "patchmon", "pulse-agent": "pulse", ollama: "ollama", uv: "uv", "yt-dlp": "yt-dlp.png", herdr: "herdr",
  superfile: "superfile", yazi: "yazi.png", llmfit: "llmfit", starship: "starship", zellij: "zellij.png", nnn: "nnn.png", sshm: "sshm.png", "docker-compose": "docker", "go-hass-agent": "go-hass-agent.png",
};

/** Logo of a program installed by hand: by its key, else by its whole name (a program an admin added); null without one */
export const toolIcon = (t: { key: string; label: string }): string | null => (TOOLS[t.key] ? iconUrl(TOOLS[t.key]) : appIcon([t.label]));

// Kept apart from FILES: appIconByText looks for these names inside any text, and a short one like « OVH » would catch a service's name
const DNS_HOSTS: Record<string, string> = { Cloudflare: "cloudflare", OVH: "ovh", Hostinger: "hostinger", GoDaddy: "godaddy", Namecheap: "namecheap", DigitalOcean: "digitalocean", Hetzner: "hetzner",
  IONOS: "ionos", "AWS Route 53": "aws-route53", "Google Cloud": "google-cloud", Scaleway: "scaleway", Infomaniak: "infomaniak", Porkbun: "porkbun", Vultr: "vultr" };

/** Logo of a DNS host named by the collection (msv/collect/dns_zones.py), null without one */
export const dnsHostIcon = (name: string): string | null => (DNS_HOSTS[name] ? iconUrl(DNS_HOSTS[name]) : null);

/** Photos of the devices MynetworK knows by model (copied from it): the Freebox Ultra, Pop and Revolution, and the UniFi access points.
 *  « Freebox v9 » is the Ultra and « v6 » the Revolution (the name MynetworK reads from the box); null when the model has no photo. */
const MODELS: [RegExp, string][] = [
  [/freebox.?(ultra|v9)/i, "freebox-ultra.png"], [/freebox.?(revolution|v6)/i, "freebox-revolution.png"], [/freebox.?pop/i, "freebox-pop.png"],
  [/\bunifi[\s-]?ap\b|\buap-|\bu[67][a-z0-9-]*\b|nanohd|nanolite/i, "unifi-ap.png"],
  // Without a photo of its own: the Pop is also « v8 », any other Freebox (Delta, « v7 ») gets the Freebox logo; the other UniFi devices
  // (gateways UDM / UCG / USG / UXG / UDR, switches USW, UNVR, UCK…) get the UniFi logo
  [/freebox.?v8/i, "freebox-pop.png"], [/freebox/i, "freebox.svg"],
  [/^(udm|ucg|usg|uxg|udr|usw|usp|unvr|uck|uacc|ucp)/i, "unifi.svg"],
];
export function modelIcon(model?: string | null): string | null {
  const hit = model ? MODELS.find(([rx]) => rx.test(model)) : undefined;
  return hit ? iconUrl(hit[1]) : null;
}

const squash = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Icône d'après un texte libre (nom ou rôle d'une machine : « homeassistant », « Proxmox VE »…) ; null si rien ne correspond */
export function appIconByText(...texts: (string | undefined | null)[]): string | null {
  const hay = texts.filter(Boolean).map((t) => squash(t!)).join(" ");
  if (!hay) return null;
  for (const [name, file] of Object.entries(FILES)) if (hay.includes(squash(name))) return iconUrl(file);
  return null;
}

const KIND_ICON: Record<string, string> = { docker: "docker", apache: "apache", nginx: "nginx" };

/** Logos of programs known only by the name of their process, whole name: vmms is Hyper-V's own service, spiceproxy and pveproxy are Proxmox's */
const PROCESS: [RegExp, string][] = [
  [/^(node|nodejs)$/i, "nodejs"], [/^python[\d.]*$/i, "python"], [/^croc$/i, "croc.png"], [/^ttyd$/i, "ttyd.png"], [/^(vmms|vmwp|vmcompute)$/i, "hyper-v"], [/^anydesk$/i, "anydesk"],
  [/^(spiceproxy|pveproxy|pvedaemon)\b/i, "proxmox"], [/^smtpd$/i, "postfix"], [/^unpoller$/i, "unifi"], [/^(system|svchost|lsass|services|wininit|spoolsv)$/i, "windows-11"],
];
function processIcon(s?: { name?: string; kind?: string } | null): string | null {
  const name = s?.kind === "process" ? s.name ?? "" : "";
  const hit = PROCESS.find(([rx]) => rx.test(name));
  return hit ? iconUrl(hit[1]) : null;
}

/** Logo du service d'une ligne : l'appli reconnue, sinon d'après le nom ou l'image (« jc21/nginx-proxy-manager »), sinon le type (Docker, Apache) ; null si aucun */
/** The icon the collection read on a service, served by the API */
export const faviconUrl = (file: string) => `${import.meta.env.BASE_URL}api/v1/favicon/${file}`;

export function serviceIcon(r: { app?: { label: string } | null; service?: { name?: string; image?: string; kind?: string } | null; favicon?: string }): string | null {
  const s = r.service;
  const kind = s?.kind && KIND_ICON[s.kind] ? `${import.meta.env.BASE_URL}icons/${KIND_ICON[s.kind]}.svg` : null;
  const favicon = r.favicon ? faviconUrl(r.favicon) : null;
  return appIcon(r.app ? [r.app.label] : undefined) ?? appIconByText(s?.name, s?.image) ?? favicon ?? processIcon(s) ?? kind;   // the icon a site gives says more than « Python »
}
