"""MCP get_requests: the request counters, the busiest first; status names the connectors in reserve."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from connectors import reqstats  # noqa: E402
from msv.api import mcp_server  # noqa: E402

CORE = SimpleNamespace(pulse_cost=lambda: [{"name": "ports"}])


class GetRequests(unittest.TestCase):
    def setUp(self):
        reqstats.reset()
        self.addCleanup(reqstats.reset)
        for owner, route in (("a/x", "/one"), ("b/y", "/two"), ("b/y", "/two"), ("b/y", "/three")):
            reqstats.record(owner, f"http://h{route}", 10, 200)
        reqstats.hit("cache", "cards")

    def test_busiest_first_with_the_pace_since_the_start(self):
        snap = reqstats.snapshot()
        with mock.patch.object(reqstats, "snapshot", return_value={**snap, "since": snap["at"] - 7200}):
            r = mcp_server.t_requests(CORE, {}, {})
        self.assertEqual([(x["owner"], x["route"], x["total"], x["avg_per_hour"]) for x in r["rows"]][:2], [("b/y", "/two", 2, 1.0), ("a/x", "/one", 1, 0.5)])
        self.assertEqual((r["hours"], r["calls"], r["by_connector"]["b/y"], r["pulses"]), (2.0, 4, 3, [{"name": "ports"}]))

    def test_query_limit_and_a_fresh_start(self):
        r = mcp_server.t_requests(CORE, {"query": "B/Y", "limit": 1}, {})
        self.assertEqual((r["count"], len(r["rows"]), r["calls"]), (2, 1, 3))   # the figures cover every match, not only the rows shown
        self.assertGreater(r["hours"], 0)

    def test_a_reset_moves_the_start(self):
        before = reqstats.snapshot()["since"]
        reqstats.reset()
        self.assertGreaterEqual(reqstats.snapshot()["since"], before)
        self.assertEqual(mcp_server.TOOLS["get_requests"][0], "read")


class StatusStandby(unittest.TestCase):
    def test_status_names_who_reads_instead(self):
        rows = [{"type": "netatmo", "name": "n", "ok": True, "standby": "Home Assistant"}, {"type": "tapo", "name": "t", "ok": True, "standby": "", "direct": []},
                {"type": "unifi", "name": "u", "ok": True, "direct": ["why"]}]
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "data.json").write_text(json.dumps({"connectors": rows}), encoding="utf-8")
            got = mcp_server.t_status(SimpleNamespace(WEB=tmp, status=dict, TASKS={}), {}, {})["connectors"]
        self.assertEqual((got[0]["standby"], {"standby", "direct"} & set(got[1]), got[2]["direct"]), ("Home Assistant", set(), ["why"]))


if __name__ == "__main__":
    unittest.main()
