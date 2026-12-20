# Release notes: MyServices 0.69.0

> **Online release, early stage.** MyServices is usable but young: screens and settings may still change. Keep a copy of `config/` and `data/` before updating.

**0.69.0** (20 December 2026) tells you when a disk is wearing out, before it fails.

## For everyone

**Disk health**
- A worn SSD answers « PASSED » until its last days. MyServices now also reads its wear and its unreadable sectors.
- A disk becomes « to watch » at 80 % of its life, or from 50 % when it has less than 18 months left at its pace. The message says how worn it is and about how many months are left.
- Each disk has its line on the page of its machine: state, and when they can be read, temperature and wear.
- A physical machine whose disks cannot be read now says so, with the reason. Before, it simply looked healthy.

**Agents**
- « + Agent » and the key of an agent open a window, instead of a page or a frame under the table. The key asks before replacing the token.
- The install command of a Linux agent has a « Disk health » box.

**Wazuh connector**
- The form has one frame for the API and one for the indexer, and the help follows the same steps.

## To do after the update

- On each **physical** Linux machine with an agent: install the package `smartmontools`, then run a new command of its agent (Machines › Agents, the key) with « Disk health » ticked. Without it, the disks are not read.

## Good to know

- « Disk not read » is information only: the machine keeps its level and no alert is sent.
- Wear is read by the Linux agent and over SSH. Windows machines and those read by Beszel still give the verdict alone.
- The months left are an estimate, from the wear so far.

## In short, the technical side

- **Image**: `ghcr.io/erreur32/myservices:0.69.0` (amd64 and arm64). `:latest` follows the latest tag, `:main` the latest commit.
- **Agents**: Linux v23, Windows v15 (unchanged).
- **Updating**: `docker compose pull`, then `docker compose up -d`. See [MIGRATION.md](MIGRATION.md).
- **Full list**: see [CHANGELOG.md](CHANGELOG.md).
