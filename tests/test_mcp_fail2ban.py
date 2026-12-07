"""MCP get_fail2ban: the machines' own fail2ban, then each source with whether its figures count."""
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.api import mcp_server  # noqa: E402

STATS = {"hours": [1] * 24, "days": [10] * 7, "unique_1d": 5, "unique_7d": 30, "repeat": 2, "failures_1d": 90,
         "by_jail": [{"jail": "sshd", "d1": 24, "d7": 70}], "top_ips": [], "wide": {"days": 30, "bans": 812}}


class GetFail2ban(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        web = Path(self.tmp.name)
        (web / "health").mkdir()
        (web / "health" / "stats.json").write_text(json.dumps({"hosts": [
            {"name": "web1 (192.0.2.5)", "source": "agent", "system": {"fail2ban": {"available": True, "access": True, "total": 4, "rising": True, "peak": 9, "usual": 3,
                                                                                    "jails": [{"name": "sshd", "banned": 4}]}}},
            {"name": "nas (192.0.2.6)", "source": "ssh", "system": {}}]}), encoding="utf-8")
        (web / "data.json").write_text(json.dumps({"generated": "2026-12-06T20:00:00Z", "security": [
            {"connector": "logviewr", "name": "logviewr", "ok": True, "jails": ["sshd"], "bans_24h": 24, "threats": [], "stats": STATS, "f2b_shadow": "BanviewR"},
            {"connector": "banviewr", "name": "banviewr", "ok": True, "jails": ["web1/sshd"], "banned_now": 4, "bans_24h": 24, "stats": STATS,
             "threats": [{"key": "ip:203.0.113.7", "kind": "ip_escalation", "ips": ["203.0.113.7"], "jails": ["a", "b"], "bans": 2}] * 30,
             "firewall": [{"host": "web1", "readable": {"iptables": True, "ipset": True, "nftables": False}, "issues": [], "sets": []}]},
            {"connector": "logviewr", "name": "logs", "ok": True, "log_sources": 3, "big_logs": []}]}), encoding="utf-8")   # a LogviewR reading only logs: no source
        self.core = SimpleNamespace(WEB=str(web))

    def tearDown(self):
        self.tmp.cleanup()

    def test_machines_then_sources(self):
        r = mcp_server.t_fail2ban(self.core, {}, {})
        self.assertEqual([m["machine"] for m in r["machines"]], ["web1 (192.0.2.5)"])   # a machine without fail2ban is left out
        m = r["machines"][0]
        self.assertEqual((m["banned_now"], m["rising"], m["readable"]), (4, True, True))
        lv, bv = r["sources"]
        self.assertEqual((lv["counted"], lv["counted_by"]), (False, "BanviewR"))
        self.assertEqual((bv["counted"], bv["stats"]["bans_24h"], bv["stats"]["bans_7d"], bv["stats"]["wide"]["bans"]), (True, 24, 70, 812))
        self.assertNotIn("hours", bv["stats"])
        self.assertEqual(len(bv["threats"]), 20)
        self.assertEqual(bv["firewall"][0]["host"], "web1")

    def test_query_and_limit(self):
        r = mcp_server.t_fail2ban(self.core, {"query": "banviewr", "limit": 3}, {})
        self.assertEqual(([s["connector"] for s in r["sources"]], r["machines"]), (["banviewr"], []))
        self.assertEqual(len(r["sources"][0]["threats"]), 3)

    def test_listed_for_a_reader(self):
        self.assertEqual(mcp_server.TOOLS["get_fail2ban"][0], "read")


if __name__ == "__main__":
    unittest.main()


@unittest.skipUnless(importlib.util.find_spec("fastapi"), "FastAPI absent: tests to run in the image")
class RestFail2ban(unittest.TestCase):
    def test_route_gives_the_mcp_answer(self):
        from fastapi.routing import APIRoute
        from msv.api.routes import v1
        route = next(r for r in v1.router.routes if isinstance(r, APIRoute) and r.path.endswith("/fail2ban"))
        self.assertEqual(route.methods, {"GET"})
        self.assertIn("modèle", route.tags)


class TokenAccess(unittest.TestCase):
    def test_read_token_reads_fail2ban_admin_sets_services(self):
        from msv.core import tokens
        self.assertEqual(tokens.api_route_level("GET", "fail2ban"), "read")
        self.assertEqual(tokens.api_route_level("GET", "tools/prefs"), "read")   # unchanged: the read list comes first
        for m, sub in (("PUT", "services/accepted"), ("PUT", "security/ignore"), ("POST", "services/watch-hidden"), ("POST", "services/new/ignore"),
                       ("POST", "tools/prefs"), ("POST", "tools/refresh")):
            self.assertEqual(tokens.api_route_level(m, sub), "admin", sub)
        for m, sub in (("GET", "tokens"), ("POST", "users"), ("POST", "system/import"), ("PUT", "services/manual/x/y")):
            self.assertIsNone(tokens.api_route_level(m, sub), sub)   # accounts, tokens, the whole configuration: never through a token
