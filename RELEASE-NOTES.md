# Release notes: MyServices 0.45.1

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.45.1** (5 December 2026) fixes two annoyances seen on a real install: a container shown « down » while it was fine, and an agent that tried to send a mail every five minutes.

## For everyone

**No more false « down » for a container that listens nowhere**
- Some containers run on the host network and carry a port in their configuration (`PORT`, `BIND`) without listening on it. The agent of BanviewR is one: it only connects out to its central, but keeps the `PORT` its image sets for the normal mode. MyServices took that port as a service, found it closed, and showed the container « down ».
- Now such a port becomes a service only when the machine's agent sees it open. The container itself is still followed (running, stopped, unhealthy). Without a fresh agent report, nothing changes.

**Linux agent 14: no more security mail at every run**
- Without the optional `smartctl` sudo rule, the agent still asked for the SMART health of the disks. sudo refused, and tried to mail a security alert each time (« exim: could not open panic log » in the agent's journal, or a real mail when the mail system could write).
- The agent now reads its sudo rules first (`sudo -n -l`, which runs nothing and mails nothing) and asks for SMART only when the rule is there. Agents with auto update on take version 14 by themselves.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.45.1` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v14 (auto update), Windows unchanged (v11).
- **Open ports**: read from the `ss -tlnpH` of the Linux agent report, every port, its program known or not (an agent without sudo sees them all).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
