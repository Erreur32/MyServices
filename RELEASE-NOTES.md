# Release notes: MyServices 0.45.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.45.0** (5 December 2026) brings five new connectors, among them VMware ESXi read without SSH, and a gentler DNS check.

## For everyone

**Five new connectors** (Collection › Connectors › Available, all read only)
- **Traefik**: HTTP routers and services in error or warning, with the reason Traefik gives, from its API. Basic authentication if the dashboard is protected.
- **Caddy**: reverse proxy upstreams down, and a configuration reload Caddy refused, from its Prometheus metrics. MyServices never uses Caddy's admin API, which changes the configuration.
- **Apache (mod_status)**: uptime, requests per second and busy workers, with a problem raised when no worker is left free. Apache's sites themselves are still read over SSH or by the agent.
- **ntfy**: whether the server says it is healthy, and how many messages it carries. A token only if your server refuses visitors.
- **VMware ESXi without vCenter**: for a host whose SSH is off (the default, and what VMware advises), a local read-only account is enough. The host, its VMs (IP, OS, CPU, memory) and its datastores show on the Virtualization page like any other hypervisor. A host read this way is no longer read over SSH.

Traefik, Apache and ntfy are offered in Collection › Discovery when their container is seen; Caddy needs its metrics address first.

**A gentler DNS check**
- The DNS check now sends 4 queries per second to each DNS server instead of 8. AdGuard Home drops whatever goes past 20 per second for a whole /24, for every device on the network: MyServices now stays well below that, even with two AdGuard asked at the same time. A full check takes a few seconds longer.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.45.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: unchanged (Linux v13, Windows v11).
- **ESXi**: vSphere Web Services (SOAP on `/sdk`): `RetrieveServiceContent`, `Login`, one `RetrievePropertiesEx` on `ha-host` with its `vm` and `datastore` paths (continued while a token comes back), `Logout`. A vCenter answering on that address is sent to the vCenter connector.
- **DNS**: `dns_qps` default 4 (was 8). A value already in `config.json` is kept: see [MIGRATION.md](MIGRATION.md).
- **Updating**: `docker compose pull`, then `docker compose up -d`.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
