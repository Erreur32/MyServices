<p><b>English</b> · <a href="menu.fr.md">Français</a> · <a href="../README.md">Back to the README</a></p>

# The menu

One menu on the left holds every page, in six groups; the views of a page are its sub-pages, listed under it, each with its own address. What needs your attention is the « Alerts » filter of each list (Security: its Overview). An entry appears once its source is linked.

| Group | Pages |
|---|---|
| **At a glance** | **Home**: dashboard (what needs your attention), Events (from the last 24 h to one year, as dots, bars, curve or heat map), Availability (a machine that rebooted during an outage, read from its boot time, shows one « Machine restarted » event and grey « restarts », counted as available), with the tab Fleet in figures (counters of every subject that open the page already filtered) |
| **Infrastructure** | **Machines** (all machines, each with its own page and settings; Discovery: the devices found but not followed, the automatic mode, what to do, other suggestions), **Network** (UniFi, Internet box, scan, equipment and devices, diagnostic), **DNS** (every DNS server: overview, domains, records), **Cloudflare** (overview, traffic, domains side by side, security, server and cache, DNS, each proxied name checked against NPM, Apache or nginx), **Virtualization** |
| **Applications** | **Services** (NPM hosts and local services, each with its page; new services; system binaries; declare one with « + Service »), **Video and cameras** (overview, cameras, streams, recordings, Frigate), **Smart home** (overview, Netatmo, Tapo; cameras are on Video and cameras), **AI and agents** (overview, models, agents and MCP, GPU), **Diagrams** (in development, not in the published images yet) |
| **Protection** | **Security** (overview, exposed sites, SSH access, network ports, certificates, Fail2ban, web traffic, Wazuh), **Backups** (by machine, sets with « Find the copies », add backups) |
| **Collection** | **Connectors** (my connectors, available, found to link, read by agents and SSH), **Agents and SSH** (the agents, the SSH connections and the app's SSH key), **Tasks and schedules** |
| **Administration** | **Notifications** (channels, alert rules, my notifications, examples, recent notifications), **Accounts and access**, **Integrations** (API and MCP, Home Assistant over MQTT), **Application** (updates, e-mail, export and import, requests, audit log, logs, information, the About page) |

Profile, Help and About are in the account menu, top right.

Every filter is a toggle: click to turn it off, click again to turn it back on; several can be on together.
