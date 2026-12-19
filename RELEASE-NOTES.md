# Release notes: MyServices 0.65.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.65.0** (19 December 2026) tightens what the Linux agent may do on its machine, and asks less of four connectors.

## For everyone

**Linux agent: fewer rights**
- The health of the disks (SMART) is allowed disk by disk, with one exact sudo rule each, instead of one rule with a wildcard.
- Its systemd service is shut tighter: very tight when the agent has no sudo rule, and without the rights no reading needs when it has some.
- Agents already installed keep working as before. To get these two changes, run the install command again on each Linux machine (Settings › Agents), starting with one.
- A disk added to the machine later is read once the install command is run again.

**Fewer calls to your devices**
- UniFi with a local account: one session is kept, instead of a sign-in at each reading.
- vCenter: the name, address and system of a VM are kept 6 h (1 h for a VM without an address). A new address may show up late.
- Proxmox Backup Server: the summary of each group is read, not the whole list of backups.
- Proxmox Datacenter Manager and the UPnP box can stay in reserve when another connector already reads the same data. They take over when it fails.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.65.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v19 (new), Windows v12 (unchanged). An agent report that is too big is now refused while it is read.
- **Updating**: `docker compose pull`, then `docker compose up -d`. For the Linux agents, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
