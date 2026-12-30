"""agent_needs.skip: what the Linux agent stops reading, and agent.py keeping to it.

  python3 -m unittest discover -s tests
"""
import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from connectors import adguard  # noqa: E402
from msv.collect import health  # noqa: E402
from msv.machines import agent_needs as needs, agent_reports, agents  # noqa: E402

IP, NOW = "10.0.0.2", 1_800_000_000.0


def data(age=60, **rows):
    return {"generated": datetime.fromtimestamp(NOW - age, timezone.utc).isoformat(), **rows}


def skip(connectors=(), found=None, names=("Web", "web.lan")):
    return needs.skip(IP, list(names), list(connectors), found, NOW)


class Skip(unittest.TestCase):
    def test_no_application_without_its_connector(self):
        self.assertEqual(skip(), ["dns", "npm"])
        self.assertEqual(skip([{"type": "adguard", "agent": IP}, {"type": "npm", "agent": IP}]), [])
        self.assertEqual(skip([{"type": "dns-agent", "ip": IP}]), ["npm"])
        self.assertEqual(skip([{"type": "adguard", "ip": IP, "url": "http://10.0.0.2"}, {"type": "npm", "agent": "10.0.0.9"}]), ["dns", "npm"])   # read by its API; another machine

    def test_proxmox_only_once_its_api_answers(self):
        row = {"connector": "proxmox", "ok": True, "url": "https://10.0.0.2:8006"}
        self.assertIn("pve", skip(found=data(virtualization=[row])))
        self.assertIn("pve", skip(found=data(virtualization=[{**row, "url": "https://pve.example.org", "host_ip": "10.0.0.2"}])))   # a name
        for bad in ({**row, "ok": False}, {**row, "stale": True}, {**row, "via": "agent"}, {**row, "url": "https://10.0.0.3:8006"}):
            self.assertNotIn("pve", skip(found=data(virtualization=[bad])))
        self.assertNotIn("pve", skip(found=data(age=3 * 3600, virtualization=[row])))   # the collection stopped: nothing is proved

    def test_fail2ban_only_when_banviewr_follows_this_machine(self):
        row = {"connector": "banviewr", "ok": True, "jails": ["web/sshd", "nas/sshd"]}
        self.assertIn("fail2ban", skip(found=data(security=[row])))
        self.assertNotIn("fail2ban", skip(found=data(security=[row]), names=("other", None)))
        self.assertNotIn("fail2ban", skip(found=data(security=[{**row, "ok": False}])))


    def test_npm_right_is_taken_back_only_once_its_connector_answers(self):
        npm = {"type": "npm", "name": "sites", "url": "http://10.0.0.2:81"}
        row = {"type": "npm", "name": "sites", "ok": True}

        def read_by(connector=npm, age=60, ip=IP, **over):
            return needs.npm_reader(IP, [connector], data(age, npm_instances={"sites": ip}, connectors=[{**row, **over}]), NOW)
        self.assertEqual(read_by(), "sites")
        self.assertIsNone(read_by(ok=False))
        self.assertIsNone(read_by(stale=True))
        self.assertIsNone(read_by(ip="10.0.0.9"))   # the NPM of another machine
        self.assertIsNone(read_by(age=3 * 3600))    # the collection stopped: nothing is proved
        self.assertIsNone(read_by({"type": "npm", "name": "sites", "agent": IP}))
        self.assertIsNone(read_by({"type": "npm", "name": "sites", "ssh": "web", "api": "/opt/myservices-agent/npm/npm-api.sh"}))   # the command would erase the script it runs
        self.assertIsNone(needs.npm_reader(IP, [], None, NOW))

    def test_fail2ban_stays_as_a_reserve(self):
        self.assertEqual(needs.unused(["dns", "pve", "fail2ban"]), ["dns", "pve"])


class Agent(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.ns = {"__file__": str(Path(tmp.name) / "agent.py"), "__name__": "agent"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), self.ns)

    def test_it_keeps_the_known_words_until_the_server_says_otherwise(self):
        self.assertEqual(self.ns["skipped"](), [])   # nothing said yet: everything is read
        self.ns["keep_skip"](["dns", "rm -rf /", "fail2ban"])
        self.assertEqual(self.ns["skipped"](), ["dns", "fail2ban"])
        self.ns["keep_skip"](None)   # an older server
        self.assertEqual(self.ns["skipped"](), [])

    def test_fail2ban_is_not_run_and_the_rest_keeps_its_name(self):
        ran = []
        self.ns["run"] = lambda cmd, timeout: (ran.append(cmd), (0, ""))[1]
        self.ns["sudo_rules"] = lambda now: {}
        got = self.ns["collect"](["fail2ban"])
        self.assertIn(health.SYSTEM_CMD, got)
        self.assertNotIn(health.SYSTEM_CMD, ran)
        self.assertEqual(sum("echo ELSEWHERE; false && {" in c for c in ran), 1)
        self.assertEqual(health.parse_fail2ban(["ELSEWHERE"], ""), {"available": False, "elsewhere": True})

    def test_main_leaves_out_what_is_skipped_and_says_so(self):
        sent = []
        self.ns.update(load_config=lambda: {"url": "http://x", "token": "t", "dns": {}, "npm": {}, "pve": {}}, collect=lambda skip: {}, sudo_rules=lambda now: {},
                       npm_lists=lambda conf: {"npm --host-list": [0, "[]"]}, dns_scan=lambda conf, now: [0, "{}"], root_script=lambda *a: [0, "pve"],
                       pack=lambda meta, cmds: cmds, send=lambda cfg, body: (sent.append(body), {"ok": True, "skip": ["dns", "npm", "pve"]})[1])
        self.ns["main"]()
        self.ns["main"]()
        self.assertEqual([sorted(b) for b in sent], [["dns", "npm --host-list", "options", "pve"], ["options"]])
        self.assertEqual(json.loads(sent[1]["options"][1])["skipped"], ["dns", "npm", "pve"])


class JustAsked(unittest.TestCase):
    def test_a_connector_just_added_waits_for_the_next_report(self):
        said = {"options": json.dumps({"dns": True, "skipped": ["dns"]})}
        with mock.patch.object(agent_reports, "fresh_output", side_effect=lambda ip, key: said.get(key)):
            got = adguard.AdGuard({"name": "x", "agent": IP}, mock.Mock()).test()
            self.assertEqual((got.ok, got.message), (True, agent_reports.AGENT_ASKED))
            said["options"] = "{}"
            self.assertFalse(adguard.AdGuard({"name": "x", "agent": IP}, mock.Mock()).test().ok)


if __name__ == "__main__":
    unittest.main()
