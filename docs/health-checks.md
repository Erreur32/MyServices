<p><b>English</b> · <a href="health-checks.fr.md">Français</a> · <a href="../README.md">Back to the README</a></p>

# Health checks

Each followed machine gets a level (OK, to watch, critical) and, on its page, a « To watch » frame that says why in plain words, worst first. Read over SSH every 2 hours by default (Data sources › Tasks and schedules), or by its agent every 5 minutes.

| Checked | Becomes « to watch » or « critical » when |
|---|---|
| Disks | a disk passes its threshold (80 % and 90 % used by default); a SMART failure, an SSD at 80 % of its life (critical at 95 %) (or 50 % with less than 18 months left at its pace), unreadable sectors |
| Memory, load, temperature | memory past 90 % / 97 %; load past 1.5× / 3× the cores; a processor that stays hot more than ten minutes (a short peak does not count); on Windows, a processor busy past 90 % for more than ten minutes |
| Services | failed systemd units and timers; PM2 apps stopped; Docker containers stopped, unhealthy or restarting in a loop |
| Kernel | errors in the kernel journal (`journalctl -k`, errors only). Lines that only come from a Samba share whose server does not answer are named « Samba share unreachable », not kernel errors |
| Storage | a degraded RAID array, a ZFS pool not healthy, a network share mounted on the machine that does not answer |
| System | many refused SSH logins over 24 h, clock not synchronised, updates waiting, reboot required, automatic updates that stopped running |

**Settings of each machine** (its page › Settings › Options): disk and memory thresholds, processor temperature threshold, how long a kernel error stays « to watch » after its last message (6 h by default, 1 to 12 h), known kernel messages that never warn again, and containers allowed to stay stopped. On the kernel log itself, each line can be set aside until a newer message comes, or « always ignored ». A failed scheduled task (Windows) or timer (Linux) has « Ignore » on its line of the « To watch » frame (admins): it no longer warns on this machine, and is listed under the frame with « Report again ». These settings apply to Windows too: its system log errors (disk, NTFS, hardware) follow the same window and known messages, and its Docker containers (`docker.exe`) are checked like Linux ones.

**Services with several ports**: when a Docker container answers behind its domain, another of its ports that goes silent makes it « To check », not « Down », and sends no outage alert. Ports that are the role of a service (DNS, web, mail, SSH, databases, MQTT…) always count as an outage. To decide yourself, for any service: its page › Settings › « Port role » (Automatic, Essential, Secondary).
