# Release notes: MyServices 0.84.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.84.0** (1 January 2027) brings in what BanviewR and LogviewR already know, with fewer requests.

## To do after the update

- **Server and agents:** nothing. There is no agent update.
- **LogviewR:** its new figures need a LogviewR newer than 0.25.5. With an older one nothing changes on screen.

## What changes for you

**Security**
- BanviewR's own alerts now show in Security › Fail2ban and Security › Diagnostics: a jail stopped or that no longer sees attacks, a log or a firewall that cannot be read, a Cloudflare address banned, and more.
- One line per kind of alert, with the machines concerned and a link to BanviewR.

**Logs**
- The Logs tab of the machine LogviewR runs on lists the machines it reads: last logs, agent version, services.
- An agent that has sent nothing for an hour is reported.
- Errors, warnings, 4xx and 5xx are listed per file. They cover the last lines of each file, not a period.

**Web traffic**
- Apache's requests of the day (UTC) have their own frame, never added to Nginx Proxy Manager's.

**Everywhere**
- The green confirmation pill shows just under the header and no longer hides its animation.
- LogviewR is asked less often for its biggest files: once an hour.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.84.0` (amd64 and arm64).
- **Agents**: unchanged, v25.
- **Updating**: `docker compose pull`, then `docker compose up -d`.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
