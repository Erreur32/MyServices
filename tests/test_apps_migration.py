"""core/apps_migration.py: the AdGuard Home a machine declared becomes a connector, once, without a cut.

  python3 -m unittest discover -s tests
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import connectors  # noqa: E402
from msv.core import apps_migration as mig  # noqa: E402

MACHINES = {"10.0.0.2": {"name": "web", "adguard": "adguardhome", "ssh": False}, "10.0.0.3": {"name": "mon", "adguard": "dns", "ssh": "mon"},
            "10.0.0.4": {"name": "nas", "adguard": "dns", "ssh": "nas"}, "10.0.0.5": {"name": "pc"}, "10.0.0.6": {"name": "off", "adguard": "dns", "ssh": None}}


class Plan(unittest.TestCase):
    def test_each_one_keeps_the_way_it_was_read(self):
        got = mig.adguards([], MACHINES, lambda ip: ip == "10.0.0.4")
        self.assertEqual(got, [{"type": "adguard", "name": "web", "ip": "10.0.0.2", "agent": "10.0.0.2"},
                               {"type": "adguard", "name": "mon", "ip": "10.0.0.3", "ssh": "mon", "target": "dns"},
                               {"type": "adguard", "name": "nas", "ip": "10.0.0.4", "agent": "10.0.0.4"}])

    def test_names_stay_free_and_an_existing_connector_is_kept(self):
        have = [{"type": "adguard", "name": "web", "url": "http://10.0.0.9", "ip": "10.0.0.9"}, {"type": "adguard", "name": "mine", "ip": "10.0.0.3"}]
        got = mig.adguards(have, {**MACHINES, "10.0.0.7": {"name": "10.0.0.7", "adguard": "x", "ssh": False}}, lambda _: False)
        self.assertEqual([c["name"] for c in got], ["web-2", "nas", "adguard-10-0-0-7"])


class Run(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.config, self.meta = Path(tmp.name) / "config.json", Path(tmp.name) / "services-meta.json"
        env = mock.patch.dict(os.environ, {"MYSERVICES_CONFIG": str(self.config)})
        env.start()
        self.addCleanup(env.stop)
        self.meta.write_text(json.dumps({"machines": MACHINES}))

    def run_it(self):
        return mig.run(self.config, self.meta, lambda _: False)

    def test_once_with_a_copy_and_the_way_back(self):
        self.config.write_text(json.dumps({"connectors": [{"type": "beszel", "name": "b"}]}))
        self.assertEqual(len(self.run_it()), 3)
        self.assertEqual(json.loads(self.config.with_name("config.json" + mig.SUFFIX).read_text()), {"connectors": [{"type": "beszel", "name": "b"}]})
        raw = json.loads(self.config.read_text())
        self.assertEqual([c["name"] for c in raw["connectors"]], ["b", "web", "mon", "nas"])
        self.assertEqual(json.loads(self.meta.read_text()), {"machines": MACHINES})   # untouched: the version before still reads it
        raw["connectors"] = raw["connectors"][:1]   # removed by the user: it does not come back
        self.config.write_text(json.dumps(raw))
        self.assertIsNone(self.run_it())
        self.assertEqual(connectors.instances(raw, kind="dns", meta={"machines": MACHINES}), [])

    def test_a_machine_added_since_gets_its_connector(self):
        self.run_it()
        self.meta.write_text(json.dumps({"machines": {**MACHINES, "10.0.0.8": {"name": "new", "adguard": "dns", "ssh": "new"}}}))
        self.assertEqual([c["name"] for c in self.run_it()], ["new"])

    def test_the_copy_stays_the_one_of_before_the_first_change(self):
        self.config.write_text('{"connectors": []}')
        self.run_it()
        self.meta.write_text(json.dumps({"machines": {**MACHINES, "10.0.0.8": {"name": "new", "adguard": "dns", "ssh": "new"}}}))
        self.run_it()
        self.assertEqual(self.config.with_name("config.json" + mig.SUFFIX).read_text(), '{"connectors": []}')

    def test_a_new_installation_is_only_marked(self):
        self.meta.unlink()
        self.assertEqual(self.run_it(), [])
        self.assertEqual(json.loads(self.config.read_text()), {"apps_moved": []})

    def test_what_was_made_is_kept_for_the_page(self):
        state, said = self.meta.with_name("state") / mig.STATE_FILE, []
        with mock.patch("connectors.adguard.agent_dns", return_value={}):
            self.assertTrue(mig.catch_up(self.meta, state, said.append))
            self.assertFalse(mig.catch_up(self.meta, state, said.append))
        self.assertEqual([(x["name"], x["via"]) for x in mig.made(state)], [("web", "agent"), ("mon", "ssh"), ("nas", "ssh")])
        self.assertEqual(len(said), 3)

    def test_an_unreadable_file_changes_nothing(self):
        self.config.write_text("{")
        self.assertRaises(ValueError, self.run_it)
        self.assertEqual(self.config.read_text(), "{")

    def test_the_connectors_made_are_valid(self):
        self.run_it()
        got = connectors.instances(json.loads(self.config.read_text()), kind="dns", meta={"machines": MACHINES}, strict=True)
        self.assertEqual({c.conf["ip"] for c in got}, {"10.0.0.2", "10.0.0.3", "10.0.0.4"})


if __name__ == "__main__":
    unittest.main()
