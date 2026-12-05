"""Routes de lecture typées de l'API v1 (api.py, models.py) : machines, services, santé, sauvegardes.

Forme de réponse, filtres, fichier absent, élément hors modèle ignoré (et compté), accès par jeton « read », refus sans jeton.

  À lancer dans l'image (FastAPI) : python3 -m unittest discover -s tests
"""
import json
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
try:
    from fastapi.testclient import TestClient

    from msv.api import api
    from msv.api import common
    from msv.core import auth
    from msv.api import server
    from msv.core import tokens
except ImportError:
    api = None
    common = None

PW = "un mot de passe long"
BASE = "/myservices/api/v1"
DATA = {"generated": "2026-10-10 10:00",
        "machine_list": [{"ip": "10.0.0.2", "name": "nas", "ping": True, "role": "stockage"},
                         {"ip": "10.0.0.3", "name": "pc", "ping": False, "off": True},
                         {"name": "sans-ip"}],  # invalide : ip manquante
        "hosts": [{"type": "proxy", "enabled": True, "domains": ["a.example.org"], "machine": "nas", "ip": "10.0.0.2", "port": 80},
                  {"type": "local", "enabled": True, "machine": "pc", "ip": "10.0.0.3"},
                  {"type": "inconnu", "enabled": True}]}  # invalide : type hors liste
STATS = {"timestamp": "2026-10-10 10:05", "overall_level": "warn",
         "hosts": [{"id": "nas", "name": "nas · 10.0.0.2", "reachable": True, "level": "warn", "source": "ssh",
                    "disks": [{"mount": "/", "used_pct": 91.5, "warning": True}]},
                   {"id": "x", "name": "x", "reachable": True, "level": "bizarre"}]}
SAVES = {"generated": "2026-10-10 10:10",
         "sets": [{"id": "s1", "label": "Photos", "origin": "nas", "schedule": "quotidien", "level": "ok",
                   "locations": [{"host": "nas", "label": "disque 2", "level": "ok", "age": 3.5}]},
                  {"label": "sans id"}]}


@unittest.skipIf(api is None, "FastAPI absent : tests à lancer dans l'image")
class ApiModels(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.d = d = Path(self.tmp.name)
        server.STATIC = server.WEB = d
        common.AUTH = True
        common.STORE = auth.Store(d / "myservices.db")
        common.TOKENS = tokens.Tokens(d / "myservices.db")
        common.STORE.create_user("admin", PW, "admin")
        self.c = TestClient(api.app, client=("192.168.1.50", 50000))
        self.c.post(BASE + "/login", json={"username": "admin", "password": PW})
        self.h = {"X-CSRF-Token": self.c.cookies["ms_csrf"]}
        self.anon = TestClient(api.app, client=("192.168.1.51", 50000))

    def tearDown(self):
        self.tmp.cleanup()

    def put(self, rel, content):
        f = self.d / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps(content), encoding="utf-8")

    def full(self):
        self.put("data.json", DATA)
        self.put("health/stats.json", STATS)
        self.put("backups.json", SAVES)

    def test_machines(self):
        self.full()
        j = self.c.get(BASE + "/machines").json()
        self.assertEqual([m["name"] for m in j["machines"]], ["nas", "pc"])
        self.assertEqual((j["skipped"], j["generated"]), (1, "2026-10-10 10:00"))
        self.assertTrue(j["machines"][1]["off"])

    def test_services_and_filters(self):
        self.full()
        j = self.c.get(BASE + "/services").json()
        self.assertEqual((len(j["services"]), j["skipped"]), (2, 1))
        self.assertEqual([s["machine"] for s in self.c.get(BASE + "/services?machine=NAS").json()["services"]], ["nas"])
        self.assertEqual([s["machine"] for s in self.c.get(BASE + "/services?machine=10.0.0.3").json()["services"]], ["pc"])
        self.assertEqual([s["type"] for s in self.c.get(BASE + "/services?type=local").json()["services"]], ["local"])
        self.assertEqual(self.c.get(BASE + "/services?type=nimporte").status_code, 422)

    def test_health(self):
        self.full()
        j = self.c.get(BASE + "/health").json()
        self.assertEqual((j["overall"], j["skipped"], len(j["hosts"])), ("warn", 1, 1))
        self.assertEqual(j["hosts"][0]["disks"][0]["used_pct"], 91.5)

    def test_backups(self):
        self.full()
        j = self.c.get(BASE + "/backups").json()
        self.assertEqual(([s["id"] for s in j["sets"]], j["skipped"]), (["s1"], 1))
        self.assertEqual(j["sets"][0]["locations"][0]["label"], "disque 2")

    def test_manifest(self):
        """The page reads a file again only when its stamp moved; a missing file is not listed; the route needs a session."""
        self.put("data.json", DATA)
        self.put("pulse.json", {"ts": 1, "machines": {}})
        with mock.patch.dict(server.CFG, {"health_url": "health/", "backups_url": "backups.json"}):
            j = self.c.get(BASE + "/manifest").json()
            self.assertEqual(sorted(j["files"]), ["data.json", "pulse.json"])
            before = j["files"]["data.json"]
            self.put("data.json", {**DATA, "generated": "2026-10-10 10:15", "pad": "x" * 10})
            self.put("health/stats.json", STATS)
            j = self.c.get(BASE + "/manifest").json()
            self.assertNotEqual(j["files"]["data.json"], before)
            self.assertIn("health/stats.json", j["files"])
        with mock.patch.dict(server.CFG, {"health_url": "https://elsewhere.example/health/"}):
            self.assertNotIn("https://elsewhere.example/health/stats.json", self.c.get(BASE + "/manifest").json()["files"])
        self.assertEqual(self.anon.get(BASE + "/manifest").status_code, 401)

    def test_stream(self):
        """The event stream opens with the current state (status, tasks, manifest), not compressed, and needs a session."""
        import itertools
        from msv.core import live_events
        self.put("data.json", DATA)
        real = live_events.stream
        # the test client cannot hang up on an endless body: the first frames only (the current state) are kept
        with mock.patch.object(live_events, "stream", lambda q, first=None: itertools.islice(real(q, first), 4)):
            r = self.c.get(BASE + "/stream")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.headers["content-type"].startswith("text/event-stream"))
        self.assertEqual(r.headers.get("content-encoding"), "identity")
        got = r.text
        self.assertIn("retry: 3000", got)
        self.assertIn("event: status", got)
        self.assertIn("event: tasks", got)
        self.assertIn('"data.json"', got)
        self.assertEqual(self.anon.get(BASE + "/stream").status_code, 401)

    def test_missing_files(self):
        for path in ("machines", "services", "health"):
            r = self.c.get(f"{BASE}/{path}")
            self.assertEqual(r.status_code, 200, path)
            self.assertEqual(r.json()["skipped"], 0)
        self.assertEqual(self.c.get(BASE + "/machines").json()["machines"], [])
        self.assertIsNone(self.c.get(BASE + "/health").json()["overall"])
        self.assertEqual(self.c.get(BASE + "/backups").status_code, 404)
        (self.d / "data.json").write_text("{pas du json", encoding="utf-8")  # fichier cassé : pas de 500
        self.assertEqual(self.c.get(BASE + "/machines").json()["machines"], [])

    def test_openapi(self):
        paths = self.c.get(BASE + "/openapi.json").json()["paths"]
        for p in ("machines", "services", "health", "backups"):
            self.assertIn(f"/api/v1/{p}", paths)     # documented at the root; BASE (/myservices/api/v1) is the old address, still answered

    def test_read_token(self):
        self.full()
        r = self.c.post(BASE + "/tokens", json={"kind": "api", "name": "lecteur", "level": "read"}, headers=self.h)
        tok = r.json()["token"]
        for p in ("machines", "services", "health", "backups"):
            r = self.anon.get(f"{BASE}/{p}", headers={"Authorization": f"Bearer {tok}"})
            self.assertEqual(r.status_code, 200, p)
        self.assertEqual(tokens.api_route_level("GET", "machines"), "read")
        self.assertEqual(tokens.api_route_level("GET", "machines/settings"), "admin")  # inchangé

    def test_updates_and_tools_with_a_read_token(self):
        self.full()
        tok = self.c.post(BASE + "/tokens", json={"kind": "api", "name": "lecteur", "level": "read"}, headers=self.h).json()["token"]
        auth_h = {"Authorization": f"Bearer {tok}"}
        with mock.patch.dict(server.CFG, {"state_dir": str(self.d)}):
            up = self.anon.get(f"{BASE}/updates", headers=auth_h)
            only = self.anon.get(f"{BASE}/updates?only=machines&only=tools", headers=auth_h).json()
            tools = self.anon.get(f"{BASE}/tools?machine=nas", headers=auth_h)
        self.assertEqual(up.status_code, 200)
        self.assertEqual(list(up.json())[0], "summary")
        self.assertEqual(set(only), {"summary", "generated", "machines", "tools"})
        self.assertEqual((tools.status_code, tools.json()["count"]), (200, 0))
        paths = self.c.get(BASE + "/openapi.json").json()["paths"]
        self.assertIn("/api/v1/updates", paths)
        self.assertIn("/api/v1/tools", paths)

    def test_no_token(self):
        self.full()
        for p in ("machines", "services", "health", "backups"):
            self.assertEqual(self.anon.get(f"{BASE}/{p}").status_code, 401, p)


@unittest.skipIf(api is None, "FastAPI absent : tests à lancer dans l'image")
class Validation(unittest.TestCase):
    def test_erreur_422_ne_renvoie_pas_la_valeur_envoyee(self):
        from msv.core import auth
        from msv.api import server
        from fastapi.testclient import TestClient
        with tempfile.TemporaryDirectory() as d:
            server.STATIC = server.WEB = Path(d)
            common.AUTH = True
            common.STORE = auth.Store(Path(d) / "myservices.db")
            common.STORE.create_user("admin", "un mot de passe long", "admin")
            c = TestClient(api.app, client=("192.168.1.50", 50000))
            c.post("/myservices/api/v1/login", json={"username": "admin", "password": "un mot de passe long"})
            marker = "valeur-factice-" + "a-ne-pas-renvoyer"  # envoyée dans le corps d'une requête invalide (le champ url manque)
            r = c.post("/myservices/api/v1/backups/veeam/test", json={"password": marker}, headers={"X-CSRF-Token": c.cookies["ms_csrf"]})
        self.assertEqual(r.status_code, 422)
        self.assertNotIn(marker, r.text)
        self.assertIn("url", r.text)  # le champ manquant est dit


if __name__ == "__main__":
    unittest.main()
