"""MyServices restarted: the heartbeat and the event said at the next start (msv/core/restart.py).

  À lancer dans l'image : python3 -m unittest discover -s tests
"""
import tempfile
import time
import unittest
from pathlib import Path

from msv.core import history, restart

NOW = 1_800_000_000.0


class RestartEvent(unittest.TestCase):
    def test_nothing_at_the_first_start(self):
        self.assertIsNone(restart.restart_event(None, NOW, 100, "0.56.0", "monitor"))

    def test_container_restarted_and_updated(self):
        ev = restart.restart_event({"ts": NOW - 360, "version": "0.55.1", "clean": True}, NOW, 86400, "0.56.0", "monitor")
        self.assertEqual((ev["kind"], ev["label"], ev["machine"]), ("myservices_redemarre", "MyServices", "monitor"))
        self.assertEqual(ev["detail"], "arrêté 6 minutes, conteneur relancé, mis à jour 0.55.1 → 0.56.0")

    def test_host_rebooted_without_a_clean_stop(self):
        ev = restart.restart_event({"ts": NOW - 300, "version": "0.56.0"}, NOW, 120, "0.56.0", "monitor")
        self.assertEqual(ev["detail"], "arrêté 5 minutes, la machine monitor a redémarré, arrêt brutal (sans arrêt propre)")

    def test_short_and_long_stops(self):
        short = restart.restart_event({"ts": NOW - 20, "clean": True}, NOW, None, None, "m")
        self.assertTrue(short["detail"].startswith("arrêté 20 secondes, conteneur relancé"))
        long = restart.restart_event({"ts": NOW - 5 * 3600, "clean": True}, NOW, None, None, "m")
        self.assertTrue(long["detail"].startswith("arrêté 5 heures"))


class Heartbeat(unittest.TestCase):
    def test_written_read_and_unreadable(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "alive.json"
            self.assertIsNone(restart.last_beat(p))
            restart.beat(p, "0.56.0", clean=True, now=NOW)
            self.assertEqual(restart.last_beat(p), {"ts": NOW, "version": "0.56.0", "clean": True})
            p.write_text("{}")
            self.assertIsNone(restart.last_beat(p))

    def test_the_event_goes_into_the_history_once(self):
        with tempfile.TemporaryDirectory() as d:
            db = Path(d) / "h.db"
            now = time.time()   # recent: the history keeps a year
            ev = restart.restart_event({"ts": now - 60, "clean": True}, now, None, None, "m")
            self.assertEqual(history.add(db, [ev], "watcher"), 1)
            self.assertEqual(history.add(db, [ev], "watcher"), 0)
            self.assertEqual(history.query(db)[0]["kind"], "myservices_redemarre")
