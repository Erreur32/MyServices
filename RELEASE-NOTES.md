# Release notes: MyServices 0.61.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.61.1** (14 December 2026) makes SSH turned off show at once in the Machines list.

## For everyone

**SSH turned off leaves the Machines list at once**
- In 0.61.0, turning SSH off (from Settings › Machines › SSH connections or from a machine's SSH tab) stopped the SSH reading right away, but the « SSH » badge stayed in the Sources column of the Machines list until the next collection of that machine, a few minutes later.
- The badge now goes as soon as the switch is turned off.
- Turned on again, SSH still shows after the next collection: it checks first that the access works.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.61.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
