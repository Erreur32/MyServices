"""A machine whose agent went silent (msv/collect/watcher.py): its services keep their last state, the agent raises one event."""
import sys
import unittest
from unittest import mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from msv.collect import watcher  # noqa: E402
from msv.alerts import alerts  # noqa: E402

try:
    from msv.core import auth  # noqa: F401
except ImportError:   # its dependencies are only in the image
    auth = None


class SilentAgent(unittest.TestCase):
    @unittest.skipIf(auth is None, "msv.core.auth absent : test à lancer dans l'image")
    def test_lecture_des_agents(self):
        reports = {"192.168.1.50": {"seen": 1, "fresh": False, "name": "Gamer32"}, "192.168.1.60": {"seen": 1, "fresh": True, "name": "Nas"},
                   "192.168.1.70": {"seen": None, "fresh": False}}
        with mock.patch("msv.machines.agent_reports.fresh_reports", return_value=reports):
            self.assertEqual(watcher.silent_agents(), {"192.168.1.50": "Gamer32"})   # never seen or still reporting: left out
        with mock.patch("msv.machines.agent_reports.fresh_reports", side_effect=OSError("no base")), mock.patch("sys.stderr"):
            self.assertIsNone(watcher.silent_agents())   # unreadable: nothing changes
        self.assertIsNone(watcher.agent_snaps(None))

    def test_message_du_salon(self):
        ev = [{"kind": "agent_silencieux", "label": f"pc{i}", "machine": "m", "detail": "plus aucun relevé"} for i in range(17)]
        text = watcher.message(ev, "12:00")
        self.assertIn("17 changements", text)
        self.assertIn("… et 2 autres", text)
        self.assertIn("1 changement ·", watcher.message(ev[:1], "12:00"))

    def test_services_gardes_tant_que_l_agent_se_tait(self):
        def snap(kind, target):
            return {"label": target, "type": kind, "machine": "m", "target": target, "status": "ok", "pulse": False, "enabled": True, "no_acl": False,
                    "ssl_weak": False, "ui_hors": False, "unhealthy": False, "dns": [], "service": None, "alerts": None}
        prev = {"local:a": snap("local", "192.168.1.50:445"), "local:b": snap("local", "192.168.1.60:80"), "proxy:c": snap("proxy", "192.168.1.50:80")}
        cur = {}
        watcher.keep_silent(prev, cur, {"192.168.1.50"})
        self.assertEqual(sorted(cur), ["local:a"])   # only its own local services: the other machine and an NPM host can really go
        ev, _ = watcher.diff(prev, cur, {})
        self.assertEqual(sorted(e["key"] for e in ev if e["kind"] == "disparu"), ["local:b", "proxy:c"])

    def test_evenements_silencieux_et_revenu(self):
        first = watcher.agent_snaps({"192.168.1.50": "Gamer32"})
        self.assertEqual(watcher.diff_silent(None, first), ([], first))   # the first reading is the reference
        ev, kept = watcher.diff_silent({}, first)
        self.assertEqual([(e["kind"], e["label"], e["target"]) for e in ev], [("agent_silencieux", "Gamer32", "192.168.1.50")])
        self.assertEqual(watcher.diff_silent(kept, first)[0], [])   # still silent: nothing new
        ev, _ = watcher.diff_silent(kept, watcher.agent_snaps({}))
        self.assertEqual([e["kind"] for e in ev], ["agent_revenu"])
        self.assertEqual(watcher.diff_silent(kept, None), ([], kept))   # base unreadable: what was known stays

    def test_types_connus_des_alertes(self):
        for kind in ("agent_silencieux", "agent_revenu"):
            self.assertIn(kind, watcher.SEVERITY)
            self.assertIn(kind, watcher.LABEL)
        self.assertIn("agent_silencieux", alerts.KINDS)
        self.assertEqual(alerts.RESOLVES["agent_revenu"], "agent_silencieux")


if __name__ == "__main__":
    unittest.main()
