"""A followed backup set that turns late raises « sauvegarde », and « sauvegarde_ok » once up to date again (msv/collect/watcher.py)."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from msv.collect import watcher  # noqa: E402
from msv.alerts import alerts  # noqa: E402


def sets(**levels) -> dict:
    return {f"sauvegarde:{k}": {"label": k, "machine": "nas", "target": k, "level": v, "text": "dernière archive il y a 9 j"} for k, v in levels.items()}


class BackupEvents(unittest.TestCase):
    def test_waiting_to_be_read_is_neither_late_nor_back(self):
        ev, cur = watcher.diff_backups(sets(db="crit", www="ok"), sets(db="wait", www="wait"))
        self.assertEqual(ev, [])
        self.assertEqual([e["kind"] for e in watcher.diff_backups(cur, sets(db="ok", www="ok"))[0]], ["sauvegarde_ok"])   # db was late before

    def test_turns_late_then_back(self):
        ev, cur = watcher.diff_backups(sets(db="ok", www="warn"), sets(db="crit", www="ok"))
        self.assertEqual([(e["kind"], e["label"]) for e in ev], [("sauvegarde", "db"), ("sauvegarde_ok", "www")])
        self.assertEqual(ev[0]["detail"], "dernière archive il y a 9 j")
        self.assertEqual(cur, sets(db="crit", www="ok"))

    def test_quiet_cases(self):
        self.assertEqual(watcher.diff_backups(None, sets(db="crit"))[0], [])                 # first reading: the reference
        self.assertEqual(watcher.diff_backups(sets(db="ok"), None), ([], sets(db="ok")))      # not read: nothing changes
        self.assertEqual(watcher.diff_backups(sets(db="warn"), sets(db="crit"))[0], [])      # still late, only worse
        self.assertEqual(watcher.diff_backups(sets(), sets(db="crit"))[0], [])               # a set just added
        self.assertEqual(watcher.diff_backups(sets(db="crit"), sets())[0], [])               # removed or archived: no « up to date »

    def test_read_from_backups_json(self):
        d = Path(tempfile.mkdtemp())
        (d / "backups.json").write_text(json.dumps({"sets": [
            {"id": "s1", "label": "db", "origin_label": "nas", "level": "crit", "why": ["dernière archive il y a 9 j"]},
            {"id": "s2", "label": "old", "level": "crit", "archived": True}]}), encoding="utf-8")
        with mock.patch.object(watcher, "DATA", d / "data.json"):
            self.assertEqual(watcher.backup_snaps(), {"sauvegarde:s1": {"label": "db", "machine": "nas", "target": "db", "level": "crit", "text": "dernière archive il y a 9 j"}})
        with mock.patch.object(watcher, "DATA", d / "nothing" / "data.json"):
            self.assertIsNone(watcher.backup_snaps())

    def test_known_kinds(self):
        for kind in ("sauvegarde", "sauvegarde_ok"):
            self.assertIn(kind, watcher.SEVERITY)
            self.assertIn(kind, watcher.LABEL)
        self.assertIn("sauvegarde", alerts.KINDS)
        self.assertEqual(alerts.RESOLVES["sauvegarde_ok"], "sauvegarde")
        self.assertFalse(any("sauvegarde" in p["kinds"] for p in alerts.PRESETS))   # never on by itself: each rule chooses


if __name__ == "__main__":
    unittest.main()
