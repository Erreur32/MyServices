# Release notes: MyServices 0.42.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.42.0** (5 December 2026) adds two-factor sign-in: after the password, a code given by an app on your phone.

## For everyone

**Two-factor sign-in (optional, per account)**
- **Turn it on** in **My profile › Two-factor sign-in**: type your password, scan the QR code with an app (Google Authenticator, Aegis, 2FAS or a password manager), or type the key by hand, then confirm with the first 6-digit code.
- **Ten recovery codes** are shown once: keep them safe (password manager, paper). Each one signs in once if the phone is lost. « New recovery codes » replaces them; a warning appears when fewer than three are left.
- **Signing in**: the page asks for the code only once the password is right, and keeps the password typed. A recovery code works in the same field.
- **Turning it off** asks for the password and a code (from the app or a recovery code).
- **Phone lost and no recovery code left**: an admin turns it off for that account in **Accounts and access** (« Turn off 2FA », written in the audit log), never for their own account. The accounts list shows a « 2FA » badge.
- **Help** has a line on it, and what to do when the phone is lost.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.42.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v12, Windows v11).
- **How it works**: time-based codes (TOTP, RFC 6238: SHA-1, 6 digits, 30 s), one step early or late accepted for a clock a little off. Each code is accepted once (replay refused), wrong codes count like wrong passwords (10 in 15 minutes and the address waits). The key is encrypted in the database with `config/secret.key` (`enc:v1`); recovery codes are stored as hashes. If that key is lost, app codes are refused but recovery codes still sign in.
- **API**: `GET /api/v1/me/otp`, `POST /api/v1/me/otp/setup|enable|disable|recovery` (a signed-in account only, never a token), `POST /api/v1/users/{name}/otp/reset` (admin). `POST /api/v1/login` takes an optional `otp` and answers `{"otp": true}` when the code is needed. API and MCP tokens are not affected.
- **New front dependency**: `uqr` (QR code matrix, MIT, no dependency), drawn as an SVG path.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do; the accounts database gains its new columns by itself. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
