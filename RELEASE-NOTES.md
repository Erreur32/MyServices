# Release notes: MyServices 0.54.2

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.54.2** (10 December 2026) is a security update from a review of the sign-in, the API and the MCP server: changing the e-mail address of your account now asks for your password.

## For everyone

**Changing your e-mail address asks for your password**
- The address that receives the « Forgot your password? » link could be changed from a session left open, without the password. Someone using that session could then send the link to their own mailbox and keep the account.
- Now, in My account, the field « Current password » shows as soon as you edit the address. Wrong tries count like failed sign-ins (10 per address, then 15 minutes of wait), and the previous address receives a message telling it of the change.
- Two-factor sign-in already blocked this path; this closes it for accounts without it.

**Also fixed**
- With accounts switched off, changing the e-mail gave a server error: it is now a clear refusal.

## What the review checked

Sign-in (argon2, lock-out, cookies, CSRF), two-factor codes, the roles (a viewer account tried every write route: all refused but the ⟳ collection button, as intended), API and MCP tokens and their levels, the reset link, uploaded and fetched images (SVG cleaned, sandboxed), and agent reports. Nothing else needed a change.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.54.2` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **API**: `PUT /api/v1/me/email` now needs `current` (the account's password) besides `email`; it was never open to tokens.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
