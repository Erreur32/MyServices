"""An agent back from a silence has its ports read at once, not at the next scheduled collect."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

try:
    from msv.api.routes import access
except ImportError:
    access = None


@unittest.skipIf(access is None, "FastAPI absent")
class AgentBackRefresh(unittest.TestCase):
    def chains_for(self, state):
        with mock.patch.object(access, "core") as core:
            core.enabled.return_value = True
            agent = {"name": "pc", "ip": "10.0.0.5", "last_seen": 1.0, "version": "9", "state": state}
            access.refresh_after_report(agent, {"version": "9"}, "ok", "ok")
        return core.run_chain.call_count

    def test_collect_runs_when_the_agent_comes_back(self):
        self.assertEqual(self.chains_for("silencieux"), 1)

    def test_no_collect_for_a_regular_report(self):
        self.assertEqual(self.chains_for("actif"), 0)

    def test_the_backup_request_says_when_to_read_again(self):
        with mock.patch("msv.backups.backups.agent_request", return_value={"locs": {}, "disks": True, "crons": True}), \
             mock.patch("msv.backups.backups_admin.agent_find_names", return_value=[]), \
             mock.patch.object(access.core, "next_run", return_value=10_000.0):
            self.assertEqual(access.backup_request("10.0.0.9")["due"], 10_000.0 - access.BACKUP_LEAD)
        with mock.patch("msv.backups.backups.agent_request", return_value=None):
            self.assertIsNone(access.backup_request("10.0.0.9"))


def report(read, dirs=()):
    return {"data": {"kind": "linux", "cmds": {"backups": [0, json.dumps({"user": "root", "locs": {k: {"exists": True, "count": 1} for k in read}})],
                                               "options": [0, json.dumps({"backupDirs": list(dirs)})]}}}


@unittest.skipIf(access is None, "FastAPI absent")
class FollowedFolders(unittest.TestCase):
    """A folder just followed, or just allowed on the machine: read at the next report, no alert meanwhile, one pass when it is settled."""
    def setUp(self):
        from msv.backups import agent_reads, backups
        self.reads, self.backups, self.agent = agent_reads, backups, {"id": 7, "ip": "10.0.0.9", "name": "vps", "kind": "linux"}
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.last, self.soon = {}, mock.MagicMock()
        for p in (mock.patch.dict(agent_reads.CFG, {"state_dir": tmp.name}), mock.patch.object(access, "read_produced", self.produced),
                  mock.patch.object(access.core, "enabled", return_value=True), mock.patch.object(access.core.BACKUPS_SOON, "ask", self.soon),
                  mock.patch.dict(access._backups_asked, clear=True)):
            p.start()
            self.addCleanup(p.stop)

    def produced(self, _file):
        """backups.json as the last pass left it"""
        return self.last

    def send(self, rep, locs, due=9e9):
        """One report: the request answered, then the state of each folder as the next pass shows it (kept as backups.json)."""
        req = {"locs": locs, "due": due}
        access.backups_after_report(self.agent, rep, req)
        self.show(rep, locs)
        return req["due"]

    def show(self, rep, locs, **host):
        scan = self.backups.agent_scan({"ip": "10.0.0.9", **host}, {"locs": locs}, {"10.0.0.9": {"fresh": True, "report": rep}})
        if scan:
            self.last = {"hosts": [{"id": "h", "ip": "10.0.0.9"}], "sets": [{"id": k.split("#")[0], "locations": [{"host": "h", **scan["locs"][k]}]} for k in locs]}
        return scan and scan["locs"]

    def state(self, i=0):
        loc = self.last["sets"][i]["locations"][0]
        return "waiting" if loc.get("waiting") else "refused" if loc.get("refused") else "read"

    def test_a_new_folder_waits_then_is_read(self):
        old, new = {"a#0": {"path": "/backup/a"}}, {"a#0": {"path": "/backup/a"}, "b#0": {"path": "/backup/b"}}
        self.send(report(["a#0"]), old)
        self.show(report(["a#0"]), new)                         # the pass right after the setting
        self.assertEqual((self.state(0), self.state(1)), ("read", "waiting"))
        self.send(report(["a#0"]), new)                         # the agent is told now
        self.assertEqual(self.state(1), "waiting")
        self.soon.assert_not_called()
        self.send(report(["a#0", "b#0"]), new)
        self.assertEqual(self.state(1), "read")
        self.soon.assert_called_once()
        self.send(report(["a#0", "b#0"]), new)                  # nothing pending any more: no pass at each report
        self.soon.assert_called_once()

    def test_a_folder_moved_is_not_judged_on_the_former_one(self):
        self.send(report(["a#0"]), {"a#0": {"path": "/backup/a"}})
        moved = {"a#0": {"path": "/backup/z"}}
        self.assertTrue(self.show(report(["a#0"]), moved)["a#0"]["waiting"])
        self.assertIsNone(self.show(report(["a#0"]), moved, ssh="nas"))   # SSH reads it at once

    def test_a_right_added_on_the_machine_asks_for_a_new_scan_once(self):
        locs = {"a#0": {"path": "/srv/dump/*"}}
        self.send(report([]), locs)
        self.assertEqual((self.send(report([]), locs), self.state()), (9e9, "refused"))   # surely not allowed: said at once, command shown
        self.assertLess(self.send(report([], ["/srv/dump"]), locs), 9e9)
        self.assertEqual(self.state(), "waiting")
        self.assertEqual(self.send(report(["a#0"], ["/srv/dump"]), locs), 9e9)
        self.assertEqual(self.state(), "read")

    def test_allowed_but_never_read_ends_as_refused(self):
        locs = {"a#0": {"path": "/backup/a"}}
        for _ in range(3):
            self.send(report([]), locs)
        self.assertEqual(self.state(), "refused")

    def test_an_odd_scan_does_not_stop_the_pass(self):
        locs = {"a#0": {"path": "/backup/a"}}
        for odd in ([], "x", None, {"a#0": "x"}):
            rep = report([])
            rep["data"]["cmds"]["backups"] = [0, json.dumps({"locs": odd})]
            self.send(rep, locs)
            self.assertIn(self.state(), ("waiting", "refused"))

    def test_a_near_name_is_not_an_allowed_folder(self):
        self.assertTrue(self.reads.outside(report([], ["/srv/dump"]), "/srv/dump-other"))
        self.assertFalse(self.reads.outside(report([], ["/srv/dump"]), "/srv/dump/x"))
        self.assertFalse(self.reads.outside({"data": {}}, "/srv/x"))   # an agent that does not say

    def test_an_agent_that_keeps_changing_does_not_start_a_pass_each_time(self):
        locs = {"a#0": {"path": "/srv/a"}}
        for i in range(12):
            self.send(report(["a#0"] if i % 2 else [], ["/srv"] if i % 2 else []), locs)
        self.assertLessEqual(self.soon.call_count, 1)

    def test_a_waiting_folder_is_not_an_alert(self):
        meta = {"hosts": [{"id": "a", "label": "A"}, {"id": "b", "label": "B"}],
                "sets": [{"id": "s", "label": "S", "origin": "a", "max_age_days": 2, "locations": [{"host": "a", "path": "/x"}, {"host": "b", "path": "/y"}]}]}
        ok = {"exists": True, "count": 1, "size": 1, "files": [{"name": "f", "mtime": 1000, "size": 1}]}
        for a, b, want in (({"waiting": True}, ok, "wait"), (ok, {"waiting": True}, "ok"), (ok, ok, "ok")):
            out = self.backups.analyse(meta, {"a": ({"locs": {"s#0": a}}, ""), "b": ({"locs": {"s#1": b}}, "")}, {}, 2000.0)
            self.assertEqual((out["sets"][0]["level"], out["issues"]), (want, []))


if __name__ == "__main__":
    unittest.main()
