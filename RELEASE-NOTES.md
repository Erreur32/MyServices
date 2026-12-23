# Release notes: MyServices 0.74.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.74.0** (23 December 2026) stops calling a whole service « Down » when only one of its minor ports is silent, and announces a new version only once it can really be installed.

## For everyone

**Services with several ports**
- When a Docker container still answers behind its domain, another of its ports that goes silent makes it « To check », not « Down ». The page names the port, and no outage alert is sent.
- Ports that are the role of a service (DNS, web, mail, SSH, databases, MQTT…) still count as an outage.
- A container without any domain works as before: any silent port is an outage.

**« Port role », a new setting**
- Automatic, Essential or Secondary, port by port, for every service, Docker or not. Your choice always wins over the rule.
- Where: the page of a service › Settings › « Watch and alerts ».

**Update notice**
- A new version is announced only once `:latest` really gives it, so `docker compose pull` never brings the old one back.

## To do after the update

- **Server:** nothing. Update as usual.
- **Agents:** nothing, they do not change.

## Since 0.73.0

- See [CHANGELOG.md](CHANGELOG.md) for the full list.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.74.0` (amd64 and arm64). Images are published on a version tag only, and `:latest` moves last.
- **Agents**: Linux and Windows stay at v24.
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
