# Release notes: MyServices 0.53.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.53.1** (10 December 2026) makes « Stop following » a machine really mean it: its services, its agent and its VM go quiet with it.

## For everyone

**A machine no longer followed takes its services with it**
- Before, stopping to follow a machine (Machines, « Stop following ») sent one « gone » alert per service, then one « new » alert per service when you followed it again. You had to hide each service by hand.
- Now its services keep their last known state, switched off: no outage, no « gone », no « back », no « new ».
- Its agent no longer raises « agent silent », and its Proxmox VM no longer raises « VM stopped ».
- Following it again brings everything back without a flood of alerts. A VM still stopped at that moment is announced then, as it should be.
- The same applies to a machine switched off on purpose while it does not answer.
- The « Stop following » dialog now says its services and their alerts stop too.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.53.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **API**: unchanged.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
