# Release notes: MyServices 0.60.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.60.0** (13 December 2026) shows your Cloudflare names on the Network tab of the machine they lead to.

## For everyone

**Cloudflare in the DNS card of a machine's Network tab**
- The DNS card now lists the Cloudflare records that lead to the machine, next to NPM, AdGuard, vhosts and PTR, with their own « Cloudflare » filter.
- A record pointing to the machine's address shows on that machine. A record pointing to your box shows on the machine whose NPM receives it (the NPM of your local network, never one on a server outside it). A CNAME is followed to the name it points to.
- Each name says whether its address is hidden (« proxied ») or visible (« DNS only »). A name NPM already shows gets this note on its line, without a second line.
- A name that reaches your box with no enabled NPM host for it is marked « to check »: its visitors most likely land on the default page of NPM.

**Your addresses stay private**
- MyServices still never stores the address of a Cloudflare record. It keeps a fingerprint, made with a key of your install, only to recognise your machines and your box.
- A CNAME keeps its target only when it is a name of your own Cloudflare zones.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.60.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **Cloudflare**: no new right for the token (DNS Read, as before). The names appear after the connector's next reading, up to an hour after the update. A new file, `address.key`, holds the fingerprint key in the cache folder.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
