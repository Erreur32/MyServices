# Release notes: MyServices 0.41.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.41.0** (5 December 2026) lets your AI assistant and your scripts see the agents, the containers and the uptime like the pages do, makes counts agree with their number, and adds two security checks to the project itself.

## For everyone

**Your AI assistant sees more (MCP, read only)**
- **`list_agents`**: the MyServices agents, the silent ones first, with their last report, their version and the latest one, and whether an update is stuck. Nothing of their token is shown.
- **`list_containers`**: Docker on each machine: running, stopped (with their image), unhealthy, restarting, the problems seen, the busiest ones. Machines with a problem first.
- **`get_availability`**: the uptime of services, machines and Uptime Kuma probes over 1 to 90 days, the worst first; « only below 99 % » in one question.
- **`list_events`** also filters by machine and by source (services and machines, or health).
- They are on like every new tool: switch each one off in **Administration › Integrations › API and MCP › MCP tools** if you prefer.

**Counts that agree**
- « 1 active » token (no longer « 1 actifs »), the active connectors of a machine, the devices found by the network scan, the MQTT publications and removals, the containers and archives counted in messages.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.41.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v12, Windows v11).
- **API** (read token): `GET /api/v1/agents/overview`, `GET /api/v1/containers` (new), and `GET /api/v1/availability`, which had no token level and was reached by a session only. The full agent list (`GET /api/v1/agents`, with token hints) stays admin.
- **CI**: `dependency-review` refuses a pull request adding a dependency with a known vulnerability of high severity or above; OpenSSF **Scorecard** scores the repository each week (badge in the README).
- **Code quality**: a first SonarCloud batch (the blocker and 51 of the 52 « bugs »), without any change in behaviour.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
