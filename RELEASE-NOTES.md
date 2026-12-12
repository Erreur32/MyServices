# Release notes: MyServices 0.56.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.56.0** (12 December 2026) gives Discord and Telegram alerts a real layout you can tune per channel, and stops false outages when MyServices itself stops.

## For everyone

**Alerts that are easy to read, your way**
- In **Alerts › Channels › Edit**, a Discord or Telegram channel now has a **Message format** section, with a preview that follows every click.
- **Detailed**: on Discord, one coloured card per event (red for a problem, orange to watch, green for a return), with the machine, the address, the detail, the time and a link. On Telegram, one tidy block per event.
- **Compact**: one line per event, a coloured dot in front. **Plain text**: the message of before.
- Tick the elements you want: machine, IP address, detail, time, link to the event in MyServices, and how long the outage lasted on a return (« outage of 4 min »).
- Discord: pick the card colours, and a mention (`@here`, `@everyone` or a role) in front of a critical problem. Telegram: returns to normal can arrive without a sound.
- **« Try »** now sends an example outage and its return in your format, without calling anyone.
- Your channels switch to the detailed format at the update. Prefer the old messages? Choose « Plain text ».
- The link to MyServices needs `public_url` in the configuration. It was already meant for that, but no channel used it until now.

**No more false outages when MyServices restarts**
- When MyServices stopped or lost its network for a moment, it marked everything down at the same minute: « 1 reading down » on almost every line of Availability, and every machine « offline », its own host included. A pass where nothing at all answers is now set aside, and the pulses stop as soon as MyServices is asked to stop.
- The history now says **« MyServices restarted »**, how long it was stopped, and why: its machine rebooted, or only the container restarted (with the version before and after an update). You can choose it in an alert rule.
- Old « 1 reading down » lines stay until they leave the 30-day window.

**Windows machines**
- The Health section said « Systemd » for a Windows PC: it now says **« Windows services »**.
- Services that Windows stops on purpose (never started since boot, or started on an event and stopped when idle) no longer count as failed, so a Windows PC no longer turns critical for them. This needs **Windows agent 12**.

**Alerts sent**
- The list is now a sortable table with aligned columns; a click on a line shows the message that left. A **« Clear all »** button empties it (rules, channels and the history stay).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.56.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 unchanged, **Windows v12** (automatic update, or « Update now » on the agent).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
