"""A machine restart recognised from its boot time: watcher.restarts, the history base, Availability.

  python3 -m unittest discover -s tests
"""
import sys
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.collect import availability as av  # noqa: E402
from msv.collect import watcher  # noqa: E402
from msv.core import history  # noqa: E402

T0 = datetime(2026, 12, 9, 10, 36, tzinfo=timezone.utc).timestamp()   # the outage, confirmed by the pulse
T1 = T0 + 180                                                          # the return, 3 min later
KEY = "machine:192.0.2.9"


def iso(t: float) -> str:
    return datetime.fromtimestamp(t, timezone.utc).isoformat(timespec="seconds")


def ev(kind: str, t: float, key: str = KEY) -> dict:
    return {"kind": kind, "key": key, "label": "web1", "machine": "web1", "target": key.split(":", 1)[1], "detail": "…", "ts": iso(t)}


def data(boot=None, agent_boot=None) -> dict:
    return {"machine_list": [{"ip": "192.0.2.9", "name": "web1", "info": {"boot": boot} if boot else None,
                              "agent": {"boot": agent_boot} if agent_boot else None}]}


class Restarts(unittest.TestCase):
    def test_boot_in_the_gap_makes_one_restarted_event(self):
        hist = [ev("en_ligne", T1), ev("hors_ligne", T0), ev("panne", T0 - 50, "proxy:1")]
        out, made = watcher.restarts(hist, data(boot=T0 + 60), T1 + 900)
        self.assertEqual([e["kind"] for e in out], ["redemarrage", "panne"])
        self.assertEqual((out[0]["ts"], out[0]["up_ts"]), (iso(T0), iso(T1)))
        self.assertIn("3 min", out[0]["detail"])
        self.assertEqual(made, [out[0]])

    def test_quick_restart_booted_before_the_outage_was_confirmed(self):
        out, _ = watcher.restarts([ev("en_ligne", T1), ev("hors_ligne", T0)], data(agent_boot=T0 - 60), T1 + 60)
        self.assertEqual(out[0]["kind"], "redemarrage")   # Windows agent: its boot time is read the same way

    def test_an_outage_without_a_boot_stays_an_outage(self):
        hist = [ev("en_ligne", T1), ev("hors_ligne", T0)]
        for d in (data(boot=T0 - 86400), data()):   # booted days ago (network cut), or boot time unknown
            out, made = watcher.restarts(hist, d, T1 + 60)
            self.assertEqual(([e["kind"] for e in out], made), (["en_ligne", "hors_ligne"], []))

    def test_still_offline_or_already_merged_or_too_old_is_left(self):
        cases = ([ev("hors_ligne", T0)], [ev("redemarrage", T0)], [ev("en_ligne", T1), ev("hors_ligne", T0)])
        for hist, now in zip(cases, (T1, T1, T1 + 7 * 3600)):
            self.assertEqual(watcher.restarts(hist, data(boot=T0 + 60), now)[1], [])

    def test_only_the_last_pair_of_the_machine(self):
        hist = [ev("en_ligne", T1), ev("hors_ligne", T0), ev("en_ligne", T0 - 3600), ev("hors_ligne", T0 - 3700)]
        out, _ = watcher.restarts(hist, data(boot=T0 + 60), T1 + 60)
        self.assertEqual([e["kind"] for e in out], ["redemarrage", "en_ligne", "hors_ligne"])

    def test_long_gap_in_hours(self):
        self.assertEqual(watcher._gap(3900), "1 h 05")


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = Path(self.tmp.name) / "h.db"

    def tearDown(self):
        self.tmp.cleanup()

    def test_history_drops_the_pair_the_restart_replaces(self):
        history.add(self.db, [ev("hors_ligne", T0), ev("en_ligne", T1), ev("hors_ligne", T0 - 3600)], "watcher")
        out, _ = watcher.restarts([ev("en_ligne", T1), ev("hors_ligne", T0)], data(boot=T0 + 60), T1 + 60)
        added: list = []
        history.add(self.db, out, "watcher", added)
        kinds = sorted(e["kind"] for e in history.query(self.db, kind=None))
        self.assertEqual(kinds, ["hors_ligne", "redemarrage"])   # the older outage stays
        self.assertEqual((added[0]["kind"], added[0]["up_ts"]), ("redemarrage", T1))
        history.add(self.db, out, "watcher")   # the next run reads the same events.json: nothing comes back
        self.assertEqual(len(history.query(self.db, kind=None)), 2)

    def test_availability_counts_a_restart_as_up_and_apart(self):
        av.record(self.db, {KEY: (True, None), "svc:proxy:1": (True, None)}, T0 - 600, 900)
        av.record(self.db, {KEY: (False, T0 - 30), "svc:proxy:1": (False, T0 - 30)}, T0, 900)
        av.record(self.db, {KEY: (True, T1 - 20), "svc:proxy:1": (True, T1 - 20)}, T1, 900)
        with av._db(self.db) as db:   # the service's target says which machine it is on
            db.execute("INSERT INTO avail_items (key, kind, label, machine, target, seen) VALUES (?, 'machine', 'web1', 'web1', '192.0.2.9', ?), "
                       "('svc:proxy:1', 'service', 'web', 'web1', '192.0.2.9:80', ?), ('svc:proxy:2', 'service', 'b', 'x', '192.0.2.90:80', ?)",
                       (KEY, T1, T1, T1))
        av.record(self.db, {"svc:proxy:2": (False, T0)}, T0, 900)
        self.assertEqual(av.mark_restart(self.db, "192.0.2.9", T0, T1), 2)   # the machine and its service, not 192.0.2.90
        av.record(self.db, {KEY: (True, None)}, T1 + 60, 120)   # the pulse goes on after: a new run, not the restart's
        rep = {x["key"]: x for x in av.report(self.db, days=1, now=T1 + 120)["items"]}
        m = rep[KEY]
        self.assertEqual((m["down"], m["uptime"], m["restarts"], m["last_restart"]), (0, 100.0, 1, int(T0) - 30))   # the run begins at the first pulse unanswered
        self.assertTrue(any(c.get("boot") for c in m["cells"]))
        self.assertEqual(rep["svc:proxy:1"]["restarts"], 1)


class BootTime(unittest.TestCase):
    def test_ssh_reading_fixes_the_boot_time(self):
        from msv.collect import hostinfo
        info = hostinfo.parse_host_info("##OS Debian\n##UP 3600\n")
        self.assertAlmostEqual(info["boot"], time.time() - 3600, delta=5)

    def test_windows_agent_boot_time(self):
        from msv.machines import agents
        s = agents.system_of({"data": {"os": {"n": "Windows 11", "b": "26100"}, "boot": "2026-12-09T10:37:00.0000000Z"}})
        self.assertEqual(s["boot"], int(datetime(2026, 12, 9, 10, 37, tzinfo=timezone.utc).timestamp()))


if __name__ == "__main__":
    unittest.main()
