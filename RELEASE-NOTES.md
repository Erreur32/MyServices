# Release notes: MyServices 0.53.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.53.0** (9 December 2026) makes the history lead to the trouble: an outage in Availability opens its events, and every event opens the page it talks about.

## For everyone

**Availability: what « 1 reading down » means, and where it leads**
- A reading down is a quarter of an hour in which the service or machine did not answer, even for a minute: often a short restart.
- The text is now a link. Its tooltip gives when it was last seen down; a click opens History › Events on that service or machine only, over the period that holds the outage. The « Only: … ✕ » chip removes the filter.
- When the outage was too short to be confirmed, no event exists for it: the page says so instead of an empty list. Uptime Kuma probes have no events, so their text stays plain.

**Events: each one opens its page**
- A machine's events open its page on the right tab: Access for SSH, System for updates, the agent's frame for a silent agent.
- A service's events (outage, back up, DNS) open the service page; connectors, VMs, threats and jails open their pages.
- A service that is gone has no link.

**Fixed**
- Home, « To deal with now »: with several machines asking for a restart, the button led to the machine list. Each machine now has its own line, and « See the machine » opens its page on the restart frame.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.53.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **API**: the availability report (`/api/v1/availability`) gains `last_down` on each row; nothing else changes.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
