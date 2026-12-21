"""Windows health read like Linux: Docker containers alerted, the system log with the machine's window and known messages,
an instant CPU peak not taken for an alert until the processor stays busy."""
import unittest
from datetime import datetime

from msv.collect import health
from msv.backups import backups, backups_admin
from msv.machines import agents

NOW = datetime(2026, 12, 21, 15, 0)
DATA = {"disks": [{"m": "C:", "s": 500e9, "f": 150e9}], "svc": [], "cpu": 12, "ncpu": 8, "mem": 41.5,
        "boot": "2026-10-10T08:00:00.0000000Z", "reboot": False, "pd": [], "ev": [], "fail": 0, "upd": []}


class WindowsDocker(unittest.TestCase):
    def test_no_docker_on_the_pc_is_not_read(self):
        self.assertEqual(health.windows_docker(None), {"accessible": False, "reason": "windows"})

    def test_stopped_and_unhealthy_containers_are_alerted(self):
        dk = ["web|nginx:1|0.0.0.0:80->80/tcp|Up 2 hours|bridge", "db|postgres:16||Exited (1) 3 minutes ago|bridge",
              "app|me/app||Up 1 hour (unhealthy)|bridge"]
        d = health.windows_docker(dk)
        self.assertTrue(d["accessible"])
        self.assertEqual((d["total"], d["exited"], d["unhealthy"]), (3, 1, 1))
        self.assertEqual(health.docker_level(d), "warn")
        self.assertEqual(d["states"]["db"], "Exited (1) 3 minutes ago")

    def test_a_container_left_stopped_on_purpose_is_not_alerted(self):
        d = health.windows_docker("db|postgres:16||Exited (1) 3 minutes ago|bridge", ["db"])   # one line: PowerShell may send a string
        self.assertEqual((d["total"], d["stopped"], health.docker_level(d)), (0, 1, "ok"))

    def test_parse_windows_uses_the_machine_settings(self):
        raw = {**DATA, "dk": ["db|postgres:16||Exited (1) 3 minutes ago|bridge"]}
        self.assertEqual(health.docker_level(health.parse_windows(raw)["docker"]), "warn")
        self.assertEqual(health.docker_level(health.parse_windows(raw, {"stopped_ok": ["db"]})["docker"]), "ok")
        self.assertFalse(health.parse_windows(DATA)["docker"]["accessible"])


class WindowsEvents(unittest.TestCase):
    EV = ["21/12 14:30 Ntfs Le système de fichiers est endommagé", "21/12 02:10 disk Erreur sur le périphérique Harddisk1",
          "20/12 18:00 WHEA-Logger Erreur matérielle corrigée"]

    def test_age_of_a_line(self):
        self.assertEqual(health.win_event_age_s("21/12 14:30 Ntfs x", NOW), 1800)
        self.assertEqual(health.win_event_age_s("31/12 23:00 Ntfs x", datetime(2027, 1, 1, 1, 0)), 7200)   # last year
        self.assertIsNone(health.win_event_age_s("pas de date", NOW))
        self.assertIsNone(health.win_event_age_s("31/02 10:00 x", NOW))

    def test_without_the_machine_every_line_counts(self):
        k = health.windows_events(self.EV)
        self.assertEqual(len(k["samples"]), 3)
        self.assertEqual(health.windows_events(None), {"has_errors": False, "samples": []})

    def test_window_of_the_machine(self):
        k = health.windows_events(self.EV, {}, NOW)   # 6 h by default
        self.assertEqual((k["samples"], k["hours"]), (self.EV[:1], 6))
        self.assertEqual(len(health.windows_events(self.EV, {"kernel_hours": 12}, NOW)["samples"]), 1)
        self.assertEqual(len(health.windows_events(self.EV, {"kernel_hours": 24}, NOW)["samples"]), 1)   # out of range: 6 h

    def test_known_messages_are_hidden(self):
        k = health.windows_events(self.EV, {"kernel_ignore": ["Le système de fichiers est endommagé"]}, NOW)
        self.assertEqual((k["has_errors"], k["known"]), (False, 1))
        self.assertEqual(health.kernel_level(k), "ok")


class WindowsCpu(unittest.TestCase):
    def host(self, cpu):
        return {"load": {"load_1": 0.0, "ncpu": 8, "available": True, "cpu_pct": cpu}}

    def test_a_short_peak_is_not_an_alert(self):
        h = self.host(97)
        health.track_busy(h, None, 1000.0)
        self.assertEqual((h["load"]["busy_s"], health.load_level(h["load"])), (0, "ok"))

    def test_a_processor_that_stays_busy_is_an_alert(self):
        h = self.host(97)
        health.track_busy(h, 1000.0, 1000.0 + health.CPU_SUSTAIN_S)
        self.assertEqual(health.load_level(h["load"]), "warn")
        self.assertEqual(health.busy_since_of([{"id": "pc", **h}]), {"pc": 1000.0})

    def test_back_under_the_threshold_it_forgets(self):
        h = self.host(97)
        health.track_busy(h, 1000.0, 1100.0)
        h["load"]["cpu_pct"] = 20
        health.track_busy(h, 1000.0, 1200.0)
        self.assertNotIn("busy_since", h["load"])
        self.assertEqual(health.load_level(h["load"]), "ok")

    def test_unread_machine_keeps_counting(self):
        h = {"id": "pc", **self.host(97)}
        health.track_busy(h, 1000.0, 1000.0)
        health.track_checks([h], {}, 1000.0 + health.CPU_SUSTAIN_S)
        self.assertEqual(health.load_level(h["load"]), "warn")

    def test_linux_load_untouched(self):
        h = {"load": {"load_1": 20.0, "ncpu": 4, "available": True}}
        health.track_busy(h, None, 1000.0)
        self.assertEqual(health.load_level(h["load"]), "crit")


class WindowsDisks(unittest.TestCase):
    def test_verdict_only_without_the_box(self):
        d = health.windows_smart([{"n": "Samsung", "h": "Healthy"}, {"n": "WD", "h": "Warning"}])
        self.assertEqual([x["level"] for x in d["disks"]], ["ok", "crit"])
        self.assertNotIn("wear_pct", d["disks"][0])

    def test_reliability_counters_are_judged_like_smartctl(self):
        worn = {"n": "Crucial", "h": "Healthy", "w": 85, "tp": 41, "re": 0, "ph": 20000}
        errors = {"n": "Seagate", "h": "Healthy", "w": None, "tp": 35, "re": 3, "ph": 5000}
        d = health.windows_smart([worn, errors, {"n": "Odd", "h": "Healthy", "w": 250, "re": True}])
        self.assertEqual([x["level"] for x in d["disks"]], ["warn", "warn", "ok"])
        self.assertEqual((d["disks"][0]["wear_pct"], d["disks"][0]["temp"], d["disks"][0]["hours"]), (85, 41, 20000))
        self.assertEqual(d["disks"][1]["bad_sectors"], 3)
        self.assertNotIn("wear_pct", d["disks"][2])   # not a percentage
        unread = health.windows_smart([{"n": "850 EVO", "h": "Healthy", "w": 0, "tp": 0, "ph": 29215}])["disks"][0]
        self.assertEqual((unread.get("wear_pct"), unread.get("temp"), unread["hours"]), (None, None, 29215))   # 0: not read, never « 0 % worn »
        self.assertEqual(health.smart_level(d), "warn")

    def test_odd_reports(self):
        self.assertEqual(health.windows_smart(None), {"accessible": False, "disks": []})
        self.assertEqual(len(health.windows_smart({"n": "Seul", "h": "Healthy"})["disks"]), 1)   # one disk: an object, not a list
        self.assertEqual(health.windows_smart(["x", 3]), {"accessible": False, "disks": []})


class WindowsTasks(unittest.TestCase):
    NOW = datetime(2026, 12, 21, 15, 0).timestamp()

    def test_failed_tasks_only(self):
        tk = {"c": 12, "f": [{"n": "Backup\\Nightly", "r": 1, "t": "2026-12-21T02:00:00.0000000Z"},
                             {"n": "Running", "r": 0x41301, "t": "2026-12-21T14:00:00Z"},
                             {"n": "NeverRun", "r": 0x41303, "t": ""},
                             {"n": "Battery", "r": 0x800710E0, "t": "2026-12-21T10:00:00Z"},
                             {"n": "Old", "r": 2147942402, "t": "2026-10-01T10:00:00Z"},
                             {"n": "NoDate", "r": 2147942402, "t": ""}, "x", {"n": "Bool", "r": True},
                             {"n": "CreateExplorerShellUnelevatedTask", "r": 0x40010004, "t": "2026-12-20T10:00:00Z"},
                             {"n": "Policy", "r": 0x800704EC, "t": "2026-12-20T10:00:00Z"}]}
        t = health.windows_tasks(tk, self.NOW)
        self.assertEqual(t, {"available": True, "total": 12, "failed": ["Backup\\Nightly (0x1)", "NoDate (0x80070002)"]})

    def test_in_the_system_checks(self):
        raw = {**DATA, "os": {"n": "Microsoft Windows 11 Pro", "v": "10.0.26100", "b": "26100"},
               "tk": {"c": 1, "f": {"n": "Sync", "r": 1, "t": ""}}}
        h = health.parse_windows(raw)
        self.assertEqual(h["system"]["timers"]["failed"], ["Sync (0x1)"])
        self.assertEqual(health.system_levels(h["system"]), {"timers": "warn"})
        self.assertNotIn("timers", health.parse_windows({**raw, "tk": None})["system"])   # agent older than 16
        self.assertEqual(health.parse_windows({**DATA, "tk": {"c": 0, "f": []}})["system"]["timers"]["total"], 0)
        self.assertIsNone(health.parse_windows(DATA)["system"])


class WindowsScript(unittest.TestCase):
    def test_script_reads_the_new_checks(self):
        for part in ("Get-StorageReliabilityCounter", "$env:MSV_SMART -eq '1'", "Get-ScheduledTask", "SystemErrorReporting", "6008"):
            self.assertIn(part, health.WIN_PS)
        self.assertTrue(health.WIN_PS.isascii())

    def test_the_page_knows_the_disks_box(self):
        self.assertEqual(agents.options_of({"data": {**DATA, "opt": {"smart": True}}}), {"smart": True})
        self.assertEqual(agents.options_of({"data": {**DATA, "opt": {"smart": False}}}), {})
        self.assertEqual(agents.options_of({"data": DATA}), {})   # agent older than 16


class WindowsBackups(unittest.TestCase):
    BK = {"p": "D:\\Backups", "n": 3, "s": 600.0, "f": [
        {"r": "Server\\daily-2026-12-21.zip", "m": 1766300000, "s": 300.0},
        {"r": "Server\\old\\daily-2026-12-01.zip", "m": 1764500000, "s": 200.0},
        {"r": "notes.txt", "m": 1766200000, "s": 100.0}]}

    def report(self, bk):
        return {"fresh": True, "report": {"data": {**DATA, "bk": bk}}}

    def test_found_folders_for_the_page(self):
        scan = backups.report_scan(self.report([self.BK, {"p": "E:\\Gone", "x": 1}, {"p": "F:\\Locked", "u": 1}, {"p": "/etc"}, "x"]))
        self.assertEqual([f["path"] for f in scan["local"]], ["D:\\Backups", "F:\\Locked"])
        self.assertEqual((scan["local"][0]["newest_name"], scan["local"][0]["size"]), ("Server\\daily-2026-12-21.zip", 600.0))
        self.assertFalse(scan["local"][1]["readable"])
        self.assertIsNone(backups.report_scan(self.report(None)))   # box off: nothing to offer
        self.assertIsNone(backups.report_scan({"fresh": True, "report": {"data": DATA}}))   # agent older than 16

    def test_followed_locations_are_cut_by_the_server(self):
        locs = {"a#0": {"path": "d:/backups/server", "pattern": "*.zip"},                  # case and « / » ignored
                "b#0": {"path": "D:\\Backups\\Server", "pattern": "*.zip", "depth": 2},
                "c#0": {"path": "D:\\Backups"},
                "d#0": {"path": "D:\\Other"}}
        h = {"ip": "192.168.1.60", "agent": True}
        out = backups.agent_scan(h, {"locs": locs}, {"192.168.1.60": self.report([self.BK])})
        self.assertEqual([f["name"] for f in out["locs"]["a#0"]["files"]], ["daily-2026-12-21.zip"])
        self.assertEqual(out["locs"]["b#0"]["count"], 2)
        self.assertEqual(out["locs"]["c#0"]["files"][0]["name"], "notes.txt")     # depth 1: the folder itself
        self.assertFalse(out["locs"]["d#0"]["exists"])                            # not a folder the PC allows
        self.assertIn("MSV_BACKUP_DIRS", out["locs"]["d#0"]["error"])
        self.assertNotIn("win", out)

    def test_missing_or_unreadable_folder(self):
        h = {"ip": "pc"}
        out = backups.agent_scan(h, {"locs": {"a": {"path": "E:\\Gone"}, "b": {"path": "F:\\Locked\\x"}}},
                                 {"pc": self.report([{"p": "E:\\Gone", "x": 1}, {"p": "F:\\Locked", "u": 1}])})
        self.assertEqual((out["locs"]["a"], out["locs"]["b"]), ({"exists": False}, {"exists": True, "unreadable": True}))

    def test_windows_folders_can_be_followed(self):
        for ok in ("D:\\Backups", "C:\\", "/srv/backup"):
            self.assertTrue(backups_admin.folder_ok(ok), ok)
        for bad in ("D:\\..\\x", "D:\\a*", "/a/../b", "backup", "D:\\a\nb"):
            self.assertFalse(backups_admin.folder_ok(bad), bad)
        self.assertTrue(agents.win_folder("D:\\Backups"))
        self.assertFalse(agents.win_folder("D:\\it's"))
        self.assertEqual(agents.options_of({"data": {**DATA, "opt": {"backups": True, "backupDirs": ["D:\\Backups", "E:\\a,b", "/srv/b"]}}}),
                         {"backups": True, "backupDirs": "D:\\Backups,/srv/b"})

    def test_script_reads_only_the_folders_of_the_install(self):
        self.assertIn("$env:MSV_BK", health.WIN_PS)
        self.assertIn("bk", agents.SLOW_KEYS)


if __name__ == "__main__":
    unittest.main()
