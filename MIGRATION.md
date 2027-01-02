# Migration guide

What to change, check or expect when updating MyServices from one version to the next. One section per version, newest first. When a
section says **Nothing to do**, `docker compose pull` then `docker compose up -d` is the whole update.

Keep a copy of `config/` and `data/` before any update.

## 0.84.0 → 0.85.0

**Nothing to do.** No agent update, and BanviewR's « read » token stays the same.

- **The bans over 7 days can go up** in Security › Fail2ban when there are more than 1000 a week: the oldest days were missing.
- **A BanviewR token that is refused now shows as an error** on its connector, instead of « no ban ». If that happens, create a new token with the « read » scope in BanviewR.
- **The verdict of the day, the table of its machines and the addresses about to be banned** need a BanviewR newer than 0.74.1. With an older one nothing new shows, without an error.

## 0.83.0 → 0.84.0

**Nothing to do.** No agent update, and the tokens of BanviewR and LogviewR stay the same.

- **LogviewR's machines, errors and Apache traffic** need a LogviewR newer than 0.25.5. With an older one nothing new shows, without an error. After updating LogviewR, they can take up to an hour to appear.
- **BanviewR's alerts** may bring new lines in Security: they were already in BanviewR, MyServices did not read them.

## 0.82.0 → 0.83.0

**Nothing to do.** No agent update. The Network menu now opens on Diagnostics, its first page; every address stays the same.

## 0.81.1 → 0.82.0

**Nothing to do.** No agent update. The availability rates can change a little: a machine switched off for more than 30 minutes, then started again, now counts as an outage. Set a laptop or a PC « Often off » from the Availability page to leave it out.

« Last error » of a port (Network › Diagnostic) is followed from this update on: the errors already counted have no date.

The number of names to look at on DNS › Domains can go up: it now includes the alerts that only Cloudflare › Check showed. They are not new outages.

## 0.81.0 → 0.81.1

**Nothing to do for the update itself.** No agent update.

**If a backup says « the agent is not allowed to read this folder yet »** after a set or a copy was added in an earlier version: the update does not bring the erased SSH access back. Open the Backups page, copy the command shown at the top for that machine (one command for all its folders) and run it there, as root or with sudo. The page updates by itself, in about ten minutes.

## 0.80.0 → 0.81.0

**Nothing to do.** No agent update. A false « Samba share unreachable » on a machine clears at its next health reading.

## 0.79.0 → 0.80.0

**Nothing to do.** No agent update. « Device 1234:1111 » leaves the Machines page at once.

## 0.78.0 → 0.79.0

**Nothing to do.** No agent update. Reload the page once (Ctrl+Shift+R) if the menu looks unchanged.

## 0.77.0 → 0.78.0

**Nothing to do.** No agent update.

**Nginx Proxy Manager read by `npm-api.sh` over SSH (advised):** open its connector, « Move to the API ». Nothing changes if NPM does not answer that way. The script and its `npm-api.conf` stay on the machine: delete them if nothing else uses them.

## 0.76.0 → 0.77.0

**Nothing to do for the update itself.** No agent update.

**Nginx Proxy Manager read by an agent (advised, before a coming version):** the agent will stop reading it.
1. In NPM, create an account kept for MyServices: not administrator, « All Items » visibility, « View Only » everywhere, no two-factor authentication.
2. Open the NPM connector, « Move to the API », check the address, type this account, « Test », then save. If port 81 cannot be reached from MyServices, choose « API over SSH ».
3. Once it answers, the dashboard gives the command that takes the right back from the machine (`MSV_DROP=npm`). It removes the npm-api.sh of the agent; the NPM account stays in `npm/npm-api.conf` of the agent's folder, delete it if nothing else uses it.

**sudo:** the next command of a Linux agent always asks for its read-only sudo rules. An agent installed without them shows « sudo missing »; it keeps working as before.

## 0.75.1 → 0.76.0

**Nothing to do for the update itself.** Applications are now read by connectors you can see, the agent reads the machine only. The reason: a reading that no page listed could stop without anyone knowing, and the agent held root rights for nothing.

**Done by itself at the first start:**
- each AdGuard Home declared by a machine becomes a connector, read as before (agent or SSH). Your settings are first copied to `config/config.json.avant-connecteurs`;
- agents with automatic updates go from 24 to 25 (signed). The others stay at 24 and keep working.

**To do, only if it applies to you:**
1. **An agent in manual update:** Collection › Agents and SSH › Agents, click its update. If it refuses the scripts of the server, make a « New command » and paste it on the machine.
2. **A Proxmox VE host read by the agent (advised, not required):** create the Proxmox VE connector with a read-only token (role PVEAuditor). The agent stops its own reading once the API answers. The API gives neither the temperature nor the fans.
3. **Rights no longer needed (optional):** an automatic update cannot remove a sudo rule. Collection › Agents and SSH › Agents gives one command per machine (`MSV_DROP=…`). Making a new command for the agent (round arrows on its line) does the same.

**Fail2ban:** when BanviewR follows a machine under the same name, the agent leaves Fail2ban to it, and takes over again if BanviewR is silent.

**Going back to 0.75.1:** stop MyServices, put `config/config.json.avant-connecteurs` back as `config/config.json`, then start the older image. Without that copy, 0.75.1 shows each AdGuard Home twice (the machine's setting and the new connector). Settings changed since the update are lost. Agents 25 keep working and read everything again.

## 0.75.0 → 0.75.1

**Nothing to do.** No database change, no new setting and no agent update.

**AdGuard Home on a machine whose SSH is cut:** it comes back on the DNS page by itself at the first collection, read by the agent. If the page says there is no recent DNS report, run the install command of that machine's agent once more, with the DNS box ticked.

## 0.74.0 → 0.75.0

**Nothing to do.** No database change and no new setting to fill in. The new DNS page is complete after the first collection.

**Agents:** they stay at v24. Only to read an **Unbound in Docker** or a **CoreDNS**: run the install command of that machine's agent once more, with the DNS box ticked. The script that reads the DNS runs as root, so an automatic update does not replace it.

**Technitium DNS:** to see its records on the DNS page, fill in « DNS server IP » in its connector, and give the account of the token the « View » permission on each zone. « DNS zones read » at 0 means that permission is missing, or that the server holds no zone.

**Old addresses** of the DNS page still work.

## 0.73.0 → 0.74.0

**Nothing to do.** No database change and no agent update.

**Services with several ports:** some services shown as « Down » become « To check », when only a secondary port of their Docker container is silent. If an outage was already open for such a port, one last « back » notice closes it. To decide otherwise for a port: its service page › Settings › « Port role ».

**Settings file:** the roles chosen by hand are kept in `config/services-meta.json`, under `port_roles`. The key only appears once a role is chosen.

**Image tags:** `:main` is no longer updated. Follow `:latest` or a version number.

## 0.72.0 → 0.73.0

**Nothing to do.** No database change and no new setting.

**Agents:** the agents that accept updates go from 23 to 24 by themselves (signed); the others stay at 23 and keep working. No agent needs a new command: the sudo rules already in place are still recognised. A new command now starts with « Detect » and automatic updates ticked; « Regenerate the token » (round arrows) is the button for it.

**borgmatic:** its box is gone from the install page. An agent that reads borgmatic keeps it, and `MSV_BORGMATIC=1` still works in a command written by hand.

## 0.71.0 → 0.72.0

**Nothing to do.** No database change and no new setting.

**Agents:** Windows and Linux agents now share one version number. The Windows agents that accept updates go from 16 to 23 (signed), with no change in what they read; Linux agents stay at 23.

**Hidden information frames:** some frames were removed from the pages. The ones a browser had hidden stay hidden.

## 0.70.3 → 0.71.0

**The server: nothing to do.** No database change and no new setting.

**Windows agents:** version 16 is offered to the agents that accept updates (it is signed). The new « disks » and « backups » boxes are not set by an update: to use them, make a new command for the PC (Settings › Agents, « New command »), tick them, and paste it in an administrator PowerShell on the PC. The PC keeps its token and its other choices.

**Windows system log:** its errors now stay « to watch » for 6 hours by default, like on Linux, instead of 24. Each machine can change it (its page › Settings › Options).

## 0.70.2 → 0.70.3

**Nothing to do.** No database change, no new setting, and the agents stay the same.

## 0.70.1 → 0.70.2

**Nothing to do.** No database change, no new setting, and the agents stay the same.

## 0.70.0 → 0.70.1

**Nothing to do.** No database change, no new setting, and the agents stay the same.

## 0.69.0 → 0.70.0

**The server: nothing to do.** No database change, no new setting, and the agents stay the same.

**Disk health not added yet on your Linux agents:** the Agents page now gives one command for all the machines it concerns. Install the package `smartmontools` on each one first, then paste the command there.

## 0.68.1 → 0.69.0

**The server: nothing to do.**

**Linux agents on physical machines: run their install command again, to read the disks.** Machines › Agents, the key of the agent (« New command »), tick « Disk health », and install the package `smartmontools` on the machine. An agent installed before keeps working; without the new right it reads only the verdict of the disks, or nothing. The other agents may show « Command to run again »: it is for this option only, nothing else changes.

**Machines read over SSH: change their sudo rule, when you like.** Put `/usr/sbin/smartctl -H -A /dev/sda` (one per disk) in place of `/usr/sbin/smartctl -H /dev/sda`. The old rule still gives the verdict, without the wear.

## 0.68.0 → 0.68.1

**Nothing to do.** No database change, no new setting, and the agents stay the same.

## 0.67.0 → 0.68.0

**Nothing to do.** No database change, and no new port is opened by itself. Agents that update themselves move to the new version alone; the others keep working.

**No domain name, agents in http on your network: optional, recommended.** Open the HTTPS port of the agents at the bottom of the Agents page (or set `MYSERVICES_AGENT_PORT`, for example `"8091"`, in the compose file), allow it in the firewall of the server, then make a « New command » for each agent. Add `config/agent-tls.pem` to your backups: these agents trust that certificate only.

## 0.66.0 → 0.67.0

**The server: nothing to do.** The database gains one column by itself at the first start.

**Behind a reverse proxy (NPM, Caddy...), recommended:** set `MYSERVICES_TRUSTED_PROXIES` to the address MyServices sees the proxy coming from (the address shown for your own session in the Profile page), then restart the container; or, without touching the compose file, declare it in Settings › Accounts and access › Sessions and proxy. The sign-in limit then counts each visitor apart. `MYSERVICES_ALLOW` then applies to the visitor too: an outside address that your proxy let in must be added to it, or it gets « réservé au réseau local ».

**No reverse proxy: nothing changes**, leave both settings empty. **`MYSERVICES_COOKIE_SECURE: "1"` already in your compose file:** it keeps working as before. Behind a declared proxy you may remove it: cookies of https pages are then protected by themselves, and the plain address of the local network works again.

**Agents that update themselves: nothing to do.** For the others, run a new command when you like (Settings › Agents). The address given to an agent must be the final one: an address that redirects (http to https) is now refused. An install command now works for 15 minutes.

## 0.65.0 → 0.66.0

**The server: nothing to do.** The database gains three columns by itself at the first start.

**Agents already installed: nothing to do, they keep working and keep accepting updates.** Their next update (Linux 20, Windows 13) is the last one checked by its fingerprint only: from then on, they install an update only when it is signed by the author.

**New installs refuse the scripts of the server by default.** Their updates are then made by running a new command on the machine (Settings › Agents, « New command »). Tick « Accept the new scripts » when making the command to let the agent update itself. To make an agent already there refuse them too, make it a new command with the box unticked.

Good to know: an install command now holds a code that works once, for 24 hours, instead of the token. A command made before this version and not used yet still works. If you build your own image with changed agent scripts, put an empty « key » in `agent/signatures.json` or sign them with your own key (`scripts/sign_agents.py`).

## 0.64.1 → 0.65.0

**The server: nothing to do.** No volume or database change.

**Linux agents: run their install command again, when you like.** An agent already installed keeps working as before, and its automatic update only replaces its script. The tighter service and the exact SMART rules are set by the install command: Settings › Agents asks to run it again for the agents that send their install number; run it again for the older ones too. If the machine reads the health of its disks, add `MSV_SMART=1` after `sudo env` as the first time. Start with one machine and check its next report before the others.

Good to know: with the new SMART rules, a disk added to the machine later is read only once the install command is run again. Proxmox Datacenter Manager and the UPnP box may now show « In reserve » when another source already reads the same data; « Always read » in their settings turns it off. A new address of a vCenter VM may show up to 6 h late.

## 0.64.0 → 0.64.1

**Nothing to do.** No volume, agent or database change. Good to know: Netatmo may now show « In reserve » when Home Assistant reads all its working devices; « Always read » in its settings turns it off.

## 0.63.0 → 0.64.0

**Nothing to do.** No volume, agent or database change. Good to know: the counters of the dashboard and « Your installation » are now on Home › Fleet in figures. Netatmo, and the Glances or Netdata of a virtual machine, may now show « In reserve » when another source already reads the same data; « Always read » in their settings turns it off.

## 0.62.1 → 0.63.0

**Nothing to do.** No volume, agent or database change. Good to know: some connectors may show « In reserve » after the first collections, because another source already reads the same data; tick « Always read » in their settings to read them anyway. Most connectors are now read at each collection instead of every 5 minutes: to keep a shorter pace for one of them, set « Read every (min) » in its settings. The figures of Application › Requests go up for some connectors, since calls that were missing are now counted.

## 0.62.0 → 0.62.1

**Nothing to do.** No volume, agent or database change. Good to know: the collection no longer sends web requests to mail, DNS and SSH ports, nor to any service that greets first with a banner; those ports still show as « not web ». A mail server's log no longer fills with syntax errors from MyServices.

## 0.61.3 → 0.62.0

**Nothing to do.** No volume or agent change. Good to know: at the first start, the API and MCP tokens already revoked or expired, and the revoked agents, are erased from the database (they no longer worked). From now on, revoking a token or an agent erases it at once; an old agent still sending keeps being told « revoked » for 30 days, so its machine's address is never blocked. Settings › API and MCP now has sub-tabs, and a token is created in a window.

## 0.61.2 → 0.61.3

**Nothing to do.** No volume, agent or database change. Good to know: machines read by the Linux agent now show « agent » in the Sources column of the Machines list; their SSH, if set up, shows greyed out as « in reserve ».

## 0.61.1 → 0.61.2

**Nothing to do.** No volume, agent or database change. Good to know: the Sources column of the Machines list now names the agent first; a machine read by both its agent and SSH shows « agent » instead of « SSH ».

## 0.61.0 → 0.61.1

**Nothing to do.** No volume, agent or database change. Good to know: SSH turned off on a machine now leaves the Sources column of the Machines list at once; turned on again, it shows after the next collection, as before.

## 0.60.1 → 0.61.0

**Nothing to do.** No volume, agent or database change. Good to know: a machine's settings window now has one tab per access (SSH, Agent, Connectors) instead of the Access tab; old `#machines/<ip>/access` links open the SSH tab. Settings › Machines › SSH connections can turn SSH off on the machines where the agent reads everything: nothing is turned off unless you click.

## 0.60.0 → 0.60.1

**Nothing to do.** No volume, agent or database change, and no new right for the Cloudflare token. Good to know: a proxied Cloudflare name of your box with no NPM host is now asked once per collection (anonymous `GET /`), to tell a redirect Cloudflare makes itself; nothing is asked without a Cloudflare connector.

## 0.59.2 → 0.60.0

**Nothing to do.** No volume, agent or database change, and the Cloudflare token needs no new right (DNS Read, as before). Good to know: Cloudflare names show on a machine's Network tab after the connector's next reading (up to an hour after the update). MyServices creates `address.key` in its cache folder, the key of the address fingerprints: a lost key is made again and the names match again at the next reading.

## 0.59.1 → 0.59.2

**Nothing to do.** No volume, agent or database change. Good to know: the install command of a Linux agent with npm-api.sh set up by the agent now checks the NPM address first. If NPM is not on `127.0.0.1:81`, give its address in the command (« NPM address »). An agent already installed with a wrong address: run a new command with the right one, it now replaces the address in `npm-api.conf` and keeps the account.

## 0.59.0 → 0.59.1

**Nothing to do.** No volume, agent or database change. Good to know: on the Agents page, the machine name now opens the machine settings on its Access tab (agent and SSH).

## 0.58.1 → 0.59.0

**Nothing to do.** No volume or database change. Good to know:
- **Linux agent 18**: agents with automatic update take it by themselves; else « Update now » on the agent. It says the version of its npm-api.sh and replaces the one it installed itself.
- **npm-api.sh installed by an agent** (`MSV_NPM=install`) is updated to the fixed version of MyServices at the agent's next report after it reaches 18: the old one stays as `npm-api.sh.bak`, `npm-api.conf` is kept. To keep your script as it is, run a new command of the agent with the box « Update npm-api.sh automatically » unticked (`MSV_NPM_AUTO=0`).
- **npm-api.sh set by hand** (`MSV_NPM=<path>`) is never replaced: the Agents page and a banner of the dashboard say when it is behind. To let MyServices keep it up to date, run a new command of the agent with the path left empty: the script is then set up for the agent alone (it asks for the NPM account).

## 0.58.0 → 0.58.1

**Nothing to do.** No volume, agent or database change. Good to know: MyServices now installs **npm-api.sh v3.7.2** (« Install npm-api.sh » on the NPM connector, `MSV_NPM=install` on an agent). A script already installed keeps working as it is; updating it to v3.7.2 is advised (its token and backups are no longer readable by other local users, and passwords no longer show in the process list), not required.

## 0.57.0 → 0.58.0

**Nothing to do.** No volume or database change. Good to know:
- **Linux agent 17**: agents with automatic update take it by themselves; else « Update now » on the agent. Until then, the Network tab of that machine shows its cards only and says to update the agent.
- **Addresses and DNS servers of a machine read over SSH** come with its next inventory reading (kept 2 h): the Network tab may say « read at the next reading » for a while after the update.
- **The public IP of the Internet link** needs MynetworK 0.13.14 or later (Freebox), or a UniFi gateway that gives its WAN address.

## 0.56.1 → 0.57.0

**Nothing to do.** No volume, agent or database change (Availability reuses its table). Good to know: restarts are recognised from the update on; outages from before stay as they are. The boot time is read at the next SSH reading or agent report.

## 0.56.0 → 0.56.1

**Nothing to do.** No volume, agent or database change. Good to know: if your NPM account uses two-factor authentication, the NPM connector cannot sign in with it; create an NPM account for MyServices only, without two-factor authentication (Users › Add User, not administrator, Permissions: Item Visibility « All Items » and « View Only »), and enter it in Collection › Connectors.

## 0.55.1 → 0.56.0

**Nothing to do.** No volume or database change. Good to know:
- **Discord and Telegram alerts change look**: they switch to the detailed format (Discord cards, Telegram HTML). To keep the old text: Alerts › Channels › Edit › Message format › « Plain text ».
- **The link to MyServices** in each alert needs `public_url` in the configuration (the page's address as your browser reaches it, ending with `/`). Empty: messages go without a link, as before.
- **Windows agent 12**: agents with automatic update take it by themselves; else « Update now » on the agent. Until then, an old agent still reports trigger-start services as failed.
- The first start after the update writes a « MyServices restarted » event (it needs the heartbeat of a previous start, so the very first one after updating to 0.56.0 says nothing).

## 0.55.0 → 0.55.1

**Nothing to do.** No volume, agent or database change. Good to know: a backup set created by itself on an empty `/home/backup` (critical « no archive » since the first SSH reading of that machine) is not removed by the update: remove it from Backups › Sets › « Remove » if it is of no use. It will not come back.

## 0.54.3 → 0.55.0

**Nothing to do.** No volume, agent or database change. Good to know:
- **Kernel errors now stay « to watch » 6 h** after their last message instead of 12 h. To keep 12 h on a machine: its Settings › Options › « Kernel errors shown ».
- Agents need no update: the kernel journal is still read over 12 h with the same command, and the server keeps only the lines of the chosen window.

## 0.54.2 → 0.54.3

**Nothing to do.** Secrets already saved in clear are encrypted at the next save of any connector; to do it at once: `docker compose exec -u myservices myservices python3 -m msv.tools.manage encrypt-secrets`. Keep `secret.key` with your backups, as before.

## 0.54.1 → 0.54.2

**Nothing to do.** No volume, agent or database change. Good to know: a script that changed an account's e-mail through `PUT /api/v1/me/email` with a session must now send `current` (the account's password) too.

## 0.54.0 → 0.54.1

**Nothing to do.** No volume, agent or database change. Good to know: the backups of a machine whose « Machine followed » is off now show « switched off » instead of « unreachable ».

## 0.53.2 → 0.54.0

**Nothing to do.** No volume, agent or database change. Good to know:
- **Icons are read again** at the first collection: the cache keeps its files, but its keys are now in lower case, so each service is read once more. Services without a domain are read for the first time.
- **Bans by domain** need BanviewR 0.54.0 or later; MyServices reads BanviewR's version once an hour and asks nothing more of an older one.
- **A read token** can now read `GET /api/v1/favicons` and `GET /api/v1/favicon/<file>`.

## 0.53.1 → 0.53.2

**Nothing to do.** No volume, agent or database change. Good to know: a connector that reads a machine you no longer follow (or switched off on purpose) keeps its last known state in the watcher, so following the machine again sends no « connector back » alert.

## 0.53.0 → 0.53.1

**Nothing to do.** No volume, agent or database change. Good to know: services of a machine you no longer follow (or switched off on purpose) stay in the watcher's memory, switched off, so following the machine again sends no « new » alert for each of them.

## 0.52.1 → 0.53.0

**Nothing to do.** No volume, agent or database change. The availability report (`/api/v1/availability`) gains one field per row, `last_down` (when it was last seen down, or `null`).

## 0.52.0 → 0.52.1

**Nothing to do.** No volume, agent or database change. The frames of Security › Fail2ban open unfolded once, even those you had folded before.

## 0.51.0 → 0.52.0

**Nothing to do.** No volume, agent or database change. Good to know:
- **Security › Fail2ban is in tabs**: the old address `#security/fail2ban` opens the Overview tab; each tab has its own address (`#security/fail2ban/statistiques`, `…/pare-feu`…).
- **Cameras are only on Video and cameras**: the Home automation pages no longer show them; a line leads there. A Tapo account with cameras only no longer has a Home automation entry.

## 0.50.0 → 0.51.0

**Nothing to do.** No volume, agent or database change. Good to know:
- **Kernel warnings may go away** after the first health pass: ACPI `AE_NOT_FOUND` messages at boot are now left out.
- **Known kernel messages** are kept in `services-meta.json`: per machine under `kernel_ignore`, for every machine under a top-level `kernel_ignore`. A copy of `config/` keeps them.

## 0.49.1 → 0.50.0

**Nothing to do.** No volume, agent or database change. Good to know:
- **Fail2ban comes from BanviewR.** A LogviewR connector now reads only logs; if you read Fail2ban through LogviewR alone, link BanviewR (Collection › Connectors) to keep Security › Fail2ban. The LogviewR token needs nothing new (read only).
- **Old addresses keep working**: `#services/new` (Declare a service) opens from « + Service »; `#machines/<ip>` opens the Overview tab.

## 0.49.0 → 0.49.1

**Nothing to do.** No volume, agent or database change. Each connector now gives the host of its URL in `data.json` (`connectors[].host`): until the first collection after the update, « Deal with now » shows a connector down beside its machine as before.

## 0.48.0 → 0.49.0

**Nothing to do.** No volume, agent or database change. Good to know:
- **Home Assistant (MQTT)**: a new group « Security » (fail2ban bans over 24 h, active threats, firewall problems). It is on for a new installation and for one that never changed its groups. If you already chose your groups, tick « Security » in Integrations › Home Assistant (MQTT) to get it.
- **BanviewR and LogviewR reading the same fail2ban**: from the first collection, BanviewR's figures count and LogviewR's stay on its card only. Totals of bans may drop: they are no longer counted twice.
- **BanviewR firewall**: read at most every 15 minutes. A token limited to some instances reads only those.
- **MCP `services_config`**: off until an admin switches it on in Settings › API and MCP, like the other `*_config` tools. An admin API token now also reaches its routes; a read token does not.
- **Editing windows**: the former edit addresses (`#settings/backups/<id>`, `#settings/connectors/<type>/<name>`, `#machines/<ip>/settings`, the SSH pages) still work: they open the list with the window over it.

## 0.47.0 → 0.48.0

**Nothing to do.** No volume, agent or database change. Good to know:
- **Backups menu**: three entries (By machine, Sets, Add backups). The former addresses `#settings/backups/unlinked`, `…/copies` and `…/paths` lead to their new place; update a bookmark if you like.
- **New alert kind « Backup late or failing »**: nothing is sent until one of your rules ticks it (Notifications › Alert rules). The first pass after the update is the reference: no burst of alerts for sets already late.
- **BanviewR**: a new optional connector (Fail2ban). It needs an API token with the `read` scope, created in BanviewR.
- **DNS**: each server says which connector reads it from the next collection; until then the page shows it as before.

## 0.46.1 → 0.47.0

**Nothing to do.** No volume or database change.
- **Linux agent 16**: the agents update themselves at their next report. Until then, a program whose file belongs to another account stays « not read ».
- **Cloudflare**: at its next reading, the connector notes which DNS records point to a private address (never the address). Until then, hosts reachable from the LAN only keep their « no ACL » point.
- **Accepted points** are kept in `config/services-meta.json` (« accepted » under each service): keep it with your copy of `config/`.

## 0.46.0 → 0.46.1

**Nothing to do.** No volume, agent or database change. A Beszel agent shown « not read » in Services › Installed (its file belongs to the `beszel` account, so it is never run) gets the version its Beszel hub reports at the next health pass, when a Beszel connector reads that machine.

## 0.45.5 → 0.46.0

**Nothing to do.** No volume or database change. Two things to know:
- The Linux agents update themselves to version 15 at their next report (auto update on); an agent with auto update off shows its update in Collection › Agents. Until then, « Read again now » in Services › Installed reaches that machine only at the end of its usual 6 h (the page says so); machines read over SSH are read again at once.
- The « Read » column of Services › Installed shows the time the programs were read: for a machine whose agent is not on version 15 yet, it still shows the time of its last health pass until the agent is updated.

## 0.45.4 → 0.45.5

**Nothing to do.** No volume, agent or database change. A Glances run in a container now shows one row per disk: its disks may be renamed as on the host (« /rootfs » is shown « / », « /rootfs/mnt/media » « /mnt/media »).

## 0.45.3 → 0.45.4

**Nothing to do.** No volume, agent or database change. Programs whose latest release was never known (a GitHub answer over 500 KB stopped the whole pass) are filled in at the next passes after the update.

## 0.45.2 → 0.45.3

**Nothing to do.** No volume, agent or database change. A storage declared with a mount point in `backups-meta.json` (a Freebox, a NAS) is now offered as the machine of a copy in Backups › a set › « Edit this copy »: a copy of that storage seen through another machine (`/mnt/freebox/…` on Monitor) can be moved onto it, so that one storage is counted once.

## 0.45.1 → 0.45.2

**Nothing to do.** No volume, agent or database change. Three things to know:
- The image now starts tini after switching to the account 10001 (the entrypoint does it). Nothing changes in the compose; a `docker stop` now ends with code 0 instead of `Exited (1)`.
- A Glances connector that showed « HTTP 404 » after an update to Glances 5 reads again by itself.
- Services › Installed by hand shows a line on what GitHub answered: if it says the token is refused, create `MYSERVICES_GITHUB_TOKEN` again with « Public repositories (read-only) ».

## 0.45.0 → 0.45.1

**Nothing to do.** No volume or database change. The Linux agents update themselves to version 14 at their next report (auto update on); an agent with auto update off shows its update in Collection › Agents. Two things to know:
- A container on the host network whose configured port (`PORT`, `BIND`) is not open on its machine no longer becomes a service checked on that port: if such a line showed « down » (an agent that only connects out, like BanviewR's), it disappears; the container itself is still followed.
- Without the optional `smartctl` sudo rule, the agent no longer asks for the SMART health of the disks, so sudo no longer tries to mail a security alert at every run. To get the SMART health, reinstall the agent with `MSV_SMART=1` added after `sudo env` in its install command.

## 0.44.0 → 0.45.0

**Nothing to do.** No volume, agent or database change. Two things to know:
- The DNS check now asks each DNS server 4 times per second instead of 8 (`dns_qps`), so that it stays well under AdGuard Home's limit of 20 per second for a whole /24. If your `config.json` already holds `"dns_qps": 8` (copied from an older `config.example.json`), that value stays: set it to 4, or remove the line, to get the new default.
- Five new connectors (Traefik, Caddy, Apache mod_status, ntfy, VMware ESXi without vCenter) appear in Collection › Connectors › Available; nothing is set up by itself. An ESXi host read by the new connector is no longer read over SSH.

## 0.43.0 → 0.44.0

**Nothing to do.** No setting, volume, agent or database change, no new key. Behaviour that changes by itself, at the next collection: more services get an application (Actual Budget, ComfyUI, Tailscale, Exim, AdGuard Home outside Docker…), so a few cards change name, category or icon on the Services page; a container without a known application shows the title its image declares, or its name without Docker Compose's « -1 ». An application you set by hand on a service stays as it is.

## 0.42.0 → 0.43.0

**Nothing to do.** No setting, volume or database change, no new key. The Linux agent moves to v13: with automatic update on, it updates itself at its next report; otherwise click « Update » on its row in Machines › Agents. Nothing to reinstall: agents installed before this version send no install number and are never shown « Command to run again ». Agents installed from now on carry the number, so that a later version can ask for the command again when its install sets more than auto update can.

## 0.41.0 → 0.42.0

**Nothing to do.** No setting, volume or agent change, no new key. The accounts database gains three columns and one table at the first start (done by itself, nothing lost). Behaviour that changes by itself: nothing until an account turns two-factor sign-in on in **Profile › Two-factor sign-in**; from then on its sign-in asks for a code after the password. API and MCP tokens are not affected. Before turning it on, keep the ten recovery codes somewhere safe: an admin can turn it off for another account (**Accounts and access**, « Turn off 2FA »), never for their own. The key is encrypted with `config/secret.key`: restored without that file, the app codes are refused, but a recovery code still signs in; then turn two-factor sign-in off and on again in Profile.

## 0.40.1 → 0.41.0

**Nothing to do.** No setting, volume, agent or database change. Behaviour that changes by itself: three new read-only MCP tools (`list_agents`, `list_containers`, `get_availability`) are on, like every new tool; turn them off one by one in **Administration › Integrations › API and MCP › MCP tools** if you do not want them. A **read** token now reaches `GET /api/v1/availability`, `GET /api/v1/agents/overview` and `GET /api/v1/containers`.

## 0.40.0 → 0.40.1

**Nothing to do.** No setting, volume, agent or database change. Behaviour that changes by itself: an SVG avatar or custom icon holding a processing instruction (`<?xml-stylesheet?>` or any `<?…?>` other than the XML declaration) is now refused at upload; one already saved stays as it is. With the MQTT export on, Home Assistant gets the « MyServices » update entity at the next publication.

## 0.39.1 → 0.40.0

**Nothing to do.** No volume, agent or database change, no new key. The API and MCP tokens page moved from Accounts and access to **Administration › Integrations › API and MCP** (old `#settings/api` links still work).

Optional: **Administration › Integrations › Home Assistant (MQTT)** publishes MyServices' state to your MQTT broker (Mosquitto…) for Home Assistant. Off until you set it: broker address and port, an account allowed to write `homeassistant/#` and the base topic (`myservices/#` by default), then « Test connection », the switch and « Publish now ». The password is encrypted in `config.json` like the other secrets. Only one MyServices should publish to a given base topic: turn the export off (and « Remove from Home Assistant ») on a test install before turning it on in production.

## 0.39.0 → 0.39.1

**Nothing to do.** No setting, volume, agent or database change. Behaviour that changes by itself: while a machine's agent is silent, its services keep their last state (no more « gone » then « new »), and one « agent silent » event is raised instead, then « agent back »; a rule you already have keeps its kinds (add « Agent MyServices silencieux » by hand in Notifications › Alert rules if you want it). On the home page, an NPM host whose service behind is down is counted as « service down » (a warning), no longer as an NPM failure. Optional: `MYSERVICES_GITHUB_TOKEN` (see `deploy/env.example`).

## 0.38.7 → 0.39.0

**Nothing to do.** No setting, volume or database change. The Linux agent moves to v12: with automatic update on, it updates itself at its next report; otherwise click « Mettre à jour » on its row in Machines › Agents. No new key needed. Until then, Services › Installed by hand names the machines whose agent does not read the programs yet. Machines read over SSH need nothing.

Optional:
- `MYSERVICES_GITHUB_TOKEN`: a GitHub token (no scope needed) for the latest releases of the programs installed by hand. Without it, anonymous requests, few and cached.
- `/etc/myservices-agent/tools` on a machine: one line per program outside the catalog (Services › Installed by hand › Add a tool outside the catalog writes the line to paste).

Behaviour that changes by itself: two new alert kinds, « program stopped » (in the « Machines offline » preset for rules added from now on; a rule you already have keeps its kinds: add it by hand in Notifications › Alert rules if you want it) and « program to update » (history only unless a rule asks for it). The GitHub release of a tag is now created by the image workflow, once the image is published.

## 0.38.6 → 0.38.7

**Nothing to do.** No setting, volume, agent or database change. Security update of a Python dependency (opentelemetry-api) inside the image only.

## 0.38.5 → 0.38.6

**Nothing to do.** No setting, volume, agent or database change. New: MyServices can be installed as a web app from Chrome or Edge (install icon in the address bar, or menu › Install MyServices). The browser only offers it on HTTPS or `localhost`, not on a plain `http://IP:port` address. Nothing changes if you do not use it.

## 0.38.3 → 0.38.4

**Nothing to do.** No setting, volume, agent or database change. Behaviour that changes by itself: a backup copy whose « via » names a weekday (« rsync lun. 05:00 ») and has no rhythm set is judged weekly, so it is no longer « late » a day after an archive made by hand, and its settings show 7 days. To keep such a copy daily, remove the weekday from its « via ». An empty kernel line printed at boot no longer raises « erreurs noyau récentes ».

## 0.38.2 → 0.38.3

**Nothing to do.** No setting, volume or database change. The Windows agent moves to v11: with automatic update on, it updates itself at its next report; otherwise click « Mettre à jour » on its row in Machines › Agents. No new key needed. Behaviour that changes by itself: a Windows report takes about 4 more seconds to collect (up to about 15 s on a PC whose listening table is broken), and a port missing from one agent report is no longer announced down nor removed while it still answers.

## 0.38.1 → 0.38.2

**Nothing to do.** No setting, volume or database change. The Windows agent moves to v10: with automatic update on, it updates itself at its next report; otherwise click « Mettre à jour » on its row in Machines › Agents. No new key needed. Its services stop coming and going on a PC with many listening ports.

## 0.38.0 → 0.38.1

**Nothing to do.** No setting, volume, agent or database change: only the web pages change. A Windows machine with a Windows agent now opens its agent block and a new agent command as Windows, even when its settings have no system set.

## 0.37.4 → 0.38.0

**Nothing to do.** No volume, agent or database change. New per-machine setting (agent's ports → services, default `reachable`): a port an agent reports open that the collector has never reached itself no longer becomes a service nor alerts, so a line such as a browser's own port or a Windows service firewalled to its machine can disappear from Services and from Home's « À traiter maintenant ». Change the setting in the machine's own settings (Options) if you want every agent port followed, or none.

## 0.37.3 → 0.37.4

**Nothing to do.** No setting, volume, agent or database change. Behaviour that changes by itself: a sudo refused over SSH (health, backups, ports, AdGuard Home file) is remembered in `state_dir/nosudo.json` and not asked again for 24 h, so sudo no longer mails a « SECURITY information » at every pass. « Relire » of one machine asks again at once, for instance after adding the sudo rule the page gives.

## 0.37.2 → 0.37.3

**Nothing to do.** No setting, volume, agent or database change. Behaviour that changes by itself: a Shinobi camera picture is now taken at once by Shinobi (`/icon/` route), so « JPEG API » no longer has to be on for each camera. The Shinobi API key needs the « Can View Snapshots » permission for the pictures; without it, the tile now says so.

## 0.37.1 → 0.37.2

**Nothing to do.** No setting, volume, agent or database change. Behaviour that changes by itself: a Tapo camera picture is now read from the camera's stream (`stream1`) by ffmpeg, which the image now carries (about +200 MB). In Settings › Connectors › Tapo, « Test » now tries each camera account; a camera account must be the one created in the Tapo app (case sensitive), not the Tapo e-mail login, which saving now refuses.

## 0.37.0 → 0.37.1

**Nothing to do.** No setting, volume, agent or database change. A Tapo camera picture refused on its video stream now says the real cause on its tile.

## 0.36.0 → 0.37.0

**Nothing to do.** No setting, volume, agent or database change: only the web pages change. Behaviour that changes by itself: the dot of the Connectors menu entry now also lights for a stale or partial reading, and a connector or a service opens on its own page.

## 0.35.10 → 0.36.0

**Nothing to do.** No setting, volume, agent or database change. Two connectors are added, ONVIF and Reolink, in the Stream category: nothing is read until you add one.

## 0.35.9 → 0.35.10

**Nothing to do.** No setting, volume, agent or database change. A Tapo camera picture that cannot be read now shows the whole reason on its tile.

## 0.35.8 → 0.35.9

**Nothing to do.** No setting, volume, agent or database change. A camera picture that cannot be read now says why on its tile. Behind a reverse proxy, the refusal now comes back as `503` instead of `502`, so a proxy such as Cloudflare lets the reason through.

## 0.35.7 → 0.35.8

**Nothing to do.** No setting, volume, agent or database change. The SSH connections page now names the app's key instead of « ESXi key », and the agents page asks for « Read Docker » only on a machine where Nginx Proxy Manager runs.

## 0.35.6 → 0.35.7

**Nothing to do.** No setting or volume change. The agents table gains one column (`reached_url`, the address each agent sends through), added by itself at start. The camera accounts of the Tapo connector are now edited one row per camera and kept in the same form: a config already set keeps working.

## 0.35.5 → 0.35.6

**Nothing to do for the update itself.** No setting, volume, agent or database change. The command of a Linux agent gains a « Read Docker » box (`MSV_DOCKER=1`): it puts the agent's account in the docker group, which is root-equivalent, and lets its service see `/home` read-only, where Docker volumes often live.

**Optional, for the Web traffic page.** On a machine where Nginx Proxy Manager runs in Docker and the agent has its own account, open the machine page, Settings, Access, make a « New command » with « Read Docker » ticked, and run it on the machine. The agent then reads the containers and the access logs of NPM by itself.

## 0.35.4 → 0.35.5

**Nothing to do.** No setting or volume change. The database gains one column on the agents table (`update_offered`), added by itself at start. On the Agents page, the update of each agent now sits in its own column (Auto or Manual, and its state); the automatic update choice of each agent is kept as it was.

## 0.35.3 → 0.35.4

**Nothing to do.** No setting, volume, agent or database change. A container recreated under the same name is now noticed at the next collection, and the command of a Linux agent says which boxes to tick.

## 0.35.2 → 0.35.3

**Nothing to do.** No setting, volume, agent or database change. The home page now tells notifications that are not set, switched off, or without an active rule.

## 0.35.1 → 0.35.2

**Nothing to do.** No setting, volume, agent or database change. The Presets button of the alert rules is gone: « New rule » now starts from an empty rule or from one of the same ready models. Rules already saved, presets included, are kept as they are.

## 0.35.0 → 0.35.1

**Nothing to do for the update itself.** No setting, volume or database change. Linux agents update themselves to version 11 when automatic update is on: a version 11 agent reads the backup folders again before each backups run, and reads the access logs of a Nginx Proxy Manager running in Docker on its machine (totals per site and per hour, and only the 10 busiest addresses of the last hour leave the machine). A machine read over SSH gives the same reading at the next health pass. The account that reads must be able to run `docker ps` and `docker inspect`; without it, the Web traffic page stays empty for that machine and nothing else changes.

**Check your alert rules.** Three new kinds of event exist: « Jail Fail2ban qui monte » now also comes from the Fail2ban of each machine, and « Pic de trafic web » and « Aspiration diffuse d'un site » are new. The « Sécurité et DNS » preset includes them, but a rule you already saved keeps its own list: tick the two new kinds in Settings, Alerts if you want them sent.

## 0.34.3 → 0.35.0

**Nothing to do.** No setting, volume, agent or database change. Once a day the collection asks your DNS servers for the NS of each domain and keeps the answer in `dns-zones.json`, in the existing cache folder. The DNS alerts are now on DNS, Servers: an old address that led to them opens that page.

**Good to know.** With two MyServices on the same network, for example a test instance beside the real one, shift the collection of one of them by a few minutes (Tasks and schedules). AdGuard limits a whole `/24` to 20 queries per second by default, and two collections at the same minute come close to it.

## 0.34.2 → 0.34.3

**Nothing to do.** No setting, volume, agent or database change. A new command now keeps the automatic update choice of the old agent. An agent that lost it with an earlier new command stays on manual: switch it back on from the Agents page if you want it. An install made with the new command clears the cache of the agent, so new rights show on the first report.

## 0.34.1 → 0.34.2

**Nothing to do.** No setting, volume, agent or database change. The Agents page gets an Options column, filled once an agent is in version 8. The NPM mode « Through the agent of the machine » is now called « Machine agent »; saved connectors keep working.

## 0.34.0 → 0.34.1

**Nothing to do.** No setting, volume or database change. Linux agents update themselves to version 8 when automatic update is on. After that, Create a new command opens with the boxes of what the agent already reads ticked. A port wrongly shown down on a machine with a root agent (Docker ports such as 80 and 443) comes back at the next collection.

## 0.33.6 → 0.34.0

**Nothing to change for the update itself.** No setting, volume or database change. Linux agents update themselves to version 7 when automatic update is on; adguardhome-sync, on a machine whose agent has Docker access, then needs nothing more.

The new reads are optional, and each needs the agent installed again with its option (create a new command on the machine's Access page): `MSV_SUDO=1` on a Proxmox VE host, `MSV_DNS=1` for AdGuard Home, Pi-hole, dnsmasq, Unbound and BIND, `MSV_BACKUPS=1` for the backup folders, `MSV_BORGMATIC=1` for borgmatic, `MSV_NPM=<path of npm-api.sh>` or `MSV_NPM=install` for Nginx Proxy Manager. Then pick « Through the machine's agent » in the NPM or borgmatic connector, or add « Local DNS (through the agent) ». With backups or NPM, the service sees `/home` read only instead of hiding it. Try one machine first. Nothing stops working if you skip this: SSH stays in use.

## 0.33.5 → 0.33.6

**Nothing to do.** No setting, volume, agent or database change. Once a week the collection reads the favicon of each proxied service, directly on that service, and keeps it in the existing cache folder. Machine update events start from the first reading after the update: updates already pending do not count.

## 0.33.4 → 0.33.5

**Nothing to do.** No setting, volume, agent or database change. « What changed since yesterday » now shows only what is still a problem: everything stays in History.

## 0.33.3 → 0.33.4

**Nothing to do.** No setting, volume, agent or database change. The home page gets new frames and clickable counters. A false « automatic updates failing » on servers using `mirror+file` sources goes away at the next health reading.

## 0.33.2 → 0.33.3

**Nothing to do.** No setting, volume, agent or database change. The Agents page shows a mark only when something is to be done.

## 0.33.1 → 0.33.2

**Nothing to do.** No setting, volume, agent or database change. Cards of labels and values have a new look.

## 0.33.0 → 0.33.1

**Nothing to do** for the Docker part: no setting, volume or database change. What to know:

- **Linux agent 5**: it adds the list of running systemd services. An agent with automatic update takes it by itself. Otherwise press « Update now » on the Agents page. An agent left on version 4 keeps its whole inventory and only misses that list.
- **Rhythm**: an update never changes how often an agent reports. An agent installed before 0.31.10 keeps its 15 minutes, as shown on the page of its machine. To move it to 5 minutes, create a new command and run it on the machine.
- **Running services** appear over SSH or by agent within two hours after the update, when the machine inventory is read again.
- **Agent install over the internet**: `install.sh` and `install.ps1` now refuse plain http beyond the local network or a VPN, as the agent token would travel unencrypted. Use https, or set `MSV_ALLOW_HTTP=1` to accept it on purpose. Agents already installed are not affected, only a new install or a reinstall.
- **Open ports** starts on the Applications filter: the ports of the machine's own programs are under System or All.

## 0.32.1 → 0.33.0

**Nothing to do.** No setting, volume, agent or database change. Four optional connectors appear: OpenWrt, MikroTik RouterOS, Asus router and TP-Link Archer. None was tested on a real router, and nothing is read until you add one.

## 0.32.0 → 0.32.1

**Nothing to do.** No setting, volume, agent or database change. Reading the generator tag of a page and the Docker networks of a machine gives the same results as before, only quickly on a crafted text.

## 0.31.10 → 0.32.0

**Nothing to do.** The update does these by itself:

- A new `avail_runs` table is added to the database at start. It stays small: about 2 MB estimated with 100 pulsed services, older rows are removed by themselves.
- The 24 hour view of Availability has 96 quarter-hour cells. Older days keep their previous precision.
- `recheck.json` appears next to `ports.json`, and the log may show "contrôle rapide" lines after the watch.
- Machines with a fresh and complete agent report get no inventory, ports or logins SSH connection. If you only used SSH on them, nothing changes.
- The Agents and SSH connections pages now say when an agent cannot read everything. It is optional: run the install command again with `MSV_SUDO=1` after `sudo env` to fill it, or leave SSH doing that part.
- `legacy/` is gone from the repository. It played no part in the Docker image.
- The header choices are kept in each browser, with the collection and the network search on by default.
- Machine notices say since when they last. The count starts at the first health pass after the update, so a notice already there shows a shorter time at first.

## 0.31.9 → 0.31.10

**Nothing to do.** What to know:

- Agents: only a new agent reports every 5 minutes. An agent already installed keeps its rhythm, automatic update included, because the rhythm lives in its system timer and the update only replaces the script. To move one to 5 minutes, run its install command again, with `MSV_MINUTES=5` on Linux, `-Minutes 5` on Windows.
- Cloudflare: a new read-only connector, optional. It needs an API token created in your Cloudflare account, with read access only. It is read once an hour, about 11 calls per domain.
- Cloudflare data: the Traffic page shows the most requested paths and the user agents seen by Cloudflare. They appear to every account of the app that can open the page; client IPs are never read.
- Services: the separate service and edit pages are gone. A saved link to them opens the same service inside the Services list.
- Machines: the list now hides machines powered off or no longer followed, by default. Turn off « Hide powered off and unfollowed », or click the « Off » tile, to see them.
- Service pulse: MyServices now opens a plain TCP connection to the port of each web service every minute, and closes it, to see an outage within 2 to 3 minutes. It sends nothing and uses no account, but a web server may log it. Set it, or set it to 0 to turn it off, in Tasks and schedules: « Edit the schedules », then « Live checks ».
- Availability: the page opens on the machines. Your filters are kept in your browser from then on.
- Assistant: « Review the setup assistant » no longer erases what was validated; « Start over » inside the assistant does.
- SSH page: machines that still need SSH now carry a « Keep SSH » badge and the reason. Nothing is changed for you.

## 0.31.8 → 0.31.9

**Nothing to do.** Two things to expect:

- The Services tiles and curves now count one service per machine, whatever its ports. The curves step down once at the update: earlier points counted each port.
- Tapo: a new optional field, « Camera accounts », gives a picture to cameras without a recorder.
- A connector with a wrong setting is skipped and flagged, the others keep being read. Connectors already saved keep their « Verify HTTPS certificate » setting.

## 0.31.7 → 0.31.8

**Nothing required.** Pull the new image (`docker compose pull`, then `up -d`). No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: unchanged.
- **Behaviour that changes by itself**: an open SSH port no longer asks for anything, and a machine read by its agent no longer gets SSH warnings.

## 0.31.6 → 0.31.7

**Nothing required**, unless you added a Windows Admin Center connector. Pull the new image (`docker compose pull`, then `up -d`). That connector is removed. Before you update, delete it in Settings, Connectors. If you update first, it is ignored and nothing breaks, but it no longer shows on the page: its entry and its encrypted password stay in `config.json` until you delete that entry by hand. Windows Admin Center is still recognised in Services, now on port 20443 too, and the Windows agent gives the Hyper-V VMs and the system of the machine.

- **Data**: the Frigate and Shinobi cameras now carry `ip`, the host of their stream (never its account or path), in `data.json`, which every account and the MCP tools can read.

## 0.31.5 → 0.31.6

**Nothing required.** Pull the new image (`docker compose pull`, then `up -d`). If a Windows Admin Center connector failed on a recent gateway (port 20443), run its test again after the update: no setting changes.

## 0.31.4 → 0.31.5

**Nothing required.** Pull the new image (`docker compose pull`, then `up -d`). The new Windows Admin Center connector is added from Connectors when you want it (address of the gateway, a Windows account allowed to open WAC: by default any member of the local « Users » group of the WAC server).

## 0.31.3 → 0.31.4

**Nothing required.** Pull the new image (`docker compose pull`, then `up -d`): it carries the `tapo` library the new Tapo connector needs. The Tapo connector finds the devices by UDP broadcast on the local network, which works with the compose file's `network_mode: host`; nothing to change if you already use it. A Tapo account is only needed if you add the Tapo connector.

## 0.31.2 → 0.31.3

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`. A new `security_ignore` list may appear in `services-meta.json` once you ignore a Security finding; it is optional.

## 0.31.1 → 0.31.2

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: unchanged.
- **Data**: unchanged.

## 0.31.0 → 0.31.1

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: unchanged.
- **Optional**: the new connector « Internet box (UPnP IGD) » (category Network / DNS) reads any box with UPnP turned on. It needs no account. Leave its address empty to search the local network, which needs `network_mode: host` as in the provided compose file; otherwise paste the box's description address. Its reading includes the public address of the box, in `data.json`, which every account and the MCP tools can read. The Network menu loses its « Freebox » entry: the Freebox is read in « Internet box » (same figures, from MynetworK, no new call), and the old address `#network/freebox` still works. The new « FRITZ!Box » connector (same category) needs a FRITZ!Box user with the « FRITZ!Box settings » right and « Allow access for applications » turned on in the box; its password is kept in the secrets store like the other connectors' secrets, and its reading includes the public address too. The « SFR Box » connector (same category) needs no account, only the box's address; its reading includes the public address too. The connectors « Livebox », « Vodafone Station », « Sagemcom F@st » and « Bbox » (same category) need the account of the box's web interface; their passwords are kept in the secrets store, and their readings include the public address when the box gives it. The same goes for the connectors « T-Mobile Home Internet » (account optional), « Hitron CODA », « Verizon Fios Router » and « Arris SURFboard » (password optional when its status page opens without one). The same goes for the connectors « Swisscom Internet-Box », « Compal Connect Box », « Telekom Speedport » (password optional) and « Technicolor gateway (Homeware) ».
- **Behaviour that changes by itself**: warning notes, the home « To deal with now » frame and the revoked agents start folded on every page (a choice already made in a browser is kept). In card view, Machines groups VMs under their hypervisor node.
- **Optional**: Services › All services has an « Ignored domains » panel. Its list is stored as `public_ignore` in `services-meta.json`; nothing to add by hand.
- **Fix**: `GET /api/v1/machines/advice` answered HTTP 500 since 0.29.0; the setup assistant step 4 works again.

## 0.30.1 → 0.31.0

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are. The Windows installer script (`install.ps1`) now checks what it downloaded before writing anything; it is fetched fresh at each install.
- **Behaviour that changes by itself**: the Statistics menu entry is gone, `#stats` opens the home page, which now holds its counters. The Services page groups the collected rows by application; the filters and the view by machine are still there. Connector forms and messages are in English when the interface is.
- **Optional**: the new Netatmo connector needs an application (client id, client secret, refresh token) created on the Netatmo developer site; its rotating token is kept encrypted beside `config.json` (the config folder, already a volume).

## 0.30.0 → 0.30.1

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour**: none beyond the screens (Freebox page, UniFi view, Network page).

## 0.29.0 → 0.30.0

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour that changes by itself**: camera pictures load without a click for every signed-in user, and the live stream is a new route (`/stream/live`); if a reverse proxy buffers responses, turn buffering off for it. Windows machines get their corrected name at the next health report. Alert thresholds keep the previous defaults until you set them per machine.
- **Browser side**: hidden information frames are remembered in each browser only.

## 0.28.0 → 0.29.0

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour that changes by itself**: the image starts `python3 -m msv.api.run` (it was `msv.api.server` in 0.28.0); only matters if you override the container command. Browsers keep the hashed front files for a year. Command lines run by hand are unchanged since 0.28.0 (`python3 -m msv.tools.manage ...`).

## 0.27.0 → 0.28.0

**Nothing required to update.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Command lines run by hand changed** (only if you use them): `python3 manage.py ...` is now `python3 -m msv.tools.manage ...`, `python3 setup.py ...` is `python3 -m msv.machines.setup ...`, `python3 import_install.py ...` is `python3 -m msv.tools.import_install ...`, always through `docker compose exec myservices`.
- **Old installation without Docker (`install.sh`, systemd units, `refresh-api.py`)**: no longer maintained. The files were removed from the repository and the units start files that no longer exist under their old names. Move to the Docker image.
- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour**: none. The python code moved into the `msv` package and the image starts `python3 -m msv.api.server`; scheduled tasks run as modules.

## 0.26.2 → 0.27.0

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour that changes by itself**: imported icons are stored in an `icons` folder inside the state folder (already a volume). The Windows UPnP (2869) and WSD (5357) ports are no longer reported as unreachable.

## 0.26.1 → 0.26.2

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour that changes by itself**: only the place of some menu items (History under Home; Requests, Audit log and Logs under Application). The addresses of every page are the same, so bookmarks keep working.

## 0.26.0 → 0.26.1

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour that changes by itself**: the Backups, Services warning and Network tiles draw their history, and the Network page gains **Download** and **Upload** tiles. They start empty and fill at each collection (`tile_samples` table, a few thousand more rows, 7 days kept). A new background thread reads the Internet link rate every 2 minutes at most: the Freebox from the connector readers' shared reading (no extra call), the UniFi gateway from the UniFi cards (one MynetworK or controller call at most every 30 s, shared with the pages). UniFi's rate needs MynetworK 0.11.1+ or a UniFi connector with a local account; without it only the Freebox is drawn.
- **Behaviour that changes by itself**: the Agents, AI and agents, Virtualization, DNS and Services pages gain tiles with a history, which start empty and fill at each collection (every 15 minutes). A new background thread sends one DNS query per minute to each DNS server of the DNS page and to Cloudflare (1.1.1.1) and Google (8.8.8.8): if your network blocks outgoing DNS to the Internet, the *External DNS latency* tile stays empty. The Internet rate is kept every minute instead of every two.
- **Optional**: the Freebox rate is read every `fast_every` seconds (300 by default); lower it for the MynetworK connector in Settings → Connectors for a finer curve. The same setting (« Read every ... min ») makes the GPU curves finer: set GpuViewR to 1 minute.

## 0.25.0 → 0.26.0

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Optional, `backups-meta.json`**: a copy of a backup can now carry `"every_days": 7`, the days between two runs (1 to 31) for a copy that does not run every day, such as a weekly rsync to a NAS. It is set in the form of the copy (**Rhythm**), or through the MCP tool `backups_config`. Without it a copy is expected daily, as before.
- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour that changes by itself**: the Machines, Services, Network and Security tiles draw their history. The Network history starts empty and fills at each collection, the Machines health and Network points are kept 7 days (`tile_samples` table, a few thousand rows), and the machines' readings (`metric_samples`) are kept 7 days instead of 24 h (about 40 000 rows for 15 machines). The menu has a new **Collection** group (Connectors, Discovery, Tasks and schedules); bookmarks to those pages keep working.

## 0.24.2 → 0.25.0

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Optional, `services-meta.json`**: a machine can now carry `"temp_warn_c": 75`, its own processor warning threshold in °C (50 to 110; critical is 10 °C higher). It is set on the machine's page (Options › Temperature threshold) or through the MCP `machines_config` action `patch`. Without it, the thresholds stay 85 / 95 °C.
- **MCP**: the new read tool `get_backups` follows the switch of the read tools; `machines_config patch` and `settings_config task_run` follow the switch of their tool. Nothing to switch on again.
- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour that changes by itself**: a machine above its temperature threshold is only flagged after ten minutes (`health.json` gains a `hot` key); container states on the Services and Machines pages follow the health reading between two inventories, so a container stopped since the last inventory may change state at the first health run after the update; a process bound to a bridge or container address becomes « internal » (up, not probed) at the next collection; a disk Beszel cannot read is no longer shown « in fault ».

## 0.24.1 → 0.24.2

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour that changes by itself**: a service whose Docker container is stopped on purpose (never started, exit 0, 137 or 143, or listed in the machine's « Containers stopped on purpose ») shows « off » instead of « down » at the next collection, and no longer sends an alert.

## 0.24.0 → 0.24.1

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Optional, `services-meta.json`**: a machine can now carry `"stopped_ok": ["container-name"]`, the containers that may stay stopped (even with an exit code other than 0, 137 or 143). It is set on the machine's page (Options › Containers stopped on purpose) or through the MCP `machines_config` save. Without it, nothing changes.
- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour that changes by itself**: nothing.

## 0.23.0 → 0.24.0

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **MCP, optional**: a sixth admin tool, `settings_config`, is **off** until you switch it on in Settings › API and MCP (the other `*_config` tools keep the switch you gave them). Its changes are in the audit log as `mcp:<token name>`.
- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour that changes by itself**: a machine whose only kernel notice was the Samba line `CIFS: VFS: Autodisabling the use of server inode numbers` goes back to « ok » at the next health run. Mounting the share with `noserverino` also stops the line at the source.

## 0.22.1 → 0.23.0

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **MCP, optional**: a fifth admin tool, `machines_config`, is **off** until you switch it on in Settings › API and MCP (the other `*_config` tools keep the switch you gave them). Its changes are in the audit log as `mcp:<token name>`.
- **Agents**: unchanged (Linux agent 4, Windows agent 9). Installed agents keep running as they are.
- **Behaviour that changes by itself**: the health file now carries the state of the connectors read by the health task (Beszel); a Beszel that does not answer is listed as failing in the MCP `status`.

## 0.22.0 → 0.22.1

**Nothing to do.** Same app as 0.22.0, whose image was never published: from 0.21.0, read the 0.21.0 → 0.22.0 section below.

## 0.21.0 → 0.22.0

**Nothing required.** No change to the compose file, the image's volumes or variables, or `config.json`.

- **Agents**: the Windows and Linux agent scripts are unchanged (Linux agent 4). Installed agents keep running as they are.
- **Optional, `services-meta.json`**: a new category rule **« Stream »** (camera recorders, stream relays, live broadcasts) is in `services-meta.example.json`. To use it in your own file, add the rule before « Médias » and remove `frigate` from the « Domotique » rule:
  `["Stream", "frigate|shinobi|zoneminder|motioneye|agent-?dvr|ispy|viseron|kerberos|scrypted|go2rtc|mediamtx|rtsp-simple|restreamer|owncast|webcam|camera|\\bnvr\\b"]`.
  Without it, Frigate stays in Home automation in Services; the new « Video and cameras » page recognises these apps anyway.
- **Optional, connectors**:
  - **Frigate** has two new optional fields, `user` and `password`, for its signed-in port 8971 (Frigate 0.14+, a « viewer » account is enough; untick « Verify the HTTPS certificate » for its self-signed certificate). Without them, port 5000 works as before.
  - New connectors, none set by default: **Shinobi**, **go2rtc**, **MediaMTX**, **Owncast** (video), **Open WebUI** and **OpenAI-compatible API** (AI).
- **Optional, per service**: Services › a service's page › « Edit » can now set a display name, an icon, the app, the address to open and an alerts level. They are saved in `services-meta.json` under that service's key, next to what was already there.
- **Behaviour that changes by itself**:
  - Two new menu entries in Inventory, shown only when they have something to show: « AI and agents » and « Video and cameras ».
  - Health alerts use short labels (« Health good », « Health to watch », « Health critical », « Machine unreachable »); notifications, the audit log and the history show them, in both languages.
  - A machine read by a connector switched off on purpose in Settings is « connector off » in Backups, with no alert.
  - An admin can see the picture of a camera on the Video page, only after clicking its play button; it is never kept and each view is written to the audit log.

## 0.20.2 → 0.21.0

**Nothing to do.** No change to the compose file, the image's volumes or variables, `config.json` or `services-meta.json`.

- **Agents**: the Windows and Linux agent scripts are unchanged (Linux agent 4). Installed agents keep running as they are.
- **Security, to know**: an admin token (API or MCP) can now manage the agents (list, create, update, revoke, purge) and every backup setting. Until 0.20.2 the agents needed a browser session. Accounts, tokens, showing a saved secret, installing `npm-api.sh` and the config import stay closed to tokens.
- **MCP, optional**: four new admin tools (`connectors_config`, `backups_config`, `agents_config`, `validate_config`) are **off** until you switch them on in Settings › API and MCP; each answers `help` with its actions. Every change they make is in the audit log as `mcp:<token name>`.
- **Behaviour that changes by itself**:
  - The side menu is tidied up: « Activity » (requests, audit log, logs), Notifications under Administration, the app's SSH key on Machines › SSH connections. Old addresses redirect: `#settings/network` → `#settings/discovery`, `#security/watch` → `#security/overview`, `#settings/ssh` → `#settings/machines/ssh`.
  - The header shows a new release found by the last check, automatic or by « Check now », even with the automatic check off; a « Notices in the header » switch (per browser) turns that off in Settings › Updates.
  - The theme is chosen in the profile only (three more dark themes: One Dark, Nord, Dracula); the account menu has a language switch instead of the light/dark one.
  - At startup the logs give the app's SSH key by its fingerprint only: the public key and the command to authorize it are in Machines › SSH connections. The app keeps its last 10,000 log lines (was 3,000).

## 0.20.1 → 0.20.2

**Nothing to do.** No change to the compose file, the image's volumes or variables, `config.json` or `services-meta.json`.

- **Agents**: the Windows and Linux agent scripts are unchanged (Linux agent 4). Installed agents keep running as they are; no update is offered, none is needed.
- **Behaviour that changes by itself**:
  - A Linux machine with an agent sending fresh reports now gets its health from the agent first; SSH takes over if the agent goes silent. An order set by hand for a machine (`health_sources` in `services-meta.json`) still wins.
  - The figures of each machine are kept 24 hours in the SQLite base (new table `metric_samples`, created on its own): the curves of the machine page fill in over the first minutes (agent) or hours (SSH only).
  - Services › New services no longer lists what a set connector already reads.
- **Optional, Wazuh**: the Wazuh connector has three new optional fields for its indexer (`indexer_url`, `indexer_username`, `indexer_password`) to read the alerts and vulnerabilities. Without them it works as before. Its guide explains the second, read-only user (backend role `readall`). Reload the page once after updating so the connector form shows the new fields.
- **Addresses**: `#settings/machines/ssh/<ip>` is still the page of one SSH connection; `#settings/machines/ssh/new` adds one; `#settings/machines/agents/<ip>` now opens the Agents list with that row lit (the agent's buttons are on its row).
