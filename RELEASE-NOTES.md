# Release notes: MyServices 0.77.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.77.0** (30 December 2026) gives most pages the same order, puts search and filters in the header of the lists, and shows the visitors of your sites.

## To do after the update

- **Server and agents:** nothing. There is no agent update.
- **Nginx Proxy Manager read by an agent (advised):** open its connector and choose « Move to the API ». The agent keeps reading it for now, and will stop in a coming version. The steps are in [MIGRATION.md](MIGRATION.md).

## What changes for you

**Same order on most pages**
- What to look at comes first, and nothing shows there when all is well. The figures follow, then the list. Many « Overview » pages are now called « Diagnostic ».
- Search and filters are in the header of the list, closed until you need them. What filters stays named there, with a cross to remove it.
- More lists are tables you can sort.

**Web traffic**
- It has its own entry in the menu, under Infrastructure.
- New Visitors page, read from Rybbit or Umami: people on each site, page views, where they come from.
- Sites shows the domain and the visitors of each site.

**Menu**
- Each group folds with a click on its title. Administration is folded at first.
- Collection is now called Data sources, and holds Discovery.

**Applications**
- Nginx Proxy Manager can be read through its API, directly or over SSH.
- The network box and the network equipment pages are redrawn.
- A camera read by several tools shows once.
- Tapo plugs show their last 24 hours, which were always empty until now.
- Cloudflare gives fewer false warnings about HTTPS and HSTS.

**Fewer requests**
- A service that does not answer is no longer asked again and again in the same collection.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.77.0` (amd64 and arm64).
- **Agents**: unchanged, v25.
- **Updating**: `docker compose pull`, then `docker compose up -d`.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
