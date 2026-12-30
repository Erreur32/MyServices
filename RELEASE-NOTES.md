# Release notes: MyServices 0.78.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.78.0** (30 December 2026) makes Nginx Proxy Manager simpler to connect, and keeps the window of a connector open while something is left to correct.

## To do after the update

- **Server and agents:** nothing. There is no agent update.
- **Nginx Proxy Manager read by `npm-api.sh` (advised):** open its connector and click « Move to the API ». See [MIGRATION.md](MIGRATION.md).

## What changes for you

**Nginx Proxy Manager**
- A new connector offers two ways: the direct API, marked as advised, and the API over SSH when the port of NPM cannot be reached.
- A connector that runs `npm-api.sh` keeps working. « Move to the API » takes over the address and the account of the script, tests them, and changes nothing if NPM does not answer.
- MyServices no longer installs `npm-api.sh` on a machine over SSH: the script gave the same lists as the API.
- The first test after installing the script no longer fails.

**All connectors**
- When the test fails on saving, the window stays open and says why. Correct, then save again.

**Dashboard**
- The command that takes the Nginx Proxy Manager right back from an agent shows only once a connector has read the NPM of that machine.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.78.0` (amd64 and arm64).
- **Agents**: unchanged, v25.
- **Updating**: `docker compose pull`, then `docker compose up -d`.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
