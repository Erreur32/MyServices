# Release notes: MyServices 0.46.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.46.1** (6 December 2026) gives the Beszel agents their version in Services › Installed.

## For everyone

**Installed by hand: the Beszel agent's version**
- The Beszel installer gives the agent's file to its own `beszel` account, so that the agent can update itself. MyServices never runs a program that another account than root can replace: the Beszel agent stayed « not read », with no version.
- Its version now comes from your Beszel hub, which knows the version of each of its agents. It is taken from the Beszel connector's last good reading, with no new call.
- The row is then compared with the latest release like the others (« up to date » or « update available »), and its sheet says « reported by Beszel ».

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.46.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v15, Windows v11).
- **API and MCP**: each program of `GET /api/v1/tools` and `list_installed_tools` says where its version comes from (`version_from`: `run` or `hub`).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
