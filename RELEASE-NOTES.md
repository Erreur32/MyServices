# Release notes: MyServices 0.59.2

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.59.2** (13 December 2026) fixes the install of a Linux agent that sets up npm-api.sh itself, when NPM is not at its default address.

## For everyone

**Agent install with npm-api.sh: the NPM address is checked**
- The install command now checks that NPM answers at the address given, before anything is set. If nothing answers, it stops and says so: « NPM does not answer at http://… ». It used to end without error, and the agent then never read NPM.
- NPM is looked for at `127.0.0.1:81` unless you give its address in the command (« NPM address »). Give it when NPM uses another port, or runs on another machine of your network.
- A new command with an address now replaces the address of the `npm-api.conf` already there and keeps its account. It used to be ignored.
- A new command without address keeps the one already set, instead of going back to `127.0.0.1:81`.
- An account NPM refuses stops the install. The next command asks for it again.

**Fixing an agent already installed with a wrong address**
- Run a new command for that agent with the right NPM address. The account is not asked again.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.59.2` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged). Only the install command changed.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
