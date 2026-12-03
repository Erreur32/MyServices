"""Small helpers born from the plural work: the GitHub fetch mode of a health pass, the Freebox text of MynetworK, the health tone of the *arr."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from msv.collect import installed  # noqa: E402
from connectors import homelab_media, mynetwork  # noqa: E402


class FetchMode(unittest.TestCase):
    def test_mode_de_lecture_github(self):
        self.assertIs(installed.fetch_mode(True, "192.168.1.50"), False)   # a dry run never asks
        self.assertEqual(installed.fetch_mode(False, "192.168.1.50"), "new")   # one machine: only the repositories never read
        self.assertIs(installed.fetch_mode(False, None), True)   # a full pass

    def test_types_des_connecteurs(self):
        cfg = {"connectors": [{"type": "ollama"}, {"type": "hermes"}, "broken", {"type": "ollama"}]}
        self.assertEqual(installed.connector_kinds(cfg), {"ollama", "hermes"})
        self.assertEqual(installed.connector_kinds({}), set())


class Texts(unittest.TestCase):
    def test_freebox(self):
        self.assertEqual(mynetwork._freebox_text({"connection": {"state": "up"}}), "ligne up")
        self.assertEqual(mynetwork._freebox_text({"hosts": 1}), "1 hôte")
        self.assertEqual(mynetwork._freebox_text({"hosts": 4}), "4 hôtes")

    def test_sante_des_arr(self):
        self.assertEqual(homelab_media._health_tone([]), "ok")
        self.assertEqual(homelab_media._health_tone([{"type": "warning"}]), "warn")
        self.assertEqual(homelab_media._health_tone([{"type": "warning"}, {"type": "Error"}]), "bad")


if __name__ == "__main__":
    unittest.main()
