# Release notes: MyServices 0.53.2

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.53.2** (10 December 2026) finishes the work of 0.53.1: a connector that reads a machine you no longer follow goes quiet too.

## For everyone

**A connector of a machine no longer followed leaves « À traiter maintenant »**
- Before, a connector reading a machine you stopped following (for example GpuViewR on that machine) kept its own line on Home, under « À traiter maintenant », and could still send « connector » alerts.
- Now it has no line and sends no alert while the machine is not followed. Connectors reading other machines keep their lines.
- The same applies to a machine switched off on purpose while it does not answer.
- The machine is found by the connector's own address, else by the NPM host its URL name leads to, else by what the DNS answers for that name, kept only when it is a machine MyServices knows (a name that goes through NPM without being declared there would answer NPM's address).
- The connector itself stays on: to stop reading it, switch it off in Collection › Connectors.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.53.2` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **API**: unchanged.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
