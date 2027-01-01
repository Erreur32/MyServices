# Release notes: MyServices 0.82.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.82.0** (1 January 2027) makes many pages lighter: each one says a thing once, puts what needs you first, and groups long lists. Availability now counts real outages.

## To do after the update

- **Server and agents:** nothing. There is no agent update.
- **A laptop or a PC that is often switched off:** set it « Often off » from the Availability page, so that it leaves the averages and the alerts.

## What changes for you

**Security**
- The Diagnostic has three tabs: « To fix », « Attacks » (one line per kind, the addresses in its details) and « Ignored ».
- Exposed sites shows only what is missing on each site, or « All good », with a search and filters.
- Fail2ban tells each active threat once, one row per kind that unfolds.

**Availability**
- It counts outages and how long they lasted, in place of « readings down ». A restart of less than 30 minutes is never an outage.
- A click on a row lists its outages: an admin can say « It was planned » or « It was a restart ».

**Network**
- Diagnostic no longer reports latency. Port errors have a search, filters and the date of the last error, followed from this version on.
- UniFi has three tabs: « Equipment », one line per device in the order of the cabling, « Cards » and « SFP modules ».

**DNS and Cloudflare**
- DNS › Domains and DNS › Records are grouped by domain, and no longer repeat each other.
- Cloudflare › Check is gone: DNS › Domains lists its alerts, so its number of names to look at can go up. These are not new outages.
- Cloudflare › « Domain settings » shows the settings side by side, and « DNS » is now called « DNS queries ».

**Services, smart home, dashboard**
- System binaries shows one line per program, or one block per machine, with the logo of each program.
- « Smart home and cameras » is one menu entry, with a single Diagnostic. The old addresses still work.
- The dashboard has a « Network health » tile: Internet line, UniFi devices, DNS servers.

**Fixed**
- After a long stop, MyServices catches up on its missed readings one minute after it starts.
- A Windows administrator account was refused on a machine in another language than English.
- UniFi devices that were connected could be counted as offline.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.82.0` (amd64 and arm64).
- **Agents**: unchanged, v25.
- **Updating**: `docker compose pull`, then `docker compose up -d`.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
