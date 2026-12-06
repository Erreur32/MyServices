# Release notes: MyServices 0.46.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.46.0** (6 December 2026) reads the programs installed by hand again on demand, and lists through the MCP the backup folders no set follows yet.

## For everyone

**Installed by hand: « Read again now »**
- The programs installed by hand (croc, uv, the Beszel or Pulse agents…) were read every 6 h only: a program you had just updated kept its old version on the page for hours.
- Services › Installed now has a **Read again now** button, at the top of the page. It reads the whole network, or only the machine picked in the filters (« Read web1 again »). The same button is in each program's sheet.
- A machine read over SSH is read again at once: about a minute. A machine with a Linux agent 15 is read at the agent's next report (15 min at most), then one more report a minute later. The agent still runs only its own fixed command: MyServices never sends it one.
- While a reading is awaited, a line gives each machine's expected time. An agent older than 15 keeps its 6 h, and the line says so.
- The latest GitHub releases are asked again at the same time. One request per machine (or for all of them) every 5 minutes.
- The **Read** column now shows when the programs were actually read, no longer when the machine's health was last read.

**For your AI assistant (MCP)**
- `refresh_installed_tools` (a **runs** token) does the same as the button; `list_installed_tools` tells when each machine was read and until when a reading is awaited.
- `get_backups` now lists `local_dirs`: the backup folders found on the machines' own disks that no set follows yet, with their size, age and newest file, biggest first.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.46.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v15 (reads its installed programs again when asked; auto update takes it at the next report), Windows v11 unchanged.
- **API**: `GET` and `POST /api/v1/tools/refresh` (the request is for admins), `readings` in `GET /api/v1/tools`.
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
