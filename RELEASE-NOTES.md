# Release notes: MyServices 0.56.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.56.1** (12 December 2026) fixes two small things seen right after 0.56.0: a dot that led to an empty list, and an NPM message that blamed the password for no reason.

## For everyone

**The Machines dot shows the machine to restart**
- When a machine asks for a restart (after updates), the home page says « Restart requested » and the Machines menu gets a yellow dot.
- A click on that dot used to open an empty list: the machine's health is still good, so the Health filter left it out.
- The Health filter now has a **« to restart »** choice, ticked by that click and by the Health tile: the machine is in the list.

**NPM with two-factor authentication**
- Since NPM 2.13.6 an account can have two-factor authentication. MyServices cannot type the 6-digit code, and it used to say « connection refused (credentials?) ».
- It now says so plainly, with the way out: create in NPM an account for MyServices only, **without** two-factor authentication, **not** administrator, with « View Only » permissions (Users › Add User, then Permissions, Item Visibility « All Items »). Your own account keeps its two-factor authentication.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.56.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v16, Windows v12).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
