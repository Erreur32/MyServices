# Release notes: MyServices 0.59.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.59.1** (13 December 2026) is a small follow-up of 0.59.0: a quicker way to the settings of an agent, and the README explains how npm-api.sh stays up to date.

## For everyone

**Agents page**
- Click the name of a machine: its settings open on the **Access** tab, where its agent and SSH are set. It used to open the information page of the machine.

**npm-api.sh, explained in the README**
- The README (English and French) now has a short part on keeping npm-api.sh up to date.
- A script set up by the agent (NPM box ticked, path left empty) is updated by the agent itself.
- A copy you set yourself is up to you. It shows `npm-api.sh ?` on the Agents page when the agent's account cannot read its folder.
- The part also says where to check it: Collection › Agents and SSH › Agents, under the update state of the agent.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.59.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
