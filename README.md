<p align="center"><b>English</b> · <a href="README.fr.md">Français</a></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.png">
    <img src="docs/logo-light.png" alt="MyServices" width="380">
  </picture>
</p>

<p align="center">
  <b>Every service and machine on your network, on one read-only page.</b><br>
  <sub>It builds on the tools you already run, without replacing them or ever writing to them.<br>
  Where none of them covers a machine, MyServices reads it directly: over SSH, through its Windows agent, or via the app's own API.</sub>
</p>

<p align="center">
  <a href="https://github.com/Erreur32/MyServices/releases/latest"><img alt="Version" src="https://img.shields.io/github/v/release/Erreur32/MyServices?label=version&color=3da9fc"></a>
  <img alt="Stage" src="https://img.shields.io/badge/stage-young%20but%20working-f59e0b">
  <img alt="Read-only" src="https://img.shields.io/badge/access-read--only-22c55e">
  <a href="https://github.com/Erreur32/MyServices/pkgs/container/myservices"><img alt="Docker image" src="https://img.shields.io/badge/image-ghcr.io%2Ferreur32%2Fmyservices-2496ED?logo=docker&logoColor=white"></a>
  <img alt="Architectures" src="https://img.shields.io/badge/arch-amd64%20%7C%20arm64-555">
  <a href="https://github.com/Erreur32/MyServices/actions/workflows/docker-publish.yml"><img alt="Tests and Docker image" src="https://github.com/Erreur32/MyServices/actions/workflows/docker-publish.yml/badge.svg"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/Erreur32/MyServices"><img alt="OpenSSF Scorecard" src="https://api.scorecard.dev/projects/github.com/Erreur32/MyServices/badge"></a>
</p>

<p align="center">
  <img src="docs/screenshot-machines.png" alt="MyServices, All machines page with the side menu: every machine with its sources, system, services, health, CPU, memory, disk, GPU and uptime (domain names and public address blurred)" width="900"><br>
  <sub>Machines › All machines: every machine of the network at a glance, whatever tool reads it (domain names and public address blurred).</sub>
</p>

<p align="center">
  <img src="docs/screenshot-history.png" alt="MyServices, Home › Events page: events over 24 hours (domain names and public address blurred)" width="900"><br>
  <sub>Home › Events: what fell, came back, appeared or disappeared (domain names and public address blurred).</sub>
</p>

> ## Young, but it works
>
> MyServices is a **young project (`0.x`) that already does its job**: it reads your machines and services, shows their state on one page,
> keeps a history and raises alerts. It is now open to everyone, and it **still moves fast**: screens, settings and stored data can change
> between versions.
>
> - **What is solid**: the core (collection, health, history, alerts, accounts, API and MCP) and the connectors used every day on the
>   author's own network (about 25 of them, [in bold in the table](#connectors)).
> - **What is less tested**: the other connectors were written from each service's documentation and tried against simulated servers only,
>   so they may not match every version or setup; the same goes for the Windows agent (one PC so far). The [table of connectors](#connectors)
>   below says which is which. If one does not match your real service, please tell us.
> - **It only ever reads** your machines, so trying it carries little risk. Back up `config/` and `data/` before each update, and keep it on
>   your local network (never exposed directly to the Internet).
> - **Feedback is welcome**: [questions and ideas](https://github.com/Erreur32/MyServices/discussions), bug reports and connector requests
>   (see below). Pull requests are not handled yet.
>
> Every version is tagged and published as a Docker image. Numbers stay **below 2.0.0** until the project is declared stable (`0.68.1`, `0.68.2`…).
> Details: [CHANGELOG.md](CHANGELOG.md) (always in English) · [RELEASE-NOTES.md](RELEASE-NOTES.md) (in English).

## Local only, private by design

**All your data stays on your own machine.** No cloud, no subscription, no account with us, no telemetry. MyServices sends nothing about your network to anyone.

It reaches outside only for what you can see and choose: the check for a new version (GitHub), the connectors you add for an online service, and the notification channels you turn on (Telegram, Discord, e-mail). Service icons are read directly on your own services, never through a third party. Agents send only to your own MyServices, and their secrets stay on each machine.

## At a glance

MyServices brings together the services of every machine on your local network and shows their live state **on a single page**. It
queries the APIs of the tools you already use (or the machine itself, over SSH or its Windows agent), cross-checks what they report, and
tells you what needs your attention.

- **Read-only**: nothing is ever written to what it observes.
- **A single container**: collection, watcher, health checks, backups, accounts, API and web page.
- A **setup assistant**: one decision at a time, and it recommends the simplest way to read each machine.
- **Machines** read over SSH (Linux), through a PowerShell agent (Windows), through an app's API, or simply by ping.
- **More than 80 connectors**: Nginx Proxy Manager, AdGuard Home, Home Assistant, Proxmox, UniFi, MynetworK, Beszel, Ollama, Frigate… (which ones are proven: see [Connectors](#connectors)).
- **Live tiles with a history**: reachability, health, processor and memory, services, backups, and the speed of your Internet link (Freebox and UniFi), over 24 hours, 3 days or 7 days.
- **A history** of every event, with what detected it and where the data came from.
- **Health checks** per machine: disks and SMART, memory, load and temperature, failed services, Docker, kernel errors, network shares, updates waiting; each problem said in words, with its own thresholds per machine (see [Health checks](#health-checks)).
- **Each machine's network** (Network tab of its page): its local IP, the DNS servers it really asks (read with `resolvectl`, else in `resolv.conf`, with a warning when a LAN machine skips all your AdGuard servers), its gateway and interfaces; then every DNS name leading to it (Nginx Proxy Manager, Cloudflare, AdGuard rewrites, vhosts, machine name, PTR), with its state. A Cloudflare name says whether the address is hidden (proxied) or visible (DNS only), and a name that reaches the box with no NPM host behind it is flagged. Cloudflare addresses are never stored: only a fingerprint keyed to your install, to match them with your machines.
- **System binaries** (programs installed by hand: `curl | bash`, a downloaded binary): their version against the latest stable GitHub release, and whether their service runs. Never updated for you: the official command is shown, to run yourself.
- **Service icons**: each service shows its logo or the favicon of its own site, read directly on the service, never through a third party.
- **Diagrams** drawn for you (network, machine access, backups, alerts, and more in one click).
- **Alerts and notifications** on Discord, Telegram and webhook.
- A **REST API** and an **MCP server** for your tools and AI assistants.
- **Home Assistant over MQTT**: after each pass, MyServices publishes its state to your broker and Home Assistant creates the devices and sensors by itself (MQTT Discovery), read only.

## What is tested and working

Checked on the author's real network (about 20 machines and 200 services):

- **Machines**: SSH on Linux, the Linux agent, the Windows agent (one PC so far), ping and network scan.
- **Services**: Nginx Proxy Manager hosts, Docker containers, local services, domains and their icons.
- **Follow-up**: history, availability, health checks, alert rules, and alerts on Discord and Telegram.
- **Backups**: folders followed over SSH, and their copies on a Freebox share.
- **Access**: accounts, REST API and MCP server.
- **Home Assistant over MQTT**: devices and sensors created in the author's Home Assistant (Mosquitto broker).
- **Connectors**: those [in bold in the table](#connectors).

Not validated on a real installation yet: the other connectors, including Proxmox and Veeam (waiting for a tester). Synology DSM was confirmed by a user (DSM 7.1).

## Quick start (on a test machine)

```bash
mkdir -p /opt/myservices && cd /opt/myservices
curl -fsSLo docker-compose.yaml https://raw.githubusercontent.com/Erreur32/MyServices/main/deploy/compose.example.yaml
# optional: change the port (default 8090), see the note below
curl -fsSLo .env https://raw.githubusercontent.com/Erreur32/MyServices/main/deploy/env.example && nano .env      # edit MYSERVICES_PORT
docker compose up -d
```

Then:

1. Open **`http://<IP>:8090/`** **within 30 minutes** and create the admin account (after that delay: `docker compose restart myservices`, then try again).
2. Follow the **setup assistant**, which opens by itself the first time: five short steps (welcome, this machine, the network, how to read each machine, what to do next). Every step can be skipped and redone from the account menu, « Review the setup assistant ».
3. Authorize the app on your Linux machines: its SSH key and the one-line command are in **Collection › Agents and SSH › SSH connections**. For a Windows PC (or a Linux machine without SSH), install the agent from the machine's page, **Access** tab.
4. The **Help** page (account menu, top right) explains each page.

> **The app listens on port `8090`.** It is a setting, not a fixed value: if 8090 is already taken on your machine, put **`MYSERVICES_PORT=8095`** (or any free port) in a `.env` file next to `docker-compose.yaml` (example: [`deploy/env.example`](deploy/env.example), downloaded by the second `curl` above), then run `docker compose up -d` and open `http://<IP>:8095/`. The container uses the host network, so editing a `ports:` mapping would do nothing.

Image: `ghcr.io/erreur32/myservices` (amd64 and arm64). `:latest` follows the latest tag, `:0.68.1` pins a version, `:main` tracks the latest commit of the `main` branch.
Update: copy `./config` and `./data` first, read [MIGRATION.md](MIGRATION.md) for the version you go to (most say « Nothing to do »), then `docker compose pull && docker compose up -d`. Settings and data live in those two volumes.

---

## Questions, ideas, connector requests

- **A question or an idea**: [Discussions](https://github.com/Erreur32/MyServices/discussions).
- **A bug**: open an issue with the "Bug report" form (the project is in development, please check you run the latest image first).
- **A new connector** (a service MyServices should read): see [How to request a connector](docs/CONNECTOR-REQUESTS.md), then use the
  "Connector request" issue form.

Pull requests are not handled yet (see the notice at the top).

## Learn more

<details>
<summary><b>What you see: the menu</b></summary>

One menu on the left holds every page, in six groups; the views of a page are its sub-pages, listed under it, each with its own address. What needs your attention is the « Alerts » filter of each list (Security: its Overview). An entry appears once its source is linked.

| Group | Pages |
|---|---|
| **At a glance** | **Home**: dashboard (what needs your attention), Events (from the last 24 h to one year, as dots, bars, curve or heat map), Availability (a machine that rebooted during an outage, read from its boot time, shows one « Machine restarted » event and grey « restarts », counted as available), Fleet in figures (counters of every subject that open the page already filtered) |
| **Infrastructure** | **Machines** (all machines, each with its own page and settings; devices seen by your tools but not followed), **Network** (UniFi, Internet box, scan, equipment and devices, diagnostic), **DNS** (AdGuard Home: servers, details), **Cloudflare** (overview, traffic, domains side by side, security, server and cache, DNS, each proxied name checked against NPM, Apache or nginx), **Virtualization** |
| **Applications** | **Services** (NPM hosts and local services, each with its page; new services; system binaries; declare one with « + Service »), **Video and cameras** (overview, cameras, streams, recordings, Frigate), **Smart home** (overview, Netatmo, Tapo; cameras are on Video and cameras), **AI and agents** (overview, models, agents and MCP, GPU), **Diagrams** |
| **Protection** | **Security** (overview, exposed sites, SSH access, network ports, certificates, Fail2ban, web traffic, Wazuh), **Backups** (by machine, sets with « Find the copies », add backups) |
| **Collection** | **Connectors** (mine, available, found to link, read by agents and SSH), **Agents and SSH** (the agents, the SSH connections and the app's SSH key), **Discovery** (automatic mode, what to do, other suggestions), **Tasks and schedules** |
| **Administration** | **Notifications** (channels, alert rules, my notifications, examples, last sent), **Accounts and access**, **Integrations** (API and MCP, Home Assistant over MQTT), **Application** (updates, e-mail, export and import, requests, audit log, logs, information) |

Profile, Help and About are in the account menu, top right.

Every filter is a toggle: click to turn it off, click again to turn it back on; several can be on together.

</details>

<details>
<summary><b>How machines are read</b></summary>

A machine can be followed in three ways, which can be combined. The first source that answers is used, and the next ones fill in what it could not read (the order is set per machine).

1. **MyServices itself**, nothing else to install:
   - **SSH** (Linux): MyServices connects with its **own key** (shown in Collection › Agents and SSH › SSH connections) and reads health, Docker, listening services and web servers. The key is never sent anywhere; you authorize it on each machine with one command. A dedicated non-root account in the `docker` and `adm` groups is the safest.
   - **Agent** (Windows or Linux): a small read-only script (PowerShell as a scheduled task, or Python as a systemd timer) sends the machine's own health, disks, ports, services, hardware and Docker containers. Nothing to open on the PC.
2. **External services already on your network** (connectors): if you already run Beszel, Proxmox, Uptime Kuma, MynetworK… MyServices reads their API with a read-only key. Nothing is installed on the machine.
3. **Ping and network scan**: only tell whether a machine is up and which apps answer on it. The first scan of your local network runs on its own, then repeats at the frequency you set. In manual mode you choose which machines to follow; in automatic mode the useful ones are added for you.

> **Which one to use? A simple rule.**
> - **A Windows PC or a Linux machine**: the agent. It reads the machine every 5 minutes by default and sends it itself, with no SSH key on the machine.
> - **SSH**: kept for what the agent does not read (backups, Proxmox or ESXi, NPM, AdGuard), for a Mac (no macOS agent), or when the agent cannot be installed. Collection › Agents and SSH › SSH connections tells, per machine, whether SSH is still useful.
> - **A box, a gateway, an app** (Freebox, UniFi, Home Assistant...): the connector, no agent.
>
> SSH, agent and connectors can run together on the same machine. The health comes from the agent while it answers (SSH takes over if it goes silent); a connector adds what only it knows (virtual machines, network clients, GPU...), shown as one badge per tool.

<details>
<summary><b>Agent or external services? What the agent already reads</b></summary>

The Windows agent is one small script. The table lists what it reads on a PC and which external tools you would need to get the same thing. The external column shows what those tools usually cover for this list, not all their features; check their documentation.

| What is read | MyServices agent (Windows) | External tools that would replace it |
|---|---|---|
| CPU load and memory | Yes | Beszel, windows_exporter (Prometheus), Netdata |
| Disk usage, per drive | Yes | Beszel, windows_exporter, Netdata |
| Physical disk health | Yes | Beszel (SMART), windows_exporter |
| Uptime and last boot | Yes | Beszel, windows_exporter |
| Listening TCP ports and their program | Yes | Little by default; TCPView by hand |
| Automatic services stopped in error | Yes | windows_exporter, Zabbix agent |
| Critical system errors (disk, NTFS, WHEA), last 24 h | Yes | Graylog, Loki with Alloy, Wazuh |
| Failed logons (count, last 24 h) | Yes (administrator account) | Wazuh, Graylog, Windows event forwarding |
| Pending Windows updates | Yes | WSUS, Intune, PDQ Deploy, Lansweeper |
| Reboot required | Yes | Patch managers |
| Hardware: maker, model, BIOS, CPU, cores, RAM, GPU | Yes | GLPI with FusionInventory, Lansweeper, Snipe-IT |
| Network cards and IPv4 address | Yes (no MAC address) | GLPI, Lansweeper; MynetworK for the MAC and vendor |
| Running services | Yes (up to 300) | windows_exporter, Zabbix agent |
| Docker containers on the PC: name, image, ports, state | Yes | Dockhand or Portainer (Docker API exposed), Dozzle |
| Presence: on, asleep or silent | Yes (the agent reports itself) | Uptime Kuma (ping or port), MynetworK |
| Installation | One script, one scheduled task, one outgoing connection to MyServices | One service per tool, its own account or key, a port to open on the network |

For Linux machines, the Linux agent (Python 3.6+, systemd) gives the same information: pick **Linux** when installing the agent (the machine's page, **Access** tab), then paste the command in a terminal on the machine. SSH gives it too, with nothing to install, and stays needed for backups, Proxmox or ESXi, NPM and AdGuard.

</details>

<details>
<summary><b>Windows agent: install, security, updates</b></summary>

**Install.** Open the PC's page (Machines › All machines, then the PC), **Access** tab, then « Install the Windows agent ». MyServices shows a one-line command, with the token, **once**. Paste it in an **administrator** PowerShell on the PC. The installer downloads the agent from MyServices, writes its settings, creates the scheduled task *MyServices Agent* (runs as SYSTEM at startup, at logon and every 5 minutes by default; `-Minutes` changes it) and sends a first report. Only SYSTEM and Administrators can read the agent folder (`C:\ProgramData\MyServices-Agent`), because the token is in it. To remove it: run the installer with `-Uninstall`, then revoke the token in the same **Access** tab.

**What it can and cannot do.** The agent only reads the PC and **sends** its report to MyServices (nothing is opened on the PC). It runs no command received from the server, listens on no port and installs nothing else.

**Token and limits.**
- One token per machine, shown once; only its SHA-256 fingerprint is stored. A new token for the same machine revokes the old one. The token opens a single route (sending its own report): it is refused everywhere else, and API or MCP tokens are refused on that route.
- One report per minute per agent (more are answered « already received » and ignored). After 10 unknown tokens from one address within 15 minutes, its wrong tokens are refused without a check until the window ends; a good token always passes (revoked tokens do not count).
- The PC name seen in the first report is remembered. A report under another name (PC renamed, or token copied to another PC) is refused until you click **Confirm this name** on the agent's card; the event is written to the audit log.
- Like the rest of MyServices, the page and the agent route only answer to the networks allowed by `MYSERVICES_ALLOW`. One exception: the public address of a machine with a live agent reaches the agent routes (report and install scripts) and nothing else, until the agent is revoked. Plain HTTP is fine on a trusted LAN; behind a reverse proxy, give the agent the HTTPS address.

**Updates.** The agent card shows its version. **Update now** or the per-agent **Automatic** switch (off by default) makes the agent fetch the new script from MyServices at its next report; it checks the SHA-256 and the syntax before replacing itself. The script is not signed: MyServices is the only source of trust.

**Updates.** A machine where the agent is newly installed refuses the scripts this server offers: a hacked server could not install anything there. Its updates are then made by running a new command on it (Settings › Agents, « New command »). Tick « Accept the new scripts » when making the command (`MSV_UPDATES=1`) to let the agent update itself. Agents installed before this choice keep accepting them; `MSV_UPDATES=0` makes them refuse. Updates are also signed by the author, once a version carries the public key: an agent then refuses a script changed on the server.

**Install command.** It holds a code that works once, for 15 minutes, never the token of the agent.

**Encrypted reports without a domain.** With a domain and a certificate in front of MyServices, give the agents that https address: nothing else to do. Without one, open the **HTTPS port of the agents** at the bottom of the Agents page (or `MYSERVICES_AGENT_PORT`): MyServices makes its own certificate, the install commands then use this port and carry its fingerprint, and each machine accepts this server only. This port answers the agents and nothing else. Open it in the firewall of the server; an agent already installed over http moves with a « New command ». The certificate is in `config/agent-tls.pem`: back it up with `secret.key`, a new one would cut these agents off.

**Backups.** Tick the backups box when creating the agent (`MSV_BACKUPS=1` in the command): a root script set by the installer reads the followed folders (names, sizes, dates, never the content) and refuses any folder outside the list kept on the machine, `/etc/myservices-agent/backup-dirs`. `/home/backup`, `/var/backups`, `/backup` and `/backups` are in it; `MSV_BACKUP_DIRS=/a,/b` adds others. New folders, Proxmox dumps and copies are found the same way, and SSH stays the fallback.

**Proxmox VE, adguardhome-sync, borgmatic.** On a Proxmox host, the sudo box (`MSV_SUDO=1`) also sets one root script running read-only `pvesh` calls. adguardhome-sync needs only Docker access. The borgmatic box (`MSV_BORGMATIC=1`) adds a root timer running every 6 h, because Borg cannot run in the agent's sandbox; then pick « Through the machine's agent » in the borgmatic connector.

**Local DNS.** Tick the DNS box when creating the agent (`MSV_DNS=1`): a root script finds AdGuard Home, Pi-hole, dnsmasq, Unbound and BIND on the machine, native or in Docker, and sends only their records and rules. An AdGuard already followed then needs no SSH; for the others, add the connector **Local DNS (through the agent)**. Technitium is read through its API.

**Hypervisors.** With the sudo box ticked, the agent reads KVM, Incus and LXD. VirtualBox, Proxmox and ESXi stay read over SSH or their API.

**Nginx Proxy Manager.** On a machine that has [npm-api.sh](https://github.com/Erreur32/nginx-proxy-manager-Bash-API), tick the NPM box when creating the agent and give the path of the script (`MSV_NPM=<path>`), or leave it empty to have it set up (`MSV_NPM=install`, with the NPM account asked on the terminal and kept on the machine; give the NPM address when it is not `127.0.0.1:81`, the install checks that NPM answers there) and pick the connector mode **Through the agent of the machine**: the agent reads NPM as the owner of the script (exact sudo rules), MyServices needs neither SSH nor an NPM account, and only the lines of the advanced configs its checks use leave the machine.

**Keeping npm-api.sh up to date** (script set up by the agent, path left empty):
- Nothing to do: when a new MyServices version carries a newer npm-api.sh, the agent replaces it at its next report (every 15 min by default), as long as the agent itself is updated (automatic update, or « Update now »).
- The script comes from your MyServices server, not from the Internet, and is checked by its fingerprint twice (when the image is built, then by the agent).
- The old script stays beside it (`npm-api.sh.bak`) and is put back by itself if NPM stops answering. `npm-api.conf` (the NPM account) is never touched: no password to give again.
- To keep your script as it is, untick « Update npm-api.sh automatically » when you make the agent's command (`MSV_NPM_AUTO=0`); a button then updates it once when you want.
- **Check it** in Collection › Agents and SSH › Agents, under the update state of the agent: `npm-api.sh v3.7.2` is up to date, `npm-api.sh v3.6.9 → v3.7.2` is taken at the next report, a button `npm-api.sh v3.7.2` shows when its automatic update is off. Hover the line for the details.
- A copy you set yourself (`MSV_NPM=<path>`) is never replaced: the Agents page and a banner of the dashboard say when it is behind; keeping it up to date is up to you. A copy in a folder the agent's account cannot read shows `npm-api.sh ?`.

**macOS.** There is no agent for macOS: a Mac is read over SSH.

</details>

Machines found but not yet followed, SSH keys to authorize and agents not yet installed are listed under **Collection › Discovery** and counted in the bell of the header.

</details>

<details>
<a id="health-checks"></a>
<summary><b>Health checks</b></summary>

Each followed machine gets a level (OK, to watch, critical) and, on its page, a « To watch » frame that says why in plain words, worst first. Read over SSH every 2 hours by default (Collection › Tasks and schedules), or by its agent every 5 minutes.

| Checked | Becomes « to watch » or « critical » when |
|---|---|
| Disks | a disk passes its threshold (80 % and 90 % used by default); a SMART failure, an SSD at 80 % of its life (or 50 % with less than 18 months left at its pace), unreadable sectors |
| Memory, load, temperature | memory past 90 % / 97 %; load past 1.5× / 3× the cores; a processor that stays hot more than ten minutes (a short peak does not count) |
| Services | failed systemd units and timers; PM2 apps stopped; Docker containers stopped, unhealthy or restarting in a loop |
| Kernel | errors in the kernel journal (`journalctl -k`, errors only). Lines that only come from a Samba share whose server does not answer are named « Samba share unreachable », not kernel errors |
| Storage | a degraded RAID array, a ZFS pool not healthy, a network share mounted on the machine that does not answer |
| System | many refused SSH logins over 24 h, clock not synchronised, updates waiting, reboot required, automatic updates that stopped running |

**Settings of each machine** (its page › Settings › Options): disk and memory thresholds, processor temperature threshold, how long a kernel error stays « to watch » after its last message (6 h by default, 1 to 12 h), known kernel messages that never warn again, and containers allowed to stay stopped. On the kernel log itself, each line can be set aside until a newer message comes, or « always ignored ».

</details>

<details>
<a id="connectors"></a>
<summary><b>Connectors (more than 80)</b></summary>

A connector lets MyServices read a tool through its API, **read-only**: give it a key or account that cannot change anything. Collection › Connectors › Mine lists them, tests each (button **Test**), and shows what the last collection read. The **Found, to link** sub-page proposes the ones it recognised on your network, with the form already filled; **Already read over SSH or by an agent** lists the tools a followed machine already gives.

| Family | Connectors |
|---|---|
| **Web and proxies** | **Nginx Proxy Manager**, **Web-Check**, Traefik, Caddy, Apache (mod_status) |
| **Apps** | **Home Assistant**, **Netatmo**, **Tapo**, **Nextcloud**, Jellyfin, **Tautulli**, Overseerr / Jellyseerr, Sonarr / Radarr / Prowlarr…, Bazarr, qBittorrent, Transmission, ntfy |
| **DNS** | **AdGuard Home**, **Cloudflare**, Pi-hole, Technitium DNS, Local DNS through the agent (AdGuard Home, Pi-hole, dnsmasq, Unbound, BIND) |
| **Monitoring** | **Beszel**, **Uptime Kuma**, **Dozzle**, **Glances**, **LogviewR**, Prometheus, Healthchecks, Netdata, Pulse, **Speedtest Tracker**, Webmin, Umami, **Rybbit** |
| **Network** | **MynetworK** (UniFi and Freebox through it), **UniFi Network** (direct), Tailscale / Headscale, OPNsense, NetAlertX, Internet box (UPnP IGD), FRITZ!Box, SFR Box, Livebox, Vodafone Station, Sagemcom F@st, Bbox, Swisscom Internet-Box, Compal Connect Box, Telekom Speedport, Technicolor Homeware, T-Mobile Home Internet, Hitron CODA, Verizon Fios, Arris SURFboard, Virgin Media Hub 5 / Ziggo SmartWifi, OpenWrt, MikroTik RouterOS, Asus (AsusWRT / Merlin), TP-Link Archer (these four routers: not tested on a real router yet) |
| **Security** | **Wazuh**, CrowdSec, BanviewR (Fail2ban: bans, 30-day statistics, firewall and ipset sets) |
| **Virtualization and containers** | **Dockhand**, Proxmox VE, Proxmox Datacenter Manager, VMware vCenter, VMware ESXi (without vCenter), Portainer, Arcane, Unraid |
| **Storage and backups** | Proxmox Backup Server, Veeam Backup & Replication, Veeam for Microsoft 365, Backrest, borgmatic, UrBackup, TrueNAS, Synology DSM, remote folder (FTP, FTPS, Samba) |
| **Power** | UPS (NUT) |
| **AI** | **Hermes Agent**, **GpuViewR**, **Ollama**, llama.cpp, **Open WebUI**, OpenAI-compatible API (vLLM, LM Studio, LocalAI, KoboldCpp, LiteLLM) |
| **Video and cameras** | **Frigate**, Shinobi, Reolink, ONVIF (most IP cameras), go2rtc, MediaMTX, Owncast |
| **Channels** | Discord, Telegram, webhook |

> **In bold: used every day on the author's own network.** The others were written from each service's documentation and **tried against
> simulated servers only**: they should work, but most have not met a real installation yet (Proxmox and Veeam are waiting for a tester).
> Synology DSM was confirmed by a user on DSM 7.1 (its Hyper Backup tasks are still to confirm). If one does not match your real service,
> please say so in an issue.

Writing a connector: [docs/CONNECTEURS.md](docs/CONNECTEURS.md) (in French). Ideas for more: [docs/IDEES-CONNECTEURS.md](docs/IDEES-CONNECTEURS.md).

</details>

<details>
<summary><b>Backups</b></summary>

Backups › Add backups shows the **sources** as tiles (click one to open its wizard under the tiles):

- **Folders on my machines**: found over SSH in the usual places (`/home/backup` is followed automatically); you tick the ones to watch.
- **Veeam Backup & Replication**: REST API (port 9419) with a read-only account (role *Veeam Backup Viewer*); pick the jobs to follow.
- **Proxmox Backup Server**: backup groups (a VM, container or host per datastore) read with the existing connector's token (role *DatastoreAudit*).
- **Synology (Hyper Backup)**: the Hyper Backup tasks of a NAS, read with the account of the existing Synology DSM connector (read-only user); you tick the tasks to follow, and each shows the date and result of its last run (a failed, interrupted or late run raises an alert; a cloud or remote target counts as a copy outside the machine). Routes written from DSM's web API, to confirm on a real NAS.
- **Home Assistant**: its automatic backup, through the existing connector's token. Optionally, with the community **ha-mcp** add-on installed in Home Assistant (this is *not* Home Assistant's native MCP), paste its address in the connector: MyServices then also reads the real list of backups (date, size, encrypted or not, where each one is copied), the Repairs, the configuration check and the failing integrations. It only runs six fixed read calls and never installs, deletes or restores anything; also turn on ha-mcp's own read-only mode.

- **A folder on a box or NAS (FTP, FTPS, Samba)**, the simplest way, nothing to set up on the host: an account typed in the page (password kept encrypted) lets MyServices browse a shared folder and follow it, as a backup on its own or as the **copy of** another backup. Nothing is written on the box.
- **A share already mounted on the machine that runs MyServices** (Freebox, NAS): the container can read it **read-only**, with no account stored in MyServices. Mount the share on the host (for example `/mnt/nas`, from `/etc/fstab` or a systemd automount), then add one line to the volumes of your compose file:

  ```text
  # /etc/fstab of the host: read-only, with the account in a file only root can read; uid=10001 is the user of the container
  //nas.local/backups  /mnt/nas  cifs  ro,credentials=/root/.smbcredentials,uid=10001,nofail,x-systemd.automount  0  0
  ```

  ```yaml
      volumes:
        - /mnt/nas:/mnt/nas:ro,rslave   # read-only; rslave follows the mount/unmount of an automount
  ```

  Recreate the container (`docker compose up -d --force-recreate`), then declare the box as a host with `"mount": "/mnt/nas"` in `backups-meta.json`. The account of the share only needs read rights. Prefer the mount when the share is already mounted on the host; prefer the account when it is not.

For each followed backup you set the age after which an alert fires, and whether a copy on another machine is required. Cron jobs and timers that look like backups are listed on their own.

</details>

<details>
<summary><b>Alerts and notifications</b></summary>

- **Channels**: Discord, Telegram, webhook.
- **Message format, per channel** (Discord, Telegram): detailed (Discord: one coloured card per event), compact (one line per event) or plain text; choose the elements shown (machine, IP, detail, time, link to the event in MyServices, outage length on returns), the card colours, a mention on a critical problem (Discord) and silent returns to normal (Telegram), with a live preview. The link needs `public_url` in the configuration. Scheduled reports (Notifications) follow the same format: one card or block per machine, coloured by its health, a field per sensor.
- **Alerts sent**: a sortable list of what left, kept 90 days, with « Clear all ».
- **Alerts**: rules choose which events (machine down, critical health, late backup, new service…) go to which channel, with a delay so the same alert is not repeated. Presets get you started.
- **Notifications**: messages you compose: a **report** of chosen machines and sensors at fixed times, or **live events** filtered by kind, machine or text. Ready-to-use examples can be added in one click, and "Send now" sends a real message.

Failures are confirmed over several passes before an alert is sent.

</details>

<details>
<summary><b>Diagrams</b></summary>

Generated with [Archify](https://github.com/tt-a1i/archify) after each collection: the **network map**, **machine access** (every machine under SSH, agent, connector or no access), **backups** and the **alert chain**.

The **Diagrams** page also proposes ones you create with a click, built from what MyServices already knows: **network equipment and devices** (gateway, switches, Wi-Fi access points and what is plugged into each, read by MynetworK and UniFi), **services per machine**, **domains and their path** (under each NPM and each Apache) and **virtual machines and containers** (Proxmox).

</details>

<details>
<summary><b>Security and access</b></summary>

- **Read-only by design**: connectors only read (API calls or read commands over SSH): a POST is used only to sign in or to run a query some APIs require. Passwords and tokens are stored encrypted (`enc:v1`) and never sent back to the page; the private SSH key stays in `config/ssh` (mode 600) and is never shown.
- **Accounts**: local accounts (admin or read-only), password rules, session list, an audit log (filterable, CSV export).
- **Wrong passwords and codes**: 5 for one account from one address, 20 from one address, 100 for one account within 30 minutes, then nothing is accepted for 15 minutes. `docker compose exec myservices python3 -m msv.tools.manage unlock <name>` unlocks an account at once. Behind a reverse proxy, declare it in `MYSERVICES_TRUSTED_PROXIES` so that visitors are counted apart; `MYSERVICES_ALLOW` then applies to the visitor as well as to the proxy.
- **Two-factor sign-in** (optional, per account, in Profile): a 6-digit code from an app (Google Authenticator, Aegis, 2FAS, a password manager) after the password, set up with a QR code; ten one-time recovery codes; an admin can turn it off for another account whose phone is lost, and `python3 -m msv.tools.manage otp-off <name>` in the container does it from the server. The key is stored encrypted, each code is accepted once. API and MCP tokens are not affected.
- **Network**: the page only answers private networks and the loopback by default (`MYSERVICES_ALLOW` to change). Do not expose it to the Internet; put it behind a VPN or an authenticating proxy if you need remote access, and declare that proxy (`MYSERVICES_TRUSTED_PROXIES`).
- **The container**: the app runs as user `10001` (never root). The container starts as root only to give `./config` and `./data` to that user, then drops to it with no capabilities left; read-only file system, `no-new-privileges`, no Docker socket (the host is read over SSH like the others).
- **Guard before commit and push**: `bash scripts/install-hooks.sh` refuses tokens, passwords, keys, `config.json`, `.env`, databases and unreviewed images.

</details>

<details>
<summary><b>Configuration</b></summary>

Almost everything is set in the page (Settings). Files and variables, for reference:

| | |
|---|---|
| `./config` | `config.json`, `services-meta.json`, `secret.key`, `agent-tls.pem` (certificate of the agents' HTTPS port, once opened), `ssh/` (the app's key, aliases, `known_hosts`) |
| `./data` | the produced page, caches, state, `myservices.db` (accounts, history, alerts) |
| `MYSERVICES_PORT` | port of the page (default `8090`) |
| `MYSERVICES_AGENT_PORT` | HTTPS port of the agents, with the certificate MyServices makes itself, for an installation without a domain (default: none; 1024 to 65535). When set, it can no longer be changed in the page |
| `MYSERVICES_ALLOW` | networks allowed to open the page (default: private networks and loopback) |
| `MYSERVICES_TRUSTED_PROXIES` | address of your reverse proxy as MyServices sees it: the one shown for your own session in Profile (several: separated by commas; default: none). MyServices then reads the visitor's address in the `X-Forwarded-For` it sends, and session cookies go over HTTPS only when it says the page is in HTTPS (`X-Forwarded-Proto`). An IP address or a network, never a name; a network must hold nothing but proxies. Without it, every visitor behind the proxy has the proxy's address and shares its sign-in limit |
| `MYSERVICES_HOST_USER` | SSH account of the `hote` alias (the host machine) |
| `MYSERVICES_COLLECT_AT` | schedule of the collection, `minutes hours` (default `0,15,30,45 *`); same with `MYSERVICES_WATCH_AT`, `MYSERVICES_HEALTH_AT` and `MYSERVICES_BACKUPS_AT` |
| `MYSERVICES_COOKIE_SECURE` | `1`: session cookies go over HTTPS only, always; signing in over plain `http://` then no longer works. Not needed behind a declared proxy (`MYSERVICES_TRUSTED_PROXIES`) nor when MyServices itself serves HTTPS: it is then automatic, and the plain address of the local network keeps working |
| `MYSERVICES_NETSCAN_EVERY` | hours between two automatic scans of the local network (default `6`, `0` turns it off); when set, it can no longer be changed in the page |
| `MYSERVICES_GITHUB_TOKEN` | optional GitHub token (fine-grained, « Public repositories (read-only) », no permission) for the latest releases of the programs installed by hand; without it, anonymous requests, few and cached. Put the value in `.env` and uncomment its line under `environment:` in the compose file |
| `TZ` | time zone |

The reverse proxy and the https-only cookies can also be set in Settings › Accounts and access › Sessions and proxy, at once and without a restart, when their variable is not in the compose file (`MYSERVICES_COOKIE_SECURE=0` there turns the cookies setting off again if you can no longer sign in). Schedules can also be edited live in Collection › Tasks and schedules, except one set by a variable. A full example is in [`deploy/compose.example.yaml`](deploy/compose.example.yaml).

</details>

<details>
<summary><b>API and MCP</b></summary>

A REST API (`/api/v1/…`, OpenAPI documentation at `/api/v1/docs`) and an **MCP server** (`/mcp`, `msv_mcp_` token) let your tools and AI assistants read the same data. Create tokens in Administration › Integrations › API and MCP, with a validity you choose: **read** (the default), **runs** (read + ask for a collection or a new reading of the installed programs) or **admin** (settings included; a duration is required and your password is asked). Each MCP tool has its own switch.

Fail2ban in one call: `GET /api/v1/fail2ban` and the MCP tool `get_fail2ban` (each machine's own fail2ban, then each LogviewR or BanviewR source with its statistics and BanviewR's firewall; `counted` says which figures count when both read the same fail2ban).

Services and security settings for an assistant: the MCP tool `services_config` (admin, off until switched on, like the other `*_config` tools): new services to follow or ignore, a « To check » point said normal, domains never « public? », services hidden from « To watch », security points ignored, choices on programs installed by hand. An admin API token reaches the same routes.

Request counters: the MCP tool `get_requests` gives the calls of each connector, route by route, with the average per hour since the server started (what Application › Requests shows).

Updates of the whole network in one call: `GET /api/v1/updates` and the MCP tool `get_updates` (MyServices itself, system packages and restarts required, MyServices agents, newer container images, services read by a connector, programs installed by hand; a summary with counts first, `only=` picks sections). Programs installed by hand, machine by machine: `GET /api/v1/tools` and the MCP tool `list_installed_tools` (each agent with the server it reports to, and when each machine was read); `refresh_installed_tools` (a **runs** token) reads them again now. MyServices agents: `GET /api/v1/agents/overview` and `list_agents` (state, silent ones first, version, update stuck; nothing of their token). Docker per machine: `GET /api/v1/containers` and `list_containers` (stopped with their image, unhealthy, restarting, busiest). Uptime: `GET /api/v1/availability` and `get_availability` (worst first, `below=` and `kind=` filters, the daily cells only on request). `list_events` also filters by `machine` and `source`. `get_backups` also lists the backup folders found on the machines that no set follows yet (`local_dirs`). All of them except `refresh_installed_tools` are read only and open to a **read** token.

Service icons for another tool (LogviewR, BanviewR): `GET /api/v1/favicons` gives every domain (each NPM alias, not only the first) and each `ip:port` service with its icon file and where it came from (`site`, `npm`, `manual`), with an `ETag` (send `If-None-Match` to get a `304` when nothing changed); the image itself is `GET /api/v1/favicon/<file>` (the name is the hash of its content, so it can be cached for good). Both are open to a **read** token. Icons are only read on the service itself, or through NPM with the domain, never from a third-party icon service.

</details>

<details>
<summary><b>Home Assistant over MQTT: what it receives, cards, automations</b></summary>

**Turn it on**: **Administration › Integrations › Home Assistant (MQTT)**. Enter the broker (Mosquitto…), an account and its password, click « Test connection », then turn the switch on. Home Assistant creates the devices by itself (MQTT Discovery), no YAML. Read only: Home Assistant never acts on MyServices.

**What Home Assistant receives** (Settings › Devices and services › MQTT):
- One **MyServices** device: last pass, scheduled collection, network health, services up and down, machines followed and online, backups late, updates waiting, agents to update, fail2ban bans over 24 h, active threats and firewall problems (group « Security »), and an update entity for MyServices itself.
- One device **per machine** (model « Machine suivie »): online, restart required, processor, memory, fullest disk, temperature, containers running, unhealthy, stopped and restarting, packages waiting, services running and down, failed system services, failed SSH logins over 24 h, IP address, last reading.
- One **update** entity per program installed by hand and per MyServices agent, on its machine's device. No « Install » button.
- Entity IDs come from the machine's name and the sensor's name: `binary_sensor.jarvis_en_ligne`, `sensor.jarvis_processeur`, `sensor.myservices_services_tombes`, `update.dev_uv`…
- Lists come as attributes: `containers_stopped_names`, `systemd_units`.

**Cards**: they need two cards from HACS, **Device Card** (homeassistant-extras, gives `custom:integration-card`) and **auto-entities**. In a dashboard: pencil › « + Add card » › « Manual », paste one block, save.

```yaml
# Every machine, each like its device page (a new machine shows up by itself)
type: custom:integration-card
integration: mqtt
title: Machines
include_devices: "{{ integration_entities('mqtt') | map('device_id') | reject('none') | unique | select('is_device_attr', 'model', 'Machine suivie') | list }}"
sort_devices:
  type: name
columns: 3
features:
  - compact
  - hide_device_model
inverse_percent:
  - sensor.*_disque_le_plus_plein
  - sensor.*_memoire
  - sensor.*_processeur
```

```yaml
# The MyServices summary
type: custom:auto-entities
card:
  type: entities
  title: MyServices
filter:
  include:
    - device: MyServices
sort:
  method: name
```

```yaml
# Every update waiting, all machines
type: custom:auto-entities
card:
  type: entities
  title: Updates waiting
filter:
  include:
    - domain: update
      device_manufacturer: MyServices
      state: "on"
sort:
  method: name
show_empty: false
```

`inverse_percent` turns the bars red when the value is high (a full disk is not green).

**Automations**: four to paste in **Settings › Automations › Create › Edit in YAML** (one at a time, without the leading `-`), or in `automations.yaml`. Replace the machine name with yours, and `notify.notify` with your phone (`notify.mobile_app_…`).

```yaml
# A machine stays offline for 5 minutes
- alias: "MyServices: Jarvis offline"
  triggers:
    - trigger: state
      entity_id: binary_sensor.jarvis_en_ligne
      to: "off"
      for: "00:05:00"
  actions:
    - action: notify.notify
      data:
        message: "Jarvis has been offline for 5 minutes"

# A container restarts in a loop for 10 minutes
- alias: "MyServices: container restarting on Jarvis"
  triggers:
    - trigger: numeric_state
      entity_id: sensor.jarvis_conteneurs_qui_redemarrent
      above: 0
      for: "00:10:00"
  actions:
    - action: notify.notify
      data:
        message: "{{ states('sensor.jarvis_conteneurs_qui_redemarrent') }} container(s) restarting on Jarvis"

# More than 50 failed SSH logins over 24 h
- alias: "MyServices: SSH attempts on Tower"
  triggers:
    - trigger: numeric_state
      entity_id: sensor.tower_echecs_de_connexion_ssh_24_h
      above: 50
  actions:
    - action: notify.notify
      data:
        message: "{{ trigger.to_state.state }} failed SSH logins on Tower over 24 h"

# One more service down (not each pass while the count stays the same)
- alias: "MyServices: one more service down"
  triggers:
    - trigger: state
      entity_id: sensor.myservices_services_tombes
  conditions:
    - condition: template
      value_template: "{{ trigger.to_state.state | int(0) > trigger.from_state.state | int(0) }}"
  actions:
    - action: notify.notify
      data:
        message: "Services down: {{ trigger.from_state.state }} → {{ trigger.to_state.state }}"
```

The names of the stopped containers and of the failed system services are in the sensors' attributes (`containers_stopped_names`, `systemd_units`), to put in a message. Everything is read only: Home Assistant never acts on MyServices.

</details>

<details>
<summary><b>Troubleshooting</b></summary>

- **The page does not open**: check the port (`MYSERVICES_PORT`, 8090 by default) and that your network is allowed (`MYSERVICES_ALLOW`: private networks by default). `docker compose logs myservices` shows why it stopped.
- **The admin account cannot be created**: the first account must be created within 30 minutes of the start. `docker compose restart myservices`, then open the page again.
- **A machine is « SSH refused »**: the app's key is not authorized on it, or the port is wrong. Collection › Agents and SSH › SSH connections gives the command to paste on the machine.
- **An agent stays silent**: its card (Collection › Agents and SSH › Agents) says when it last reported. A renamed PC must be confirmed once (« Confirm this name »); a revoked token needs a new install command.
- **A connector fails**: Collection › Connectors › Mine, button **Test**: the message says what to do (key refused, address wrong, version not tested).
- **A bug**: open an issue with the « Bug report » form, with your version (About, in the account menu) and what the page said.

</details>

<details>
<summary><b>Develop</b></summary>

```bash
docker build -t myservices:dev .
docker run --rm --entrypoint python -v $PWD:/src:ro -w /src myservices:dev -m unittest discover -s tests
cd front && npm ci && npm test && npm run dev      # :5180
```

Versions: `python3 scripts/release.py` checks that the version, both READMEs, the changelog and the release notes agree; `release.py patch|minor|X.Y.Z` applies a new one everywhere (it commits, tags and pushes nothing).

</details>

> Full documentation (detailed installation, every connector, API and MCP) will be written as the project matures; the **Help** page (account menu, top right) covers the first steps today.

## License

MIT: see [LICENSE](LICENSE). To report a security issue, see [SECURITY.md](SECURITY.md).
