# Release notes: MyServices 0.70.2

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.70.2** (21 December 2026) makes a few screens clearer and gives the documentation its own pages.

## For everyone

**Services**
- The tiles at the top (online, down, warning) now count every service followed, hidden ones included, and say « including N hidden ». Before, « 0 down » could sit next to red bars.
- In « New services », the row under the pointer is highlighted.

**Virtualization**
- No more badge saying how a host was read. It said « read by the Windows agent » for hosts read by the Linux agent too.

**Agents**
- When you add an option to the agents, each machine still waiting shows the time of its next report, and the window says not to paste the command again.
- The Linux installer, on a machine that already has the agent, waits for the end of the minute before its first report, so the page no longer stays waiting.

**Documentation**
- The README is much shorter. Each topic now has its own page under `docs/`, in English and in French: the menu, machines and agents (with every option of the agent's command), health checks, connectors, backups, alerts and diagrams, access and security, configuration, the API and every MCP tool, Home Assistant over MQTT, and development.
- Several facts were corrected on the way: agent updates are signed by the author, npm-api.sh is updated at the agent's 5-minute report, e-mail is used for account messages only (not for alerts).

## To do after the update

- Nothing.

## Since 0.70.1

- Snyk now checks the dependencies and the Docker image on GitHub. See [CHANGELOG.md](CHANGELOG.md).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.70.2` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v23, Windows v15 (unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
