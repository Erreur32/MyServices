"""Kernel errors (health.py collect_kernel_errors): the samples are the most recent lines, not the oldest; a CIFS mount notice is not an error.

  À lancer dans l'image : python3 -m unittest discover -s tests
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
try:
    from msv.collect import health
except ImportError:
    health = None


@unittest.skipIf(health is None, "health.py needs its dependencies (run in the image)")
class KernelErrors(unittest.TestCase):
    def test_keeps_the_eight_most_recent_lines(self):
        out = "\n".join(f"oct. 17 10:{n:02d}:00 host kernel: error {n}" for n in range(20))
        got = health.collect_kernel_errors(lambda cmd, timeout=0: (0, out))
        self.assertTrue(got["has_errors"])
        self.assertEqual(len(got["samples"]), 8)
        self.assertTrue(got["samples"][-1].endswith("error 19"))
        self.assertTrue(got["samples"][0].endswith("error 12"))

    def test_no_entries_is_clean(self):
        got = health.collect_kernel_errors(lambda cmd, timeout=0: (0, "-- No entries --"))
        self.assertEqual(got, {"has_errors": False, "samples": []})

    NOTICE = ["oct. 26 12:56:47 host kernel: CIFS: VFS: Autodisabling the use of server inode numbers on \\\\10.0.0.6\\home",
              "oct. 26 12:56:47 host kernel: CIFS: VFS: The server doesn't seem to support them properly or the files might be on different servers (DFS)",
              "oct. 26 12:56:47 host kernel: CIFS: VFS: Hardlinks will not be recognized on this mount. Consider mounting with the \"noserverino\" option"]

    def test_cifs_mount_notice_is_not_a_kernel_error(self):
        got = health.collect_kernel_errors(lambda cmd, timeout=0: (0, "\n".join(self.NOTICE)))
        self.assertEqual(got, {"has_errors": False, "samples": []})

    def test_cifs_cleanup_of_an_interrupted_request_is_not_a_kernel_error(self):
        line = "oct. 31 20:08:54 host kernel: CIFS: VFS: \\\\10.0.0.6\\home Close unmatched open for MID:6747387"
        self.assertFalse(health.collect_kernel_errors(lambda cmd, timeout=0: (0, line))["has_errors"])

    def test_a_cached_share_folder_not_closed_is_not_a_kernel_error(self):
        line = "déc. 31 10:23:10 host kernel: CIFS: VFS: close cached dir rc -11"
        self.assertEqual(health.collect_kernel_errors(lambda cmd, timeout=0: (0, "\n".join([line] * 3))), {"has_errors": False, "samples": []})

    def test_a_cifs_network_failure_beside_a_cached_folder_stays_a_kernel_error(self):
        lost = "déc. 31 10:23:12 host kernel: CIFS: VFS: \\\\10.0.0.6 has not responded in 180 seconds. Reconnecting..."
        out = "\n".join(["déc. 31 10:23:10 host kernel: CIFS: VFS: close cached dir rc -11", lost])
        self.assertEqual(health.collect_kernel_errors(lambda cmd, timeout=0: (0, out)), {"has_errors": True, "samples": [lost]})

    def test_a_cifs_network_failure_stays_a_kernel_error(self):
        line = "oct. 31 20:08:54 host kernel: CIFS: VFS: \\\\10.0.0.6 has not responded in 180 seconds. Reconnecting..."
        self.assertTrue(health.collect_kernel_errors(lambda cmd, timeout=0: (0, line))["has_errors"])

    def test_a_real_error_is_kept_beside_the_notice(self):
        real = "oct. 26 13:00:00 host kernel: EXT4-fs error (device sda1): ext4_find_entry:1455: inode #2: comm ls: reading directory lblock 0"
        got = health.collect_kernel_errors(lambda cmd, timeout=0: (0, "\n".join([*self.NOTICE, real])))
        self.assertEqual(got, {"has_errors": True, "samples": [real]})

    def test_a_hung_task_keeps_its_report_line_only(self):
        report = "nov. 02 11:08:18 host kernel: INFO: task bash:2337998 blocked for more than 120 seconds."
        lines = [report, "nov. 02 11:08:18 host kernel:       Not tainted 6.12.113+deb13-amd64 #1 Debian 6.12.113-1",
                 "nov. 02 11:08:18 host kernel: \"echo 0 > /proc/sys/kernel/hung_task_timeout_secs\" disables this message.",
                 "nov. 02 11:08:18 host kernel:       Tainted: G        W          6.1.0-18-amd64 #1 Debian 6.1.76-1"]
        self.assertEqual(health.collect_kernel_errors(lambda cmd, timeout=0: (0, "\n".join(lines))), {"has_errors": True, "samples": [report]})


    def test_an_empty_kernel_line_is_not_a_kernel_error(self):
        line = "nov. 06 11:36:23 deb13tower kernel: "
        self.assertEqual(health.collect_kernel_errors(lambda cmd, timeout=0: (0, line)), {"has_errors": False, "samples": []})

    ACPI = ["déc. 07 16:05:28 host kernel: ACPI BIOS Error (bug): Could not resolve symbol [\\_SB.PRAD], AE_NOT_FOUND (20240827/psargs-365)",
            "déc. 07 16:05:28 host kernel: ACPI Error: Aborting method \\_GPE._L24 due to previous error (AE_NOT_FOUND) (20240827/psparse-543)",
            "déc. 07 16:05:28 host kernel: ACPI Error: AE_NOT_FOUND, while evaluating GPE method [_L24] (20240827/evgpe-511)"]

    def test_an_acpi_symbol_missing_from_the_bios_is_not_a_kernel_error(self):
        self.assertEqual(health.collect_kernel_errors(lambda cmd, timeout=0: (0, "\n".join(self.ACPI))), {"has_errors": False, "samples": []})

    def test_another_acpi_error_stays_a_kernel_error(self):
        line = "déc. 07 16:05:28 host kernel: ACPI Error: Method parse/execution failed \\_SB.PCI0, AE_AML_BUFFER_LIMIT (20240827/psparse-529)"
        self.assertTrue(health.collect_kernel_errors(lambda cmd, timeout=0: (0, line))["has_errors"])




@unittest.skipIf(health is None, "health.py needs its dependencies (run in the image)")
class SharesOnly(unittest.TestCase):
    CIFS = "déc. 10 22:15:01 dev kernel: CIFS: VFS: \\\\10.0.0.6 Send error in SessSetup = -11"

    def test_only_share_lines_name_the_share(self):
        k = {"has_errors": True, "samples": [self.CIFS, self.CIFS]}
        self.assertTrue(health.kernel_shares_only(k))
        self.assertEqual(health.kernel_name(k), "partage Samba")

    def test_a_real_kernel_error_stays_a_kernel_error(self):
        k = {"has_errors": True, "samples": [self.CIFS, "déc. 10 22:16:01 dev kernel: EXT4-fs error"]}
        self.assertFalse(health.kernel_shares_only(k))
        self.assertEqual(health.kernel_name(k), "noyau")
        self.assertFalse(health.kernel_shares_only({"has_errors": False, "samples": []}))


if __name__ == "__main__":
    unittest.main()
