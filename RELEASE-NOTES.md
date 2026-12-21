# Release notes: MyServices 0.73.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.73.0** (21 December 2026) makes the agent options simple: a new agent finds by itself what the machine has, gives no root right for nothing, and every option says in one sentence what it does.

## For everyone

**« Detect » for a new Linux agent**
- Ticked by default: the install turns on sudo, disk health, local DNS and backups only if the machine has them.
- A Nginx Proxy Manager running in Docker is offered on the terminal, with its account asked there. Without it, the install goes on.
- Docker stays a box to tick by hand: it is worth root.

**Fewer rights**
- Each sudo rule (ports, services to restart, fail2ban) is set only when its tool is on the machine.

**Better defaults**
- Automatic updates are ticked for a new agent, Linux and Windows: the scripts are signed by the author, an unsigned one is refused.
- Disk health is ticked for a new Windows agent.

**Plain help**
- Every option badge of an agent has a tooltip: installed or not, what it reads, what happens on a machine without it. The install form uses the same sentences.
- The key button of an agent is now « Regenerate the token » (round arrows). It is also how the options of an agent are changed.
- The borgmatic box is gone from the install page (`MSV_BORGMATIC=1` still works by hand).

## To do after the update

- **Server:** nothing. Update as usual.
- **Agents:** nothing. The agents that accept updates go to 24 by themselves; the others stay at 23 and keep working. No new command is needed.

## Since 0.72.0

- See [CHANGELOG.md](CHANGELOG.md) for the full list.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.73.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux and Windows v24 (signed). New install option `MSV_AUTO=1`.
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
