"""Every backup route that changes what is followed starts a new reading (backups, then collect), named after the page it came from;
« Run now » of Data sources › Tasks and schedules names that page and the user. The backup layer itself is replaced by a stub here.

  À lancer dans l'image : python3 -m unittest discover -s tests
"""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
try:
    from msv.api.routes import backups as routes   # noqa: E402
except ImportError:   # FastAPI only in the image
    routes = None


class Stub:
    """The backup layer: every call answers an empty result."""
    def __getattr__(self, name):
        return lambda *a, **k: {}


def run_fn(request, action, detail, fn, write=True):
    return fn(Stub())


@unittest.skipIf(routes is None, "FastAPI absent: run in the image")
class Reread(unittest.TestCase):
    def setUp(self):
        self.chain = mock.MagicMock()
        for p in (mock.patch.object(routes, "backups_call", run_fn), mock.patch.object(routes.core.BACKUPS_SOON, "ask", self.chain),
                  mock.patch.object(routes.core, "CFG", {"backups_url": "/backups"})):
            p.start()
            self.addCleanup(p.stop)

    def test_each_follow_rereads(self):
        m = routes
        calls = [
            (m.backups_follow, m.BackupFollow(items=[{"ip": "10.0.0.1", "path": "/b", "label": "b"}]), "Sauvegardes"),
            (m.backups_veeam_follow, m.VeeamFollow.model_validate({"url": "https://v", "jobs": []}), "Sauvegardes (Veeam)"),
            (m.backups_remote_follow, m.RemoteFollow(name="nas", host="10.0.0.2", path="/b"), "Sauvegardes (dossier distant)"),
            (m.backups_synology_follow, m.SynologyFollow(connector="nas", tasks=[]), "Sauvegardes (Synology)"),
            (m.backups_pbs_follow, m.PbsFollow(connector="pbs", groups=[]), "Sauvegardes (Proxmox Backup)"),
            (m.backups_agents_follow, m.AgentBackupsFollow(runs=[]), "Sauvegardes (agents Windows)"),
            (m.backups_vzdump_follow, m.VzdumpFollow(groups=[]), "Sauvegardes (vzdump)"),
            (m.backups_ha_follow, m.HaFollow.model_validate({"connector": "ha"}), "Sauvegardes (Home Assistant)"),
        ]
        for fn, body, why in calls:
            self.chain.reset_mock()
            self.assertTrue(fn(body, None)["ok"], fn.__name__)
            self.chain.assert_called_once_with(why)

    def test_each_change_rereads(self):
        m = routes
        for call in (lambda: m.backups_set_update("s1", m.BackupSetChange(label="x"), None),
                     lambda: m.backups_location_update("s1", 0, m.BackupLocationChange(path="/b"), None),
                     lambda: m.backups_copy_add("s1", m.BackupCopy(ip="10.0.0.3", path="/c"), None),
                     lambda: m.backups_copy_remove("s1", 1, None),
                     lambda: m.backups_unfollow("s1", None)):
            self.chain.reset_mock()
            call()
            self.chain.assert_called_once_with("Sauvegardes")

    def test_a_series_of_changes_makes_one_reading(self):
        import time
        core, soon = routes.core, routes.core.BackupsSoon()
        with mock.patch.object(core, "run_chain") as chain:
            for _ in range(40):
                soon.ask("Sauvegardes", wait=0.05)
            soon.ask("relevé", wait=0.05, collect=False)
            time.sleep(0.3)
            chain.assert_called_once_with(["backups", "collect"], "Sauvegardes ; relevé")
            soon.ask("relevé", wait=0.01, collect=False)   # an agent's answer alone: the connectors are not read
            time.sleep(0.2)
            self.assertEqual(chain.call_args.args[0], ["backups"])

    def test_changes_without_a_pause_do_not_hold_the_reading_for_ever(self):
        core, soon = routes.core, routes.core.BackupsSoon()
        with mock.patch.object(core, "run_chain"), mock.patch.object(core.time, "monotonic", side_effect=[0.0, 55.0, 70.0]), \
                mock.patch.object(core.threading, "Timer") as timer:
            for _ in range(3):
                soon.ask("x", wait=10)
            self.assertEqual([c.args[0] for c in timer.call_args_list], [10, core.BackupsSoon.MOST - 55.0, 0])

    def test_run_now_names_the_page_and_the_user(self):
        run = mock.MagicMock(return_value=True)
        request = SimpleNamespace(state=SimpleNamespace(user={"username": "ana"}))
        with mock.patch.object(routes, "admin_write", return_value=None), mock.patch.object(routes.core, "enabled", return_value=True), \
                mock.patch.object(routes.core, "run_task", run), mock.patch.object(routes, "store"), mock.patch.object(routes, "ip_of", return_value="10.0.0.9"):
            self.assertEqual(routes.system_run("collect", request), {"ok": True})
        run.assert_called_once_with("collect", "Sources de données › Tâches et horaires, ana")


if __name__ == "__main__":
    unittest.main()
