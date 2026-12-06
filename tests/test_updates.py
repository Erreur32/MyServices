"""Updates of the whole network (msv.core.updates): sections, admin's choices on programs installed by hand, summary, token rights, MCP tools."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.api import mcp_server  # noqa: E402
from msv.core import tokens, updates  # noqa: E402

NO_PREFS = {"ignored": {}, "muted": [], "hidden": []}


def tool(key, version, latest, path=None, **kw):
    return {"key": key, "label": key, "repo": f"o/{key}", "path": path or f"/usr/local/bin/{key}", "kind": "outil",
            "version": version, "latest": latest, "state": updates.installed.state_of({"version": version, "latest": latest}), **kw}


HOSTS = [
    {"id": "jarvis", "name": "Jarvis · 10.0.0.10", "reachable": True, "apt": {"upgradable": 4, "security": 1, "sample": ["curl → 8"]},
     "tools": {"available": True, "items": [tool("croc", "10.2.1", "10.2.2"), tool("uv", "0.9.4", "0.9.4"),
                                            tool("hawser", "0.2.4", "0.2.5", unit="hawser", unit_state="active", hub="dockhand", hub_label="Dockhand")]}},
    {"id": "tower", "name": "Tower · 10.0.0.9", "reachable": True, "apt": {"upgradable": 0}, "reboot_required": True,
     "tools": {"available": True, "items": [tool("croc", "10.2.2", "10.2.2")]}},
    {"id": "box", "name": "Box · 10.0.0.1", "reachable": True, "apt": {"upgradable": 0}},
    {"id": "off", "name": "Off · 10.0.0.2", "reachable": False, "apt": {"upgradable": 0}},
]
DATA = {"generated": "t", "connectors": [{"type": "hermes", "name": "hermes", "version": "0.23.5"}, {"type": "npm", "name": "npm"}],
        "containers": [{"name": "dozzle", "ok": True, "environments": [{"name": "Tower", "updates": [{"container": "webui", "image": "owui:latest"}]}]},
                       {"name": "old", "ok": True, "stale": True, "environments": [{"name": "X", "updates": [{"container": "z"}]}]}]}
HEALTH = {"timestamp": "h", "hosts": HOSTS, "tools_latest": {"NousResearch/hermes-agent": {"version": "0.23.6", "url": "u"}}}
AGENTS = [{"name": "Gamer32", "ip": "10.0.0.50", "kind": "windows", "version": "5", "latest_version": "7", "outdated": True, "state": "actif"},
          {"name": "Jarvis", "ip": "10.0.0.10", "kind": "linux", "version": "12", "latest_version": "12", "outdated": False},
          {"name": "Gone", "kind": "linux", "version": "1", "outdated": True, "revoked": 1}]


class BuildTest(unittest.TestCase):
    def test_every_section_and_summary(self):
        out = updates.build(DATA, HEALTH, NO_PREFS, AGENTS, {"version": "0.39.0", "latest": "v0.40.0", "update_available": True})
        self.assertEqual(list(out)[0], "summary")
        self.assertEqual(out["summary"], {"total": 8, "myservices": 1, "machines": 2, "agents": 1, "containers": 1, "services": 1, "tools": 2})
        self.assertEqual([m["machine"] for m in out["machines"]], ["Jarvis", "Tower"])
        self.assertEqual((out["machines"][0]["packages"], out["machines"][0]["security"], out["machines"][1]["reboot_required"]), (4, 1, True))
        self.assertEqual([a["machine"] for a in out["agents"]], ["Gamer32"])
        self.assertEqual(out["containers"], [{"container": "webui", "image": "owui:latest", "machine": "Tower", "source": "dozzle"}])
        self.assertEqual([(s["service"], s["latest"], s["update"]) for s in out["services"]], [("hermes", "0.23.6", True)])
        self.assertEqual(sorted(t["key"] for t in out["tools"]), ["croc", "hawser"])

    def test_only_some_sections(self):
        out = updates.build(DATA, HEALTH, NO_PREFS, None, None, only=["tools"])
        self.assertEqual(set(out), {"summary", "generated", "tools"})
        self.assertEqual(out["summary"], {"total": 2, "tools": 2})

    def test_nothing_read_yet_is_empty_not_an_error(self):
        out = updates.build({}, {}, NO_PREFS, None, None)
        self.assertEqual(out["summary"]["total"], 0)
        self.assertEqual((out["machines"], out["containers"], out["tools"], out["myservices"]), ([], [], [], {}))


class ToolRowsTest(unittest.TestCase):
    def test_admin_choices_apply(self):
        prefs = {"ignored": {"jarvis|/usr/local/bin/croc": "10.2.2"}, "muted": ["uv"], "hidden": ["jarvis|/usr/local/bin/hawser"]}
        rows = updates.tool_rows(HOSTS, prefs)
        croc = next(r for r in rows if r["host_id"] == "jarvis" and r["key"] == "croc")
        self.assertEqual((croc["state"], croc["ignored_version"]), ("ok", "10.2.2"))
        self.assertTrue(next(r for r in rows if r["key"] == "uv")["muted"])
        self.assertNotIn("hawser", [r["key"] for r in rows])
        self.assertTrue(next(r for r in updates.tool_rows(HOSTS, prefs, include_hidden=True) if r["key"] == "hawser")["hidden"])

    def test_agents_grouped_by_server(self):
        rows = updates.tool_rows(HOSTS, NO_PREFS)
        hawser = next(r for r in rows if r["key"] == "hawser")
        self.assertEqual((hawser["agent_of"], hawser["hub"], hawser["compared_with"]), ("Dockhand", "dockhand", "github"))
        self.assertEqual(updates.hubs_of(rows), {"dockhand": {"label": "Dockhand", "agents": 1, "updates": 1, "machines": ["Jarvis"]}})

    def test_updates_first_and_unread_machines(self):
        rows = updates.tool_rows(HOSTS, NO_PREFS)
        self.assertEqual([r["state"] for r in rows][:2], ["maj", "maj"])
        self.assertEqual(updates.unread_tool_machines(HOSTS), ["Box"])


class RightsTest(unittest.TestCase):
    def test_read_token_reaches_the_new_routes(self):
        for sub in ("updates", "tools", "tools/prefs"):
            self.assertEqual(tokens.api_route_level("GET", sub), "read", sub)
        self.assertEqual(tokens.api_route_level("POST", "tools/prefs"), "admin")   # the choices: an admin token only, like MCP services_config

    def test_mcp_tools_listed_for_a_read_token(self):
        ctx = {"token": {"name": "t", "level": "read"}, "audit": lambda a: None}
        names = [t["name"] for t in mcp_server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, ctx, None, {})["result"]["tools"]]
        self.assertIn("get_updates", names)
        self.assertIn("list_installed_tools", names)


if __name__ == "__main__":
    unittest.main()
