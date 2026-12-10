# Release notes: MyServices 0.54.3

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.54.3** (10 December 2026) ends the security review started in 0.54.2: every connector secret is now encrypted on disk.

## For everyone

**Every connector secret is encrypted**
- Passwords and tokens of the connectors are encrypted in `config.json`, with a key kept apart (`secret.key`). That is what lets you export « Settings » without « Secrets » and give it away safely.
- Four kinds of secret fields had been left out and were written in clear: the API token secret of **Proxmox VE**, **Proxmox Backup Server**, **Proxmox Datacenter Manager** and **OPNsense**, the **OPNsense** key, the **Wazuh** indexer password and the **Home Assistant** MCP address.
- They are now encrypted like the others. A test now fails whenever a new connector's secret field would be missed.
- **Values you already saved** are encrypted at the next save of any connector. To do it at once: `docker compose exec -u myservices myservices python3 -m msv.tools.manage encrypt-secrets`.

## What the second review checked

The way secrets are stored, the agent installer (its own account without a shell, files readable by it only, sudo rules limited to exact commands, root scripts owned by root, checked fingerprints for the NPM script and the agent's own updates) and the libraries (pinned with their fingerprints, watched by Dependabot; no open alert). Only the secrets needed a change.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.54.3` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
