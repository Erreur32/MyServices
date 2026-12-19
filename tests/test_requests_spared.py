"""The log searches of LogviewR are kept between two collections, and the calls of Tapo and NPM reach the request counters.

  python3 -m unittest discover -s tests
"""
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from connectors import logviewr, reqstats, tapo  # noqa: E402
from connectors.base import ConnectorError, Context  # noqa: E402
from msv.remote import npmapi  # noqa: E402
from tests.test_tapo import Plug, fake_lib, found  # noqa: E402

IP = "203.0.113.5"


def counted(owner):
    return {r["route"]: r["total"] for r in reqstats.snapshot()["rows"] if r["owner"] == owner}


class KeptSearches(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir, self.asked = tmp.name, []

    def search(self, ip=IP, at=1000.0, answer=None, url="http://10.0.0.9:3000"):
        """One search by a new connector, as each collection makes one."""
        def tool(_self, name, args):
            self.asked.append(args["query"])
            if isinstance(answer, Exception):
                raise answer
            return {"matches": answer if answer is not None else [{"domain": "a.test", "content": "evil text"}] * 2}
        c = logviewr.LogviewR({"name": "t", "url": url, "token": "x"}, Context(cache_dir=self.dir))
        with mock.patch.object(logviewr.LogviewR, "_tool", tool), mock.patch.object(logviewr.time, "time", return_value=at):
            return logviewr.attack_domains(c.search_ip(ip))

    def test_the_next_collection_does_not_search_again(self):
        self.assertEqual((self.search(), self.search(at=1900.0)), ({"a.test": 2}, {"a.test": 2}))
        self.assertEqual(self.asked, [IP])
        self.assertNotIn("evil", "".join(f.read_text() for f in Path(self.dir).iterdir()))   # never the text of a log line

    def test_an_address_without_domain_is_kept_too(self):
        self.assertEqual((self.search(answer=[]), self.search(at=1900.0)), ({}, {}))
        self.assertEqual(self.asked, [IP])

    def test_searched_again_once_old_or_on_another_logviewr(self):
        self.search()
        self.search(at=1000.0 + logviewr.SEARCH_TTL + 1)
        self.search(at=1000.0 + logviewr.SEARCH_TTL + 2, url="http://10.0.0.8:3000")
        self.assertEqual(self.asked, [IP] * 3)

    def test_a_failed_search_is_not_kept(self):
        with self.assertRaises(ConnectorError):
            self.search(answer=ConnectorError("down"))
        self.assertEqual(self.search(), {"a.test": 2})

    def test_two_addresses_are_kept_side_by_side(self):
        for at in (1000.0, 1900.0):
            self.search(at=at)
            self.search("198.51.100.7", at=at)
        self.assertEqual(self.asked, [IP, "198.51.100.7"])


class Counted(unittest.TestCase):
    def setUp(self):
        reqstats.reset()
        self.addCleanup(reqstats.reset)

    def collect(self, handler):
        tapo._series.clear()
        c = tapo.Tapo({"name": "t", "username": "me", "password": "x", "targets": "192.0.2.255"}, Context(owner="tapo/t"))
        with mock.patch.object(tapo, "_lib", return_value=fake_lib([found("P110", handler, device_id="p1")])):
            c.collect()
        return counted("tapo/t")

    def test_the_readings_of_tapo(self):
        self.assertEqual(self.collect(Plug()), {"/discovery": 1, "/power": 1, "/energy": 1, "/power-history": 1})

    def test_a_tapo_reading_that_fails_is_counted_with_its_error(self):
        class Broken(Plug):
            async def get_energy_usage(self):
                raise RuntimeError("no answer")
        self.collect(Broken())
        row = next(r for r in reqstats.snapshot()["rows"] if r["route"] == "/energy")
        self.assertEqual((row["total"], row["last_code"], row["last_error"]), (1, None, "injoignable (RuntimeError)"))

    def test_the_direct_api_of_npm(self):
        with mock.patch.object(npmapi.urllib.request, "urlopen", return_value=io.BytesIO(b"[]")):
            npmapi._request({"name": "main", "url": "http://10.0.0.9:81"}, "/nginx/proxy-hosts", token="x")
        self.assertEqual(list(counted("npm/main").values()), [1])


if __name__ == "__main__":
    unittest.main()
