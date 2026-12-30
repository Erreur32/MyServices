# Release notes: MyServices 0.79.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.79.0** (31 December 2026) sets the settings of the app apart in the menu, lets you choose the main colour of each theme, and brings a new Help page.

## To do after the update

- **Server and agents:** nothing. There is no agent update.

## What changes for you

**Side menu**
- Data sources and Administration are at the bottom, on a tinted zone called « App settings », folded at first. No page has moved.
- A small arrow on the right edge of the menu folds it to icons.
- The foot of the menu shows the version, the date and time, the help and a link to GitHub.

**Colours**
- My profile › Appearance offers eight main colours, or any other, for the menu, the links and the buttons. Each theme keeps its own, in your browser.

**Help**
- A search over the whole page, the steps to start, what each group of the menu holds, and the usual troubles with the way to the page that solves them.

**Services and lists**
- All services can be shown as cards or as a table to sort, with the services in trouble first.
- The search of a list now comes before the choice of display, on every page.

**Dashboard**
- The « To deal with now » frame only shows when something needs you.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.79.0` (amd64 and arm64).
- **Agents**: unchanged, v25.
- **Updating**: `docker compose pull`, then `docker compose up -d`.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
