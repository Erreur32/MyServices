# Release notes: MyServices 0.83.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.83.0** (1 January 2027) tells from the menu which topics have something to look at.

## To do after the update

- **Server and agents:** nothing. There is no agent update.

## What changes for you

**Menu**
- Every « Diagnostics » has its own dot: Network, DNS, Web traffic, Cloudflare, Smart home and cameras, AI, Security and Backups. Red is a problem, yellow is something to watch, no dot means all is well.
- Hover a dot to read what is behind it. It follows what the page itself reports: accepted findings and ignored points are left out.
- The dots show under an open topic, or in its panel when the menu is folded to icons.
- Network opens on Diagnostics, now its first page.
- Cloudflare › « Overview » is now called « Diagnostics ». Its address does not change.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.83.0` (amd64 and arm64).
- **Agents**: unchanged, v25.
- **Updating**: `docker compose pull`, then `docker compose up -d`.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
