# Release notes: MyServices 0.45.2

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.45.2** (5 December 2026) reads Glances 5 again, tells you what GitHub answers, and lets the container stop cleanly.

## For everyone

**Glances 5 read again**
- Glances 5.0, released today, moved its API to `/api/5` and dropped the `/status` route: the connector showed « HTTP 404 ». It now reads Glances 5, and still reads Glances 4 and 3 as before. Nothing to set: the connector finds the version by itself.

**What GitHub answers, on the page**
- Services › Installed by hand now has a line above the list: whether the GitHub token (`MYSERVICES_GITHUB_TOKEN`) is read, and how many requests are left this hour. It turns orange when GitHub refuses the token, when the quota is reached, or when GitHub is out of reach. No command is needed any more to check a token; the MCP gives the same state.

**A clean stop**
- `docker stop` ended in `Exited (1)`, with « tini: Unexpected error when forwarding signal » in the log: the app was cut instead of closing, and another MyServices watching this machine took it for a crash. The container now stops with code 0. Nothing to change in the compose.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.45.2` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v14, Windows v11).
- **Entrypoint**: switches to 10001 first, then `exec tini -s --` the app (tini kept as PID 1, subreaper too); it no longer needs `CAP_KILL`.
- **GitHub state**: `github-status.json` in the state folder, written at each pass that asks GitHub; in `GET /api/v1/tools` and the MCP `list_installed_tools` as `github`.
- **Code quality**: 56 old SonarCloud remarks fixed, among them 22 regular expressions rewritten without super-linear backtracking.
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
