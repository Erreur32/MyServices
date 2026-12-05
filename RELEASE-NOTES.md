# Release notes: MyServices 0.45.4

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.45.4** (5 December 2026) fills in the latest versions of installed programs that stayed unknown, and rewrites slow text parsers.

## For everyone

**Installed programs: latest versions no longer stuck on « unknown »**
- A GitHub answer over 500 KB (the latest Pulse release, with its long notes, is over 600 KB) was read cut, and the whole pass stopped on it as « GitHub unreachable ». Since the repositories never asked go first, the pass stopped there every time and some programs never got their latest version, with or without a token.
- Up to 4 MB of an answer is now read, and an answer that still cannot be read skips that program only. The status line in Services › Installed names it apart (« N unreadable GitHub answer(s) »).

## In short, the technical side

- **Text parsers**: 17 regular expressions that could backtrack (Sonar S8786) are replaced by single-pass scans (`msv/core/textscan.py`, `front/src/lib/textScan.ts`): Markdown inline tokens, changelog headings, OS names, kernel lines, uptimes of the Arris, Hitron and Technicolor boxes, the Digest challenge, Uptime Kuma labels. Same results, each covered by tests.
- **Image**: `ghcr.io/erreur32/myservices:0.45.4` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v14, Windows v11).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
