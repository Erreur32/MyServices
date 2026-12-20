# Release notes: MyServices 0.70.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.70.0** (20 December 2026) adds a new agent option to all your machines with one command.

## For everyone

**Agents**
- When the agents gain an option, the Agents page says it, with the number of machines that can take it. The first one is « Disk health ».
- Each machine concerned has a box, and « Select all » ticks them together. Virtual machines and Windows PCs are left out: they have nothing to add.
- One command, the same for every machine. It keeps the token and the options already there, holds no secret and does not expire.
- The window shows each machine turn from « Waiting » to « Done » at its next report. With root SSH access, it also gives a loop that does them all at once.

## To do after the update

- If the Agents page shows « New option: Disk health »: install the package `smartmontools` on the machines listed, then paste the command on each one.

## Good to know

- The command still has to be run as root on each machine. An agent never gives itself rights, so a hacked MyServices cannot either.
- If `smartmontools` is missing, the command stops and changes nothing.
- « Later » hides the banner. It comes back when another machine is concerned.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.70.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v23, Windows v15 (unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
