# Release notes: MyServices 0.45.3

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.45.3** (5 December 2026) lets a backup copy sit on a mounted storage such as a Freebox or a NAS.

## For everyone

**A copy on a mounted storage**
- A storage with no SSH of its own, read through its mount point on the MyServices host (a Freebox, a NAS mounted in CIFS or NFS), is now offered as the machine of a copy: Backups › a set › « Edit this copy ». Until now only a machine reached over SSH could be chosen, so the same Freebox could show under the name of each machine it is mounted on, and be counted as several destinations.
- The copy's folder must be under the storage's mount point; the source of a set always stays on a machine. The MCP (`backups_config`, `update_location`) can do the same.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.45.3` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v14, Windows v11).
- **Backups settings**: `GET /api/backups/settings` (and the MCP `list`) also gives `storages` (ip, name, mount); `update_location` accepts a storage's address for a copy whose folder is under its `mount`.
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
