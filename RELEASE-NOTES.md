# Release notes: MyServices 0.81.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.81.1** (31 December 2026) fixes a backup bug that could turn healthy copies into alerts, and makes the help and the foot of the menu easier to use.

## To do after the update

- **Server and agents:** nothing. There is no agent update.
- **Only if a backup says « the agent is not allowed to read this folder yet »:** open the Backups page, copy the command shown under that folder and run it on the machine, as root or with sudo.

## What changes for you

**Backups**
- Adding a backup set or a copy no longer erases the SSH access kept for a machine that is now followed by an agent. Folders that were read well before could turn to « not allowed to read yet ».

**Help**
- « If it does not work » shows one card per trouble, in two columns. Each title stays on one line, with an « Open » button.

**Menu**
- At the foot of the menu: the help on the left, the date and time, then the version beside the GitHub icon.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.81.1` (amd64 and arm64).
- **Agents**: unchanged, v25.
- **Updating**: `docker compose pull`, then `docker compose up -d`.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
