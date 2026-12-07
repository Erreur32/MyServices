# Release notes: MyServices 0.51.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.51.0** (7 December 2026) lets you silence kernel messages you know are harmless, and makes the « To watch » frame of a machine the one place to deal with a notice.

## For everyone

**Known kernel messages**
- On a machine's page, unfold its kernel errors in « To watch »: each line of the log has an **« Always ignore »** button at its end.
- You see what will be kept (times and numbers left out), then choose **on this machine** or **on every machine**. The machine is read again at once, and the warning goes if no other line is left.
- The list is in the machine's settings, **Options** tab, where each message can be taken out.
- A message that is too short is refused, so a whole family of errors can never be hidden by mistake. A disk or memory error never matches a firmware message.
- The server does the filtering: the home page, the Health column, MQTT and MCP all say the same thing.

**One « To watch » frame**
- One line per notice, worst first, with what to do under it when there is something to know.
- A notice with messages behind it unfolds: the whole log, **Copy** and **Ignore**. Opened from a link to the notice, it is already unfolded.
- Kernel errors you set aside are listed at the bottom, with **Reactivate**.
- The Health card keeps its level only: the kernel log is no longer shown twice.

**Fixed**
- ACPI firmware messages at boot (`AE_NOT_FOUND`, a BIOS table naming an object it lacks, common on Supermicro X9 boards) no longer raise a kernel warning. Other ACPI errors still count.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.51.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **API**: `GET` and `POST /api/v1/machines/kernel-known` (admin). Machine setting `kernel_ignore`; the list for every machine is a top-level `kernel_ignore` in `services-meta.json`.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
