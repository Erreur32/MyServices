# Release notes: MyServices 0.39.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.39.1** (3 December 2026) makes the pages calmer and clearer: windows instead of frames at the bottom of the page, fewer false alerts, and real plurals.

## For everyone

**Windows over the page**
- A service's settings (« Réglages » button at the top of its page), a notification, an alert channel or rule, and installing an agent or a new token now open in a window over the page, instead of a frame at the very bottom.
- A window that holds a form closes only by its own Save or Cancel: never by Escape or a click beside it, so nothing typed is lost by accident.
- Services › Installed by hand: the sheet of a program opens in a window, and « Add a tool » is a button at the top.

**Fewer false alerts**
- **Silent agent**: when a machine's agent stops sending (a PC switched off), its services keep their last state instead of being announced gone, then new again. One event says it instead: « Agent silencieux », then « Agent revenu ».
- **Home › NPM**: a domain whose application behind is down is now counted as « service down » (orange): NPM itself works. The service stays red in the services list.

**Programs installed by hand**
- The latest versions from GitHub show within minutes after an update, without waiting for the next full health pass.
- `MYSERVICES_GITHUB_TOKEN` is explained in `deploy/env.example` and the compose example (optional).

**Real plurals**: « 1 service en panne », « 3 services en panne », in French and in English, instead of « service(s) ».

**Updating**: `docker compose pull`, then `docker compose up -d` (with the `:latest` image). Nothing else to do. See [MIGRATION.md](MIGRATION.md).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.39.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v12, Windows v11).
- **Alerts**: new kinds `agent_silencieux` (in the « Machines hors ligne » preset for new rules) and `agent_revenu` (its return to normal).
- **Front**: `Overlay` gets a `form` mode; `plural()` and `byCount()` in `lib/i18n.ts`, by the rule of the page's language.
- **Server**: `msv/core/plural.py`; `server-text.json` covers both forms of every changed text.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
