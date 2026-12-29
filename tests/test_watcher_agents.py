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
        with mock.patch.dict(watcher.CFG, {"public_url": "https://my.example/"}):   # the link opens the page of the events
            self.assertTrue(watcher.message(ev, "12:00").endswith("https://my.example/#history/events"))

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


def _snap(kind, target, status="ok"):
    return {"label": target, "type": kind, "machine": "m", "target": target, "status": status, "pulse": False, "enabled": True, "no_acl": False,
            "ssl_weak": False, "ui_hors": False, "unhealthy": False, "dns": [], "service": None, "alerts": None}


class QuietMachine(unittest.TestCase):
    """A machine not followed, or off on purpose and silent: its services and its agent raise nothing until it is followed again."""

    def test_machines_muettes(self):
        data = {"machine_list": [{"ip": "10.0.0.1", "disabled": True, "ping": True}, {"ip": "10.0.0.2", "off": True, "ping": False},
                                 {"ip": "10.0.0.3", "off": True, "ping": True}, {"ip": "10.0.0.4", "ping": False}]}
        self.assertEqual(watcher.quiet_machines(data), {"10.0.0.1", "10.0.0.2"})   # off but answering: followed; down without « off »: a real outage
        self.assertEqual(watcher.quiet_machines(data, {"10.0.0.2": {"ping": True}}), {"10.0.0.1"})   # the pulse is fresher than data.json

    def test_services_gardes_eteints_sans_disparu_ni_nouveau(self):
        prev = {"local:a": _snap("local", "10.0.0.1:8080", "bad"), "local:b": _snap("local", "10.0.0.9:80")}
        cur = {}
        watcher.keep_quiet(prev, cur, {"10.0.0.1"})
        self.assertEqual(cur["local:a"]["status"], "off")
        ev, _ = watcher.diff(prev, cur, {})
        self.assertEqual([(e["kind"], e["key"]) for e in ev], [("disparu", "local:b")])   # no « retabli » nor « disparu » for the quiet one
        back = {"local:a": _snap("local", "10.0.0.1:8080")}
        self.assertEqual(watcher.diff(cur, back, {})[0], [])   # followed again: no « nouveau »

    def test_agent_d_une_machine_muette(self):
        self.assertEqual(watcher.agent_snaps({"10.0.0.1": "Jarvis"}, {"10.0.0.1"}), {})
        known = watcher.agent_snaps({"10.0.0.1": "Jarvis"})
        kept = watcher.agent_snaps({}, {"10.0.0.1"}, known)
        self.assertEqual(watcher.diff_silent(known, kept)[0], [])   # no false « agent_revenu » while it is not followed


    def test_vm_d_une_machine_muette(self):
        data = {"machine_list": [{"ip": "10.0.0.1", "disabled": True, "links": {"guest": {"vmid": 104, "node": "pve"}}},
                                 {"ip": "10.0.0.2", "links": {"guest": {"vmid": 105, "node": "pve"}}}]}
        prev = {"vm:pve/104": {"label": "jarvis", "machine": "pve", "target": "VM 104", "up": True},
                "vm:pve/105": {"label": "autre", "machine": "pve", "target": "VM 105", "up": True}}
        cur = {k: {**v, "up": False} for k, v in prev.items()}
        watcher.keep_quiet_guests(data, prev, cur, watcher.quiet_machines(data))
        self.assertTrue(cur["vm:pve/104"]["up"])   # not followed: its last state stays
        ev, pend = watcher.diff_virt(prev, cur, {"vm:pve/105": watcher.CONFIRM_RUNS})
        self.assertEqual([e["key"] for e in ev], ["vm:pve/105"])   # the other VM still raises its stop


    def test_connecteur_d_une_machine_muette(self):
        data = {"machine_list": [{"ip": "10.0.0.1", "disabled": True}], "hosts": [{"domains": ["gpu.lan"], "ip": "10.0.0.1"}],
                "connectors": [{"type": "gpuviewr", "name": "a", "host": "10.0.0.1", "ok": False}, {"type": "gpuviewr", "name": "b", "host": "gpu.lan", "ok": False},
                               {"type": "npm", "name": "c", "host": "10.0.0.9", "ok": False}, {"type": "gpuviewr", "name": "d", "host": "dns-only.lan", "host_ip": "10.0.0.1", "ok": False}]}
        prev = {k: {**v, "ok": True} for k, v in watcher.connector_snaps(data).items()}
        cur = watcher.connector_snaps(data)
        watcher.keep_quiet_connectors(data, prev, cur, watcher.quiet_machines(data))
        ev, _ = watcher.diff_connectors(prev, cur, {"connecteur:npm/c": watcher.CONFIRM_RUNS})
        self.assertEqual([e["key"] for e in ev], ["connecteur:npm/c"])   # by address or by an NPM name: quiet; the other still alerts


if __name__ == "__main__":
    unittest.main()
