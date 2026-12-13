# Release notes: MyServices 0.60.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.60.1** (13 December 2026) stops flagging a Cloudflare name that Cloudflare redirects itself.

## For everyone

**A name redirected by Cloudflare is no longer « to check »**
- On a machine's Network tab, a name of your box with no NPM host was marked « to check », even when a redirect rule of your Cloudflare zone sends it elsewhere (`www` to the bare domain, say). Such a request never reaches your box: nothing was missing.
- MyServices now asks these names once per collection, like a browser that does not follow the redirect. A redirect made by Cloudflare itself shows in green: « redirected by Cloudflare to … ». A redirect sent by your own server through Cloudflare does not count.
- A name with no NPM host and no Cloudflare redirect stays « to check ».

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.60.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **Cloudflare**: no new right for the token. Only proxied names of your box with no NPM host are asked (anonymous `GET /`), and only when a Cloudflare connector is set.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
