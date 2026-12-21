"""Windows health read like Linux: Docker containers alerted, the system log with the machine's window and known messages,
an instant CPU peak not taken for an alert until the processor stays busy."""
import unittest
from datetime import datetime

from msv.collect import health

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


if __name__ == "__main__":
    unittest.main()
