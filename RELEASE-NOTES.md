# Release notes: MyServices 0.62.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.62.0** (14 December 2026) reorganises Settings › API and MCP, and erases what is revoked instead of keeping it in the lists.

## For everyone

**Settings › API and MCP, in sub-tabs**
- Four tabs: MCP tokens, API tokens, MCP tools and « Connect ». Each tab shows its count.
- A token is created from its own tab, in a window: the kind can no longer be picked wrong (an API token does not work on the MCP, and the other way round).
- The window first asks for the name, the level and the validity, then shows the token once, with the Claude Code line or the JSON setup to copy. It closes only with its own buttons, so a token on screen is not lost by a click beside it.
- The tables sort by any column.
- « Connect » gathers the MCP address, the Claude Code line, a REST test and a reminder of which token goes where.

**Revoked means erased**
- Revoking an API or MCP token erases it at once; an expired token is erased too. Neither is listed any more: they could no longer be used anyway.
- Revoking an agent erases it from the Agents list at once, and so does a new command for its machine (the old agent goes). The « Revoked agents » panel is gone.
- An old agent still installed and still sending is told « revoked » for 30 days: its machine's address is never blocked as if someone were guessing tokens.
- The audit log keeps the name of what was revoked (kind and level for a token, address for an agent).
- At the update, the tokens and agents revoked before, and the expired tokens, are erased.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.62.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **API**: `DELETE /api/v1/agents/{id}/purge` is removed (nothing revoked is kept to purge); the MCP tool `agents_config` loses its `purge` action. A token that was revoked now answers `TOKEN_INVALID`.
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
