"""Known kernel messages (msv/collect/kernel_known.py): the pattern kept for a journal line, the lines it hides in the health check
(collect_kernel_errors), and the lists saved per machine or for every machine (machines_admin.set_kernel_known).

  python3 -m unittest discover -s tests
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from msv.collect import kernel_known  # noqa: E402

try:
    from msv.collect import health
except ImportError:
    health = None
try:
    from msv.machines import machines_admin, setup
except ImportError:
    machines_admin = None

ACPI = "déc. 07 16:05:28 echosystem kernel: ACPI Error: AE_NOT_FOUND, while evaluating GPE method [_L24] (20240827/evgpe-511)"
NIC = "déc. 07 16:05:30 echosystem kernel: r8169 0000:03:00.0 eth0: rtl_rxtx_empty_cond == 0 (loop: 42, delay: 100)."   # not in the built-in list
DISK = "déc. 07 16:06:00 echosystem kernel: EXT4-fs error (device sda1): ext4_find_entry:1455: inode #2: comm ls: reading directory lblock 0"


class Pattern(unittest.TestCase):
    def test_time_host_and_numbers_left_out(self):
        self.assertEqual(kernel_known.pattern(ACPI), "ACPI Error: AE_NOT_FOUND, while evaluating GPE method [_L#] (#/evgpe-#)")

    def test_a_pattern_stays_the_same(self):
        p = kernel_known.pattern(ACPI)
        self.assertEqual(kernel_known.pattern(p), p)

    def test_the_same_message_at_another_boot_matches(self):
        other = "janv. 12 03:00:01 echosystem kernel: ACPI Error: AE_NOT_FOUND, while evaluating GPE method [_L31] (20250101/evgpe-512)"
        self.assertTrue(kernel_known.matcher([kernel_known.pattern(ACPI)])(other))

    def test_another_error_does_not_match(self):
        self.assertFalse(kernel_known.matcher([kernel_known.pattern(ACPI)])(DISK))

    def test_too_short_a_pattern_hides_nothing_and_is_refused(self):
        self.assertFalse(kernel_known.matcher(["error"])(DISK))
        with self.assertRaises(ValueError):
            kernel_known.clean(["error 1"])

    def test_clean_deduplicates(self):
        self.assertEqual(kernel_known.clean([ACPI, kernel_known.pattern(ACPI)]), [kernel_known.pattern(ACPI)])


@unittest.skipIf(health is None, "health.py needs its dependencies (run in the image)")
class Collect(unittest.TestCase):
    def test_known_lines_are_hidden_and_counted(self):
        got = health.collect_kernel_errors(lambda cmd, timeout=0: (0, "\n".join([NIC, DISK])), [kernel_known.pattern(NIC)])
        self.assertEqual(got, {"has_errors": True, "samples": [DISK], "known": 1})

    def test_only_known_lines_is_clean(self):
        got = health.collect_kernel_errors(lambda cmd, timeout=0: (0, NIC), [kernel_known.pattern(NIC)])
        self.assertEqual(got, {"has_errors": False, "samples": [], "known": 1})


@unittest.skipIf(machines_admin is None, "machines_admin needs its dependencies (run in the image)")
class Saved(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.meta = Path(self.dir.name) / "services-meta.json"
        self.meta.write_text(json.dumps({"machines": {"10.0.0.5": {"name": "box", "ssh": None}}}), encoding="utf-8")
        self.p = mock.patch.object(setup, "META", self.meta)
        self.p.start()

    def tearDown(self):
        self.p.stop()
        self.dir.cleanup()

    def read(self):
        return json.loads(self.meta.read_text(encoding="utf-8"))

    def test_one_machine(self):
        p = machines_admin.set_kernel_known("10.0.0.5", ACPI, everywhere=False, known=True)
        self.assertEqual(self.read()["machines"]["10.0.0.5"]["kernel_ignore"], [p])
        self.assertEqual(machines_admin.kernel_known_lists(), {"all": [], "machines": {"10.0.0.5": [p]}})

    def test_every_machine_then_taken_out(self):
        p = machines_admin.set_kernel_known("10.0.0.5", ACPI, everywhere=True, known=True)
        self.assertEqual(self.read()["kernel_ignore"], [p])
        machines_admin.set_kernel_known("10.0.0.5", p, everywhere=True, known=False)
        self.assertNotIn("kernel_ignore", self.read())

    def test_unknown_machine_refused(self):
        with self.assertRaises(machines_admin.MachineError):
            machines_admin.set_kernel_known("10.0.0.9", ACPI, everywhere=False, known=True)

    def test_page_save_keeps_a_clean_list(self):
        out = machines_admin._clean({"name": "box", "kernel_ignore": [ACPI]})
        self.assertEqual(out["kernel_ignore"], [kernel_known.pattern(ACPI)])


if __name__ == "__main__":
    unittest.main()
