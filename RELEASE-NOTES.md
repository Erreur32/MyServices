# Release notes: MyServices 0.68.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.68.0** (20 December 2026) encrypts the reports of the agents for those who have no domain name, and unlocks an account from the server.

## For everyone

**Agents without a domain name**
- MyServices can open a second port, in HTTPS, for the agents only. It makes its own certificate: nothing to buy, no domain, no reverse proxy.
- The install command carries the fingerprint of this certificate. The machine then accepts this server and no other, and the token and the reports are encrypted.
- It is off by default. Open it at the bottom of the Agents page, or with `MYSERVICES_AGENT_PORT` in the compose file.

**Locked account**
- An account blocked by too many wrong passwords is unlocked at once with one command on the server, instead of waiting 15 minutes.

## Good to know

- With a domain and a certificate already in front of MyServices, you do not need this port: keep giving the agents your https address.
- Open the port in the firewall of the server. An agent already installed over http moves to it with a « New command ».
- Keep `config/agent-tls.pem` with your backups: without it, the agents installed through this port must be installed again.
- This port was tried with Debian 11 and 13 and PowerShell 7, not yet on a Windows PC with its built-in PowerShell 5.1. If it fails there, please open an issue.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.68.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v22 and Windows v15 (both new, signed).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
