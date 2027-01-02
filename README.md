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
  Where none of them covers a machine, MyServices reads it directly: through its Linux or Windows agent, or over SSH.</sub>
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
  <img src="docs/screenshot-dashboard.png" alt="MyServices, Home › Dashboard page: machines, services, network, backups and connectors at a glance, what to deal with now and what changed since yesterday (domain names blurred)" width="900"><br>
  <sub>Home › Dashboard: what needs a look now, what changed since yesterday, the last alerts sent (domain names blurred).</sub>
</p>

<p align="center">
  <img src="docs/screenshot-history.png" alt="MyServices, Home › Events page: events over 7 days, by kind and day, then one by one (domain names blurred)" width="900"><br>
  <sub>Home › Events: what fell, came back, appeared or disappeared (domain names blurred).</sub>
</p>

<p align="center">
  <img src="docs/screenshot-connectors.png" alt="MyServices, Connectors › My connectors page: each linked tool with its state, version and main figures (domain names blurred)" width="900"><br>
  <sub>Connectors › My connectors: every linked tool, its state and its main figures (domain names blurred).</sub>
</p>

<p align="center">
  <img src="docs/screenshot-available.png" alt="MyServices, Connectors › Available page: the list of the tools that can be linked" width="900"><br>
  <sub>Connectors › Available: the tools MyServices can read, added in a few clicks.</sub>
</p>

> ## Young, but it works
>
> MyServices is a **young project (`0.x`) that already does its job**: it reads your machines and services, shows their state on one page,
> keeps a history and raises alerts. It is now open to everyone, and it **still moves fast**: screens, settings and stored data can change
> between versions.
>
> - **What is solid**: the core (collection, health, history, alerts, accounts, API and MCP) and the connectors used every day on the
>   author's own network (about 25 of them, [in bold in the table](docs/connectors.md)).
> - **What is less tested**: the other connectors were written from each service's documentation and tried against simulated servers only,
>   so they may not match every version or setup; the same goes for the Windows agent (one PC so far). The [table of connectors](docs/connectors.md)
>   below says which is which. If one does not match your real service, please tell us.
> - **It only ever reads** your machines, so trying it carries little risk. Back up `config/` and `data/` before each update, and keep it on
>   your local network (never exposed directly to the Internet).
> - **Feedback is welcome**: [questions and ideas](https://github.com/Erreur32/MyServices/discussions), bug reports and connector requests
>   (see below). Pull requests are not handled yet.
>
> Every version is tagged and published as a Docker image. Numbers stay **below 2.0.0** until the project is declared stable (`0.85.0`, `0.85.1`…).
> Details: [CHANGELOG.md](CHANGELOG.md) (always in English) · [RELEASE-NOTES.md](RELEASE-NOTES.md) (in English).

## Local only, private by design

**All your data stays on your own machine.** No cloud, no subscription, no account with us, no telemetry. MyServices sends nothing about your network to anyone.

It reaches outside only for what you can see and choose: the check for a new version (GitHub), the connectors you add for an online service, and the notification channels you turn on (Discord, Telegram, webhook) and the e-mail server you set for account messages. Service icons are read directly on your own services, never through a third party. Agents send only to your own MyServices, and their secrets stay on each machine.

## At a glance

MyServices brings together the services of every machine on your local network and shows their live state **on a single page**. It
queries the APIs of the tools you already use (and the machine itself, through its Linux or Windows agent, or over SSH), cross-checks what they report, and
tells you what needs your attention.

- **Read-only**: nothing is ever written to what it observes.
- **A single container**: collection, watcher, health checks, backups, accounts, API and web page.
- A **setup assistant**: one decision at a time, and it recommends the simplest way to read each machine, then the connectors for the applications it recognised.
- **Machines** read by a small agent (Linux and Windows), over SSH where no agent can be installed, through their own API (ESXi, NAS, box), or simply by ping.
- **One simple rule**: the agent reads the machine, connectors read the applications. AdGuard Home, Nginx Proxy Manager and the others each have a connector you can see, test and turn off.
- **More than 80 connectors**: Nginx Proxy Manager, AdGuard Home, Home Assistant, Proxmox, UniFi, MynetworK, Beszel, Ollama, Frigate… (which ones are proven: see [Connectors](docs/connectors.md)).
- **Live tiles with a history**: reachability, health, processor and memory, services, backups, and the speed of your Internet link (Freebox and UniFi), over 24 hours, 3 days or 7 days.
- **A history** of every event, with what detected it and where the data came from.
- **Health checks** per machine: disks and SMART, memory, load and temperature, failed services, Docker, kernel errors, network shares, updates waiting; each problem said in words, with its own thresholds per machine (see [Health checks](docs/health-checks.md)).
- **Each machine's network**: its IP, the DNS servers it really asks, its gateway, and every DNS name leading to it (NPM, Cloudflare, AdGuard, vhosts, PTR) with its state.
- **System binaries** installed by hand: their version against the latest GitHub release; never updated for you, the official command is shown.
- **Service icons**: each service shows its logo or the favicon of its own site, read directly on the service, never through a third party.
- **Diagrams** drawn for you (network, machine access, backups, and more in one click; page in development, not in the published images yet).
- **Alerts and notifications** on Discord, Telegram and webhook.
- A **REST API** and an **MCP server** for your tools and AI assistants.
- **Home Assistant over MQTT**: after each pass, MyServices publishes its state to your broker and Home Assistant creates the devices and sensors by itself (MQTT Discovery), read only.

## What is tested and working

Checked on the author's real network (about 20 machines and 200 services):

- **Machines**: the Linux agent, SSH on Linux, the Windows agent (one PC so far), ping and network scan.
- **Services**: Nginx Proxy Manager hosts, Docker containers, local services, domains and their icons.
- **Follow-up**: history, availability, health checks, alert rules, and alerts on Discord and Telegram.
- **Backups**: folders followed by the agent or over SSH, and their copies on a Freebox share.
- **Access**: accounts, REST API and MCP server.
- **Home Assistant over MQTT**: devices and sensors created in the author's Home Assistant (Mosquitto broker).
- **Connectors**: those [in bold in the table](docs/connectors.md).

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
2. Follow the **setup assistant**, which opens by itself the first time: six short steps (welcome, this machine, the network, how to read each machine, your applications and their connectors, the summary). Every step can be skipped and redone from the account menu, « Review the setup assistant ».
3. Install the agent on your Linux machines and Windows PCs: **Data sources › Agents and SSH › Agents**, button **+ Agent**, gives the command to paste. SSH stays for a Mac, an ESXi without API, or a machine where no agent can be installed: the app's key is in **SSH connections**, next to it.
4. Link your applications (AdGuard Home, Nginx Proxy Manager, Proxmox…): **Data sources › Connectors › Found, to link** proposes the ones it recognised.
5. The **Help** page (foot of the side menu, or account menu) explains each page.

> **The app listens on port `8090`.** It is a setting, not a fixed value: if 8090 is already taken on your machine, put **`MYSERVICES_PORT=8095`** (or any free port) in a `.env` file next to `docker-compose.yaml` (example: [`deploy/env.example`](deploy/env.example), downloaded by the second `curl` above), then run `docker compose up -d` and open `http://<IP>:8095/`. The container uses the host network, so editing a `ports:` mapping would do nothing.

Image: `ghcr.io/erreur32/myservices` (amd64 and arm64). `:latest` follows the latest tag, `:0.85.0` pins a version. Images are published on a version tag only, never on a simple merge.
Update: copy `./config` and `./data` first, read [MIGRATION.md](MIGRATION.md) for the version you go to (most say « Nothing to do »), then `docker compose pull && docker compose up -d`. Settings and data live in those two volumes.

---

## Questions, ideas, connector requests

- **A question or an idea**: [Discussions](https://github.com/Erreur32/MyServices/discussions).
- **A bug**: open an issue with the "Bug report" form (the project is in development, please check you run the latest image first).
- **A new connector** (a service MyServices should read): see [How to request a connector](docs/CONNECTOR-REQUESTS.md), then use the
  "Connector request" issue form.

Pull requests are not handled yet (see the notice at the top).

## Documentation

Each topic has its own page, in English and in French:

| Topic | What you find there |
|---|---|
| [The menu](docs/menu.md) | every page and sub-page, group by group |
| [Machines and agents](docs/machines-and-agents.md) | the Linux and Windows agents, SSH, connectors, ping; which one to pick; the agent's options |
| [Health checks](docs/health-checks.md) | what is checked on each machine, the thresholds and how to change them |
| [Connectors](docs/connectors.md) | the 80+ connectors by family, and which ones are proven on a real network |
| [Backups](docs/backups.md) | folders, Veeam, Proxmox Backup Server, Synology, Home Assistant, shares on a box or NAS |
| [Alerts and diagrams](docs/alerts.md) | channels, message format, alert rules, scheduled reports; the diagrams drawn for you |
| [Access and security](docs/access-and-security.md) | accounts, two-factor sign-in, lockout, allowed networks, the container |
| [Configuration](docs/configuration.md) | volumes, environment variables, troubleshooting |
| [API and MCP](docs/api-mcp.md) | the REST API, the MCP server, tokens and their levels |
| [Home Assistant over MQTT](docs/home-assistant.md) | what Home Assistant receives, ready-made cards and automations |
| [Development](docs/development.md) | build, tests, versions |

The **Help** page of the app (foot of the side menu, or account menu) explains each screen.

## License

MIT: see [LICENSE](LICENSE). To report a security issue, see [SECURITY.md](SECURITY.md).
