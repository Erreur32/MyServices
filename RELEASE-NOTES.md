# Release notes: MyServices 0.71.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.71.0** (21 December 2026) brings the Windows agent closer to the Linux one: disk wear, backup folders, scheduled tasks and crashes, and the same health rules.

## For everyone

**Windows agent 16: two new boxes in its command**
- **Disks:** the wear, read errors, temperature and power-on hours of each physical disk, read by Windows itself and judged with the same thresholds as on Linux. A value Windows does not fill is shown as not read, never as « 0 % worn ».
- **Backups:** give the PC's backup folders (for example `D:\Backups, E:\Save`). The agent lists them every 6 hours (names, sizes, dates, never the content) and the Backups page offers them like the folders of a Linux machine. MyServices can never ask the PC for another folder: it only filters what the PC chose to send.

**Windows health, now read like Linux**
- **Docker containers** on a PC are checked: one stopped, unhealthy or restarting raises a warning, except those allowed to stay stopped.
- **Scheduled tasks** whose last run failed (outside Microsoft's) are listed, like failed timers on Linux. Normal results (running, never run, on battery, session closed) are ignored.
- **Crashes:** unexpected shutdowns and blue screens join the system log errors.
- **System log:** the machine's own settings now apply (how long an error stays « to watch », known messages to ignore).
- **Processor:** a short peak (a game, a build) no longer raises an alert; it must stay above 90 % for ten minutes, like the temperature.

## To do after the update

- **Server:** nothing. Update as usual.
- **Windows agents:** version 16 is offered to the agents that accept updates. To use the new boxes, make a « New command » for the PC (Settings › Agents), tick them and paste it in an administrator PowerShell on the PC. It keeps its token and its other choices.
- **Windows system log:** errors now stay « to watch » for 6 hours by default instead of 24; change it per machine in its Options if you prefer.

## Since 0.70.3

- See [CHANGELOG.md](CHANGELOG.md) for the full list.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.71.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v23 (unchanged), Windows v16 (signed).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
