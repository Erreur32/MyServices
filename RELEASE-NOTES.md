# Release notes: MyServices 0.80.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.80.0** (31 December 2026) gives a logo to many more services, adds filters to the DNS names, and makes several lists easier to read.

## To do after the update

- **Server and agents:** nothing. There is no agent update.

## What changes for you

**All services**
- Node.js, Python, croc, Node Exporter, Exim, Go Hass Agent, Hyper-V, the Freebox and many others now show their own logo.

**Machines**
- « Device 1234:1111 » is gone: it was the emulated screen of a virtual machine, not a graphics card. The GPU cell of a virtual machine stays empty unless a real card is given to it.

**DNS › Domains**
- New filters: LAN only or not, proxied by Cloudflare or not, and DNS host (Cloudflare, OVH, local DNS…).
- The « Cloudflare » column is now « DNS host »: who runs the DNS of each name, then its state at Cloudflare.

**Network › Scan**
- The three lists show in full, without a scroll bar inside each frame.

**Security**
- Exposed sites: a site public on purpose reads « Public », in a column of its own.
- Fail2ban: the warning names the addresses behind the active threats, and the names of the jails are no longer cut.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.80.0` (amd64 and arm64).
- **Agents**: unchanged, v25.
- **Updating**: `docker compose pull`, then `docker compose up -d`.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
