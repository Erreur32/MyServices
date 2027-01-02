# Release notes: MyServices 0.85.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.85.0** (2 January 2027) corrects the Fail2ban figures of a busy week and gets ready for the next BanviewR.

## To do after the update

- **Server and agents:** nothing. There is no agent update.
- **BanviewR:** the new frames need a BanviewR newer than 0.74.1. With an older one nothing new shows, without an error.

## What changes for you

**Security › Fail2ban, with any BanviewR**
- The figures over 7 days are complete, even above 1000 bans a week. The oldest days were missing before.
- A refused BanviewR token, or too many calls, now shows as an error instead of « no ban ».
- « 100+ » addresses that came back: BanviewR names a hundred at most, so the figure is a minimum.

**Security › Fail2ban, with the next BanviewR**
- The day in one word (Calm, Rising or Busy), compared with the day before.
- A table of the machines BanviewR follows: answering or not, banned now, jails running, bans over 24 hours and 7 days, last ban, agent.
- The addresses about to be banned, the closest first, with their number of attempts.
- Each alert has its date and opens the page of BanviewR that corrects it.

**README**
- New screenshots: Dashboard, Events, linked connectors and available connectors.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.85.0` (amd64 and arm64).
- **Agents**: unchanged, v25.
- **Updating**: `docker compose pull`, then `docker compose up -d`.
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
