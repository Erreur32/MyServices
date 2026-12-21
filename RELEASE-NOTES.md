# Release notes: MyServices 0.72.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.72.0** (21 December 2026) makes the pages quieter: a failed scheduled task can be ignored, the agents share one version number, and half of the information frames are gone.

## For everyone

**Ignore a failed scheduled task**
- On a machine's page, the « To watch » frame lists each failed scheduled task (Windows) or timer (Linux) on its own line, with **Ignore** (admins).
- An ignored task no longer warns on that machine, and the machine is read again at once. The rest of the machine is still followed.
- The ignored tasks stay listed under the frame, each with **Report again**.

**One agent version number**
- The Windows and Linux agents now share one number, 23: no more wondering which one is newer. A Windows agent 16 updates to 23 with no other change.

**Fewer information frames**
- 80 frames that only described a page or repeated the obvious are gone.
- The cautions stay, as do the frames that say why a page is empty and the hints that prevent a mistake (administrator PowerShell, certificate error, port to open, token shown once, copy of `config/` and `data/` before an update).

## To do after the update

- **Server:** nothing. Update as usual.
- **Windows agents:** version 23 is offered to the agents that accept updates (signed). Nothing else changes on the PC.

## Since 0.71.0

- See [CHANGELOG.md](CHANGELOG.md) for the full list.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.72.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v23 (unchanged), Windows v23 (signed, same script as v16).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
