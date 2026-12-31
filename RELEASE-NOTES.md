# Release notes: MyServices 0.81.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.81.0** (31 December 2026) removes a false alert about Samba shares and makes several lists easier to sort, filter and read.

## To do after the update

- **Server and agents:** nothing. There is no agent update.

## What changes for you

**Health**
- No more false « Samba share unreachable » when a machine only failed to close a cached folder for a moment. A share that really stops responding still raises the warning.

**Security › Fail2ban › Firewall**
- The firewall problems and the ipset and nft sets now have a search and filters.
- The frames no longer fold, and the machines table fits without scrolling sideways.

**Services › System binaries**
- A new column, « Agent of », names the service each agent works for (Beszel, Dockhand, PatchMon…). The columns are evenly spaced.

**Network**
- Scan: every column of the three lists sorts with a click. Received, sent and total volumes each have their column.
- Devices: the response time has its own column, in colour: green, yellow from 100 ms, red from 300 ms.

**Cloudflare › Traffic and Security**
- The text of the bar charts keeps the size of the page. It used to grow with the window.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.81.0` (amd64 and arm64).
- **Agents**: unchanged, v25.
- **Updating**: `docker compose pull`, then `docker compose up -d`.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
