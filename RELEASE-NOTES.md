# Release notes: MyServices 0.64.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.64.0** (19 December 2026) shortens the dashboard, gives the figures their own page, and lets an assistant read the request counters.

## For everyone

**A new page: Home › Fleet in figures**
- The counters of every subject leave the dashboard for their own page, next to Availability. A click on a figure still opens the filtered list.
- Two subjects join them: home automation (devices online, offline, low batteries, points to look at) and Fail2ban (banned now and over 24 hours, threats).
- « Your installation », the list of the tools MyServices reads, moves there too. The dashboard keeps what matters today: the state of the network, the key figures, what to deal with, the last day and the next tasks.

**Connectors in reserve, more often**
- Netatmo can now stay in reserve behind Home Assistant in a house with shutters: their gateway counted as a device Home Assistant did not read.
- Glances and Netdata of a virtual machine can stay in reserve behind its agent: a virtual machine has no temperature to give, and one is no longer expected.

**Fewer requests, and a truer count**
- LogviewR is no longer asked the same searches at every collection: the domains aimed at by a banned address are kept 6 hours.
- The calls of Tapo and of Nginx Proxy Manager (direct API) now show in Application › Requests. They were missing, although 0.63.0 said every call was counted.

**For an AI assistant**
- The MCP tool `get_requests` (read level) gives the calls of each connector, route by route, with the average per hour since the counters started.
- `status` now says which connectors are in reserve, and who reads their data.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.64.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
