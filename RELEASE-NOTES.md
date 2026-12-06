# Release notes: MyServices 0.47.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.47.0** (6 December 2026) lets you say a warning is normal, stops asking « public? » for sites the Internet cannot reach, and reads the programs installed by hand that belong to another account.

## For everyone

**« To check »: a button on each point**
- On a service's page, each point of the yellow « To check » box has its own button (admins): « Public site on purpose » or « Not exposed » for a host without access list, « This is normal » for the other settings (SSL not forced, DNS, unknown target, not identified…).
- The choice is remembered with the host as it is now (type, target, domains). If one of them changes, the point comes back by itself.
- An outage, a certificate about to expire and the cleanup points have no button: they are facts of the moment.
- The sheet lists the accepted points, each with « Undo », and the list of services has an « Accepted » filter.

**No more « no ACL » for a site the Internet cannot reach**
- The Cloudflare connector now notes whether each DNS record points to a private address (192.168.x, 10.x…). It never keeps the address itself.
- A host without access list whose names all point to private addresses, or have no record, is shown « 🏠 LAN »: no « no ACL » point, no security alert, and it leaves the exposed sites of the Security page.
- A name outside Cloudflare, public or proxied keeps the question.

**Installed by hand: programs that belong to another account**
- An archive extracted as root keeps the owner of whoever built it (often uid 501 or 1001). MyServices never runs as root a program another account can change, so these programs stayed « not read ».
- Read by the Linux agent (root), such a program now runs under the account that owns its file. That account can change the file anyway, so it gains nothing.
- A file other accounts can write is still never run. Its sheet says why, with the command that fixes it (`chown root:root …` or `chmod go-w …`).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.47.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 (updates itself), Windows v11 unchanged.
- **API and MCP**: `PUT /api/v1/services/accepted` (admin); hosts carry `dns_lan` and `accepted`; each program of `GET /api/v1/tools` and `list_installed_tools` gives `read`, `owner_uid` and `others_write`.
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
