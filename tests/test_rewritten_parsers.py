"""Parsers rewritten without super-linear regular expressions (Sonar S8786): sshlist entries, key fingerprint, GPU names, the NPM admin
address.

  À lancer dans l'image : python3 -m unittest discover -s tests
"""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from msv.collect import hostinfo  # noqa: E402
from msv.machines import setup  # noqa: E402


class HostInfo(unittest.TestCase):
    def test_sshlist_entries(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "sshlist"
            f.write_text('LIST=(\n  "ssh admin@gw.lan|passerelle UniFi"\n  "ssh nas|"\n)\nNOTES=(\n  ["gw.lan"]="routeur"\n)\n')
            with mock.patch.object(hostinfo, "SSHLIST", f):
                extras, notes = hostinfo.sshlist_entries()
        self.assertEqual((extras["gw.lan"]["user"], extras["gw.lan"]["note"], extras["nas"]["user"]), ("admin", "passerelle UniFi", None))
        self.assertEqual(notes, {"gw.lan": "routeur"})

    def test_key_fingerprint(self):
        with mock.patch.object(hostinfo, "_run", return_value="256 SHA256:AbC+d/1 claude (key) (ED25519)\n"):
            self.assertEqual(hostinfo.key_fingerprint("~/.ssh/id"), "ED25519 SHA256:AbC+d/1")
        with mock.patch.object(hostinfo, "_run", return_value="no such file"):
            self.assertIsNone(hostinfo.key_fingerprint("~/.ssh/id"))
        self.assertIsNone(hostinfo.key_fingerprint(None))

    def test_gpu_revision_dropped(self):
        self.assertEqual(hostinfo.parse_gpus("VGA compatible controller: Intel Corporation HD Graphics 630 (rev 04)"), ["Intel HD Graphics 630"])


class NpmAdmin(unittest.TestCase):
    def test_address_of_the_admin_port(self):
        self.assertEqual(setup.npm_admin("0.0.0.0:80->80/tcp, 192.168.1.5:8181->81/tcp"), ("192.168.1.5", 8181))
        self.assertEqual(setup.npm_admin("0.0.0.0:80->80/tcp"), ("0.0.0.0", 81))


if __name__ == "__main__":
    unittest.main()
