# Release notes: MyServices 0.64.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.64.1** (19 December 2026) lets Netatmo rest behind Home Assistant even with a broken sensor, and says why a connector is read when it could be in reserve.

## For everyone

**Netatmo behind Home Assistant**
- A sensor that is unreachable and gives no value at all no longer keeps Netatmo out of reserve. Home Assistant stops listing such a sensor after a restart, and MyServices kept waiting for it.
- A sensor, camera or shutter that works is still required there: if Home Assistant lacks one, Netatmo is read directly.

**Why a connector is not in reserve**
- In Settings › Connectors, a connector that could stay in reserve says why it is read: on the hover of its state, and in its open card. For example « Read directly: Home Assistant: sensors 5 of 6 », or « Always read » is ticked, or the other source does not answer.
- The MCP tool `status` gives the same reason to an AI assistant (`direct`).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.64.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
