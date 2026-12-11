# Release notes: MyServices 0.55.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.55.1** (11 December 2026) stops a false « no archive » alarm on backups.

## For everyone

**An empty `/home/backup` no longer raises a backup alarm**
- The first time MyServices reads a machine over SSH, it follows that machine's `/home/backup` folder by itself. It did so even when the folder was empty, and the new set was « critical: no archive » at once. This was seen on a Proxmox host that keeps its backups elsewhere.
- An empty folder is now left out. If you want it followed anyway, « Add backups » still offers it.
- A set already created this way stays after the update: if it is of no use, remove it from **Backups › Sets › Remove**. It will not come back.

**An unreadable folder is called unreadable**
- When the account that reads a machine cannot open a backup folder, the page used to say « no archive », as if the folder were empty. It now says « folder unreadable by the account X », with the path, so you know it is a rights issue.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.55.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
