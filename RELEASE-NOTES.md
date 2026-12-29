# Release notes: MyServices 0.75.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.75.0** (29 December 2026) rebuilds the DNS page around all your DNS servers, reads more DNS tools, and stops reporting a sync in progress as a fault.

## For everyone

**A new DNS page, in three parts**
- **Overview**: the figures, what to look at with one line per cause, and a card per DNS server. « Settings » on a card opens the settings of that very server.
- **Domains**: one column per server, with the reason beside each verdict.
- **Records**: everything your DNS servers hold, the ones switched off included, with tabs for the custom rules, the machine names and the sources of the check.

**Fewer false alerts**
- When two servers disagree, MyServices asks them again a few seconds later before saying so.
- A change that adguardhome-sync has not copied yet shows as « Waiting for the sync », not as a fault.

**More DNS tools**
- **Technitium DNS**: its records are read by its API and join the DNS page.
- **CoreDNS**, and **Unbound in Docker**: read by the agent.
- BIND, Unbound and CoreDNS are recognized in the services.

**Also**
- Lighter heads on the DNS and Network pages.
- `munin-node` logs far fewer refused connections.

## To do after the update

- **Server:** nothing. Update as usual.
- **Agents:** nothing, except to read CoreDNS or an Unbound in Docker: run the install command of that agent once more, with the DNS box ticked.
- **Technitium:** fill in « DNS server IP » in its connector, and give its account the « View » permission on the zones.

## Since 0.74.0

- See [CHANGELOG.md](CHANGELOG.md) for the full list.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.75.0` (amd64 and arm64).
- **Agents**: Linux and Windows stay at v24.
- **Tried on real servers in Docker**: Technitium, Pi-hole v6, Unbound, BIND 9.20 and CoreDNS, with simple configurations. Native installs were not tried again for this version.
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
