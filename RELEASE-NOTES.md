# Release notes: MyServices 0.55.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.55.0** (11 December 2026) makes kernel warnings calmer and clearer, and brings a reviewed README.

## For everyone

**An unreachable Samba share is no longer a « kernel error »**
- When a machine mounts a Samba share and the machine that shares it is off, the kernel logs a message every few minutes. MyServices used to call that « recent kernel errors ».
- Now, when every kernel line comes from a share, the notice says **« Samba share unreachable »** with the server's address, and tells you there is nothing to do if that machine is off. Alerts on Discord and Telegram say « Samba share » too.
- A real kernel error among those lines keeps the usual « kernel errors » wording: nothing is hidden.

**Kernel errors fade after 6 h, and you choose**
- A kernel error now stays « to watch » **6 hours** after its last message (it was 12 hours), so yesterday evening's messages are gone in the morning.
- Each machine can choose from 1 to 12 hours: its **Settings › Options › Kernel errors shown**.

**The « To watch » frame always opens in full**
- On a machine's page, the frame opens with every line unfolded: the kernel log and the services behind each notice are visible at once. « Reduce » still works for the current visit.

**A clearer README**
- The menu as it is today, a **Health checks** section (what is checked and when a machine turns « to watch » or « critical »), a **Troubleshooting** section, and a quick start in four steps. In English and French.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.55.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged (the kernel journal is still read with the same command).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
