"""smart.py: the health of a physical disk, its wear and its bad sectors; a disk nobody reads is said, never taken for good health."""
import unittest
from unittest import mock

from msv.alerts import notifications
from msv.api import mcp_server
from msv.collect import health, smart
from msv.machines import agents

HEAD = "ID# ATTRIBUTE_NAME          FLAG     VALUE WORST THRESH TYPE      UPDATED  WHEN_FAILED RAW_VALUE\n"
PASSED = "SMART overall-health self-assessment test result: PASSED\n"
FAILED = "SMART overall-health self-assessment test result: FAILED!\n"


def attr(num, name, value, raw):
    return f"{num:3d} {name:<23} 0x0032   {value:03d}   {value:03d}   000    Old_age   Always       -       {raw}\n"


# A real pair of SSDs: the second one says PASSED, yet has used 62 % of its life in 600 days
GOOD_SSD = PASSED + HEAD + attr(5, "Reallocate_NAND_Blk_Cnt", 100, 0) + attr(9, "Power_On_Hours", 100, 8287) + attr(187, "Reported_Uncorrect", 100, 0) \
    + attr(194, "Temperature_Celsius", 74, "26 (Min/Max 0/46)") + attr(202, "Percent_Lifetime_Remain", 95, 5)
WORN_SSD = PASSED + HEAD + attr(5, "Reallocate_NAND_Blk_Cnt", 100, 0) + attr(9, "Power_On_Hours", 100, 14359) + attr(197, "Current_Pending_ECC_Cnt", 100, 0) \
    + attr(194, "Temperature_Celsius", 74, "26 (Min/Max 18/51)") + attr(202, "Percent_Lifetime_Remain", 38, 62)
NVME = (PASSED + "\nSMART/Health Information (NVMe Log 0x02)\nCritical Warning:                   0x00\nTemperature:                        41 Celsius\n"
        "Available Spare:                    100%\nPercentage Used:                    3%\nPower On Hours:                     12,345\nMedia and Data Integrity Errors:    0\n")
REFUSED = "sudo: a password is required\n"


class OneDisk(unittest.TestCase):
    def test_healthy_ssd_is_not_failed_by_the_when_failed_column(self):
        d = smart.read_disk("sda", GOOD_SSD)
        self.assertEqual(d, {"device": "sda", "healthy": True, "failed": False, "hours": 8287, "temp": 26, "wear_pct": 5, "bad_sectors": 0, "replaced": 0, "level": "ok"})

    def test_worn_ssd_warns_although_it_says_passed(self):
        d = smart.read_disk("sdb", WORN_SSD)
        self.assertEqual((d["failed"], d["wear_pct"], d["days_left"], d["level"]), (False, 62, 367, "warn"))

    def test_nvme(self):
        d = smart.read_disk("nvme0", NVME)
        self.assertEqual((d["wear_pct"], d["hours"], d["temp"], d["bad_sectors"], d["level"]), (3, 12345, 41, 0, "ok"))
        self.assertEqual(smart.read_disk("nvme0", NVME.replace("Errors:    0", "Errors:    7"))["level"], "warn")

    def test_levels(self):
        for text, level in ((FAILED, "crit"), (PASSED, "ok"), ("SMART Health Status: OK\n", "ok"),
                            (PASSED + attr(202, "Percent_Lifetime_Remain", 4, 96), "crit"), (PASSED + attr(177, "Wear_Leveling_Count", 18, 900), "warn"),
                            (PASSED + attr(202, "Percent_Lifetime_Remain", 45, 55) + attr(9, "Power_On_Hours", 60, 60000), "ok"),   # half worn in 7 years
                            (PASSED + attr(197, "Current_Pending_Sector", 100, 8), "warn"), (PASSED + attr(5, "Reallocated_Sector_Ct", 100, 3), "ok"),
                            (PASSED + attr(5, "Reallocated_Sector_Ct", 98, 40), "warn")):
            self.assertEqual(smart.read_disk("sda", text)["level"], level, text)

    def test_attributes_of_another_brand_are_not_misread(self):
        d = smart.read_disk("sda", PASSED + attr(202, "Data_Address_Mark_Errs", 0, 0) + attr(177, "Wear_Leveling_Count", 0, 0)
                            + attr(187, "Reported_Uncorrect", 100, 25770197149) + attr(9, "Power_On_Hours", 90, "8287h+34m+11.2s"))
        self.assertNotIn("wear_pct", d)
        self.assertEqual((d["bad_sectors"], d["hours"], d["level"]), (0, 8287, "ok"))

    def test_no_verdict(self):
        self.assertIsNone(smart.read_disk("sda", REFUSED))
        self.assertIsNone(smart.read_disk("sdc", "/dev/sdc: Unknown USB bridge"))

    def test_targets_leave_virtual_disks_out(self):
        self.assertEqual(smart.targets("sda\nzram0\nnbd0\nnvme0n1\nnvme0n2\nmmcblk0\nsd;x\n"), ["sda", "nvme0"])


class Collect(unittest.TestCase):
    def read(self, answers, listing=(0, "sda\nsdb\n")):
        return health.collect_smart(health.replay_runner({health.SMART_LIST_CMD: list(listing), **{c: list(a) for c, a in answers.items()}}))

    def test_attributes_first_else_the_verdict(self):
        got = self.read({health.smart_full_cmd("sda"): (0, GOOD_SSD), health.smart_cmd("sdb"): (0, PASSED)})
        self.assertEqual([(d["device"], d.get("wear_pct")) for d in got["disks"]], [("sda", 5), ("sdb", None)])
        self.assertNotIn("unread", got)

    def test_says_why_nothing_was_read(self):
        self.assertEqual(self.read({}), {"accessible": False, "disks": [], "unread": ["sda", "sdb"], "reason": "right"})
        self.assertEqual(self.read({health.smart_cmd("sda"): (1, REFUSED)}, (0, "sda\n"))["reason"], "right")
        self.assertEqual(self.read({}, (1, ""))["reason"], "tool")
        self.assertEqual(self.read({}, (0, "")), {"accessible": False, "disks": []})

    def test_one_disk_without_its_rule_or_without_smart(self):
        got = self.read({health.smart_cmd("sda"): (0, PASSED), health.smart_cmd("sdb"): (1, "Unknown USB bridge")})
        self.assertEqual((len(got["disks"]), "unread" in got), (1, False))
        self.assertEqual(self.read({health.smart_cmd("sda"): (0, PASSED)})["unread"], ["sdb"])

    def test_undeclared_virtual_machine_says_nothing(self):
        for virt, told in (("kvm\n", False), ("none\n", True)):
            run = health.replay_runner({health.SMART_LIST_CMD: [0, "sda\n"], health.VIRT_CMD: [0, virt]})
            got = health.collect_linux({"id": "x", "name": "x"}, run)["smart"]
            self.assertEqual(("unread" in got, "reason" in got), (told, told), virt)

    def test_level_of_the_machine(self):
        got = self.read({health.smart_full_cmd("sda"): (0, GOOD_SSD), health.smart_full_cmd("sdb"): (0, WORN_SSD)})
        self.assertEqual(health.smart_level(got), "warn")
        self.assertEqual(health.smart_level({"accessible": True, "disks": [{"device": "x", "healthy": True, "failed": False}]}), "ok")   # Beszel, Windows
        self.assertEqual(health.smart_level(self.read({})), "na")

    def test_ssh_asks_the_attributes_only_with_the_rule(self):
        exact = "(root) NOPASSWD: /usr/sbin/smartctl -H -A /dev/sda, /usr/sbin/smartctl -H\n    /dev/sdb"
        self.assertTrue(smart.full_allowed(exact, "sda"))
        self.assertFalse(smart.full_allowed(exact, "sdb"))
        self.assertFalse(smart.full_allowed("NOPASSWD: /usr/sbin/smartctl -H -A /dev/sdab", "sda"))
        self.assertTrue(smart.full_allowed("NOPASSWD: ALL", "sdb"))
        asked = []

        def batch(_run, cmds):
            asked.append(cmds)
            return {c: [0, {health.SMART_LIST_CMD: "sda\nsdb\n", health.SUDO_RULES_CMD: exact}.get(c, "")] for c in cmds}
        with mock.patch.object(health, "run_batch", batch), mock.patch.object(health.installed, "ssh_store"):
            recorded = health.read_linux(None, {"id": "x", "name": "x", "mode": "local"})
        self.assertEqual(asked[-1], [health.smart_full_cmd("sda"), health.smart_cmd("sdb")])
        self.assertNotIn(health.SUDO_RULES_CMD, recorded)


class Told(unittest.TestCase):
    H = {"name": "t", "smart": {"accessible": True, "unread": ["sdc"], "disks": [smart.read_disk("sda", GOOD_SSD), smart.read_disk("sdb", WORN_SSD)]}}

    def test_mcp(self):
        got = mcp_server._host_health(self.H)["smart"]
        self.assertEqual((got["disks"][1]["wear_pct"], got["disks"][1]["level"], got["unread"]), (62, "warn", ["sdc"]))
        self.assertEqual(mcp_server._host_health({"smart": {"accessible": False, "reason": "right"}})["smart"], {"accessible": False, "reason": "right"})

    def test_report(self):
        self.assertEqual(notifications.sensor_values(self.H, None)["smart"], "2 disques, à surveiller : sdb (62 % d'usure)")

    def test_next_install_command_keeps_the_box(self):
        self.assertTrue(agents.options_of({"data": {"cmds": {"options": [0, '{"smart": true}']}}})["smart"])
        self.assertTrue(agents.options_of({"data": {"cmds": {"options": [0, '{"sudo": true}'], health.smart_cmd("sda"): [0, PASSED]}}})["smart"])


if __name__ == "__main__":
    unittest.main()
