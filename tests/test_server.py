"""api.py (FastAPI) et server.py : fichiers servis (jamais hors de web/ ni du volume), réseaux autorisés,
contrôle d'origine, réponses de l'API ⟳ et de l'API v1, horaires.

  docker compose run --rm --entrypoint python3 myservices -m unittest discover -s tests   (dépendances de l'image)
"""
import ipaddress
import os
import json
from unittest import mock
import threading
import time
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.api import server  # noqa: E402

try:
    from fastapi.testclient import TestClient

    from msv.api import api
    from msv.api import common
    from msv.api.routes import accounts as routes_accounts
    from msv.api.routes import alerts as routes_alerts
    from msv.api.routes import machines as routes_machines
    from msv.api.routes import services as routes_services
except ImportError:  # hors image (bibliothèque standard seule) : ces tests sont sautés
    api = None
    common = routes_accounts = routes_alerts = routes_machines = routes_services = None


class CatchUp(unittest.TestCase):   # server only: runs without FastAPI
    """At start: only the tasks whose time passed while MyServices was stopped, one after the other."""
    NOW = datetime(2026, 10, 11, 10, 12, 30)

    def setUp(self):
        self.tasks = {"collect": self.task({0, 15, 30, 45}, None), "watch": self.task({5, 20, 35, 50}, None),
                      "health": self.task({0}, {0, 2, 4, 6, 8, 10, 12}), "backups": self.task({5}, {1, 7, 13, 19})}
        for p in (mock.patch.object(server, "TASKS", self.tasks), mock.patch.object(server, "enabled", return_value=True)):
            p.start()
            self.addCleanup(p.stop)

    @staticmethod
    def task(minutes, hours):
        return {"minutes": minutes, "hours": hours, "start": None, "proc": None}

    def test_the_last_time_before_this_minute(self):
        self.assertEqual(datetime.fromtimestamp(server.last_slot("collect", self.NOW)), datetime(2026, 10, 11, 10, 0))
        self.assertEqual(datetime.fromtimestamp(server.last_slot("collect", datetime(2026, 10, 11, 10, 15, 5))), datetime(2026, 10, 11, 10, 0))
        self.assertEqual(datetime.fromtimestamp(server.last_slot("backups", datetime(2026, 10, 11, 0, 30))), datetime(2026, 10, 10, 19, 5))

    def test_missed_or_not(self):
        self.tasks["collect"]["start"] = datetime(2026, 10, 11, 10, 0, 1).timestamp()
        self.tasks["health"]["start"] = datetime(2026, 10, 11, 8, 0, 1).timestamp()
        self.assertEqual([server.missed(n, self.NOW) for n in ("collect", "health", "backups")], [False, True, True])
        with mock.patch.object(server, "enabled", return_value=False):
            self.assertFalse(server.missed("health", self.NOW))

    def start(self, missed, stopping=False):
        ran = []
        with tempfile.TemporaryDirectory() as d, mock.patch.object(server, "WEB", Path(d)), mock.patch.object(server, "STOPPING") as stop, \
                mock.patch.object(server, "missed", side_effect=lambda n: n in missed), \
                mock.patch.object(server, "run_task", side_effect=lambda n, why: ran.append((n, why.split(" ")[0])) or True):
            for out in server.FIRST.values():
                (Path(d) / out).parent.mkdir(exist_ok=True)
                (Path(d) / out).write_text("{}")
            (Path(d) / server.FIRST["backups"]).unlink()
            stop.wait.return_value = stop.is_set.return_value = stopping
            server.first_runs()
        return ran

    def test_the_missing_file_first_then_the_missed_times_in_order(self):
        self.assertEqual(self.start({"health", "collect"}), [("backups", "premier"), ("collect", "rattrapage"), ("health", "rattrapage")])
        self.assertEqual(self.start(set()), [("backups", "premier")])   # a quick restart: nothing more

    def test_a_stop_during_the_wait(self):
        self.assertEqual(self.start({"health"}, stopping=True), [("backups", "premier")])


class GeneratedStamp(unittest.TestCase):   # server only: runs without FastAPI
    """status() runs every second while a page is open: data.json is decoded again only when the collector replaced it."""

    def write(self, path, generated):
        tmp = path.with_name("data.json.tmp")
        tmp.write_text(json.dumps({"generated": generated}))
        os.replace(tmp, path)   # like the collector: a new file, a new inode

    def test_decoded_once_until_replaced(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "data.json"
            self.write(f, "2026-10-10T00:00:00+00:00")
            self.assertEqual(server.generated_of(f), "2026-10-10T00:00:00+00:00")
            with mock.patch.object(server.json, "loads", side_effect=AssertionError("decoded again")):
                self.assertEqual(server.generated_of(f), "2026-10-10T00:00:00+00:00")   # unchanged file: no decoding
            self.write(f, "2026-10-10T00:15:00+00:00")                                # same size, new file
            self.assertEqual(server.generated_of(f), "2026-10-10T00:15:00+00:00")

    def test_missing_or_broken_file(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "data.json"
            self.assertIsNone(server.generated_of(f))
            f.write_text("{pas du json")
            self.assertIsNone(server.generated_of(f))
            self.write(f, "x")
            self.assertEqual(server.generated_of(f), "x")


class FailedMap(unittest.TestCase):   # server only: runs without FastAPI
    def test_a_failed_map_loses_its_spec_and_is_tried_again(self):
        with tempfile.TemporaryDirectory() as d:
            good, bad = Path(d) / "good.archify.json", Path(d) / "bad.archify.json"
            good.write_text("{}")
            bad.write_text("{}")
            runs = [SimpleNamespace(stdout=f"{good}\n{bad}\n"), SimpleNamespace(stdout='{"ok": true}', stderr=""),
                    SimpleNamespace(stdout='{"ok": false, "error": "layout"}', stderr="")]
            with mock.patch.object(server, "ARCHIFY", __file__), mock.patch.object(server, "WEB", Path(d)), \
                    mock.patch.object(server, "clear_stale_locks"), mock.patch.object(server, "refresh_nav"), \
                    mock.patch.object(server, "log"), mock.patch.object(server.subprocess, "run", side_effect=runs), \
                    mock.patch.dict(server.CFG, {"state_dir": d, "diagrams_extra": []}):
                server._build_map()
                self.assertEqual(list(server.map_failures()), ["bad"])
            self.assertTrue(good.exists())
            self.assertFalse(bad.exists())


class ArchifyWhy(unittest.TestCase):   # server only: runs without FastAPI
    def test_error_and_diagnostics(self):
        out = json.dumps({"ok": False, "stage": "validate", "diagnostics": [{"severity": "warning", "message": "rendered successfully"},
                                                                         {"severity": "error", "message": "edge to a missing node"}]})
        self.assertEqual(server.archify_why(out, ""), "edge to a missing node")   # the error, not a warning that « succeeded »
        self.assertEqual(server.archify_why(json.dumps({"ok": False, "error": "Could not read input"}), ""), "Could not read input")

    def test_not_json(self):
        self.assertEqual(server.archify_why("", "node: not found\n"), "node: not found")
        self.assertIn("stage input", server.archify_why(json.dumps({"ok": False, "stage": "input"}), ""))


@unittest.skipIf(api is None, "FastAPI absent : tests à lancer dans l'image")
class Files(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.static, self.web = root / "app" / "web", root / "data" / "web"
        self.static.mkdir(parents=True)
        self.web.mkdir(parents=True)
        (self.static / "index.html").write_text("page")
        (self.web / "data.json").write_text("{}")
        (root / "app" / "config.py").write_text("secret")
        (self.static / "lien.md").symlink_to(root / "app" / "config.py")
        server.STATIC, server.WEB = self.static, self.web

    def tearDown(self):
        self.tmp.cleanup()

    def test_page_and_produced_files(self):
        self.assertEqual(common.find("index.html"), (self.static / "index.html").resolve())
        self.assertEqual(common.find("data.json"), (self.web / "data.json").resolve())

    def test_never_outside(self):
        for rel in ("../config.py", "../../app/config.py", "lien.md", "/etc/passwd", "missing.html"):
            self.assertIsNone(common.find(rel), rel)


@unittest.skipIf(api is None, "FastAPI absent : tests à lancer dans l'image")
class Http(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        web = Path(cls.tmp.name)
        (web / "index.html").write_text("<p>page</p>")
        (web / "v2").mkdir(exist_ok=True)
        (web / "v2" / "index.html").write_text("<p>page</p>")        # the compiled front, served at the root
        (web / "data.json").write_text(json.dumps({"generated": "2026-10-10T00:00:00+00:00",
                                                   "connectors": [{"type": "npm", "name": "lan", "ok": True}]}))
        server.STATIC = server.WEB = web
        server.PROGRESS = str(web / "progress.json")
        common.AUTH = False  # comptes testés à part (test_auth.py)
        cls.c = TestClient(api.app, client=("192.168.1.20", 50000))

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_dev_front(self):
        from msv.api.routes import page
        with mock.patch.object(page, "DEV_FRONT", "http://10.0.0.5:5180"):
            r = self.c.get("/", follow_redirects=False)
            self.assertEqual((r.status_code, r.headers["location"]), (307, "http://10.0.0.5:5180/"))
            self.assertEqual(self.c.get("/index.html").status_code, 200)   # the way in when that front is down

    def test_page(self):
        r = self.c.get("/myservices/", follow_redirects=False)  # the old address leads to the root, where the front now lives
        self.assertEqual((r.status_code, r.headers["location"]), (302, "/"))
        (server.STATIC / "v2" / "index.html").write_text("<p>page</p>")   # other tests write their own front: set ours here
        r = self.c.get("/myservices/index.html")                          # the old address redirects to /index.html, the front
        self.assertEqual((r.status_code, r.text), (200, "<p>page</p>"))
        self.assertEqual(r.headers["x-content-type-options"], "nosniff")
        self.assertNotIn("server", {k.lower() for k in r.headers})
        self.assertEqual(self.c.get("/index.html").status_code, 200)

    def test_cache_header_hashed_front_files_only(self):
        """Files Vite names after their content are kept for good; everything else is revalidated each time."""
        assets = server.STATIC / "v2" / "assets"
        assets.mkdir(parents=True, exist_ok=True)
        (assets / "index-BmiUWhOT.js").write_text("a")
        (assets / "plain.js").write_text("a")
        (server.WEB / "assets").mkdir(exist_ok=True)
        (server.WEB / "assets" / "mine-AbCdEfGh.js").write_text("a")   # same shape, but a file of the volume: not trusted
        self.assertEqual(self.c.get("/assets/index-BmiUWhOT.js").headers["cache-control"], "public, max-age=31536000, immutable")
        self.assertEqual(self.c.get("/assets/plain.js").headers["cache-control"], "no-cache, must-revalidate")
        self.assertEqual(self.c.get("/assets/mine-AbCdEfGh.js").headers["cache-control"], "no-cache, must-revalidate")
        self.assertEqual(self.c.get("/index.html").headers["cache-control"], "no-cache, must-revalidate")

    def test_etag_304_si_inchange(self):
        r = self.c.get("/myservices/data.json")
        tag = r.headers["etag"]
        r2 = self.c.get("/myservices/data.json", headers={"If-None-Match": tag})
        self.assertEqual((r2.status_code, r2.content, r2.headers["etag"]), (304, b"", tag))
        self.assertEqual(self.c.get("/myservices/data.json", headers={"If-None-Match": '"autre"'}).status_code, 200)

    def test_creating_a_diagram_starts_a_build_and_reports_it(self):
        """Regression: PUT /diagrams/{id} answered HTTP 500 because `threading` was not imported in api.py."""
        built = threading.Event()
        data = {"generated": "2026-10-11T10:00:00+00:00", "services_status": [],
                "hosts": [{"type": "proxy", "npm": "n", "domains": ["a.lan"], "machine": "m", "ip": "10.0.0.2", "port": 80, "enabled": True}], "machine_list": []}
        f = server.WEB / "data.json"
        before = f.read_text()
        f.write_text(json.dumps(data))
        self.addCleanup(f.write_text, before)            # data.json is shared with the other tests of this class
        asked = []
        user = mock.Mock(state=mock.Mock(user={"username": "admin"}))
        with mock.patch.object(common.core, "ARCHIFY", __file__), mock.patch.object(common.core, "build_map", built.set), \
                mock.patch.object(routes_alerts, "admin_write", return_value=None), mock.patch.object(routes_alerts, "store", return_value=mock.Mock()), \
                mock.patch.object(routes_alerts, "ip_of", return_value="127.0.0.1"), \
                mock.patch("msv.collect.system.set_diagram_extra", lambda core, key, on: asked.append((key, on))):
            r = routes_alerts.diagram_set("domaines", routes_alerts.DiagramAsk(enabled=True), user)
            self.assertEqual(r, {"ok": True})
            self.assertTrue(built.wait(5), "the build was not started")
            self.assertEqual(asked, [("domaines", True)])
            self.assertEqual(routes_alerts.diagram_set("inconnu", routes_alerts.DiagramAsk(enabled=True), user).status_code, 404)
            listing = routes_alerts.diagrams(user)
        self.assertEqual(set(listing["build"]), {"running", "started", "last_seconds", "next_run"})
        self.assertTrue(any(d["id"] == "domaines" and d["optional"] and d["available"] for d in listing["diagrams"]))

    def test_key_reminder_skips_a_machine_read_by_its_agent(self):
        data = {"machine_list": [{"ip": "10.0.0.1", "name": "a", "agent": {"via": "agent"}}, {"ip": "10.0.0.2", "name": "b", "agent": None}],
                "connectors": [{"type": "docker", "ok": False, "ip": ip} for ip in ("10.0.0.1", "10.0.0.2")]}
        self.assertEqual(routes_alerts.key_refused(data), [{"ip": "10.0.0.2", "name": "b"}])

    def test_front_is_served_at_the_root_and_old_addresses_still_work(self):
        (server.STATIC / "v2").mkdir(exist_ok=True)
        (server.STATIC / "v2" / "index.html").write_text("<div id=root>")
        (server.STATIC / "v2" / "assets").mkdir(exist_ok=True)
        (server.STATIC / "v2" / "assets" / "app.js").write_text("console.log(1)")
        self.assertEqual(self.c.get("/").text, "<div id=root>")                              # the front, at the root
        self.assertEqual(self.c.get("/assets/app.js").status_code, 200)                      # its assets
        self.assertEqual(self.c.get("/data.json").status_code, 200)                          # produced files
        self.assertEqual(self.c.get("/api/v1/status").status_code, 200)                      # API at the root
        self.assertEqual(self.c.get("/api/v1/inconnue").json()["error"], "introuvable")      # JSON 404 for an unknown API route
        for old, new in (("/myservices/v2/", "/"), ("/myservices/", "/"), ("/myservices/v2/assets/app.js", "/assets/app.js"),
                         ("/myservices/data.json?x=1", "/data.json?x=1"), ("/myservices/login.html", "/login.html")):
            r = self.c.get(old, follow_redirects=False)
            self.assertEqual((r.status_code, r.headers["location"]), (302, new), old)       # pages and files: redirected to the root
        self.assertEqual(self.c.get("/myservices/api/v1/status").status_code, 200)           # API: answered in place (agents, tokens, scripts)
        server.TASKS["collect"]["trigger"] = server.time.time()   # « too soon » for both: no real collection starts, whatever test ran before
        self.assertEqual(self.c.post("/myservices/api/v1/refresh", headers={"Origin": "http://testserver"}).status_code, self.c.post("/api/v1/refresh").status_code)

    def test_old_prefix_redirect_never_leaves_the_site(self):
        """/myservices//evil.com or /myservices/\\evil.com must not become a redirect to another host."""
        for bad in ("/myservices//evil.com", "/myservices///evil.com/x", "/myservices/\\evil.com", "/myservices/v2//evil.com"):
            r = self.c.get(bad, follow_redirects=False)
            loc = r.headers.get("location", "")
            self.assertIn(r.status_code, (302, 404), bad)
            self.assertFalse(loc.startswith("//") or "\\" in loc or "://" in loc, f"{bad} -> {loc}")
            self.assertTrue(loc == "" or loc.startswith("/"), f"{bad} -> {loc}")

    def test_csp(self):
        page = self.c.get("/myservices/index.html").headers["content-security-policy"]
        self.assertIn("default-src 'self'", page)
        self.assertIn("object-src 'none'", page)
        (server.STATIC / "login.html").write_text("<form>")
        login = self.c.get("/myservices/login.html").headers["content-security-policy"]
        self.assertNotIn("unsafe-inline", login)  # page de connexion : politique stricte
        (server.STATIC / "v2").mkdir(exist_ok=True)
        (server.STATIC / "v2" / "index.html").write_text("<div id=root>")
        root = self.c.get("/").headers["content-security-policy"]
        self.assertIn("script-src 'self';", root)  # the compiled front at the root: no inline script
        self.assertIn("style-src 'self' 'unsafe-inline'", root)  # inline styles allowed: the UniFi device cards build their face plate with them
        self.assertNotIn("content-security-policy", self.c.get("/myservices/api/v1/status").headers)  # JSON : inutile

    def test_folder_without_slash_and_unknown_page(self):
        (server.STATIC / "v2").mkdir(exist_ok=True)
        (server.STATIC / "v2" / "index.html").write_text("<div id=root>")
        r = self.c.get("/v2", follow_redirects=False)           # the front used to live under /v2/: it is the root now
        self.assertEqual((r.status_code, r.headers["location"]), (302, "/"))
        r = self.c.get("/v2login.html")
        self.assertEqual(r.status_code, 404)
        self.assertIn('href="/"', r.text)  # readable page with a link back, not JSON

    def test_traversal_refused(self):
        for p in ("/myservices/../server.py", "/myservices/%2e%2e/%2e%2e/etc/passwd", "/myservices/..%2fserver.py"):
            self.assertEqual(self.c.get(p).status_code, 404, p)

    def test_status_v1(self):
        st = self.c.get("/myservices/api/v1/status").json()
        self.assertEqual(st["generated"], "2026-10-10T00:00:00+00:00")
        for k in ("running", "progress", "started", "ended", "result", "cooldown", "wait", "now"):
            self.assertIn(k, st)

    def test_refresh_other_origin_refused(self):
        r = self.c.post("/myservices/api/v1/refresh", headers={"Origin": "http://evil.example"})
        self.assertEqual(r.status_code, 403)

    def test_refresh_too_soon(self):
        server.TASKS["collect"]["trigger"] = server.time.time()
        r = self.c.post("/myservices/api/v1/refresh", headers={"Origin": "http://testserver"})
        self.assertEqual(r.status_code, 429)
        self.assertGreater(r.json()["wait"], 0)

    def test_v1_connectors_tasks_docs(self):
        self.assertEqual(self.c.get("/myservices/api/v1/connectors").json()["connectors"][0]["name"], "lan")
        tasks = self.c.get("/myservices/api/v1/tasks").json()
        self.assertEqual(tasks["collect"]["minutes"], [0, 15, 30, 45])
        self.assertEqual(self.c.get("/myservices/api/v1/openapi.json").json()["info"]["title"], "MyServices")

    def test_network_not_allowed(self):
        saved = server.ALLOW
        server.ALLOW = [ipaddress.ip_network("10.99.0.0/16")]
        try:
            self.assertEqual(self.c.get("/myservices/").status_code, 403)
        finally:
            server.ALLOW = saved


class Schedule(unittest.TestCase):
    def test_default_hours(self):
        self.assertEqual(server.TASKS["collect"]["minutes"], {0, 15, 30, 45})
        self.assertIsNone(server.TASKS["collect"]["hours"])
        self.assertEqual(server.TASKS["health"]["hours"], set(range(0, 24, 2)))
        self.assertEqual(server.TASKS["backups"]["minutes"], {5})
        self.assertEqual(server.TASKS["backups"]["hours"], {1, 7, 13, 19})

    def test_next_run(self):
        from datetime import datetime
        at = lambda h, m, s=30: datetime(2026, 10, 11, h, m, s)  # noqa: E731
        with mock.patch.object(server, "enabled", lambda name: name != "watch"):
            self.assertEqual(datetime.fromtimestamp(server.next_run("collect", at(10, 12))), at(10, 15, 0))
            self.assertEqual(datetime.fromtimestamp(server.next_run("collect", at(10, 45))), at(11, 0, 0))  # le créneau en cours ne compte pas
            self.assertEqual(datetime.fromtimestamp(server.next_run("health", at(22, 30))), datetime(2026, 10, 12, 0, 0))
            self.assertIsNone(server.next_run("watch", at(10, 12)))  # tâche coupée


class UpdateCheck(unittest.TestCase):
    """The scheduler asks for the latest version only when the automatic check is on (about.latest keeps the answer 6 h)"""
    def test_runs_only_when_on(self):
        with mock.patch.object(server.threading, "Thread") as thread, mock.patch.dict(server.CFG, {"update_check": False}):
            server.update_check()
            thread.assert_not_called()
        with mock.patch.object(server.threading, "Thread") as thread, mock.patch.dict(server.CFG, {"update_check": True}):
            server.update_check()
            thread.return_value.start.assert_called_once()


@unittest.skipIf(api is None, "FastAPI absent : tests à lancer dans l'image")
class ConnectorChangeApplied(unittest.TestCase):
    def test_configuration_read_again_and_caches_dropped(self):
        from msv.collect import system
        from msv.collect import unifi_cards as uc
        from msv.collect import network_stats
        req = mock.Mock()
        req.state.user = {"username": "admin", "role": "admin"}
        with mock.patch.object(routes_services, "admin_write", return_value=None), mock.patch.object(routes_services, "store"), mock.patch.object(routes_services, "ip_of", return_value="10.0.0.9"), \
                mock.patch.object(system, "reload_config", return_value=True) as rc, mock.patch.object(uc, "reset") as cards, mock.patch.object(network_stats, "reset") as stats:
            self.assertEqual(routes_services.connector_call(req, "connecteur allumé", "mynetwork lan", lambda s: {"ok": True}), {"ok": True})
            rc.assert_called_once_with(common.core)   # a connector turned on is read by the readers at once, not after a restart
            cards.assert_called_once()
            stats.assert_called_once()
            from connectors import settings as cs

            def refused(_s):
                raise cs.SettingsError("bad")
            self.assertEqual(routes_services.connector_call(req, "", "", refused).status_code, 400)
            rc.assert_called_once()   # a refused change reloads nothing


@unittest.skipIf(api is None, "FastAPI absent : tests à lancer dans l'image")
class RequestCountersRoute(unittest.TestCase):
    def test_counters_for_admins_on_every_build(self):
        from connectors import reqstats
        req = mock.Mock()
        req.state.user = {"username": "admin", "role": "admin"}
        reqstats.reset()
        reqstats.record("mynetwork/lan", "http://10.0.0.9/api/lan/devices?compact=1", 12, 200)
        with mock.patch.dict(common.os.environ, {"MYSERVICES_VERSION": "v0.18.2"}):
            got = routes_machines.connectors_requests(req)
        self.assertEqual((got["rows"][0]["route"], got["version"]), ("/api/lan/devices", "v0.18.2"))   # a released build measures too
        self.assertEqual(routes_machines.connectors_requests_reset(req), {"ok": True})
        self.assertEqual(routes_machines.connectors_requests(req)["rows"], [])   # back to zero
        req.state.user = {"username": "bob", "role": "viewer"}
        with mock.patch.object(common, "AUTH", True):
            self.assertEqual(routes_machines.connectors_requests(req).status_code, 403)
            self.assertEqual(routes_machines.connectors_requests_reset(req).status_code, 403)


@unittest.skipIf(api is None, "FastAPI absent : tests à lancer dans l'image")
class UpdateSettingsRoute(unittest.TestCase):
    def test_settings_and_header_notice(self):
        req = mock.Mock()
        req.state.user = {"username": "admin", "role": "admin"}
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(routes_alerts, "admin_write", return_value=None), mock.patch.object(routes_alerts, "store"), \
                mock.patch.object(routes_alerts, "ip_of", return_value="10.0.0.9"), mock.patch("msv.collect.system.set_update_settings", return_value={"auto": True}) as setter, \
                mock.patch.dict(common.core.CFG, {"state_dir": tmp, "update_check": True}), mock.patch.dict(common.os.environ, {"MYSERVICES_VERSION": "v0.11.9"}):
            self.assertEqual(routes_alerts.about_settings(routes_alerts.UpdateSettings(auto=True), req), {"auto": True})
            setter.assert_called_once_with(common.core, auto=True)
            (Path(tmp) / "update-check.json").write_text(json.dumps({"release": {"tag": "v99.0.0", "url": "u"}}))
            self.assertEqual(routes_accounts.me(req)["update"], {"available": True, "tag": "v99.0.0", "url": "u"})
            with mock.patch.dict(common.core.CFG, {"update_check": False}):
                self.assertEqual(routes_accounts.me(req)["update"]["tag"], "v99.0.0")   # automatic check off: a check by hand still reaches the header


class Chain(unittest.TestCase):
    def test_enchaine_sante_puis_collecte_sans_doubler(self):
        real_sleep = time.sleep
        calls, busy = [], {"health": 2}  # la santé est déjà en cours pour 2 essais : on l'attend

        def fake_run(name, why, args=()):
            if busy.get(name):
                busy[name] -= 1
                return False
            calls.append(name)
            server.TASKS[name]["proc"] = object()
            threading.Timer(0.05, lambda: server.TASKS[name].update(proc=None)).start()
            return True
        with mock.patch.object(server, "run_task", fake_run), mock.patch.object(server.time, "sleep", side_effect=lambda s: real_sleep(0.01)):
            server.run_chain(["health", "collect"], "test")
            for _ in range(200):
                if calls == ["health", "collect"] and server.TASKS["collect"]["proc"] is None:
                    break
                real_sleep(0.02)
        self.assertEqual(calls, ["health", "collect"])


@unittest.skipIf(api is None, "FastAPI absent : tests à lancer dans l'image")
class RemoveMachine(unittest.TestCase):
    def test_retiree_puis_ignoree_par_la_recherche(self):
        """A machine removed by hand goes to the ignored list: the auto mode never adds it back."""
        seen = []
        m = mock.Mock()
        m._meta.return_value = {"machines": {"10.0.0.9": {"name": "nas"}}}
        user = mock.Mock(state=mock.Mock(user={"username": "admin"}))
        with mock.patch.object(common, "admin_write", return_value=None), mock.patch.object(common, "store", return_value=mock.Mock()), \
                mock.patch.object(common, "ip_of", return_value="127.0.0.1"), mock.patch("msv.machines.machines_admin", m, create=True), \
                mock.patch("msv.collect.system.set_netscan_ignored", lambda core, ip, name, on: seen.append((ip, name, on))):
            self.assertEqual(routes_machines.machines_delete("10.0.0.9", user), {"ok": True, "ignored": True})
        m.delete.assert_called_once_with("10.0.0.9")
        self.assertEqual(seen, [("10.0.0.9", "nas", True)])


class EcdsaKey(unittest.TestCase):
    """with_ecdsa: the app's aliases also offer the ECDSA key (VMware ESXi refuses ed25519), once, others untouched."""

    def test_ajout_une_fois(self):
        conf = ("Host m-1\n    HostName 10.0.0.1\n    IdentityFile ~/.ssh/myservices\n    IdentitiesOnly yes\n"
                "Host perso\n    IdentityFile ~/.ssh/id_ed25519_perso\n")
        got = server.with_ecdsa(conf)
        self.assertIn("    IdentityFile ~/.ssh/myservices\n    IdentityFile ~/.ssh/myservices_ecdsa\n    IdentitiesOnly yes", got)
        self.assertIn("IdentityFile ~/.ssh/id_ed25519_perso\n", got)
        self.assertEqual(server.with_ecdsa(got), got)
        self.assertEqual(got.count("myservices_ecdsa"), 1)


if __name__ == "__main__":
    unittest.main()
