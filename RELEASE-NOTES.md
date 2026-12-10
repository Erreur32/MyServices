# Release notes: MyServices 0.54.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.54.0** (10 December 2026) finds the icons of your services far more often, local domains included, puts them on the security pages with country flags, and shows the bans of each domain read by BanviewR 0.54.0.

## For everyone

**Service icons, found far more often**
- The icon is still read on the service itself. When the service says nothing (an internal Docker address, a machine only NPM can reach, an https backend that wants the site's name), it is now asked to NPM with the domain, as your browser does on the LAN. Nothing goes to an outside icon service.
- More places are read: the web app manifest, `/favicon.svg` and `/apple-touch-icon.png`. Services without a domain (`ip:port`) get their icon too.
- A service that was down when its icon was read is tried again after 30 minutes, 2 hours, 6 hours, then daily, instead of a week later.
- With no icon at all, the logo of the recognised app replaces the grey letter.
- On a service page, the new « Icon » line says where the icon came from: « Read again » reads it at once, « Choose an image » sets your own (PNG, ICO, GIF, JPEG, WebP or SVG, 256 KB at most), kept until « Read again ».

**Security: icons and flags**
- Overview: each site shows its icon; an alias or a sub-domain takes its service's icon, else its parent domain's.
- Fail2ban: a flag before each banned address, each country and each place (SVG files, as flag emojis do not show on Windows), and the icon of each targeted domain.

**Fail2ban: bans by domain (BanviewR 0.54.0)**
- BanviewR now reads the domain of each ban itself. « Targeted domains » shows, per domain, the bans over 24 hours, 7 and 30 days, the last ban, the jails, the paths asked for and the most active addresses with their flag.
- The most banned addresses list the domains they went after.
- With an older BanviewR, LogviewR's search in the web logs stays the fallback.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.54.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **API**: new `GET /api/v1/favicons` (each domain alias and `ip:port` with its icon, `ETag`), open with `GET /api/v1/favicon/<file>` to a **read** token, so LogviewR and BanviewR can show the same icons. Fail2ban statistics may carry `by_domain` details and `domains_by`.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
