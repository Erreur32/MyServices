"""Read-only views for tokens and the MCP: agents (no token detail), containers per machine, availability without its cells, event filters.
  To run in the image (FastAPI): python3 -m unittest discover -s tests
"""
import json
import sys
import tempfile
import unittest
import unittest.mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
try:
    from msv.api import common, mcp_server, server
    from msv.core import tokens
    from msv.machines import agents
except ImportError:
    common = None

REPORT = {"version": "1", "os": "Windows 11", "host": "PC", "interval": 900, "data": {}}
HEALTH = {"timestamp": "h", "hosts": [
    {"name": "Jarvis · 10.0.0.10", "ip": "10.0.0.10", "docker": {
        "accessible": True, "total": 5, "stopped": 1, "unhealthy": 1, "restarting": 0, "issues": ["ollama unhealthy"],
        "stopped_list": [{"name": "old", "status": "Exited (0)", "image": "busybox", "extra": "x"}],
        "top": [{"name": "ollama", "cpu": 40.5, "mem_pct": 12.0, "mem_usage": "4GiB"}], "states": {"ollama": "Up 2 hours (unhealthy)"}}},
    {"name": "Tower · 10.0.0.9", "ip": "10.0.0.9", "docker": {"accessible": True, "total": 3, "stopped": 0}},
    {"name": "Box · 10.0.0.1", "ip": "10.0.0.1", "docker": {"accessible": False}},
]}


@unittest.skipIf(common is None, "FastAPI absent: run in the image")
class ReadOverviews(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.web, self.agents = server.WEB, common.AGENTS
        server.WEB = d
        (d / "health").mkdir()
        (d / "health" / "stats.json").write_text(json.dumps(HEALTH), encoding="utf-8")
        common.AGENTS = agents.Agents(d / "myservices.db")

    def tearDown(self):
        server.WEB, common.AGENTS = self.web, self.agents
        self.tmp.cleanup()

    def test_agents_without_token_details(self):
        _, live = common.AGENTS.create("10.0.0.20", "live", "admin", "windows")
        common.AGENTS.store_report(live["id"], REPORT, "10.0.0.20")
        _, gone = common.AGENTS.create("10.0.0.21", "gone", "admin", "windows")
        common.AGENTS.revoke(gone["id"])
        common.AGENTS.create("10.0.0.22", "new", "admin", "linux")
        out = common.agents_overview()
        self.assertEqual([a["name"] for a in out["agents"]], ["new", "live"])   # waiting before active, revoked left out
        self.assertEqual(out["by_state"], {"en attente": 1, "actif": 1})
        self.assertTrue(out["agents"][1]["outdated"])
        for secret in ("hint", "created_by", "last_ip", "url"):
            self.assertNotIn(secret, out["agents"][0])
        self.assertEqual(common.agents_overview(state="actif")["count"], 1)
        self.assertEqual(common.agents_overview(query="10.0.0.22")["agents"][0]["name"], "new")

    def test_containers_problems_first(self):
        out = common.containers_overview()
        self.assertEqual([h["machine"] for h in out["hosts"]], ["Jarvis · 10.0.0.10", "Tower · 10.0.0.9"])   # Box: Docker not read
        jarvis = out["hosts"][0]
        self.assertEqual((jarvis["running"], jarvis["stopped"], jarvis["unhealthy"]), (4, 1, 1))
        self.assertEqual(jarvis["stopped_list"], [{"name": "old", "status": "Exited (0)", "image": "busybox"}])
        self.assertNotIn("states", jarvis)
        self.assertEqual((out["containers"], out["stopped"]), (8, 1))
        self.assertEqual(len(common.containers_overview(problems_only=True)["hosts"]), 1)
        self.assertIn("states", common.containers_overview(machine="10.0.0.10", with_states=True)["hosts"][0])

    def test_availability_without_cells(self):
        rep = {"days": 7, "step": "day", "items": [
            {"key": "service:a", "kind": "service", "label": "Alpha", "machine": "Jarvis", "uptime": 90.0, "cells": [{"t": 1, "pct": 90}]},
            {"key": "machine:t", "kind": "machine", "label": "Tower", "machine": "Tower", "uptime": 100.0, "cells": []}]}
        with unittest.mock.patch("msv.collect.availability.report", return_value=rep):
            out = common.availability_overview(7)
            self.assertEqual(out["count"], 2)
            self.assertNotIn("cells", out["items"][0])
            self.assertEqual([i["label"] for i in common.availability_overview(7, below=99)["items"]], ["Alpha"])
            self.assertEqual(common.availability_overview(7, kind="machine")["items"][0]["label"], "Tower")
            self.assertIn("cells", common.availability_overview(7, query="alpha", cells=True)["items"][0])

    def test_read_token_reaches_the_new_routes(self):
        for sub in ("agents/overview", "containers", "availability"):
            self.assertEqual(tokens.api_route_level("GET", sub), "read", sub)
        self.assertEqual(tokens.api_route_level("GET", "agents"), "admin")   # the full list (token hints) stays admin

    def test_mcp_tools_for_a_read_token(self):
        ctx = {"token": {"name": "t", "level": "read"}, "audit": lambda a: None}
        tools = {t["name"]: t for t in mcp_server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, ctx, None, {})["result"]["tools"]}
        for name in ("list_agents", "list_containers", "get_availability"):
            self.assertIn(name, tools)
        self.assertIn("machine", tools["list_events"]["inputSchema"]["properties"])
        self.assertIn("source", tools["list_events"]["inputSchema"]["properties"])

    def test_mcp_tools_answer(self):
        ctx = {"token": {"name": "t", "level": "read"}, "audit": lambda a: None}

        def call(name, args):
            msg = {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": name, "arguments": args}}
            return mcp_server.handle(msg, ctx, None, {})["result"]["structuredContent"]
        common.AGENTS.create("10.0.0.30", "pc", "admin", "windows")
        self.assertEqual(call("list_agents", {"state": "en attente", "query": "pc"})["count"], 1)
        self.assertEqual(len(call("list_containers", {"machine": "jarvis", "problems_only": True, "states": True})["hosts"]), 1)
        rep = {"days": 3, "step": "day", "items": [{"key": "machine:t", "kind": "machine", "label": "Tower", "uptime": 97.5, "cells": []}]}
        with unittest.mock.patch("msv.collect.availability.report", return_value=rep):
            self.assertEqual(call("get_availability", {"days": 3, "below": 99, "kind": "machine", "limit": 5})["count"], 1)
            self.assertEqual(call("get_availability", {})["days"], 3)


if __name__ == "__main__":
    unittest.main()
