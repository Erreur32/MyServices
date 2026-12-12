# Release notes: MyServices 0.57.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.57.0** (12 December 2026) tells a restart from an outage (a machine that rebooted is no longer counted as down), and sends the scheduled reports in the channel's format.

## For everyone

**A restart is a restart, not an outage**
- MyServices now knows when each machine booted: read over SSH, or sent by the Linux or Windows agent.
- When a machine goes offline and comes back having booted in between, the history shows **one event**, « 🔁 Machine restarted », with how long it did not answer (« no answer to ping for 3 min »), instead of « Machine offline » then « Machine online ».
- It appears at the first collection after the return (15 minutes at most), when the new boot time is read.
- A network cut, where the machine did not boot, stays an outage, as before.

**Availability**
- The minutes of a restart count as available, and show in **grey** in the strip (a new « restart » colour in the legend).
- The line says « 1 restart » in grey instead of « 1 reading down », with a link to the event. The services of that machine follow the same rule.

**Alerts**
- « Machine restarted » can be picked in an alert rule, if you want to be told.

**Reports in the channel's format**
- The scheduled reports of **Notifications** (the morning health report, for instance) now follow the format of their channel, like the alerts: on Discord, **one card per machine**, coloured by its health, with each sensor in a field and a link to the machine; on Telegram, one tidy block per machine.
- Compact gives one line per machine; « Plain text » keeps the message of before.
- The format is set in one place, on the channel (**Alerts › Channels › Edit › Message format**): the editor of a notification now says which one applies, with a link.

Restarts are recognised from this update on: outages from before stay as they are.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.57.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v16, Windows v12).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
