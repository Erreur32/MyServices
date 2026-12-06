# Release notes: MyServices 0.49.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.49.1** (6 December 2026) keeps « Deal with now » to the real troubles: one trouble, one line.

## For everyone

**« Deal with now »: one trouble, one line**
- **A machine that no longer answers the ping** has a single line, which names what went down with it: its services and the connectors that read it. For example: « homeassistant no longer answers the ping: down with it, the service Home Assistant and the connector home-assistant ».
- The same line replaces the echoes of that trouble: health « unreachable », backups « machine unreachable » and « Docker unreadable » for that machine.
- **A service down on a machine that answers** has one line (as in 0.49.0, one per service, not per domain), which also says when its connector no longer reads it.
- **A connector alone in trouble** (a token refused, the service up) keeps its own line: that is a trouble of its own.
- Each domain and connector still has its event in Events.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.49.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **Data**: each connector in `data.json` gives `host`, the host of its URL (an address or a name).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
