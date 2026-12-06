"""Programs installed by hand (msv/collect/installed.py): the reading command, its parsing, the latest releases and the admin's choices."""
import io
import shutil
import os
import json
import subprocess
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from msv.collect import installed  # noqa: E402

OUT = ("T\tc\tcroc\t/usr/local/bin/croc\t1\tcroc version v10.4.3 \t-\t\t\n"
       "T\tc\tbeszel-agent\t/opt/beszel-agent/beszel-agent\towner\t\tbeszel-agent\tLoadState=loaded ActiveState=active UnitFileState=enabled \t\n"
       "T\tc\tpatchmon-agent\t/usr/local/bin/patchmon-agent\t1\t2.0.2\tpatchmon-agent\tActiveState=inactive LoadState=loaded UnitFileState=disabled \t\n"
       "T\tc\tspf\t/usr/local/bin/spf\t1\tsuperfile version v1.5.0\t-\t\t\n"
       "T\tc\twebsocat\t/usr/local/bin/websocat\t1\twebsocat 1.14.0\t-\t\t\n"
       "T\tl\twebsocat\t/usr/local/bin/websocat\t1\twebsocat 1.14.0\t-\t\trepo=vi/websocat label=WebSocat\n"
       "T\tl\tmytool\t/opt/mytool/run\tabsent\t\tmytool\tLoadState=not-found ActiveState=inactive \trepo=me/mytool unit=mytool\n"
       "garbage line\n")


class Fake:
    """A urlopen stand-in: one answer per repository (status, body); an HTTPError for 304, 403, 404."""
    def __init__(self, answers):
        self.answers, self.asked = answers, []

    def __call__(self, req, timeout=0):
        repo = req.full_url.split("/repos/")[1].rsplit("/releases", 1)[0]
        self.asked.append((repo, req.headers.get("If-none-match")))
        status, body = self.answers[repo]
        quota = {"X-RateLimit-Remaining": str(4990 - len(self.asked)), "X-RateLimit-Limit": "5000"}
        if status != 200:
            raise urllib.error.HTTPError(req.full_url, status, "x", quota, io.BytesIO(b""))
        r = io.BytesIO(body if isinstance(body, bytes) else json.dumps(body).encode())
        r.status, r.headers = 200, {"ETag": f'"{repo}"', **quota}
        return _Ctx(r)


class _Ctx:
    def __init__(self, r):
        self.r = r

    def __enter__(self):
        return self.r

    def __exit__(self, *a):
        return False


class Parsing(unittest.TestCase):
    def test_lecture_du_releve(self):
        got = installed.parse(0, OUT)
        self.assertTrue(got["available"])
        by = {i["path"]: i for i in got["items"]}
        self.assertEqual(len(got["items"]), 6)   # websocat found twice: the admin's line wins, one row
        self.assertEqual((by["/usr/local/bin/croc"]["key"], by["/usr/local/bin/croc"]["version"]), ("croc", "10.4.3"))
        self.assertEqual(by["/usr/local/bin/spf"]["key"], "superfile")   # binary name -> catalog key
        self.assertEqual((by["/opt/beszel-agent/beszel-agent"]["read"], by["/opt/beszel-agent/beszel-agent"]["version"]), ("owner", None))
        self.assertEqual(by["/opt/beszel-agent/beszel-agent"]["unit_state"], "active")
        self.assertEqual(by["/usr/local/bin/patchmon-agent"]["unit_state"], "disabled")   # off on purpose: no alert
        self.assertEqual((by["/usr/local/bin/websocat"]["src"], by["/usr/local/bin/websocat"]["label"]), ("l", "WebSocat"))
        self.assertEqual((by["/opt/mytool/run"]["read"], by["/opt/mytool/run"]["repo"], by["/opt/mytool/run"]["unit_state"]), ("absent", "me/mytool", "absent"))

    def test_commande_non_relevee(self):
        self.assertEqual(installed.parse(127, "commande non relevée par l'agent"), {"available": False, "items": [], "read_at": None})

    def test_etat_du_service(self):
        self.assertEqual(installed._unit_state("LoadState=loaded ActiveState=inactive UnitFileState=enabled"), "stopped")
        self.assertEqual(installed._unit_state("LoadState=loaded ActiveState=failed UnitFileState=enabled"), "failed")
        self.assertEqual(installed._unit_state("LoadState=loaded ActiveState=activating UnitFileState=enabled"), "active")
        self.assertIsNone(installed._unit_state(""))

    def test_numeros_de_version(self):
        self.assertEqual(installed.version_of("ollama version is 0.40.19"), "0.40.19")
        self.assertEqual(installed.version_of("Yazi     Version: 26.9.1 (8dd895c 2026-09-01)"), "26.9.1")
        self.assertEqual(installed.version_of("2026.01.31"), "2026.01.31")
        self.assertEqual(installed.version_of("uv 0.11.16 (x86_64-unknown-linux-gnu)"), "0.11.16")
        self.assertIsNone(installed.version_of("usage: tool [options]"))
        self.assertTrue(installed.newer("5.3", "5.0"))
        self.assertTrue(installed.newer("v11.6.8", "10.4.3"))
        self.assertTrue(installed.newer("1.14.2", "1.14"))
        self.assertFalse(installed.newer("1.14", "1.14.0"))
        self.assertFalse(installed.newer("0.21.2", "0.21.2"))
        self.assertFalse(installed.newer(None, "1.0"))

    def test_la_commande_tourne_et_reste_dans_les_limites(self):
        cmd = installed.TOOLS_CMD
        self.assertTrue(cmd.startswith(installed.MARK))
        self.assertLess(len(cmd), 6000)   # agents.MAX_LINUX_CMD
        r = subprocess.run(["bash", "-c", cmd], capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0)   # always 0: the agent keeps its output in cache
        self.assertTrue(installed.parse(r.returncode, r.stdout)["available"])


@unittest.skipUnless(hasattr(os, "geteuid") and os.geteuid() == 0 and shutil.which("setpriv"), "root and setpriv needed")
class RunAsOwner(unittest.TestCase):
    """Read by root: a file of another account is run under that account, a file others can write is never run, and the cause is said.
    Root only: the CI image runs as another user, and the full suite gives up root while loading; run it alone with
    docker run --rm --user 0 ... -m unittest tests.test_installed."""
    def test_owner_and_others_write(self):
        d = Path(tempfile.mkdtemp())
        os.chmod(d, 0o755)
        for name, mode in (("msvmine", 0o755), ("msvopen", 0o777)):
            f = d / name
            f.write_text('#!/bin/sh\necho "$(id -u) version 1.2.3"\n', encoding="utf-8")
            os.chown(f, 1001, 1001)
            os.chmod(f, mode)
        cat = tuple(installed.Tool(key=n, label=n, repo="") for n in ("msvmine", "msvopen"))
        cmd = installed.tools_cmd(cat).replace("/usr/local/bin/$n", f"{d}/$n")
        r = subprocess.run(["bash", "-c", cmd], capture_output=True, text=True, timeout=60)
        got = {i["key"]: i for i in installed.parse(r.returncode, r.stdout)["items"]}
        self.assertEqual((got["msvmine"]["read"], got["msvmine"]["version"]), ("as", "1.2.3"))
        self.assertTrue(got["msvmine"]["raw"].startswith("1001 "))   # run under its owner, never root
        self.assertEqual((got["msvopen"]["read"], got["msvopen"]["version"]), ("owner", None))
        self.assertEqual((got["msvopen"]["owner_uid"], got["msvopen"]["others_write"]), (1001, True))


class Latest(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())

    def test_cache_et_requetes_conditionnelles(self):
        fake = Fake({"schollz/croc": (200, {"tag_name": "v11.6.8", "html_url": "https://github.com/schollz/croc/releases/tag/v11.6.8"}),
                     "me/none": (404, None)})
        got = installed.latest_releases({"schollz/croc", "me/none"}, self.dir, now=1000.0, opener=fake)
        self.assertEqual(got["schollz/croc"]["version"], "11.6.8")
        self.assertNotIn("me/none", got)   # no release published
        fake.asked.clear()
        installed.latest_releases({"schollz/croc"}, self.dir, now=2000.0, opener=fake)
        self.assertEqual(fake.asked, [])   # still fresh: nothing asked
        fake.answers["schollz/croc"] = (304, None)
        got = installed.latest_releases({"schollz/croc"}, self.dir, now=1000.0 + installed.LATEST_TTL + 1, opener=fake)
        self.assertEqual(fake.asked, [("schollz/croc", '"schollz/croc"')])   # asked with its ETag
        self.assertEqual(got["schollz/croc"]["version"], "11.6.8")   # 304: kept

    def test_passage_d_une_machine_seulement_les_depots_nouveaux(self):
        fake = Fake({"a/a": (200, {"tag_name": "v1.0"}), "b/b": (200, {"tag_name": "2.0"})})
        installed.latest_releases({"a/a"}, self.dir, now=1.0, opener=fake)
        fake.asked.clear()
        got = installed.latest_releases({"a/a", "b/b"}, self.dir, fetch="new", now=1.0 + installed.LATEST_TTL + 1, opener=fake)
        self.assertEqual(fake.asked, [("b/b", None)])   # a/a is stale but known: left to the full pass
        self.assertEqual((got["a/a"]["version"], got["b/b"]["version"]), ("1.0", "2.0"))

    def test_github_status_for_the_page(self):
        """What GitHub answered at the last pass that asked it: counts per outcome, quota left, token set or not."""
        self.assertIsNone(installed.github_status(self.dir))
        fake = Fake({"a/a": (200, {"tag_name": "1.0"}), "b/b": (404, None), "c/c": (401, None)})
        with mock.patch.dict(os.environ, {"MYSERVICES_GITHUB_TOKEN": "x"}):
            installed.latest_releases({"a/a", "b/b", "c/c"}, self.dir, now=5.0, opener=fake)
            got = installed.github_status(self.dir)
        self.assertEqual({k: got[k] for k in ("asked", "ok", "none", "refused", "quota", "remaining", "limit", "token")},
                         {"asked": 3, "ok": 1, "none": 1, "refused": 1, "quota": False, "remaining": 4987, "limit": 5000, "token": True})
        installed.latest_releases({"a/a"}, self.dir, now=6.0, opener=fake)   # nothing due: the last answer stays
        self.assertEqual(installed.github_status(self.dir)["at"], 5.0)
        quota = Fake({"d/d": (403, None)})
        with mock.patch.dict(os.environ, {"MYSERVICES_GITHUB_TOKEN": ""}):
            installed.latest_releases({"d/d"}, self.dir, now=7.0, opener=quota)
            got = installed.github_status(self.dir)
        self.assertEqual((got["quota"], got["token"], got["asked"]), (True, False, 1))

    def test_an_unreadable_answer_skips_that_repository_only(self):
        """A release answer that is not JSON (cut, a proxy page) no longer stops the pass: the next repositories are still asked."""
        fake = Fake({"a/a": (200, b'{"tag_name": "1.0", "body": "cut'), "b/b": (200, {"tag_name": "2.0"})})
        got = installed.latest_releases({"a/a", "b/b"}, self.dir, now=1.0, opener=fake)
        self.assertEqual(list(got), ["b/b"])
        st = installed.github_status(self.dir)
        self.assertEqual((st["unreadable"], st["ok"], st["unreachable"]), (1, 1, False))

    def test_a_long_release_is_read_whole(self):
        notes = "x" * 700_000   # Pulse's latest release is over 600 KB
        got = installed.latest_releases({"rcourtman/Pulse"}, self.dir, now=1.0, opener=Fake({"rcourtman/Pulse": (200, {"tag_name": "v6.10.0", "body": notes})}))
        self.assertEqual(got["rcourtman/Pulse"]["version"], "6.10.0")

    def test_quota_atteint_et_github_injoignable(self):
        fake = Fake({"a/a": (403, None), "b/b": (200, {"tag_name": "1.0"})})
        self.assertEqual(installed.latest_releases({"a/a", "b/b"}, self.dir, now=1.0, opener=fake), {})
        self.assertEqual(len(fake.asked), 1)   # stopped at the first refusal

        def down(req, timeout=0):
            raise OSError("no network")
        self.assertEqual(installed.latest_releases({"b/b"}, self.dir, now=2.0, opener=down), {})
        self.assertEqual(installed.latest_releases({"b/b"}, self.dir, fetch=False), {})

    def test_enrich_et_etats(self):
        hosts = [{"id": "h1", "tools": installed.parse(0, OUT)}]
        (self.dir / "tools-latest.json").write_text(json.dumps({
            "schollz/croc": {"version": "11.6.8", "url": "u", "at": 9e12}, "yorukot/superfile": {"version": "1.5.0", "at": 9e12},
            "ollama/ollama": {"version": "0.40.19", "url": "o", "at": 9e12}}))
        latest = installed.enrich(hosts, self.dir, fetch=False, connectors={"ollama", "adguard"})
        self.assertEqual(latest["ollama/ollama"], {"version": "0.40.19", "url": "o"})   # a connector in use: its latest release for the page
        self.assertIn("schollz/croc", latest)
        st = {i["key"]: i["state"] for i in hosts[0]["tools"]["items"]}
        self.assertEqual(st["croc"], "maj")
        self.assertEqual(st["superfile"], "ok")
        self.assertEqual(st["beszel-agent"], "owner")
        self.assertEqual(st["websocat"], "unknown")
        self.assertEqual(st["mytool"], "absent")


class Hubs(unittest.TestCase):
    """An agent installed by hand and the server it reports to: its label, and its version compared with the server's when it must follow it."""
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        (self.dir / "tools-latest.json").write_text(json.dumps({
            "PatchMon/PatchMon": {"version": "2.1.8", "url": "p", "at": 9e12}, "rcourtman/Pulse": {"version": "6.5.0", "url": "r", "at": 9e12}}))

    def items(self, out, hubs=None):
        hosts = [{"id": "h1", "tools": installed.parse(0, out)}]
        installed.enrich(hosts, self.dir, fetch=False, hubs=hubs)
        return {i["key"]: i for i in hosts[0]["tools"]["items"]}

    def test_server_of_each_agent(self):
        got = self.items(OUT)
        self.assertEqual((got["beszel-agent"]["hub"], got["beszel-agent"]["hub_label"], got["beszel-agent"]["follows_hub"]), ("beszel", "Beszel", False))
        self.assertEqual((got["patchmon-agent"]["hub"], got["patchmon-agent"]["follows_hub"]), ("patchmon", True))
        self.assertIsNone(got["croc"]["hub"])
        self.assertIsNone(got["mytool"]["hub"])   # outside the catalog

    def test_server_version_unknown_keeps_github(self):
        got = self.items(OUT)["patchmon-agent"]
        self.assertEqual((got["latest"], got["latest_from"], got["state"]), ("2.1.8", "github", "maj"))

    def test_follows_its_server(self):
        out = "T\tc\tpulse-agent\t/usr/local/bin/pulse-agent\t1\tv6.4.1\tpulse-agent\tActiveState=active \t\n"
        same = self.items(out, {"pulse": "6.4.1"})["pulse-agent"]
        self.assertEqual((same["latest"], same["latest_url"], same["latest_from"], same["state"]), ("6.4.1", None, "hub", "ok"))   # GitHub has 6.5.0
        behind = self.items(out, {"pulse": "6.6.0"})["pulse-agent"]
        self.assertEqual((behind["latest"], behind["state"]), ("6.6.0", "maj"))

    def test_hub_versions_from_the_last_collection(self):
        data = self.dir / "data.json"
        data.write_text(json.dumps({"connectors": [{"type": "pulse", "ok": True, "version": "6.4.1"}, {"type": "beszel", "ok": False, "version": "0.1"},
                                                   {"type": "dockhand", "version": "1.0.60"}, {"type": "npm", "version": "2.1"}]}))
        self.assertEqual(installed.hub_versions(data), {"pulse": "6.4.1", "dockhand": "1.0.60"})
        self.assertEqual(installed.hub_versions(self.dir / "missing.json"), {})

    def test_every_hub_is_a_known_app(self):
        try:
            from msv.machines import known_apps
        except ImportError:   # its dependencies live in the image
            self.skipTest("known_apps needs the image")
        apps = {a.key: a for a in known_apps.APPS}
        for h in installed.HUBS.values():
            self.assertEqual(apps[h.key].label, h.label, h.key)
        for t in installed.CATALOG:
            self.assertTrue(not t.hub or t.hub in installed.HUBS, t.key)
            self.assertTrue(not t.follows or t.hub, t.key)


class Prefs(unittest.TestCase):
    def test_reglages(self):
        path = Path(tempfile.mkdtemp()) / "tools-prefs.json"
        self.assertEqual(installed.read_prefs(path), {"ignored": {}, "muted": [], "hidden": []})
        installed.set_pref(path, "ignored", "h1|/usr/local/bin/croc", True, "11.6.8")
        installed.set_pref(path, "muted", "croc", True)
        installed.set_pref(path, "hidden", "h1|/usr/local/bin/spf", True)
        installed.set_pref(path, "muted", "croc", True)   # twice: once in the list
        prefs = installed.read_prefs(path)
        self.assertEqual(prefs["muted"], ["croc"])
        item = {"path": "/usr/local/bin/croc", "version": "10.4.3", "latest": "11.6.8", "state": "maj"}
        self.assertEqual(installed.effective(item, "h1", prefs), "ok")
        self.assertEqual(installed.effective({**item, "latest": "11.7.0"}, "h1", prefs), "maj")   # a newer one comes back
        installed.set_pref(path, "muted", "croc", False)
        self.assertEqual(installed.read_prefs(path)["muted"], [])
        with self.assertRaises(ValueError):
            installed.set_pref(path, "ignored", "k", True)   # a version is needed
        with self.assertRaises(ValueError):
            installed.set_pref(path, "other", "k", True)


class Events(unittest.TestCase):
    def test_evenements_et_reglages(self):
        from msv.collect import watcher
        items = installed.parse(0, OUT.replace("UnitFileState=disabled", "UnitFileState=enabled"))["items"]
        for i in items:
            i["latest"] = "11.6.8" if i["key"] == "croc" else None
            i["state"] = installed.state_of(i)
        hosts = [{"id": "h1", "name": "Jarvis · 192.168.1.10", "reachable": True, "tools": {"available": True, "items": items}}]
        none = {"ignored": {}, "muted": [], "hidden": []}
        up, down = watcher.tool_snaps(hosts, none)
        self.assertEqual(list(up), ["maj_logiciel:h1:/usr/local/bin/croc:11.6.8"])
        self.assertEqual(list(down), ["logiciel_arret:h1:patchmon-agent"])   # enabled and not running
        self.assertEqual(down["logiciel_arret:h1:patchmon-agent"]["machine"], "Jarvis")
        up, down = watcher.tool_snaps(hosts, {**none, "muted": ["croc", "patchmon-agent"]})
        self.assertEqual((up, down), ({}, {}))
        up, _ = watcher.tool_snaps(hosts, {**none, "ignored": {"h1|/usr/local/bin/croc": "11.6.8"}})
        self.assertEqual(up, {})
        self.assertEqual(watcher.tool_snaps([{"id": "h2", "reachable": True, "tools": {"available": False, "items": []}}], none), (None, None))
        self.assertEqual(watcher.tool_snaps(None, none), (None, None))


class HubReported(unittest.TestCase):
    """A Beszel agent whose file belongs to the beszel account is never run: its version comes from its hub."""

    def hosts(self):
        items = installed.parse(0, OUT)["items"]
        return [{"id": "h1", "name": "Jarvis · 10.0.0.1", "reachable": True, "tools": {"available": True, "items": items}}]

    def test_version_du_hub_pour_un_agent_non_lance(self):
        hosts = self.hosts()
        installed.hub_reported(hosts, {"10.0.0.1": {"beszel": "0.21.2"}, "10.0.0.9": {"beszel": "0.1"}})
        by = {i["key"]: i for i in hosts[0]["tools"]["items"]}
        self.assertEqual((by["beszel-agent"]["version"], by["beszel-agent"]["version_from"]), ("0.21.2", "hub"))
        self.assertNotIn("version_from", by["croc"])   # read by running it: untouched
        by["beszel-agent"]["latest"] = "0.21.2"
        self.assertEqual(installed.state_of(by["beszel-agent"]), "ok")   # no longer « owner »
        by["beszel-agent"]["latest"] = "0.22.0"
        self.assertEqual(installed.state_of(by["beszel-agent"]), "maj")

    def test_sans_hub_rien_ne_change(self):
        hosts = self.hosts()
        installed.hub_reported(hosts, {})
        agent = next(i for i in hosts[0]["tools"]["items"] if i["key"] == "beszel-agent")
        self.assertIsNone(agent["version"])
        self.assertEqual(installed.state_of(agent), "owner")


class Refresh(unittest.TestCase):
    """« Read again now »: the time of a reading, the requests and their delay, the agents told once, the SSH cache and GitHub asked again."""
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())

    def test_heure_du_releve(self):
        self.assertEqual(installed.parse(0, "D\t1796567946\n" + OUT)["read_at"], 1796567946)
        self.assertIsNone(installed.parse(0, OUT)["read_at"])   # an agent older than 15: no time
        self.assertEqual(len(installed.parse(0, "D\t1796567946\n" + OUT)["items"]), len(installed.parse(0, OUT)["items"]))
        self.assertTrue(installed.parse(1, "D\t5\n")["available"])
        self.assertIn("printf 'D\\t%s\\n' \"$(date +%s)\"", installed.TOOLS_CMD)

    def test_delai_entre_deux_demandes(self):
        self.assertEqual(installed.ask_refresh(self.dir, "10.0.0.1", now=1000.0), 0)
        self.assertEqual(installed.ask_refresh(self.dir, "10.0.0.1", now=1100.0), 200)   # 5 min between two
        self.assertEqual(installed.ask_refresh(self.dir, "10.0.0.2", now=1100.0), 0)     # another machine may
        self.assertEqual(installed.ask_refresh(self.dir, None, now=1100.0), 0)           # all of them too, once
        self.assertEqual(installed.ask_refresh(self.dir, "10.0.0.3", now=1200.0), 200)   # covered by « all » a moment ago
        self.assertEqual(installed.ask_refresh(self.dir, None, now=1100.0 + installed.REFRESH_GAP), 0)
        self.assertEqual(installed.asked_since(self.dir, "10.0.0.2", now=2000.0), 1400.0)   # « all » is newer
        self.assertEqual(installed.asked_since(self.dir, now=2000.0), 1400.0)
        self.assertEqual(installed.asked_since(self.dir, "10.0.0.9", now=1000.0 + installed.REFRESH_KEEP + 500), 0)   # forgotten after a day

    def test_agent_prevenu_une_seule_fois(self):
        self.assertFalse(installed.agent_refresh_due(self.dir, 7, "10.0.0.1", "15", now=900.0))   # nothing asked
        installed.ask_refresh(self.dir, "10.0.0.1", now=1000.0)
        self.assertFalse(installed.agent_refresh_due(self.dir, 7, "10.0.0.1", "14", now=1010.0))   # too old to understand it
        self.assertTrue(installed.agent_refresh_due(self.dir, 7, "10.0.0.1", "15", now=1020.0))
        self.assertFalse(installed.agent_refresh_due(self.dir, 7, "10.0.0.1", "15", now=1030.0))   # told already
        self.assertFalse(installed.agent_refresh_due(self.dir, 8, "10.0.0.2", "15", now=1030.0))   # another machine
        installed.ask_refresh(self.dir, None, now=2000.0)
        self.assertTrue(installed.agent_refresh_due(self.dir, 8, "10.0.0.2", "16", now=2010.0))
        self.assertTrue(installed.agent_refresh_due(self.dir, 7, "10.0.0.1", "15", now=2010.0))

    def test_cache_ssh_ignore_avant_la_demande(self):
        installed.ssh_store(self.dir, "jarvis", 0, "D\t1\n", now=1000.0)
        self.assertEqual(installed.ssh_cached(self.dir, "jarvis", now=1100.0), [0, "D\t1\n"])
        self.assertEqual(installed.ssh_cached(self.dir, "jarvis", now=1100.0, since=999.0), [0, "D\t1\n"])
        self.assertIsNone(installed.ssh_cached(self.dir, "jarvis", now=1100.0, since=1050.0))   # asked after it: read again

    def test_github_redemande_apres_la_demande(self):
        fake = Fake({"a/a": (200, {"tag_name": "v1.0"}), "b/b": (200, {"tag_name": "v2.0"})})
        installed.latest_releases({"a/a", "b/b"}, self.dir, now=1000.0, opener=fake)
        fake.asked.clear()
        installed.latest_releases({"a/a", "b/b"}, self.dir, now=1100.0, opener=fake)
        self.assertEqual(fake.asked, [])   # fresh: nothing asked
        installed.latest_releases({"a/a", "b/b"}, self.dir, fetch="new", now=1200.0, opener=fake, since=1150.0)
        self.assertEqual(sorted(r for r, _ in fake.asked), ["a/a", "b/b"])   # read before the request: asked again, even by a pass of one machine
        fake.asked.clear()
        installed.latest_releases({"a/a", "b/b"}, self.dir, now=1300.0, opener=fake, since=1150.0)
        self.assertEqual(fake.asked, [])   # once

    def test_vue_par_machine(self):
        hosts = [{"id": "j", "name": "Jarvis · 10.0.0.1", "reachable": True, "source": "ssh", "tools": {"available": True, "items": [], "read_at": 900}},
                 {"id": "t", "name": "Tower · 10.0.0.2", "reachable": True, "source": "agent", "tools": {"available": True, "items": [], "read_at": 900}},
                 {"id": "m", "name": "Monitor · 10.0.0.3", "reachable": True, "source": "agent", "tools": {"available": True, "items": []}},
                 {"id": "w", "name": "Win · 10.0.0.4", "reachable": True, "source": "agent", "tools": {"available": False, "items": []}}]
        agents_ = [{"id": 2, "ip": "10.0.0.2", "kind": "linux", "version": "15", "last_seen": 950.0, "interval": 900},
                   {"id": 3, "ip": "10.0.0.3", "kind": "linux", "version": "14", "last_seen": 950.0, "interval": 900}]
        self.assertEqual([r["pending"] for r in installed.refresh_view(hosts, agents_, self.dir, now=1000.0)], [False, False, False])
        installed.ask_refresh(self.dir, None, now=1000.0)
        by = {r["id"]: r for r in installed.refresh_view(hosts, agents_, self.dir, now=1010.0)}
        self.assertEqual(sorted(by), ["j", "m", "t"])   # Windows: its programs are not read
        self.assertEqual((by["j"]["via"], by["j"]["pending"], by["j"]["expected_at"]), ("ssh", True, 1070))
        self.assertEqual((by["t"]["old_agent"], by["t"]["expected_at"]), (False, 950 + 900 + installed.REFRESH_AGENT_WAIT + 30))
        self.assertEqual((by["m"]["old_agent"], by["m"]["expected_at"]), (True, 1010 + installed.SSH_TTL))   # no time read: from now
        installed.agent_refresh_due(self.dir, 2, "10.0.0.2", "15", now=1100.0)
        self.assertEqual(installed.refresh_view(hosts, agents_, self.dir, now=1120.0)[1]["expected_at"], 1100 + installed.REFRESH_AGENT_WAIT + 30)
        hosts[0]["tools"]["read_at"] = 1065
        self.assertFalse(installed.refresh_view(hosts, agents_, self.dir, now=1120.0)[0]["pending"])   # read: done


if __name__ == "__main__":
    unittest.main()
