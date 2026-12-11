"""Kernel errors window (machine setting kernel_hours): the journal read covers 12 h, the lines older than the window are dropped.

  À lancer dans l'image : python3 -m unittest discover -s tests
"""
import sys
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
try:
    from msv.collect import health
    from msv.machines import machines_admin
except ImportError:
    health = machines_admin = None

NOW = datetime(2026, 12, 11, 9, 0, 0)
OLD = "déc. 10 22:15:01 dev kernel: EXT4-fs error old"     # yesterday evening, 10 h 45 ago
NEW = "déc. 11 05:30:00 dev kernel: EXT4-fs error new"     # this morning, 3 h 30 ago


def run_with(*lines):
    return lambda cmd, timeout=0: (0, "\n".join(lines))


@unittest.skipIf(health is None, "health.py needs its dependencies (run in the image)")
class Window(unittest.TestCase):
    def test_age_of_a_line(self):
        self.assertEqual(health.journal_age_s(NEW, NOW), 3.5 * 3600)
        self.assertAlmostEqual(health.journal_age_s(OLD, NOW), 10 * 3600 + 44 * 60 + 59)
        self.assertEqual(health.journal_age_s("déc. 11 09:05:00 dev kernel: x", NOW), 0.0)   # a clock a little ahead: today, not yesterday
        self.assertIsNone(health.journal_age_s("no time here", NOW))

    def test_six_hours_by_default_drops_yesterday(self):
        got = health.collect_kernel_errors(run_with(OLD, NEW), hours=health.kernel_hours(None), now=NOW)
        self.assertEqual([s[-3:] for s in got["samples"]], ["new"])
        self.assertEqual(got["hours"], 6)

    def test_twelve_hours_keeps_both(self):
        got = health.collect_kernel_errors(run_with(OLD, NEW), hours=12, now=NOW)
        self.assertEqual(len(got["samples"]), 2)

    def test_only_old_lines_is_clean(self):
        got = health.collect_kernel_errors(run_with(OLD), hours=6, now=NOW)
        self.assertFalse(got["has_errors"])

    def test_setting_out_of_range_falls_back(self):
        for bad in (None, 0, 13, "6", True):
            self.assertEqual(health.kernel_hours(bad), health.KERNEL_HOURS)
        self.assertEqual(health.kernel_hours(3), 3)


@unittest.skipIf(machines_admin is None, "machines_admin.py needs its dependencies (run in the image)")
class Setting(unittest.TestCase):
    def test_validated_and_removable(self):
        with mock.patch.object(machines_admin, "aliases", return_value=[]):
            self.assertEqual(machines_admin._clean({"name": "x", "kernel_hours": "6"})["kernel_hours"], 6)
            self.assertNotIn("kernel_hours", machines_admin._clean({"name": "x", "kernel_hours": None}))
            for bad in (0, 13, "long", True, 2.5):
                with self.assertRaises(machines_admin.MachineError):
                    machines_admin._clean({"name": "x", "kernel_hours": bad})
        self.assertIn("kernel_hours", machines_admin.PAGE)


if __name__ == "__main__":
    unittest.main()
