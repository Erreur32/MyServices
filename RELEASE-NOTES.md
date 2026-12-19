# Release notes: MyServices 0.66.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.66.0** (19 December 2026) protects the machines from a hacked MyServices server: an agent no longer installs whatever the server offers.

## For everyone

**Signed updates**
- The scripts of the agents are signed by the author, with a key that is never on a server. An agent installs an update only when this signature is right, and only for a version newer than its own.
- Agents already installed take one last update as before, then ask for the signature.

**A machine may refuse updates**
- A new install refuses the scripts of the server by default. Its updates are then made by running a new command on the machine.
- Tick « Accept the new scripts » when making the command to let the agent update itself, with the signature checked.
- Agents already installed keep accepting. The Agents page shows « On site » for a machine that refuses.

**Install command**
- It holds a code that works once, for 24 hours, instead of the token of the agent. Left in the history of a terminal, it is worth nothing once used.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.66.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v20 and Windows v13 (both new).
- **Development**: Vite 6.4.6, for a critical advisory on its development server.
- **Updating**: `docker compose pull`, then `docker compose up -d`. For the agents, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
