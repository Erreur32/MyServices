# Release notes: MyServices 0.68.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.68.1** (20 December 2026) is a small fix: MyServices no longer fills the log of a Wazuh server.

## For everyone

**Wazuh on your network**
- At each collection, MyServices looked for a web page on every open port, including the two ports Wazuh keeps for its own agents (1514 and 1515). Wazuh logged each try as « Invalid password ».
- These two ports no longer receive any web request. MyServices still shows whether they are open.
- No password was ever sent: the message was only noise, but it could hide a real one.

**Sign-in page**
- The button and the small grey texts have more contrast.

## Good to know

- Only the default ports of Wazuh are left alone. If yours listens to its agents on other ports, the messages may go on: please open an issue.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.68.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v22 and Windows v15 (unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
