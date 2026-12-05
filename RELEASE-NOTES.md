# Release notes: MyServices 0.45.5

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.45.5** (5 December 2026) counts the disks of a Glances run in a container once each.

## For everyone

**Glances in a container: the real disks only**
- Glances 5 run in a container lists every file mounted into it: on a machine with an NVIDIA card, 76 rows for 2 disks. The « Fullest disk » fact could so read « /usr/bin/nvidia-debugdump », and a full disk would have been reported once per file.
- The rows are now counted once per disk, under their name on the host: « /rootfs » is shown « / » and « /rootfs/mnt/media » « /mnt/media », in the fact, the full-disk problems and the machine's disks.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.45.5` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v14, Windows v11).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
