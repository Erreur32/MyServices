# Release notes: MyServices 0.61.2

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.61.2** (14 December 2026) puts the agent first among the reading sources of a machine.

## For everyone

**The agent comes first in the Sources column**
- On the Machines list, the Sources column shows the first source that works, with « +N » for the others. SSH used to come first: a machine read by both its agent and SSH showed « SSH ».
- The order is now agent, then SSH, then the connectors (Proxmox, MynetworK…). Such a machine now shows « agent », which is also how the collection reads it: the agent first, SSH only when the agent is silent.
- If the agent stops sending readings, SSH takes the first place again by itself.
- The head of a machine's page lists all its sources in the same order.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.61.2` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
