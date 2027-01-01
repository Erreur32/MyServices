"""setup.check_windows: the SSH access of a Windows machine, in any language of Windows.

  python3 -m unittest discover -s tests
"""
import sys
import unittest
import unittest.mock
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.machines import setup  # noqa: E402


class CheckWindows(unittest.TestCase):
    def check(self, out):
        said = []
        with unittest.mock.patch("msv.collect.health.ps_command", side_effect=lambda c: c), \
                unittest.mock.patch.object(setup, "run", return_value=SimpleNamespace(returncode=0, stdout=out)) as run, \
                unittest.mock.patch.object(setup, "ok", side_effect=said.append), unittest.mock.patch.object(setup, "warn", side_effect=said.append):
            setup.check_windows("pc", "PC")
        return run.call_args.args[1], said

    def test_the_group_is_asked_by_its_role_not_by_its_translated_name(self):
        command, said = self.check("5\nTrue\n")
        self.assertIn("[Security.Principal.WindowsBuiltInRole]::Administrator", command)
        self.assertNotIn("'Administrators'", command)
        self.assertEqual(len(said), 1)

    def test_an_account_without_the_rights_is_still_said(self):
        self.assertIn("non administrateur", self.check("5\nFalse\n")[1][1])


if __name__ == "__main__":
    unittest.main()
