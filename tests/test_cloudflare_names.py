"""Cloudflare names shown on the machine they lead to: the address is kept as a keyed fingerprint, never as itself."""
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from connectors import cloudflare  # noqa: E402
from msv.core import address_print, exposure  # noqa: E402

ZONE = "example.org"
HOME, PUBLIC, OTHER = "192.168.1.150", "203.0.113.7", "198.51.100.9"


class Fingerprint(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.folder = self.dir.name

    def tearDown(self):
        self.dir.cleanup()

    def test_same_address_same_print_and_never_the_address(self):
        one = address_print.fingerprint(PUBLIC, self.folder)
        self.assertEqual(one, address_print.fingerprint(f" {PUBLIC} ", self.folder))
        self.assertNotEqual(one, address_print.fingerprint(OTHER, self.folder))
        self.assertEqual(len(one), address_print.LENGTH)
        self.assertNotIn(PUBLIC, one)   # not « 203 » alone: three digits do turn up in a random print

    def test_an_ipv6_address_in_any_form(self):
        self.assertEqual(address_print.fingerprint("2001:db8::1", self.folder), address_print.fingerprint("2001:0db8:0:0:0:0:0:1", self.folder))

    def test_the_key_is_made_once_and_private(self):
        address_print.fingerprint(PUBLIC, self.folder)
        key = Path(self.folder) / address_print.KEY_FILE
        self.assertEqual(os.stat(key).st_mode & 0o777, 0o600)
        first = key.read_text()
        address_print.fingerprint(OTHER, self.folder)
        self.assertEqual(key.read_text(), first)

    def test_another_install_gives_other_prints(self):
        with tempfile.TemporaryDirectory() as other:
            self.assertNotEqual(address_print.fingerprint(PUBLIC, self.folder), address_print.fingerprint(PUBLIC, other))

    def test_nothing_without_a_folder_or_an_address(self):
        self.assertIsNone(address_print.fingerprint(PUBLIC, None))
        self.assertIsNone(address_print.fingerprint("not an address", self.folder))
        self.assertIsNone(address_print.fingerprint("", self.folder))


class Ctx:
    def __init__(self, folder):
        self.cache_dir = folder


class ConnectorTarget(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.conn = cloudflare.Cloudflare({"type": "cloudflare", "name": "cf", "token": "t"}, Ctx(self.dir.name))

    def tearDown(self):
        self.dir.cleanup()

    def test_an_address_record_keeps_its_print(self):
        got = self.conn._to({"type": "A", "content": PUBLIC})
        self.assertEqual(got, {"to": address_print.fingerprint(PUBLIC, self.dir.name)})

    def test_a_cname_keeps_its_target_only_inside_the_account(self):
        zones = [{"name": ZONE, "dns": {"records": [
            {"name": f"www.{ZONE}", "type": "CNAME", **self.conn._to({"type": "CNAME", "content": f"{ZONE}."})},
            {"name": f"pages.{ZONE}", "type": "CNAME", **self.conn._to({"type": "CNAME", "content": "someone.example.net"})}]}}]
        cloudflare._inside(zones)
        www, pages = zones[0]["dns"]["records"]
        self.assertEqual(www["to"], ZONE)
        self.assertNotIn("to", pages)

    def test_no_print_without_a_cache_folder(self):
        conn = cloudflare.Cloudflare({"type": "cloudflare", "name": "cf", "token": "t"}, Ctx(None))
        self.assertEqual(conn._to({"type": "A", "content": PUBLIC}), {})


class Names(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.fp = lambda ip: address_print.fingerprint(ip, self.dir.name)

    def tearDown(self):
        self.dir.cleanup()

    def zones(self, records):
        return [{"name": ZONE, "dns": {"total": len(records), "records": records}}]

    def test_a_record_leads_to_a_machine_or_to_the_box(self):
        zones = self.zones([{"name": ZONE, "type": "A", "proxied": True, "to": self.fp(PUBLIC)},
                            {"name": f"*.lan.{ZONE}", "type": "A", "proxied": False, "private": True, "to": self.fp(HOME)},
                            {"name": f"far.{ZONE}", "type": "A", "proxied": False, "to": self.fp(OTHER)}])
        got = exposure.cloudflare_names(zones, {self.fp(PUBLIC): "wan", self.fp(HOME): HOME})
        self.assertEqual(got, [{"name": ZONE, "type": "A", "proxied": True, "to": "wan"},
                               {"name": f"*.lan.{ZONE}", "type": "A", "proxied": False, "to": HOME}])   # the unknown address is left out

    def test_a_cname_chain_is_followed_with_its_own_cloud(self):
        zones = self.zones([{"name": ZONE, "type": "A", "proxied": True, "to": self.fp(PUBLIC)},
                            {"name": f"www.{ZONE}", "type": "CNAME", "proxied": False, "to": f"blog.{ZONE}"},
                            {"name": f"blog.{ZONE}", "type": "CNAME", "proxied": True, "to": ZONE}])
        got = {r["name"]: r for r in exposure.cloudflare_names(zones, {self.fp(PUBLIC): "wan"})}
        self.assertEqual(got[f"www.{ZONE}"], {"name": f"www.{ZONE}", "type": "CNAME", "proxied": False, "to": "wan", "via": f"blog.{ZONE}"})

    def test_a_cname_loop_or_an_outside_target_leads_nowhere(self):
        zones = self.zones([{"name": f"a.{ZONE}", "type": "CNAME", "to": f"b.{ZONE}"}, {"name": f"b.{ZONE}", "type": "CNAME", "to": f"a.{ZONE}"},
                            {"name": f"c.{ZONE}", "type": "CNAME"}])
        self.assertEqual(exposure.cloudflare_names(zones, {}), [])

    def test_never_an_address_in_the_result(self):
        zones = self.zones([{"name": ZONE, "type": "A", "proxied": False, "to": self.fp(PUBLIC)}])
        self.assertNotIn(PUBLIC, str(exposure.cloudflare_names(zones, {self.fp(PUBLIC): "wan"})))


if __name__ == "__main__":
    unittest.main()
