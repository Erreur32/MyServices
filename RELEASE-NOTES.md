# Release notes: MyServices 0.61.3

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.61.3** (14 December 2026) shows the Linux agent as the reading source of its machines.

## For everyone

**Machines read by the Linux agent show « agent »**
- On the Machines list, the Sources column only recognised the Windows agent. A Linux machine read by its agent showed « SSH », or nothing at all when its SSH was off.
- It now shows « agent », as the Windows PCs already did: you can tell at a glance whether the agent or SSH reads each machine.
- When SSH is also set up on such a machine, it is listed greyed out after the agent (hover « +1 »): SSH « in reserve », used only if the agent stops sending readings.
- A machine read over SSH alone keeps its green « SSH » badge, as before.

**A small fix on the machine page**
- The Updates section no longer takes a Linux machine with an agent for a Windows PC.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.61.3` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
