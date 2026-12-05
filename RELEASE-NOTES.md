# Release notes: MyServices 0.40.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.40.0** (5 December 2026) sends MyServices to Home Assistant, gives your AI assistant and your scripts every update of the network in one call, and links each agent installed by hand to the service it reports to.

## For everyone

**Home Assistant over MQTT**
- New: **Administration › Integrations › Home Assistant (MQTT)**. Enter your broker (Mosquitto…), an account and its password, click « Test connection », turn the switch on: Home Assistant creates the devices by itself (MQTT Discovery), no YAML.
- One **MyServices** device: last pass, network health, services up and down, machines online, backups late, updates waiting, agents to update.
- One device **per machine**: online, processor, memory, fullest disk, temperature, containers (running, unhealthy, stopped, restarting), packages waiting, services running and down, failed system services, failed SSH logins over 24 h, restart required, IP address, last reading. The names of the stopped containers and of the failed services come as attributes.
- One **update** entity per program installed by hand and per MyServices agent. Read only: Home Assistant shows the new version, never installs it.
- Published after each collection, health and backups pass, only what changed. A machine that disappears, or a group you untick, is removed from Home Assistant. « Remove from Home Assistant » takes everything away at once.
- Cards: the custom « Device Card » (its « Integration Card ») shows every machine like its device page.

**Administration › Integrations**
- A new menu entry for what other tools read from MyServices: **API and MCP** (the tokens, moved from Accounts and access) and **Home Assistant (MQTT)**. Old `#settings/api` links still work.

**Services › Installed by hand**
- A **search box**: a program by its name, path, repository, machine, systemd unit or version, combined with the chips.
- **Agents linked to their server**: PatchMon, Pulse, Beszel, Dockhand (Hawser) and Home Assistant (Go Hass Agent) agents say « agent of PatchMon », with a link to the server. The server's page gets an « Agents » section (one row per machine) and its card says « 7 agents » (orange when some need an update). An agent that must follow its server's version (Pulse) is compared with the server, no longer with GitHub.

**Updating**: `docker compose pull`, then `docker compose up -d` (with the `:latest` image). Nothing else to do. See [MIGRATION.md](MIGRATION.md).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.40.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v12, Windows v11).
- **API and MCP**: `GET /api/v1/updates` and `get_updates` (every update of the network, with a summary; `only=` keeps some sections), `GET /api/v1/tools` and `list_installed_tools` (programs installed by hand, with `agent_of`, grouped by server). A read token reaches both.
- **MQTT**: `GET`/`PUT /api/v1/system/mqtt`, `POST /api/v1/system/mqtt/test`, `/publish`, `/remove` (admin, audited). MQTT 3.1.1 client in the standard library (`msv/export/mqtt.py`), no new dependency; TLS always verified; the password encrypted at rest.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
