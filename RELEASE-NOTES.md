# Release notes: MyServices 0.52.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.52.1** (8 December 2026) makes the Fail2ban tabs of 0.52.0 easier to read.

## For everyone

**Frames open by default**
- Every frame of Security › Fail2ban opens unfolded, including the 30 days of BanviewR and the ipset and nft sets, which used to start folded.
- A frame folded on the old one-page layout opens again once; fold it again and it stays folded.

**Clearer tables**
- A blue frame and count on the information tables, and the column labels on a dark band (the latest bans too).
- Numbers in the colour of what they mean: bans in yellow, failures in red, zero dimmed. On the Machines tab, the number banned turns yellow when a machine's Fail2ban goes up.

**Fixed**
- Firewall tab: the ipset and nft sets table no longer scrolls sideways. Long set names wrap, a long machine name is cut with its full name on hover, and the « Filled by » detail goes under its owner.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.52.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v16 and Windows v11, unchanged.
- **API**: unchanged.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
