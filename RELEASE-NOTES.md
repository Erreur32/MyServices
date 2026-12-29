# Release notes: MyServices 0.75.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.75.1** (29 December 2026) brings AdGuard Home back on the DNS page when SSH is cut, removes a wave of false DNS alerts, and tidies up the settings of the connectors.

## For everyone

**DNS page: AdGuard Home is back**
- On a machine read by its agent alone, with SSH cut, AdGuard Home had left the DNS page without a word. It is now read through the agent.
- If the agent sends no recent DNS report, MyServices says so instead of hiding the server.

**DNS page: no more alert on every domain**
- Some public DNS servers refuse to answer, Quad9 (9.9.9.9) from France for instance. MyServices took that for « does not know this name » and put every domain to check.
- Such a server is now shown as « refuses to answer » and no longer counts in the comparison.

**Clearer connector settings**
- Each field is as wide as what it holds: short for a port, long for an address.
- A login and its password sit side by side when there is room, and the fields are gathered in titled frames.

## To do after the update

- **Server:** nothing. Update as usual.
- **Agents:** nothing.

## Since 0.75.0

- See [CHANGELOG.md](CHANGELOG.md) for the full list.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.75.1` (amd64 and arm64).
- **Agents**: Linux and Windows stay at v24.
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
