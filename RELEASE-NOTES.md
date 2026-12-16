# Release notes: MyServices 0.62.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.62.1** (16 December 2026) stops the collection from filling a mail server's log: ports that are not web no longer get a web request.

## For everyone

**Quieter probes on ports that are not web**
- To tell whether a port has a web page, the collection asked every open port for one, first in HTTP, then in HTTPS. A mail server took each request as a wrong command, then the HTTPS hello as a protocol error: on one machine, about 400 lines a day in its mail log, since October.
- Mail, DNS and SSH ports (22, 25, 53, 110, 143, 465, 587, 993, 995 and the usual other SSH ports) are no longer asked for a page.
- On any other port, the probe first listens a moment. An HTTP server always waits for the client to speak; a server that greets first (SSH, SMTP, FTP, POP, IMAP) is not web, and it gets no request.
- Nothing changes on screen: these ports still show as « not web », and web pages are still found as before.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.62.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **Probe**: `NOT_WEB_PORTS` and a short banner check (0.4 s) before the web request, in `msv/collect/myservices.py`. The manual « Test » button of a service is unchanged.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
