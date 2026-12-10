# Release notes: MyServices 0.54.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.54.1** (10 December 2026) shows no stale alert for automatic updates, stops reading the backups of a machine you no longer follow, and asks Glances and the sites a little less.

## For everyone

**No stale alert for automatic updates**
- An error of the automatic updates (unattended-upgrades) stayed « failing » for 48 hours, even after a later run went well. Only the errors since the last successful run count now: the alert goes away as soon as the machine got over it.

**A machine not followed: its backups too**
- When « Machine followed » is off, its backup sets, Syncthing and API sources (Synology, Veeam, Proxmox Backup, Home Assistant) are no longer read: no SSH or API call, no alert, « switched off » until you follow it again. Before, an SSH attempt was made at every pass.
- The crontab of a VM read through Proxmox (« cron_via ») works again with a backup declaration brought from another install: its Proxmox alias is found from the machine's address, like the machine's own access.

**Fewer calls**
- Glances: the API that answered (Glances 4 or 5) is asked first, so a Glances 5 is no longer asked a route it does not have at every pass.
- Service icons: a site that sends to a sibling site of the same domain (a shared login page) gets that site's icon. A redirect anywhere else is still never followed.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.54.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
