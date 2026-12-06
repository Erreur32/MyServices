# Release notes: MyServices 0.49.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.49.0** (6 December 2026) edits in windows you can open from any page, counts each fail2ban once with more from BanviewR, and keeps « Deal with now » to one line per service down.

## For everyone

**Edit in a window, from anywhere**
- A set of backups, a machine (its SSH access on the Access tab), a new SSH connection and a connector open in a window over the page you are on.
- Closing it, or « Back », leaves the page as it was: no more edit page reached from several places and a return that lands somewhere else.
- The former edit addresses still work: they open the list with the window over it.
- Backups › Add › « Folders not followed »: « Archive » follows a folder as an archive, and « Set up… » opens its window before following it.

**« Deal with now »: one line per service down**
- Every NPM entry, Apache or nginx domain leading to the same address and port is one service: one line, with its name and how many domains lead to it.
- When a machine no longer answers the ping, only its line stays, with how many services went down with it.
- Each domain still has its event in Events.

**Fail2ban: counted once, and more from BanviewR**
- When BanviewR and LogviewR read the same fail2ban, BanviewR's figures count: totals, statistics, « To check » and alerts. LogviewR's card keeps its figures with a note, and the domains aimed at, which only LogviewR knows, stay.
- LogviewR with fail2ban turned off stays read: its card says fail2ban is not read, and its logs still are.
- **Over 30 days**: bans, distinct addresses, countries, network owners, cities and each jail with its failures.
- **Firewall and ipset**: what BanviewR can read on each machine, its ipset and nft sets with their entries and whether a rule uses them, and the problems it finds with the command it advises. These problems are in « To check » too.

**Home Assistant (MQTT)**: a new « Security » group with fail2ban bans over 24 h, active threats and firewall problems.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.49.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **API**: `GET /api/v1/fail2ban` (read token); an admin token now reaches the services and security settings routes (new services, accepted points, public-ignore, hidden services, security ignore, tools prefs).
- **MCP**: `get_fail2ban` (read), `services_config` (admin, off until switched on), `backups_config` action `ignore`; `list_services` gives the domains and the choices made.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md) for the MQTT group.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
