"""Scheduled tasks (Windows) and timers (Linux) whose failure the user chose to ignore: taken out of the health reading
(health.ignore_tasks), and the list saved per machine (machines_admin.set_task_ignored)."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
try:
    from msv.collect import health
    from msv.machines import machines_admin, setup
except ImportError as e:   # FastAPI and friends absent outside the image
    raise unittest.SkipTest(f"server modules: {e}") from None

ONEDRIVE = "OneDrive Reporting Task-S-1-5-21-1-1001"


def host(*failed):
    return {"system": {"timers": {"available": True, "total": 9, "failed": list(failed)}}}


class Reading(unittest.TestCase):
    def test_name_of_a_windows_task_and_of_a_unit(self):
        self.assertEqual(health.task_name(f"{ONEDRIVE} (0x80070002)"), ONEDRIVE)
        self.assertEqual(health.task_name("backup.service"), "backup.service")

    def test_ignored_task_no_longer_warns(self):
        h = host(f"{ONEDRIVE} (0x80070002)", "Other (0x1)")
        health.ignore_tasks(h, [ONEDRIVE])
        self.assertEqual(h["system"]["timers"]["failed"], ["Other (0x1)"])
        self.assertEqual(h["system"]["timers"]["ignored"], [ONEDRIVE])
        health.ignore_tasks(h, ["Other"])
        self.assertEqual(health.system_levels(h["system"])["timers"], "ok")

    def test_nothing_to_ignore(self):
        h = host("backup.service")
        health.ignore_tasks(h, [])
        health.ignore_tasks({"system": None}, [ONEDRIVE])
        self.assertEqual(h["system"]["timers"], {"available": True, "total": 9, "failed": ["backup.service"]})

    def test_applied_with_the_machine_settings(self):
        h = host("backup.service")
        health.apply_limits(h, {"task_ignore": ["backup.service"]})
        self.assertEqual(h["system"]["timers"]["failed"], [])


class Saved(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.meta = Path(self.dir.name) / "services-meta.json"
        self.meta.write_text(json.dumps({"machines": {"10.0.0.5": {"name": "pc", "ssh": None}}}), encoding="utf-8")
        self.p = mock.patch.object(setup, "META", self.meta)
        self.p.start()

    def tearDown(self):
        self.p.stop()
        self.dir.cleanup()

    def read(self):
        return json.loads(self.meta.read_text(encoding="utf-8"))["machines"]["10.0.0.5"]

    def test_ignored_then_said_again(self):
        self.assertEqual(machines_admin.set_task_ignored("10.0.0.5", ONEDRIVE, True), [ONEDRIVE])
        machines_admin.set_task_ignored("10.0.0.5", ONEDRIVE, True)
        self.assertEqual(self.read()["task_ignore"], [ONEDRIVE])
        machines_admin.set_task_ignored("10.0.0.5", ONEDRIVE, False)
        self.assertNotIn("task_ignore", self.read())

    def test_refused(self):
        with self.assertRaises(machines_admin.MachineError):
            machines_admin.set_task_ignored("10.0.0.9", ONEDRIVE, True)
        with self.assertRaises(machines_admin.MachineError):
            machines_admin.set_task_ignored("10.0.0.5", "bad\nname", True)
        with self.assertRaises(machines_admin.MachineError):
            machines_admin.task_names(["x" * 161])


if __name__ == "__main__":
    unittest.main()
