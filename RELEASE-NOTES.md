# Release notes: MyServices 0.52.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.52.0** (8 December 2026) puts Security › Fail2ban in tabs instead of one long page, and keeps the cameras on the Video and cameras page only.

## For everyone

**Fail2ban in tabs**
- **Overview**: the five figures, the bans per hour over 24 hours and per day over 7 days, and the **active threats**.
- **Bans**: the addresses banned most, then each source with its jails and latest bans.
- **Statistics**: per jail, the domains aimed at, and BanviewR's own 30 days (countries, network owners, places).
- **Machines**: the Fail2ban of each machine, read by its agent or over SSH.
- **Firewall**: what BanviewR reads of the firewall, its problems and the ipset and nft sets.
- Each tab has its own address, an empty tab is hidden, and a red or yellow dot marks the tab that needs a look: red for an active threat, red or yellow for a firewall problem, yellow when a machine's Fail2ban goes up.
- The machine page and this page now share the same tab bar.

**Cameras only on Video and cameras**
- The Home automation pages (Overview, Netatmo, Tapo) no longer show any camera: no pictures, no « Cameras » figure, no camera in « All devices » nor in « To deal with ».
- One line, « 4 cameras: see Video and cameras », leads to the Video page, which lists them all with their brand.
- A brand with cameras only no longer has its own Home automation entry in the menu.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.52.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **API**: unchanged.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
