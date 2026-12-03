# Release notes: MyServices 0.39.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.39.0** (3 December 2026) follows the programs you installed by hand on your Linux machines: the ones put with `curl | bash` or as a downloaded binary, that apt and Docker know nothing about.

## For everyone

**New: Services › Installed by hand**
- For each machine, the programs found (croc, uv, yt-dlp, Beszel agent, Ollama, Hawser, Yazi, Lazygit… about thirty known by name), their installed version and the latest stable version published on GitHub.
- For the ones that run all the time (an agent, a daemon), whether their service runs. A service you disabled on purpose shows « disabled » and raises nothing.
- **Nothing is ever updated for you.** The page shows the official update command, to copy and run yourself.
- Per row: ignore a version, mute its notifications, or hide it on one machine.
- A program outside the list: the page writes one line to paste on the machine (the agent never takes an order from the server).
- A program is only run (`--version`, 3 seconds at most) when root or the reading account owns it and nobody else may change it.

**Elsewhere**
- **Home**: the « Updates » group counts the programs to update, only when there is at least one.
- **All services**: the Hermes and Ollama cards show « Update available » when a newer stable version is out.
- **Alerts**: a program whose service should run and does not, and a program with a newer version (history only, unless a rule asks for it).

**Updating**: `docker compose pull`, then `docker compose up -d` (with the `:latest` image). The Linux agent updates itself if automatic update is on; otherwise click « Mettre à jour » on its row in Machines › Agents. See [MIGRATION.md](MIGRATION.md).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.39.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v12 (reads the programs installed by hand, every 6 hours), Windows v11 unchanged. Machines read over SSH get the same reading, cached 6 hours.
- **Local list**: `/etc/myservices-agent/tools` on the machine, one program per line (`name path [repo=owner/name] [arg=…] [unit=…]`).
- **GitHub**: latest releases read at most 15 a pass, kept 12 hours, conditional requests (ETag). Optional `MYSERVICES_GITHUB_TOKEN`.
- **API**: `GET` and `POST /api/v1/tools/prefs` (admin) for the ignored versions, muted and hidden rows.
- **CI**: the GitHub release of a tag is now created by the image workflow, once the image is published.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
