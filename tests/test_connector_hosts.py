"""The machine a connector reads when its URL is a name (msv/collect/connector_hosts.py): the DNS answer, only for a known machine."""
import sys
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from msv.collect import connector_hosts  # noqa: E402


class HostIps(unittest.TestCase):
    def test_nom_resolu_vers_une_machine_connue(self):
        entries = [{"type": "gpuviewr", "name": "a", "host": "Jarvis.lan"}, {"type": "x", "name": "b", "host": "npm-site.lan"},
                   {"type": "x", "name": "c", "host": "10.0.0.5"}, {"type": "x", "name": "d", "host": "other.lan"},
                   {"type": "docker", "name": "e", "host": "jarvis.lan", "ip": "10.0.0.9"}]
        asked = []

        def lookup(n):
            asked.append(n)
            return {"jarvis.lan": "10.0.0.1", "other.lan": "10.0.0.99"}.get(n)
        connector_hosts.add_host_ips(entries, {"npm-site.lan"}, {"10.0.0.1"}, lookup)
        self.assertEqual(asked, ["jarvis.lan", "other.lan"])   # an address, a name NPM carries, a connector with its own IP: not asked
        self.assertEqual([e.get("host_ip") for e in entries], ["10.0.0.1", None, None, None, None])   # other.lan: not a known machine (NPM, a box)

    def test_dns_muet_ne_bloque_pas(self):
        entries = [{"type": "x", "name": "a", "host": "slow.lan"}]
        t0 = time.monotonic()
        connector_hosts.add_host_ips(entries, set(), {"10.0.0.1"}, lambda n: time.sleep(2) or "10.0.0.1", timeout=0.05)
        self.assertNotIn("host_ip", entries[0])
        self.assertLess(time.monotonic() - t0, 1.0)   # the late answer is not waited for

    def test_resolution_reelle(self):
        self.assertEqual(connector_hosts.resolve("localhost"), "127.0.0.1")
        self.assertIsNone(connector_hosts.resolve("nom-qui-n-existe-pas.invalid"))


if __name__ == "__main__":
    unittest.main()
