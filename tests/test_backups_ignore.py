"""Backups found but not followed: a folder or a cron line ignored from the page, and proposed again."""
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.backups import backups  # noqa: E402
from msv.backups import backups_admin as ba  # noqa: E402


class Ignore(unittest.TestCase):
    def setUp(self):
        d = Path(tempfile.mkdtemp())
        self.meta = d / "backups-meta.json"
        self.meta.write_text(json.dumps({"hosts": [{"id": "web1", "label": "web1", "ip": "10.0.0.2"}], "sets": []}), encoding="utf-8")
        p = mock.patch.dict("msv.core.config.CFG", {"backups_meta": str(self.meta)})
        p.start()
        self.addCleanup(p.stop)

    def saved(self) -> dict:
        return json.loads(self.meta.read_text(encoding="utf-8"))

    def test_a_folder_then_back(self):
        got = ba.set_ignored("folder", "/home/backup_old/", True, "web1")
        self.assertEqual(self.saved()["discover_ignore"], {"web1": ["/home/backup_old"]})
        self.assertEqual(got["folders"], [{"host_id": "web1", "machine": "web1", "path": "/home/backup_old"}])
        ba.set_ignored("folder", "/home/backup_old", False, "web1")
        self.assertEqual(self.saved()["discover_ignore"], {})

    def test_a_cron_line_matches_whatever_its_spacing(self):
        ba.set_ignored("cron", "0 3 * * *   rsync -a /srv /mnt/x", True)
        self.assertEqual(self.saved()["cron_ignore_lines"], ["0 3 * * * rsync -a /srv /mnt/x"])
        pattern = backups.cron_pattern(self.saved()["cron_ignore_lines"][0])
        self.assertTrue(re.search(pattern, "0  3 * * *\trsync -a /srv /mnt/x"))
        self.assertFalse(re.search(pattern, "0 3 * * * rsync -a /srv /mnt/y"))
        req = backups.scan_requests({"sets": [], **self.saved()}, {"web1": {}})
        self.assertIn(pattern, req["web1"]["cron_ignore"])

    def test_refused(self):
        for args in (("folder", "relative/path", True, "web1"), ("folder", "/x", True, "nobody"), ("cron", "  ", True), ("disk", "/x", True)):
            with self.assertRaises(ba.BackupError):
                ba.set_ignored(*args)


if __name__ == "__main__":
    unittest.main()
