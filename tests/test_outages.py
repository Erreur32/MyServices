"""outages.py: an outage, a restart and a planned stop told apart, and what people say of them kept and taken back.

  python3 -m unittest discover -s tests
"""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.collect import availability as av  # noqa: E402
from msv.collect import outages  # noqa: E402

NOW = 1_790_000_000
IP = "192.0.2.9"
KEY, SVC, PROBE = f"machine:{IP}", "svc:proxy:1", "kuma:k:Web"


class Outages(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = Path(self.tmp.name) / "t.db"
        with av._db(self.db) as db:
            db.executemany("INSERT INTO avail_items (key, kind, label, machine, target, seen) VALUES (?, ?, ?, 'srv', ?, ?)",
                           [(KEY, "machine", "srv", IP, NOW), (SVC, "service", "web", f"{IP}:80", NOW), (PROBE, "kuma", "Web", None, NOW)])

    def runs(self, key, *rows):
        """rows: (seconds before now of the start, of the end, state)"""
        with av._db(self.db) as db:
            db.executemany("INSERT INTO avail_runs (key, t0, t1, up) VALUES (?, ?, ?, ?)", [(key, NOW - a, NOW - b, up) for a, b, up in rows])

    def row(self, key=KEY, days=1, **kw):
        return next(x for x in av.report(self.db, days, now=NOW, **kw)["items"] if x["key"] == key)

    def mark(self, a, b, kind, key=KEY):
        av.set_mark(self.db, key, NOW - a, NOW - b, kind, "admin", now=NOW)

    def test_outages_are_counted_one_by_one_with_their_length(self):
        self.runs(KEY, (20000, 18000, 1), (18000, 17940, 0), (17940, 9000, 1), (9000, 7800, 0), (7800, 0, 1))
        x = self.row()
        self.assertEqual((x["outages"], x["down_s"], x["last_down"]), (2, 1260, NOW - 9000))
        self.assertEqual([e["s"] for e in x["events"]], [1200, 60])   # the latest first

    def test_a_hole_in_the_pulses_does_not_make_two_outages(self):
        self.runs(KEY, (20000, 18000, 1), (18000, 16000, 0), (12000, 10000, 0), (10000, 0, 1))
        x = self.row()
        self.assertEqual((x["outages"], x["down_s"]), (1, 4000))   # only what was seen

    def test_a_restart_of_hours_is_an_outage(self):
        self.runs(KEY, (40000, 30000, 1), (30000, 29700, 2), (29700, 20000, 1), (20000, 10000, 2), (10000, 0, 1))
        x = self.row()
        self.assertEqual((x["restarts"], x["outages"], x["down_s"]), (1, 1, 10000))

    def test_planned_leaves_the_figures_and_comes_back(self):
        self.runs(KEY, (20000, 10000, 1), (10000, 5000, 0), (5000, 0, 1))
        self.mark(10000, 5000, "planned")
        x = self.row()
        self.assertEqual((x["uptime"], x["down"], x["outages"], x["events"][0]["kind"]), (100.0, 0, 0, "planned"))
        self.assertTrue(any(c.get("planned") and c["pct"] is None for c in x["cells"]))
        self.mark(10000, 5000, None)
        self.assertEqual(self.row()["outages"], 1)

    def test_an_outage_still_going_on_stays_planned_as_it_grows(self):
        self.runs(KEY, (4000, 1000, 0))
        self.mark(4000, 1000, "planned")
        with av._db(self.db) as db:
            db.execute("UPDATE avail_runs SET t1 = ?", (NOW,))
        x = self.row()
        self.assertTrue(x["planned_now"])
        self.assertEqual((x["samples"], x["uptime"]), (0, 100.0))

    def test_a_mark_of_the_machine_holds_for_its_services(self):
        self.runs(KEY, (20000, 10000, 1), (10000, 9400, 0), (9400, 0, 1))
        self.runs(SVC, (20000, 10040, 1), (10040, 9300, 0), (9300, 5000, 1), (5000, 4900, 0), (4900, 0, 1))
        self.mark(10000, 9400, "restart")
        x = self.row(SVC)
        self.assertEqual((x["restarts"], x["outages"]), (1, 1))   # its own outage, later, still counts
        self.assertEqual([e["machine"] for e in x["events"]], [False, True])

    def test_marks_refused(self):
        self.runs(KEY, (10000, 5000, 0), (5000, 0, 1))
        for a, b, kind in ((10000, 5000, "restart"), (10000, 5000, "other"), (4000, 3000, "planned"), (5000, 10000, "planned")):
            with self.subTest(kind=kind, a=a), self.assertRaises(ValueError):
                self.mark(a, b, kind)

    def test_often_off_is_flagged_and_listed_without_a_reading(self):
        self.runs(KEY, (10000, 5000, 0))
        self.assertTrue(self.row(off={IP: "srv"})["off"])
        self.assertNotIn("off", self.row())
        pc = self.row("machine:192.0.2.50", off={"192.0.2.50": "pc"})
        self.assertEqual((pc["label"], pc["samples"], pc["off"]), ("pc", 0, True))

    def samples(self, *rows):
        with av._db(self.db) as db:
            db.executemany("INSERT INTO avail_samples (key, ts, up) VALUES (?, ?, ?)", [(PROBE, NOW - a, up) for a, up in rows])
            for a, up in rows:
                db.execute("INSERT INTO avail_days (key, day, n, up) VALUES (?, strftime('%Y-%m-%d', ?, 'unixepoch', 'localtime'), 1, ?) "
                           "ON CONFLICT (key, day) DO UPDATE SET n = n + 1, up = up + excluded.up", (PROBE, NOW - a, up))

    def test_a_probe_read_by_the_collections(self):
        self.samples((4500, 1), (3600, 0), (2700, 0), (1800, 1), (900, 1))
        x = self.row(PROBE)
        self.assertEqual((x["outages"], x["down_s"], x["markable"]), (1, 1800, False))
        x = self.row(PROBE, days=30)   # the readings one by one are only kept two weeks: a length, no number
        self.assertEqual((x["outages"], x["down_s"]), (None, 1800))

    def test_a_probe_still_down(self):
        self.assertEqual(outages.from_samples([(NOW - 900, True), (NOW - 600, False), (NOW, False)], NOW),
                         [{"t0": NOW - 600, "t1": NOW, "s": 600, "kind": "down", "open": True, "machine": False}])


if __name__ == "__main__":
    unittest.main()
