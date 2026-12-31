# Release notes: MyServices 0.81.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.81.1** (31 December 2026) makes the backups react on their own to a change, fixes two causes of false backup alerts, and makes the help and the foot of the menu easier to use.

## To do after the update

- **Server and agents:** nothing. There is no agent update.
- **Only if a backup says « the agent is not allowed to read this folder yet »:** open the Backups page, copy the command shown at the top for that machine (one command for all its folders) and run it there, as root or with sudo. The page updates by itself, in about ten minutes.

## What changes for you

**Backups**
- A folder just followed, moved or allowed on a machine is read by its agent within about ten minutes, then the backups are judged again. No need to wait for the next scheduled run.
- Meanwhile it is shown as « waiting to be read », without an alert.
- One command per machine, at the top of the page, with every folder its agent may not read yet.
- Fewer requests: a series of settings starts one reading instead of one each.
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
