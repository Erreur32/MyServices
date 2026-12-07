# Release notes: MyServices 0.50.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.50.0** (7 December 2026) gives each machine a page in tabs, reads Fail2ban through BanviewR, and makes the menu and the home page easier to follow.

## For everyone

**A machine's page in tabs**
- Its cards are sorted into **Overview, System, Services, Logs, Backups, Access and security**. One tab is shown at a time, and an empty tab is hidden.
- A tab with a trouble carries a **red or yellow dot**, like the menu. A notice about the machine opens the tab that explains it.
- Nothing is folded any more: sensors, disks, backup folders and copies are always in view.
- **Logs**: the logs the machine's health check reads, and the biggest log files of the LogviewR running on it.
- **Wazuh**: every critical, high and medium vulnerability, worst first, in a table you can sort. Each CVE links to its sheet.

**Fail2ban comes from BanviewR**
- Security › Fail2ban, its figures, statistics and alerts now read Fail2ban from **BanviewR** (and from each machine's own, by agent or SSH).
- **LogviewR** reads only logs: its sources and its biggest files.
- « Domains targeted » stays: LogviewR searches its web logs for the addresses BanviewR banned.
- If LogviewR was your only Fail2ban source, link BanviewR in Collection › Connectors.

**Finding your way**
- **The menu** has Infrastructure and Applications groups. « Agents and SSH » is under Collection, and Accounts and access is a single page.
- « Installed by hand » is now **« System binaries »**. « Declare a service » left the menu: it opens from **« + Service »** on All services.
- **Numbers in the menu**: the new services waiting for your choice (yellow), the totals of All services and System binaries (grey).
- **Menu dots**: a red and a yellow dot side by side. Their tooltip gives the count and the names in bold, in a wider bubble on the right of the mouse.
- **The way back**: a machine or service page opened from the home page or a menu dot goes back there, at the same height.

**The home page**
- One line per backup set. A set on a machine that is down goes on that machine's line.
- Each line keeps only its **« Voir »** button. On a connector line it opens that connector's window over the dashboard.
- The « Your fleet live » frame is gone: the key figures above already say it.
- **Fixed**: a machine that answers neither the ping nor SSH is now unreachable, even with SSH set. It used to count as reachable (« Reachable machines » 13/13 with a machine down).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.50.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **Connectors**: LogviewR calls only `log_list_sources`, `log_list_files` and `log_search`, never a `f2b_*` tool. MCP `get_fail2ban` leaves out a LogviewR reading only logs.
- **Addresses**: a machine tab is in the address, `#machines/<ip>/<tab>`. The old addresses still work.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
