# Release notes: MyServices 0.58.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.58.0** (12 December 2026) adds a **Network** tab to each machine's page: its local IP, the DNS servers it really uses, its interfaces, and every DNS name that leads to it.

## For everyone

**The Network tab of a machine**
- Open a machine (Machines, then its name): a new **Network** tab sits between System and Services.
- At the top: the **local IP** of the machine and its interface, then the **DNS servers it really asks**. They are read with `resolvectl` when systemd-resolved runs, so you see the real servers, not the local relay `127.0.0.53`. Each is named when MyServices knows it (your AdGuard, a followed machine).
- An **orange dot** says when a machine of your network asks none of your AdGuard servers: its names then skip your rewrites.
- Then the **public IP**: the machine's own for a server outside your network, else the address of your Internet link, read on the Freebox (MynetworK 0.13.14 or later) or on the UniFi gateway. Nothing is asked to the Internet.
- The **gateway**, and a sortable table of the **interfaces** (state, IPv4, IPv6, MAC, speed). The Docker and container interfaces are hidden behind a chip.

**The DNS names of a machine**
- A second card lists every name that leads to the machine, sortable and filtered by source:
  - the Nginx Proxy Manager names, with the state of the DNS check (red when a name does not resolve);
  - the AdGuard rewrites pointing to it;
  - the Apache and nginx vhosts not already listed;
  - the machine's own name (orange when it resolves elsewhere, or when no DNS server knows it);
  - the **reverse DNS (PTR)** of its address, and of its public addresses.

**Linux agent 17**
- It sends the interfaces, addresses and DNS servers. Agents with automatic update take it by themselves. An older agent keeps working: the tab shows its network cards and says to update it.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.58.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v17 (new), Windows v12 (unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md). The addresses of a machine read over SSH come with its next reading (at most 2 hours).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
