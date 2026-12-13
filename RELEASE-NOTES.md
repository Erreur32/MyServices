# Release notes: MyServices 0.59.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.59.0** (13 December 2026) installs a newer, safer **npm-api.sh** for Nginx Proxy Manager.

## For everyone

**npm-api.sh v3.7.2**
- When MyServices sets up `npm-api.sh` for you (« Install npm-api.sh » on the NPM connector, or `MSV_NPM=install` when creating an agent), it now installs **v3.7.2** instead of v3.6.9. It is still a fixed version, checked by its fingerprint before anything is installed.
- The newer script keeps its NPM token and its backups away from the other accounts of the machine, and no longer shows passwords in the process list.
- **Already installed?** Nothing breaks: the lists MyServices reads are the same. Updating your copy to v3.7.2 is advised, not required.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.59.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v17, Windows v12 (both unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
