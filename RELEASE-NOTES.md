# Release notes: MyServices 0.76.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.76.0** (29 December 2026) makes every application visible in the connectors, gives the agent less to do and fewer rights, and tidies up the notifications, the filters and the menu.

## Why this change

Until now the agent, or SSH, read some applications by itself: AdGuard Home, Nginx Proxy Manager, Proxmox VE, Fail2ban. No page listed them, so when one stopped, it vanished without a word. The rule is now simple: **the agent reads the machine, connectors read the applications.** Each application has a connector you can see, test and turn off.

## To do after the update

- **Server:** nothing. What was read before is taken over by itself.
- **Agents with automatic updates:** nothing, they go to v25 by themselves.
- **Agents set to manual updates:** update them when you like, v24 keeps working.
- **Proxmox VE host (advised):** create its connector with a read-only API token. Until it answers, the agent keeps reading the host.
- **Optional:** Collection › Agents and SSH › Agents gives, for each machine, the command that removes the rights no longer needed.

## What changes for you

**Applications and machines**
- AdGuard Home is always listed in the connectors, and can be read by the agent of its machine, without a password or SSH.
- Nginx Proxy Manager is set entirely in its connector.
- Installing an agent starts with a form: nothing is created before you confirm.
- The setup assistant is simpler, and ends with a summary of what is left to do.

**Pages and menu**
- Notifications: three pages in place of five (Channels, Messages, Sent). Your rules and notifications are kept.
- Accounts: the open sessions of everyone are listed, and an administrator can close them.
- Discovery is now under Machines, and « Fleet in figures » is a tab of Availability.
- Filters are switches, and links to another page are small buttons, the same on every page.

## Not tried on real servers yet

The commands that add or remove one right of an agent (`MSV_ADD`, `MSV_DROP`), and AdGuard Home and Proxmox VE read by their API. If one does not work for you, please open an issue.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.76.0` (amd64 and arm64).
- **Agents**: Linux and Windows go to v25 (signed).
- **Settings**: `config/config.json` is copied to `config/config.json.avant-connecteurs` before the first change.
- **Updating**: `docker compose pull`, then `docker compose up -d`. The way back to 0.75.1 is in [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
