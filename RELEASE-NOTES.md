# Release notes: MyServices 0.59.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.59.0** (13 December 2026) keeps **npm-api.sh** up to date: the agent that installed it replaces it by itself, and MyServices tells you when a copy you set yourself is behind.

## For everyone

**npm-api.sh updated by the agent**
- When an agent installed npm-api.sh itself (NPM box ticked, path left empty), it now takes the version of MyServices as soon as it is newer.
- The script comes from your MyServices server, not from the Internet: the image carries the fixed version, checked by its fingerprint, and the agent checks it again.
- The old script stays beside the new one (`npm-api.sh.bak`) and is put back if NPM stops answering. Your `npm-api.conf` is never touched.
- It is **on by default**. To keep your script as it is, untick « Update npm-api.sh automatically » when you make the agent's command.

**See where each npm-api.sh stands**
- On the Agents page, under the update state of each Linux agent: the version of its npm-api.sh, and who updates it (the agent at its next report, a button when its update is off, or you for a copy you set yourself).
- On the dashboard, a banner (administrators) says when a npm-api.sh is behind and nobody will update it by itself. Close it: it comes back with the next version of the script.

**NPM connector, script mode**
- « Check the path » now gives the version of the script found.
- To update a script already installed over SSH: « Install npm-api.sh on this machine », same folder, account and password left empty. Only the script is replaced.
- The install form now shows the real version it installs (it always said v3.6.9).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.59.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 (new), Windows v12 (unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
