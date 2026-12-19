# Release notes: MyServices 0.63.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.63.0** (19 December 2026) asks your services much less: a connector is read when its data is used, and not at all while another source already reads the same thing.

## For everyone

**Connectors in reserve**
- When two sources give the same data, only one is asked: Home Assistant before Netatmo, MynetworK before UniFi, the agent of a machine before Glances or Netdata.
- The other one shows « In reserve » in Settings › Connectors, with the name of the source that reads the data. It takes over in the same collection if that source fails or gives less, and it is read once a day all the same.
- To read it every time, tick « Always read » in its settings.

**Fewer requests**
- Every connector was read every 5 minutes. Only those shown live keep that pace (MynetworK, Beszel, Proxmox, GpuViewR, the internet boxes); the others are read at each collection. « Read every (min) » still sets a pace of your own.
- A service that is down is left alone for 5, 10, 20, then 29 minutes, instead of being asked again by each task. « Read now » still tries at once, and so does a change of its settings.
- UniFi rates are read every minute while the Network page is open, every 5 minutes otherwise.

**More exact figures**
- Application › Requests now counts every call of the connectors. Some figures go up: those calls were already made, but not counted.
- The Netatmo page shows the 24-hour curves when the sensors are read through Home Assistant.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.63.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v18 and Windows v12 (both unchanged).
- **Where**: `msv/collect/standby.py` (who already reads what), `msv/collect/readers.py` (pace and wait after failures), `reqstats.timed` (counted calls).
- **Updating**: `docker compose pull`, then `docker compose up -d`. Nothing else to do, see [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
