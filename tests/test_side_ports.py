"""side_ports.py: a silent secondary port of a container is a warning, never an outage of the whole service.

  python3 -m unittest discover -s tests
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.collect import side_ports, tile_history as th, watcher  # noqa: E402


def row(port, up=True, name="mail", machine="srv", domain=None, **extra):
    r = {"type": "proxy" if domain else "local", "id": f"{machine}:{port}", "enabled": True, "machine": machine, "ip": "10.0.0.1", "port": port,
         "domains": [domain] if domain else [], "backend": {"up": up}, "service": {"kind": "docker", "name": name}, **extra}
    if domain:
        r["public"] = {"code": 200 if up else 502}
    return r


def marked(*rows):
    side_ports.mark(list(rows))
    return [bool(r.get("secondary")) for r in rows]


class Mark(unittest.TestCase):
    def test_a_port_beside_the_one_with_a_domain_is_secondary(self):
        self.assertEqual(marked(row(8068, domain="mail.lan"), row(8069, up=False)), [False, True])

    def test_a_vital_port_stays_essential(self):
        self.assertEqual(marked(row(8448, domain="dns.lan"), row(53, up=False)), [False, False])

    def test_no_domain_at_all_changes_nothing(self):
        self.assertEqual(marked(row(8068), row(8069, up=False)), [False, False])

    def test_another_machine_or_container_does_not_count(self):
        self.assertEqual(marked(row(61208, domain="g.lan", machine="a"), row(61209, up=False, machine="b"), row(9000, up=False, name="other")),
                         [False, False, False])

    def test_a_disabled_or_paused_entry_is_no_main_port(self):
        self.assertEqual(marked(row(8068, domain="mail.lan", enabled=False), row(8069, up=False)), [False, False])
        self.assertEqual(marked(row(8068, domain="mail.lan", paused="x"), row(8069, up=False)), [False, False])

    def test_a_process_and_a_port_with_its_own_site_are_left_alone(self):
        process = {"service": {"kind": "process", "name": "mail"}}
        self.assertEqual(marked(row(8068, domain="mail.lan", **process), row(8069, up=False, **process)), [False, False])
        self.assertEqual(marked(row(8068, domain="mail.lan"), row(8069, up=False, vhost_domains=["x.lan"])), [False, False])


class Counted(unittest.TestCase):
    def setUp(self):
        self.rows = [row(8068, domain="mail.lan"), row(8069, up=False)]
        side_ports.mark(self.rows)

    def test_the_service_is_to_watch_not_down(self):
        self.assertEqual(watcher.status(self.rows[1]), "warn")
        self.assertEqual(th.services_points({"hosts": self.rows}), {th.SERVICES_UP: (1, 1), th.SERVICES_WARN: (0, 1), th.SERVICES_HEALTH: (0, 100)})

    def test_the_main_port_down_is_still_an_outage(self):
        self.rows[0]["backend"]["up"] = False
        self.assertEqual(watcher.status(self.rows[0]), "bad")
        self.assertEqual(th.services_points({"hosts": self.rows})[th.SERVICES_UP], (0, 1))

    def events(self, before, after):
        prev, pending, out = {watcher.key(before): watcher.snapshot(before)}, {}, []
        for _ in range(watcher.CONFIRM_RUNS):
            cur = {watcher.key(after): watcher.snapshot(after)}
            ev, pending = watcher.diff(prev, cur, pending)
            out, prev = out + ev, cur
        return out

    def test_no_alert_when_it_goes_silent(self):
        self.assertEqual(self.events({**self.rows[1], "backend": {"up": True}}, self.rows[1]), [])

    def test_an_outage_already_open_is_closed_without_saying_the_port_answers(self):
        ev = self.events({**self.rows[1], "secondary": False}, self.rows[1])
        self.assertEqual([e["kind"] for e in ev], ["retabli"])
        self.assertNotIn("joignable", ev[0]["detail"])


if __name__ == "__main__":
    unittest.main()
