# Release notes: MyServices 0.44.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.44.0** (5 December 2026) recognizes more of your services, gives the others a readable name, and points every help text to today's menu.

## For everyone

**More services recognized**
- Twelve more applications: Actual Budget, ComfyUI, Kokoro TTS, YoutubeDL-Material, Networking Toolbox, NextExplorer, MyServices, BanviewR, TopviewR, Tailscale, Exim and Go Hass Agent. AdGuard Home and Anubis are also recognized when they run outside Docker.
- A container whose image is only an id (built on the machine, or pulled by digest) is now recognized by the title its image declares (« llama.cpp ») or by its own name when it is exactly an application's (« umami »).

**Readable names for the others**
- A container without a known application shows the title its image declares when it says something, else its name without Docker Compose's replica number: « pl_mail » instead of « pl_mail-php-1 ».
- Containers whose names differ only by case (« TopviewR », « TopViewr ») are one card.

**Help that points to the right place**
- About thirty help texts and messages still said « Settings → Connectors », « Settings → Updates »… They now name today's menu: « Collection › Connectors », « Application › Updates », « Machines », « Notifications »…
- The connector field « Read every (min) » and its help are translated.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.44.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v13, Windows v11).
- **Recognition** (`known_apps.py`): two new clues after the image, both « probable »: `org.opencontainers.image.title` (a base image's title such as « openSUSE Tumbleweed Base Container » is ignored) and the container name equal to an application's key or label.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do; an application set by hand on a service stays. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
