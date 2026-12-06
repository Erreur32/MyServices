"""A host whose names point to private addresses only is not « open »; « to check » points said normal while the host stays the same."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from connectors import cloudflare  # noqa: E402
from msv.collect import watcher  # noqa: E402
from msv.core import exposure  # noqa: E402
from msv.machines import new_services  # noqa: E402

ZONE = "example.org"
HOST = {"type": "proxy", "id": 7, "enabled": True, "ip": "192.168.1.5", "port": 8150, "domains": [f"home.{ZONE}"], "acl": None, "acl_adv": False,
        "ssl": True, "ssl_forced": True, "public": {}, "backend": {"up": True}}


def zone(records: list[dict], total: int | None = None) -> dict:
    return {"name": ZONE, "dns": {"total": len(records) if total is None else total, "records": records}}


def card(*zones: dict) -> list[dict]:
    return [{"connector": "cloudflare", "cloudflare": {"zones": list(zones)}}]


class PrivateRecord(unittest.TestCase):
    def test_only_a_private_address_is_marked(self):
        self.assertTrue(cloudflare._private({"type": "A", "content": "192.168.1.20"}))
        self.assertTrue(cloudflare._private({"type": "AAAA", "content": "fd00::1"}))
        self.assertFalse(cloudflare._private({"type": "A", "content": "9.9.9.9"}))
        self.assertFalse(cloudflare._private({"type": "CNAME", "content": "10.0.0.1"}))
        self.assertFalse(cloudflare._private({"type": "A", "content": "not an address"}))


class DnsLan(unittest.TestCase):
    def test_private_record_dns_only(self):
        zones = [zone([{"name": f"home.{ZONE}", "type": "A", "proxied": False, "private": True}])]
        self.assertEqual(exposure.dns_lan([f"home.{ZONE}"], zones), "private")

    def test_a_public_or_proxied_record_keeps_the_question(self):
        for rec in ({"proxied": False}, {"proxied": True, "private": True}):
            zones = [zone([{"name": f"home.{ZONE}", "type": "A", **rec}])]
            self.assertIsNone(exposure.dns_lan([f"home.{ZONE}"], zones))

    def test_no_record_in_a_cloudflare_zone(self):
        self.assertEqual(exposure.dns_lan([f"home.{ZONE}"], [zone([])]), "none")
        self.assertIsNone(exposure.dns_lan([f"home.{ZONE}"], [zone([], total=5000)]))   # read in part: a missing name proves nothing

    def test_a_wildcard_answers_for_the_name(self):
        zones = [zone([{"name": f"*.{ZONE}", "type": "A", "proxied": False}])]
        self.assertIsNone(exposure.dns_lan([f"home.{ZONE}"], zones))

    def test_a_name_outside_cloudflare_is_not_known(self):
        zones = [zone([{"name": f"home.{ZONE}", "type": "A", "private": True}])]
        self.assertIsNone(exposure.dns_lan([f"home.{ZONE}", "other.net"], zones))
        self.assertIsNone(exposure.dns_lan([], zones))

    def test_mark_only_proxy_hosts(self):
        rows = [dict(HOST), dict(HOST, type="redirect", id=8), dict(HOST, id=9, dns_lan="private", domains=["x.net"])]
        exposure.mark(rows, card(zone([{"name": f"home.{ZONE}", "type": "A", "private": True}])))
        self.assertEqual([r.get("dns_lan") for r in rows], ["private", None, None])


class Accepted(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.meta, self.web = d / "services-meta.json", d
        self.data = {"hosts": [dict(HOST)]}
        (d / "data.json").write_text(json.dumps(self.data), encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def published(self) -> dict:
        return json.loads((self.web / "data.json").read_text(encoding="utf-8"))["hosts"][0]

    def test_accept_then_take_back(self):
        target = new_services.set_accepted(self.meta, self.web, self.data, "proxy:7", "open", True)
        self.assertEqual(target, f"home.{ZONE}")
        entry = json.loads(self.meta.read_text(encoding="utf-8"))["services"][target]
        self.assertEqual(exposure.accepted_of(HOST, entry), ["open"])
        self.assertEqual(self.published()["accepted"], ["open"])
        new_services.set_accepted(self.meta, self.web, self.data, "proxy:7", "open", False)
        self.assertNotIn("accepted", self.published())
        self.assertNotIn(target, json.loads(self.meta.read_text(encoding="utf-8")).get("services", {}))

    def test_a_changed_host_shows_the_point_again(self):
        new_services.set_accepted(self.meta, self.web, self.data, "proxy:7", "ssl", True)
        entry = json.loads(self.meta.read_text(encoding="utf-8"))["services"][f"home.{ZONE}"]
        self.assertEqual(exposure.accepted_of(dict(HOST, port=9000), entry), [])

    def test_refused(self):
        with self.assertRaises(ValueError):
            new_services.set_accepted(self.meta, self.web, self.data, "proxy:7", "down", True)
        with self.assertRaises(LookupError):
            new_services.set_accepted(self.meta, self.web, self.data, "proxy:99", "open", True)


class WatcherQuiet(unittest.TestCase):
    def test_no_acl_alert_when_not_reachable_or_accepted(self):
        self.assertTrue(watcher.snapshot(dict(HOST))["no_acl"])
        self.assertFalse(watcher.snapshot(dict(HOST, dns_lan="private"))["no_acl"])
        self.assertFalse(watcher.snapshot(dict(HOST, accepted=["open"]))["no_acl"])
        self.assertFalse(watcher.snapshot(dict(HOST, ssl_forced=False, accepted=["ssl"]))["ssl_weak"])


if __name__ == "__main__":
    unittest.main()
