# Release notes: MyServices 0.43.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.43.0** (5 December 2026) gives small fields their intended size again, and brings the Linux agent v13: a quicker answer when Nginx Proxy Manager is down, and an install number so that a later version can tell you when the install command needs to be run again.

## For everyone

**Fields at their intended size**
- About thirty small fields took the whole width of their card: ports, days, hours, schedules (Tasks and schedules), backup ages, SSH settings, session length, import and export. They now have the width they were meant to have.

**Linux agent v13**
- **Nginx Proxy Manager down or refused**: the agent stops at the first list that fails instead of waiting up to 30 seconds for each of the others, and the NPM page shows that error (no longer « install with MSV_NPM to do »).
- **Install number**: a new install writes it, and the agent sends it back. When a later version's install sets more than auto update can (a script beside the agent, sudo rules, the docker group, a timer), **Machines › Agents** will show « Command to run again » on the agents installed before. Agents already in place send no number and are never flagged.
- With automatic update on, each agent moves to v13 at its next report; nothing to reinstall.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.43.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v13, Windows v11 (unchanged).
- **Install number**: `INSTALL_REV` (1 for now) in `install.sh`, written as `"install"` in `/opt/myservices-agent/config.json`, sent in the agent's `options`; `GET /api/v1/agents` gains `redo` (true when the install is older than the current one).
- **Field widths**: the `input` style's `w-full` was generated after every other width and won over them; the widths asked are now forced (`!w-…`).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
