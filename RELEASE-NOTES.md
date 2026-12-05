# Release notes: MyServices 0.40.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.40.1** (5 December 2026) finishes the Home Assistant export of 0.40.0, explains it in the README with cards and automations ready to paste, and closes a gap in the SVG check.

## For everyone

**Home Assistant over MQTT**
- The **« MyServices » update entity** now appears on an installed image: its version carries its commit (`v0.40.0-430881b2…`), which was taken for a development build. Home Assistant shows `0.40.1` against the latest release.
- The export is now listed as checked on a real installation (the author's Home Assistant, Mosquitto broker).
- **Administration › Integrations › Home Assistant (MQTT)**: the port stays next to the broker's address.

**README: a Home Assistant section**
- What Home Assistant receives: the MyServices device, one device per machine, the update entities, how entity IDs are built, the lists given as attributes.
- Three cards to paste (with Device Card and auto-entities from HACS): every machine like its device page (a new machine shows up by itself), the MyServices summary, every update waiting.
- Four automations to paste: a machine offline for 5 minutes, a container restarting in a loop, more than 50 failed SSH logins over 24 h, one more service down.

**Services › Installed by hand**
- The « stopped » and « up to date » counts of the page header no longer follow the search box: they count the whole page, like « updates available ».

**Security**
- An SVG avatar or custom icon holding a processing instruction (`<?xml-stylesheet?>` or any other `<?…?>` than the XML declaration) is refused. The parser dropped it without a word, while a browser opening the file follows it. Files already saved stay as they are.

**Updating**: `docker compose pull`, then `docker compose up -d` (with the `:latest` image). Nothing else to do. See [MIGRATION.md](MIGRATION.md).

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.40.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v12, Windows v11).
- **API and MCP**: unchanged.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
