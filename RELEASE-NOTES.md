# Release notes: MyServices 0.61.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.61.0** (14 December 2026) makes moving between machines and setting their access quicker: a machine picker on the machine page, one tab per access in a machine's window, and an SSH switch on each row of the SSH connections list.

## For everyone

**Go from one machine to another without going back to the list**
- On a machine's page, next to « Back », a button shows the machine you are on. Click it: the other machines are listed, with a search box (name or address), each one with its health dot, its icon and its address.
- The arrows ‹ › on each side go to the previous or next machine, in address order.
- « Back » still takes you to the page you came from, however many machines you went through.

**One tab per access in a machine's window**
- The settings window of a machine now has five tabs: Identity, Options, **SSH**, **Agent** and **Connectors**. The Access tab, which folded the three together, is gone.
- The SSH, Agent and Connectors tabs show their state in their label (active, refused, none…), so you can see it without opening them.
- Links in the app open the right tab: « SSH key to authorize » the SSH tab, « Agent to install » the Agent tab.

**Turn SSH on or off straight from the list**
- In Settings › Machines › SSH connections, each row has its own switch. Off works at once, with « Undo » for 10 seconds. On again takes back the access already known; if there is none, the machine's window opens on its SSH tab.
- « SSH settings » at the end of a row opens the machine's window directly on its SSH tab.

**The agent first: SSH that only doubles it is greyed**
- When the agent reads everything on a machine, its SSH row is greyed: SSH still reads Docker and the listening ports at every pass, on top of the agent.
- One button turns SSH off on all those machines, with « Undo ». Machines that still need SSH are never touched: ESXi, closed NAS, systems with no agent, backups, Proxmox, NPM, AdGuard, or an agent that is silent or incomplete.
- Nothing is turned off by itself: you decide.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.61.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **Addresses**: `#machines/<ip>/ssh`, `/agent` and `/connecteurs` open a machine's window on that tab; old `/access` links open the SSH tab.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
