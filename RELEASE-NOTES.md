# Release notes: MyServices 0.48.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.48.0** (6 December 2026) tidies the Backups menu, reads Fail2ban through BanviewR, can warn you when a backup is late, and shows only what you have linked.

## For everyone

**Backups: three entries instead of six**
- **By machine**, **Sets** and **Add backups**. Each page has an ⓘ icon that says what it is for.
- **Add backups** has three tabs. Sources come first: the ones already wired, then the apps seen in Services, the rest folded. The two other tabs list what MyServices found on your machines that no set watches: folders and cron lines.
- A folder found is followed in one click, with its maximum age, or ignored for good. A cron line can be ignored too, and « Ignored » proposes them again.
- « Copies elsewhere » moved to **Sets**, with a « Find the copies » button. The « no copy elsewhere » badge of By machine leads there.
- The former addresses still work: they open the new place.

**An alert when a backup is late**
- A new alert kind, « Backup late or failing », with its return to normal (« Backup up to date »).
- You choose: nothing is sent until one of your rules ticks it, and no preset turns it on.

**BanviewR connector (Fail2ban)**
- Read-only, with a BanviewR API token that has the `read` scope. One connector covers every fail2ban instance BanviewR follows.
- Security › Fail2ban shows it like LogviewR: jails, bans of the last 24 h, 7-day statistics with the country and network of the most banned addresses, and the addresses banned right now.
- A « threat » is an address banned by two jails or more in a day, so a repeat offender of one jail does not raise an alert.

**Only what is linked**
- Menu entries and tiles that only said « - » or « not linked » are gone: Netatmo or Tapo without their source, Security › Network ports without a network tool, and empty tiles in Network, Security, AI, Video and Domotique.
- Texts name only the tools really read: no « no Fail2ban linked » when an agent reads it, no AdGuard logo for a DNS server read by the agent.
- In alert rules and notifications, the kinds no linked tool can produce are greyed and listed last. They stay selectable.

**The green « ✓ » after an action, in one place**
- It shows as a pill at the top centre of the screen, on every page, even when you have scrolled. It goes after a few seconds, and a click closes it.
- Errors are unchanged: their « Warning » window, then the red line.

**Installed by hand**: every column sorts, and a « Without the disabled ones » chip hides the disabled services.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.48.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **API**: `PUT /api/v1/backups/ignore` (admin); each server of `dns.servers` gives its `tool`; new alert kinds `sauvegarde` and `sauvegarde_ok`.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
