"""Text scans without backtracking regular expressions (msv/core/textscan.py) and the parsers rewritten on them (Sonar S8786).

  À lancer dans l'image : python3 -m unittest discover -s tests
"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from connectors import arris_surfboard, base, hitron_coda, technicolor_gateway, uptime_kuma  # noqa: E402
from msv.collect import hostinfo  # noqa: E402
from msv.core import textscan  # noqa: E402


class TextScan(unittest.TestCase):
    def test_numbers_then(self):
        self.assertEqual(textscan.numbers_then("2 days 3h, 4"), [("2", "days"), ("3", "h"), ("4", "")])
        self.assertEqual(textscan.numbers_then("1.5 Mbps 2.Mbps", decimals=True), [("1.5", "Mbps"), ("2", "")])
        self.assertEqual(textscan.numbers_then("1.5 Mbps"), [("1", ""), ("5", "Mbps")])

    def test_runs(self):
        self.assertEqual(textscan.runs("14h:12m:38s.00"), ["14", "h:", "12", "m:", "38", "s.", "00"])
        self.assertEqual(textscan.runs("  7 days 14:23 "), ["7", "days", "14", ":", "23"])

    def test_header_params(self):
        self.assertEqual(textscan.header_params('realm="a=b, c", nonce=xyz,qop="auth" , bad=, open="x'),
                         {"realm": "a=b, c", "nonce": "xyz", "qop": "auth", "open": '"x'})

    def test_labels(self):
        self.assertEqual(textscan.labels('a="x",b="y\\"z"'), {"a": "x", "b": 'y\\"z'})


class RewrittenParsers(unittest.TestCase):
    def test_arris_uptime(self):
        self.assertEqual(arris_surfboard.uptime_s("1 days 14h:12m:38s.00"), 86400 + 14 * 3600 + 12 * 60 + 38)
        self.assertEqual(arris_surfboard.uptime_s("27 day(s) 10h:12m:37s"), 27 * 86400 + 10 * 3600 + 12 * 60 + 37)
        self.assertEqual(arris_surfboard.uptime_s("7 days 14:23:56"), 7 * 86400 + 14 * 3600 + 23 * 60 + 56)
        self.assertEqual(arris_surfboard.uptime_s("up 14:23:56"), 14 * 3600 + 23 * 60 + 56)
        self.assertIsNone(arris_surfboard.uptime_s("14h :12m:38s"))
        self.assertIsNone(arris_surfboard.uptime_s(None))

    def test_hitron_seconds(self):
        self.assertEqual(hitron_coda.seconds_of("04 Days,22 Hours,23 Minutes,48 Seconds"), 4 * 86400 + 22 * 3600 + 23 * 60 + 48)
        self.assertIsNone(hitron_coda.seconds_of("n/a 12"))

    def test_technicolor_uptime(self):
        self.assertEqual(technicolor_gateway.uptime_of("2 days 3 hours 4 minutes 5 seconds"), 2 * 86400 + 3 * 3600 + 4 * 60 + 5)
        self.assertEqual(technicolor_gateway.uptime_of("3:04:05"), 3 * 3600 + 4 * 60 + 5)
        self.assertIsNone(technicolor_gateway.uptime_of(""))

    def test_gpu_revision(self):
        self.assertEqual(hostinfo.drop_revision("HD Graphics 630  (rev 04) (rev zz)"), "HD Graphics 630 (rev zz)")
        self.assertEqual(hostinfo.drop_revision("X (rev 01) (rev 02)"), "X")

    def test_kuma_labels_unescaped(self):
        got = uptime_kuma.parse_metrics('monitor_status{monitor_id="7",monitor_name="a \\"b\\"",monitor_type="http",monitor_url="https://x",monitor_hostname="null",monitor_port="null"} 1\n')
        self.assertEqual(got["monitors"][0]["name"], 'a "b"')

    def test_digest_header(self):
        h = base.digest_header('Digest realm="box, home", nonce="abc", qop="auth,auth-int", algorithm=SHA-256', "u", "p", "GET", "/", cnonce="c")
        self.assertIn('realm="box, home"', h)
        self.assertIn("algorithm=SHA-256", h)
        self.assertIsNone(base.digest_header('Digest realm="x", qop="auth"', "u", "p", "GET", "/"))   # no nonce


if __name__ == "__main__":
    unittest.main()
