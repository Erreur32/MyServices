# Release notes: MyServices 0.38.7

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.38.7** (3 December 2026) is a security update of one Python dependency. Nothing changes on screen.

## For everyone

**Security**
- A library used by the web server (OpenTelemetry API, brought in by FastAPI) had a flaw: a crafted request header could make the server spend a long time parsing it and slow it down. It is updated to the fixed version.

**Updating**: `docker compose pull`, then `docker compose up -d` (with the `:latest` image). Nothing else to do. See [MIGRATION.md](MIGRATION.md).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.38.7` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Windows v11, Linux v11).
- **Server**: `opentelemetry-api` 1.45.1 to 1.45.3 (GHSA-mf5v-w3w3-f6cg, quadratic-time `traceparent` parsing). Transitive dependency of FastAPI, `requirements.txt` regenerated with `uv pip compile`, hashes checked.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
