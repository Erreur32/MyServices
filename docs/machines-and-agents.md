<p><b>English</b> · <a href="machines-and-agents.fr.md">Français</a> · <a href="../README.md">Back to the README</a></p>

# Machines and agents

A machine can be followed in three ways, which can be combined. The first source that answers is used, and the next ones fill in what it could not read (the order is set per machine).

1. **MyServices itself**, nothing else to install:
   - **SSH** (Linux): MyServices connects with its **own key** (shown in Data sources › Agents and SSH › SSH connections) and reads health, Docker, listening services and web servers. The key is never sent anywhere; you authorize it on each machine with one command. A dedicated non-root account in the `docker` and `adm` groups is the safest.
   - **Agent** (Windows or Linux): a small read-only script (PowerShell as a scheduled task, or Python as a systemd timer) sends the machine's own health, disks, ports, services, hardware and Docker containers. Nothing to open on the PC.
2. **External services already on your network** (connectors): if you already run Beszel, Proxmox, Uptime Kuma, MynetworK… MyServices reads their API with a read-only key. Nothing is installed on the machine.
3. **Ping and network scan**: only tell whether a machine is up and which apps answer on it. The first scan of your local network runs on its own, then repeats at the frequency you set. In manual mode you choose which machines to follow; in automatic mode the useful ones are added for you.

> **Which one to use? A simple rule.**
> - **A Windows PC or a Linux machine**: the agent. It reads the machine every 5 minutes by default and sends it itself, with no SSH key on the machine.
> - **SSH**: for a Mac (no macOS agent), an ESXi without API, or when the agent cannot be installed. An access already in place keeps working. Data sources › Agents and SSH › SSH connections tells, per machine, whether SSH is still useful.
> - **A box, a gateway, an app** (Freebox, UniFi, Home Assistant...): the connector, no agent.
>
> SSH, agent and connectors can run together on the same machine. The health comes from the agent while it answers (SSH takes over if it goes silent); a connector adds what only it knows (virtual machines, network clients, GPU...), shown as one badge per tool.

## Agent or external services? What the agent already reads

The Windows agent is one small script. The table lists what it reads on a PC and which external tools you would need to get the same thing. The external column shows what those tools usually cover for this list, not all their features; check their documentation.

| What is read | MyServices agent (Windows) | External tools that would replace it |
|---|---|---|
| CPU load and memory | Yes | Beszel, windows_exporter (Prometheus), Netdata |
| Disk usage, per drive | Yes | Beszel, windows_exporter, Netdata |
| Physical disk health; wear, read errors, temperature and hours with the « disks » box (`MSV_SMART`) | Yes | Beszel (SMART), windows_exporter |
| Uptime and last boot | Yes | Beszel, windows_exporter |
| Listening TCP ports and their program | Yes | Little by default; TCPView by hand |
| Automatic services stopped in error | Yes | windows_exporter, Zabbix agent |
| Critical system errors (disk, NTFS, WHEA), unexpected shutdowns and blue screens, last 24 h | Yes | Graylog, Loki with Alloy, Wazuh |
| Scheduled tasks whose last run failed (outside Microsoft's) | Yes | Zabbix agent, PRTG |
| Backup folders: names, sizes, dates, with the « backups » box (`MSV_BACKUP_DIRS`) | Yes | Veeam ONE, Backup Radar |
| Failed logons (count, last 24 h) | Yes (administrator account) | Wazuh, Graylog, Windows event forwarding |
| Pending Windows updates | Yes | WSUS, Intune, PDQ Deploy, Lansweeper |
| Reboot required | Yes | Patch managers |
| Hardware: maker, model, BIOS, CPU, cores, RAM, GPU | Yes | GLPI with FusionInventory, Lansweeper, Snipe-IT |
| Network cards and IPv4 address | Yes (no MAC address) | GLPI, Lansweeper; MynetworK for the MAC and vendor |
| Running services | Yes (up to 300) | windows_exporter, Zabbix agent |
| Docker containers on the PC: name, image, ports, state, alert when one stops or is unhealthy | Yes | Dockhand or Portainer (Docker API exposed), Dozzle |
| Presence: on, asleep or silent | Yes (the agent reports itself) | Uptime Kuma (ping or port), MynetworK |
| Installation | One script, one scheduled task, one outgoing connection to MyServices | One service per tool, its own account or key, a port to open on the network |

For Linux machines, the Linux agent (Python 3.6+, systemd) gives the same information: pick **Linux** when installing the agent (the machine's page, **Access** tab), then paste the command in a terminal on the machine. SSH gives it too, with nothing to install, where the agent is not possible.

**The agent reads the machine, connectors read the applications.** AdGuard Home, Nginx Proxy Manager, Proxmox VE… each have a connector you can see and turn off, read through their API or through the agent. The agent (v25 and later) leaves out the applications no connector asks for.


## Windows agent: install, security, updates

**Install.** Open the PC's page (Machines › All machines, then the PC), **Access** tab, then « Install the Windows agent ». MyServices shows a one-line command, with the token, **once**. Paste it in an **administrator** PowerShell on the PC. The installer downloads the agent from MyServices, writes its settings, creates the scheduled task *MyServices Agent* (runs as SYSTEM at startup, at logon and every 5 minutes by default; `-Minutes` changes it) and sends a first report. Only SYSTEM and Administrators can read the agent folder (`C:\ProgramData\MyServices-Agent`), because the token is in it. To remove it: run the installer with `-Uninstall`, then revoke the token in the same **Access** tab.

**What it can and cannot do.** The agent only reads the PC and **sends** its report to MyServices (nothing is opened on the PC). It runs no command received from the server, listens on no port and installs nothing else.

**Token and limits.**
- One token per machine, shown once; only its SHA-256 fingerprint is stored. A new token for the same machine revokes the old one. The token opens a single route (sending its own report): it is refused everywhere else, and API or MCP tokens are refused on that route.
- One report per minute per agent (more are answered « already received » and ignored). After 10 unknown tokens from one address within 15 minutes, its wrong tokens are refused without a check until the window ends; a good token always passes (revoked tokens do not count).
- The PC name seen in the first report is remembered. A report under another name (PC renamed, or token copied to another PC) is refused until you click **Confirm this name** on the agent's card; the event is written to the audit log.
- Like the rest of MyServices, the page and the agent route only answer to the networks allowed by `MYSERVICES_ALLOW`. One exception: the public address of a machine with a live agent reaches the agent routes (report and install scripts) and nothing else, until the agent is revoked. Plain HTTP is fine on a trusted LAN; behind a reverse proxy, give the agent the HTTPS address.

**Updates.** The agent card shows its version. **Update now** or the per-agent **Automatic** switch (off by default) makes the agent fetch the new script from MyServices at its next report. Before replacing itself, the agent checks the SHA-256, the signature of the author (the public key is in the script it was installed with) and that the version is newer: a script changed on the server, even a hacked one, is refused.

**Who accepts updates.** « Automatic updates » is ticked by default in the page (`MSV_UPDATES=1`): the agent takes the new scripts, signed by the author, and refuses an unsigned one. Unticked, or in a command written by hand without it, a newly installed agent refuses them. Otherwise its updates are made by running a new command on it (Data sources › Agents and SSH › Agents, « Regenerate the token », round arrows). Agents installed before this choice keep accepting them; `MSV_UPDATES=0` makes them refuse.

**Windows boxes.** « Disks » (`$env:MSV_SMART = '1'`, ticked by default for a new agent) adds the reliability counters of each physical disk. « Backups » (`$env:MSV_BACKUP_DIRS = 'D:\Backups,E:\Save'`) lists those folders every 6 h (names, sizes, dates, never the content); the Backups page then offers them, and applies the pattern and depth of each followed location itself: MyServices can never ask the PC for another folder. `$env:MSV_BACKUPS = '0'` stops it. Running the installer again without them keeps the choices already made.

**Install command.** It holds a code that works once, for 15 minutes, never the token of the agent.

**Encrypted reports without a domain.** With a domain and a certificate in front of MyServices, give the agents that https address: nothing else to do. Without one, open the **HTTPS port of the agents** at the bottom of the Agents page (or `MYSERVICES_AGENT_PORT`): MyServices makes its own certificate, the install commands then use this port and carry its fingerprint, and each machine accepts this server only. This port answers the agents and nothing else. Open it in the firewall of the server; an agent already installed over http moves with « Regenerate the token ». The certificate is in `config/agent-tls.pem`: back it up with `secret.key`, a new one would cut these agents off.

**Backups.** Tick the backups box when creating the agent (`MSV_BACKUPS=1` in the command): a root script set by the installer reads the followed folders (names, sizes, dates, never the content) and refuses any folder outside the list kept on the machine, `/etc/myservices-agent/backup-dirs`. `/home/backup`, `/var/backups`, `/backup` and `/backups` are in it; `MSV_BACKUP_DIRS=/a,/b` adds others. New folders, Proxmox dumps and copies are found the same way, and SSH stays the fallback.

**Proxmox VE, adguardhome-sync, borgmatic.** On a Proxmox host, `MSV_SUDO=1` (always in the command) also sets one root script running read-only `pvesh` calls. adguardhome-sync needs only Docker access. `MSV_BORGMATIC=1`, added by hand to the command, adds a root timer running every 6 h, because Borg cannot run in the agent's sandbox; then pick « Through the machine's agent » in the borgmatic connector.

**Local DNS.** Which way each one is read:

| Your DNS | Read by | What it takes |
|---|---|---|
| AdGuard Home | its connector (API) | the account of its interface |
| Technitium | its connector (API) | a token |
| Pi-hole, dnsmasq, Unbound, BIND, CoreDNS | the agent of the machine, through the connector **Local DNS (through the agent)** | the command the connector gives (`MSV_ADD=dns`) |

On the machine, a root script finds the DNS, native or in Docker, and sends only its records and rules. It runs only when a connector asks for it. AdGuard Home can also be read by the agent, or over SSH, when you do not want to give its account. The **Pi-hole** connector (version 6) gives its statistics, not its records.

**Hypervisors.** The agent reads KVM, Incus and LXD. Proxmox and ESXi are best read by their connector (API, read-only access); the agent reads a Proxmox host only until that API answers. VirtualBox is read over SSH.

**Nginx Proxy Manager.** It is read by its connector, through its API: directly when MyServices reaches the admin port (81), else over SSH. It takes a NPM account kept for MyServices, « View Only », without two-factor authentication. Its web traffic is another reading: it comes from the logs, through the Docker right of the agent.

**NPM already read by an agent.** It keeps working, but the agent will stop reading it in a coming version: open its connector and choose « Move to the API » (the lists are the same). The dashboard then gives the command that takes the right back (`MSV_DROP=npm`).

**Keeping npm-api.sh up to date** (script set up by the agent, path left empty):
- Nothing to do: when a new MyServices version carries a newer npm-api.sh, the agent replaces it at its next report (every 5 min by default), as long as the agent itself is updated (automatic update, or « Update now »).
- The script comes from your MyServices server, not from the Internet, and is checked by its fingerprint twice (when the image is built, then by the agent).
- The old script stays beside it (`npm-api.sh.bak`) and is put back by itself if NPM stops answering. `npm-api.conf` (the NPM account) is never touched: no password to give again.
- To keep your script as it is, untick « Update npm-api.sh automatically » in the connector and paste its command again (`MSV_NPM_AUTO=0`); a button then updates it once when you want.
- **Check it** in the settings of the NPM connector: `npm-api.sh v3.7.2` is up to date, `npm-api.sh v3.6.9 → v3.7.2` is taken at the next report, a button `npm-api.sh v3.7.2` shows when its automatic update is off. Hover the line for the details.
- A copy you set yourself (`MSV_NPM=<path>`) is never replaced: the connector and a banner of the dashboard say when it is behind; keeping it up to date is up to you. A copy in a folder the agent's account cannot read shows `npm-api.sh ?`.

**macOS.** There is no agent for macOS: a Mac is read over SSH.

## Options of the agent's command

Ticked in the page when making the command (Data sources › Agents and SSH › Agents), or set by hand before the command. Linux agent unless said otherwise.

| Option | What it does |
|---|---|
| `MSV_MINUTES` | minutes between two reports (default 5; Windows: `-Minutes`) |
| `MSV_UPDATES=1` | accept the new scripts offered by the server (signed by the author) |
| `MSV_AUTO=1` | ticked by default: turns on sudo, disk health and backups only if the machine has them (no root right given for nothing); a local DNS is added by the command its connector gives; Docker stays ticked by hand |
| `MSV_DOCKER=1` | add the agent's account to the `docker` group, to read the containers |
| `MSV_SMART=1` | disk health with `smartctl` (exact sudo rule per disk); `MSV_ADD=smart` adds it to an agent already installed |
| `MSV_ADD=dns` or `backups` | add one reading to an agent already installed, token and options kept (`backups` with `MSV_BACKUP_DIRS=/a,/b`: folders added to the ones it may read) |
| `MSV_DROP=dns,npm,pve,fail2ban` | take these rights away from an agent already installed, the rest kept |
| `MSV_SUDO=1` | always in the command of the page: read-only root reads, each rule only when its tool is there: ports (`ss`), needrestart, fail2ban, Proxmox (`pvesh`), KVM, Incus, LXD |
| `MSV_BACKUPS=1`, `MSV_BACKUP_DIRS` | backup folders, from the list kept on the machine |
| `MSV_BORGMATIC=1` | borgmatic, through a root timer every 6 h (by hand only, no longer a box of the page) |
| `MSV_DNS=1` | local DNS servers (AdGuard Home, Pi-hole, dnsmasq, Unbound, BIND, CoreDNS) |
| `MSV_NPM`, `MSV_NPM_AUTO=0` | the old way to read Nginx Proxy Manager, on its way out: use its connector |
| `MSV_UNINSTALL=1` | remove the agent (Windows: `-Uninstall`) |


Machines found but not yet followed, SSH keys to authorize and agents not yet installed are listed under **Data sources › Discovery** and counted in the bell of the header.

## Each machine's network

The **Network** tab of a machine's page shows its local IP, the DNS servers it really asks (read with `resolvectl`, else in `resolv.conf`, with a warning when a LAN machine skips all your AdGuard servers), its gateway and interfaces; then every DNS name leading to it (Nginx Proxy Manager, Cloudflare, AdGuard rewrites, vhosts, machine name, PTR), with its state. A Cloudflare name says whether the address is hidden (proxied) or visible (DNS only), and a name that reaches the box with no NPM host behind it is flagged. Cloudflare addresses are never stored: only a fingerprint keyed to your install, to match them with your machines.

## System binaries

Programs installed by hand (`curl | bash`, a downloaded binary) are listed with their version against the latest stable GitHub release, and whether their service runs. They are never updated for you: the official command is shown, to run yourself. A GitHub token (`MYSERVICES_GITHUB_TOKEN`, see [Configuration](configuration.md)) is optional.
