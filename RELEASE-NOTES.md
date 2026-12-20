# Release notes: MyServices 0.67.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.67.0** (20 December 2026) makes the sign-in harder to guess and easier to live with behind a reverse proxy, and redoes the Profile and Accounts pages.

## For everyone

**Sign-in**
- Wrong passwords and codes are counted for each account and each address. Someone else's mistakes behind the same reverse proxy no longer keep you out.
- Phone and recovery codes lost: one command on the server turns the two-factor sign-in of an account off.
- Turning two-factor sign-in on signs out your other browsers.

**Behind a reverse proxy**
- Give its address in Settings › Accounts and access › Sessions and proxy, or in the compose file. MyServices then sees the real address of each visitor. The page offers the address it found, and refuses a setting that would lock you out.

**Profile and Accounts, redone**
- Both pages have sub-tabs and aligned frames. The accounts are in a sortable table, and a new one is made in a window.

**Agents**
- They never send their token to another address than the one you gave.
- The install command proposes the https address of MyServices, and its code works for 15 minutes.
- A wrong token on one machine no longer silences the others.

## Good to know

- Behind a reverse proxy, `MYSERVICES_ALLOW` also applies to the visitor once the proxy is declared.
- An agent whose address redirects (http to https) is now refused: give it the final address.
- Too many failures on one account block it for 15 minutes, for its owner too. Browsers already signed in stay signed in.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.67.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v21 and Windows v14 (both new, signed).
- **Database**: one column added by itself at the first start.
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
