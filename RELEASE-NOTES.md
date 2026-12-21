# Release notes: MyServices 0.70.3

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.70.3** (21 December 2026) is a security update: nothing changes on screen.

## For everyone

**Security**
- The web server's libraries are updated (fastapi 0.168.3, starlette 1.11.2). The versions used until now had four high-severity issues, found by the new Snyk check: a crafted request could make the server use too much memory or processor.
- The Docker image now takes the Debian security fixes published since its base image when it is built.

## To do after the update

- Nothing. Update as usual; keep MyServices on your local network, as always.

## Since 0.70.2

- No other change. See [CHANGELOG.md](CHANGELOG.md).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.70.3` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v23, Windows v15 (unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
