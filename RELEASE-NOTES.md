# Release notes: MyServices 0.70.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.70.1** (20 December 2026) fixes one table of the Backups page.

## For everyone

**Backups**
- In « Backup folders found », the number of days typed for a folder now follows it when the table is sorted. Before, it stayed in place, in front of another folder, which could then be followed with the wrong delay.

## To do after the update

- Nothing. If you followed folders from this table after sorting it, check their number of days on the Backups page.

## Since 0.70.0

- The Agents page says when a new option exists, and gives one command to add it to all the machines concerned. See [CHANGELOG.md](CHANGELOG.md).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.70.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v23, Windows v15 (unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
