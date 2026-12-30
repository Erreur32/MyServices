"""Agents MyServices (agents.py, api.py, health.py) : jeton lié à une machine, une seule route ouverte,
relevé validé, révocation immédiate, fraîcheur, fusion dans la santé.

  À lancer dans l'image (FastAPI) : python3 -m unittest discover -s tests
"""
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
try:
    from fastapi.testclient import TestClient

    from msv.machines import agents
    from msv.api import api
    from msv.api import common
    from msv.api.routes import access
    from msv.core import auth
    from msv.collect import health
    from msv.api import server
    from msv.core import tokens
except ImportError:
    api = None
    common = None

PW = "un mot de passe long"
BASE = "/myservices/api/v1"
DATA = {"disks": [{"m": "C:", "s": 500e9, "f": 150e9}], "svc": [], "cpu": 12, "ncpu": 8, "mem": 41.5,
        "boot": "2026-10-10T08:00:00.0000000Z", "reboot": False, "pd": [{"n": "Samsung", "h": "Healthy"}],
        "ev": [], "fail": 0, "upd": ["KB1"]}
REPORT = {"version": "1", "os": "Windows 11", "host": "GAMER32", "interval": 900, "data": DATA}


@unittest.skipIf(api is None, "FastAPI absent : tests à lancer dans l'image")
class Agents(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        server.STATIC = server.WEB = d
        common.AUTH = True
        common.STORE = auth.Store(d / "myservices.db")
        common.TOKENS = tokens.Tokens(d / "myservices.db")
        common.AGENTS = agents.Agents(d / "myservices.db")
        common.STORE.create_user("admin", PW, "admin")
        self.c = TestClient(api.app, client=("192.168.1.50", 50000))
        self.c.post(BASE + "/login", json={"username": "admin", "password": PW})
        self.h = {"X-CSRF-Token": self.c.cookies["ms_csrf"]}
        self.anon = TestClient(api.app, client=("192.168.1.51", 50000))
        self.gap, agents.MIN_GAP = agents.MIN_GAP, 0   # most tests send several reports in a row
        wait = mock.patch.object(server, "REREAD_WAIT", 0, create=True)   # the health of a machine read again at once, not grouped with the next ones
        wait.start()
        self.addCleanup(wait.stop)
        agents._bad.clear()

    def tearDown(self):
        agents.MIN_GAP = self.gap
        agents._bad.clear()
        self.tmp.cleanup()

    def create(self, ip="192.168.1.60"):
        r = self.c.post(BASE + "/agents", json={"ip": ip, "name": "Gamer32"}, headers=self.h)
        self.assertEqual(r.status_code, 200, r.text)
        return self.enrolled(r), r.json()["info"]

    def enrolled(self, made) -> str:
        """The token, as the machine gets it: the code of the install command exchanged for it."""
        return self.anon.post(BASE + "/agent/enroll", json={"code": made.json()["code"]}).json()["token"]

    def send(self, token, body=REPORT):
        return self.anon.post(BASE + "/agent/report", json=body, headers={"Authorization": f"Bearer {token}"})

    def test_creation_reservee_a_une_session_admin(self):
        self.assertEqual(self.anon.post(BASE + "/agents", json={"ip": "192.168.1.60", "name": "Gamer32"}).status_code, 401)
        token, info = self.create()
        self.assertTrue(token.startswith("msv_agent_"))
        self.assertEqual(info["state"], "en attente")
        self.assertNotIn(token, str(self.c.get(BASE + "/agents").json()))  # le clair n'est jamais relu
        self.assertEqual(self.c.post(BASE + "/agents", json={"ip": "pas-une-ip", "name": "Gamer32"}, headers=self.h).status_code, 400)

    def test_nouveau_jeton_garde_la_mise_a_jour_automatique(self):
        _, info = self.create()
        common.AGENTS.set_auto_update(info["id"], True)
        _, renewed = self.create()
        self.assertNotEqual(renewed["id"], info["id"])
        self.assertTrue(common.AGENTS.get(renewed["id"])["auto_update"])
        _, other = self.create("192.168.1.61")
        self.assertFalse(common.AGENTS.get(other["id"])["auto_update"])

    def test_a_linux_agent_is_told_what_to_leave_and_the_page_what_can_be_dropped(self):
        made = self.c.post(BASE + "/agents", json={"ip": "192.168.1.70", "name": "web", "kind": "linux"}, headers=self.h)
        said = json.dumps({"dns": True, "skipped": ["dns", "fail2ban"]})
        body = {"version": "25", "os": "Debian", "host": "web", "interval": 300, "data": {"kind": "linux", "cmds": {"options": [0, said]}}}
        with mock.patch.dict(server.CFG, {"connectors": [], "npm": [], "apps_moved": [], "state_dir": self.tmp.name}):
            self.assertEqual(self.send(self.enrolled(made), body).json()["skip"], ["dns", "npm"])
            self.assertEqual(self.anon.get(BASE + "/agents/moves").status_code, 401)
            got = self.c.get(BASE + "/agents/moves").json()
            self.assertEqual([a["unused"] for a in self.c.get(BASE + "/agents").json()["agents"] if a["ip"] == "192.168.1.70"], [["dns", "npm"]])
        self.assertEqual((got["done"], got["proxmox"], got["npm"]), ([], [], []))
        npm = [{"name": "sites", "agent": "192.168.1.70"}, {"name": "api", "url": "http://192.168.1.71:81"}]   # only the one its agent reads has to move
        with mock.patch.dict(server.CFG, {"npm": npm}):
            moved = self.c.get(BASE + "/agents/moves").json()["npm"]
        self.assertEqual([(n["ip"], n["connector"]) for n in moved], [("192.168.1.70", "sites")])
        self.assertEqual([(u["ip"], u["drop"]) for u in got["unused"]], [("192.168.1.70", ["dns"])])

    def test_the_npm_command_waits_for_a_connector_that_answers(self):
        made = self.c.post(BASE + "/agents", json={"ip": "192.168.1.70", "name": "web", "kind": "linux"}, headers=self.h)
        said = json.dumps({"npm": "", "skipped": ["npm"]})
        body = {"version": "25", "os": "Debian", "host": "web", "interval": 300, "data": {"kind": "linux", "cmds": {"options": [0, said]}}}
        with mock.patch.dict(server.CFG, {"connectors": [], "npm": [], "apps_moved": [], "state_dir": self.tmp.name}):
            self.send(self.enrolled(made), body)
            self.assertEqual(self.c.get(BASE + "/agents/moves").json()["unused"], [])
            with mock.patch("msv.machines.agent_needs.npm_reader", return_value="sites"):
                got = self.c.get(BASE + "/agents/moves").json()["unused"]
        self.assertEqual([(u["drop"], u["npm_by"]) for u in got], [(["npm"], "sites")])

    def test_revoquer_efface_l_agent(self):
        token, info = self.create()
        url = BASE + f"/agents/{info['id']}"
        self.assertEqual(self.anon.delete(url).status_code, 401)
        self.assertEqual(self.c.delete(url, headers=self.h).status_code, 200)
        self.assertEqual(self.c.get(BASE + "/agents").json()["agents"], [])        # erased from the list at once
        self.assertEqual(self.c.delete(url, headers=self.h).status_code, 400)      # already gone
        for _ in range(agents.BAD_MAX + 2):                                        # the erased agent keeps sending: known, never a guess
            self.assertEqual(self.send(token).json()["code"], "TOKEN_REVOKED")
        self.assertFalse(common.AGENTS.too_many_bad("192.168.1.51"))

    def test_nouvelle_commande_efface_l_ancien_agent(self):
        old, _ = self.create()
        new, renewed = self.create()
        self.assertEqual([a["id"] for a in self.c.get(BASE + "/agents").json()["agents"]], [renewed["id"]])
        self.assertEqual(self.send(old).json()["code"], "TOKEN_REVOKED")
        self.assertEqual(self.send(new).status_code, 200)

    def test_anciens_agents_revoques_effaces_au_demarrage(self):
        token, info = self.create()
        with common.AGENTS._db() as db:
            db.execute("UPDATE agents SET revoked = ? WHERE id = ?", (time.time(), info["id"]))   # revoked before 0.62 (row kept then)
        common.AGENTS = agents.Agents(common.AGENTS.path)
        self.assertEqual(self.c.get(BASE + "/agents").json()["agents"], [])
        self.assertEqual(self.send(token).json()["code"], "TOKEN_REVOKED")
        with common.AGENTS._db() as db:
            db.execute("UPDATE agents_gone SET gone = 1")                                          # kept 30 days, then forgotten
        common.AGENTS = agents.Agents(common.AGENTS.path)
        self.assertEqual(self.send(token).json()["code"], "TOKEN_INVALID")

    def test_releve_accepte_puis_etat_actif(self):
        token, info = self.create()
        self.assertEqual(self.send(token).status_code, 200)
        a = self.c.get(BASE + "/agents").json()["agents"][0]
        self.assertEqual((a["state"], a["os"], a["interval"]), ("actif", "Windows 11", 900))

    def test_v3_releve_compresse_accepte_et_archive_piegee_refusee(self):
        import gzip
        import json
        r = self.c.post(BASE + "/agents", json={"ip": "192.168.1.61", "name": "Box", "kind": "linux"}, headers=self.h)
        token = self.enrolled(r)
        body = {"version": "3", "os": "Debian 12", "host": "box", "interval": 900, "data": {"kind": "linux", "cmds": {health.REBOOT_CMD: [0, "yes\n"]}}}
        hdr = {"Authorization": f"Bearer {token}", "Content-Type": "application/json", "Content-Encoding": "gzip"}
        ok = self.anon.post(BASE + "/agent/report", content=gzip.compress(json.dumps(body).encode()), headers=hdr)
        self.assertEqual(ok.status_code, 200, ok.text)
        self.assertEqual(common.agents_store().fresh_reports()["192.168.1.61"]["report"]["version"], "3")
        bomb = gzip.compress(b"0" * (agents.MAX_UNZIPPED + 10))   # a few kB that would fill 2 MB
        self.assertLess(len(bomb), agents.MAX_BODY)
        self.assertEqual(self.anon.post(BASE + "/agent/report", content=bomb, headers=hdr).status_code, 413)
        self.assertEqual(self.anon.post(BASE + "/agent/report", content=b"pas du gzip", headers=hdr).status_code, 413)

    def test_body_over_the_limit_is_not_read_to_the_end(self):
        import asyncio
        from types import SimpleNamespace
        from msv.api.routes.access import read_body
        taken = []

        async def stream():
            for _ in range(100):
                taken.append(1)
                yield b"x" * 10

        def read(headers, limit):
            taken.clear()
            return asyncio.run(read_body(SimpleNamespace(headers=headers, stream=stream), limit))
        self.assertIsNone(read({}, 35))                                  # no announced size (chunked): stopped while reading
        self.assertEqual(len(taken), 4)
        self.assertIsNone(read({"content-length": "1000"}, 35))          # announced too big: nothing read
        self.assertEqual(taken, [])
        self.assertEqual(read({"content-length": "5"}, 1000), b"x" * 1000)   # exactly the limit

    def test_report_over_the_limit_refused(self):
        token, _ = self.create()
        hdr = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        big = b"x" * (agents.MAX_BODY + 1)
        for content in (big, iter([big[:1000], big[1000:]])):
            self.assertEqual(self.anon.post(BASE + "/agent/report", content=content, headers=hdr).status_code, 413)

    def test_v3_blocs_lents_windows_repris_du_releve_precedent(self):
        token, info = self.create()
        full = {**REPORT, "data": {**DATA, "hw": {"m": "ASUS"}, "sv": [{"n": "Plex", "d": "Plex"}]}}
        self.assertEqual(self.send(token, full).status_code, 200)
        light = {**REPORT, "data": {k: v for k, v in DATA.items() if k != "pd"}}   # a run without the slow blocks (MSV_SKIP)
        self.assertEqual(self.send(token, light).status_code, 200)
        data = common.agents_store().fresh_reports()["192.168.1.60"]["report"]["data"]
        self.assertEqual((data["hw"], data["sv"][0]["n"], data["pd"][0]["n"]), ({"m": "ASUS"}, "Plex", "Samsung"))
        listed = self.c.get(BASE + "/agents").json()["agents"][0]
        self.assertNotIn("report", listed)

    def test_new_token_keeps_the_last_report_and_the_address(self):
        token, info = self.create()
        self.assertEqual(self.anon.post(BASE + "/agent/report", json=REPORT, headers={"Authorization": f"Bearer {token}", "Host": "10.0.0.5:8032"}).status_code, 200)
        _, again = self.create()
        listed = {a["id"]: a for a in self.c.get(BASE + "/agents", headers=self.h).json()["agents"]}
        self.assertEqual((listed[again["id"]]["url"], listed[again["id"]]["state"]), ("http://10.0.0.5:8032", "en attente"))
        kept = common.agents_store().fresh_reports()["192.168.1.60"]
        self.assertEqual((kept["report"]["version"], kept["fresh"]), (REPORT["version"], False))   # kept for its boxes, never taken as fresh

    def test_v3_niveau_garde_en_base(self):
        token, info = self.create()
        self.assertEqual(self.send(token).status_code, 200)
        with common.agents_store()._db() as db:
            self.assertEqual(db.execute("SELECT level FROM agents").fetchone()["level"], agents.report_level(REPORT))
        before, now = common.agents_store().store_report(info["id"], REPORT, "192.168.1.60")
        self.assertEqual(before, now)   # the previous level comes from the column, the old report is not parsed again
        common.agents_store().store_report(info["id"], REPORT, "192.168.1.60", "http://x/../a b")   # not an address: the known one stays
        self.assertEqual(common.agents_store().listing()[0]["url"], "http://testserver")

    def test_agent_externe_autorise_par_son_ip_sur_ses_seules_routes(self):
        ip = "203.0.113.7"
        out = TestClient(api.app, client=(ip, 50000))
        token = {"Authorization": "Bearer msv_agent_inconnu"}
        self.assertEqual(out.post(BASE + "/agent/report", json=REPORT, headers=token).status_code, 403)   # no agent for this address yet
        self.assertEqual(out.get("/agent/install.sh").status_code, 403)
        raw, info = self.create(ip)
        self.assertEqual(out.post(BASE + "/agent/report", json=REPORT, headers={"Authorization": f"Bearer {raw}", "Host": "203.0.113.9:8032"}).status_code, 200)
        self.assertEqual(out.post(BASE + "/agent/report", json=REPORT, headers=token).status_code, 401)   # the token is still required
        listed = self.c.get(BASE + "/agents", headers=self.h).json()["agents"]
        self.assertEqual(next(a for a in listed if a["id"] == info["id"])["url"], "http://203.0.113.9:8032")   # where it sent, not the admin's page
        for path in ("/agent/install.sh", "/agent/agent.py", "/agent/install.ps1", "/agent/agent.ps1"):
            self.assertEqual(out.get(path).status_code, 200, path)
        for path in ("/", "/healthz", "/login.html", BASE + "/agents", BASE + "/status"):
            self.assertEqual(out.get(path).status_code, 403, path)
        self.assertEqual(out.post(BASE + "/login", json={"username": "admin", "password": PW}).status_code, 403)
        self.c.delete(f"{BASE}/agents/{info['id']}", headers=self.h)
        self.assertEqual(out.get("/agent/install.sh").status_code, 403)   # revoking closes the door
        self.assertEqual(TestClient(api.app, client=("203.0.113.8", 50000)).get("/agent/install.sh").status_code, 403)

    def test_npm_api_sh_served_only_when_it_is_the_fixed_one(self):
        import hashlib
        from unittest import mock
        from msv.remote import npmapi
        with tempfile.TemporaryDirectory() as d:
            f = Path(d, "npm-api.sh")
            f.write_bytes(b'VERSION="9.9.9"\n')
            try:
                npmapi.served_script.cache_clear()
                with mock.patch.object(npmapi, "SERVED", str(f)), mock.patch.object(npmapi, "SCRIPT_SHA256", hashlib.sha256(f.read_bytes()).hexdigest()):
                    r = self.anon.get("/agent/npm-api.sh")
                    self.assertEqual((r.status_code, r.content), (200, f.read_bytes()))
                npmapi.served_script.cache_clear()
                with mock.patch.object(npmapi, "SERVED", str(f)):   # not the fixed tag: never served
                    self.assertEqual(self.anon.get("/agent/npm-api.sh").status_code, 404)
            finally:
                npmapi.served_script.cache_clear()

    def test_sans_jeton_ou_mauvais_jeton_refuse(self):
        self.assertEqual(self.anon.post(BASE + "/agent/report", json=REPORT).status_code, 401)
        self.assertEqual(self.send("msv_agent_faux").status_code, 401)
        self.assertEqual(self.send("msv_api_autre").status_code, 401)

    def test_jeton_agent_ne_sert_qua_envoyer(self):
        token, _ = self.create()
        h = {"Authorization": f"Bearer {token}"}
        for path in ("/status", "/agents", "/tokens", "/system"):
            self.assertIn(self.anon.get(BASE + path, headers=h).status_code, (401, 403), path)

    def test_jeton_api_ne_peut_pas_envoyer_de_releve(self):
        raw, _ = common.tokens_store().create("api", "lecture", "admin", 30, "admin")
        self.assertEqual(self.send(raw).status_code, 401)

    def test_revocation_immediate(self):
        token, info = self.create()
        self.assertEqual(self.c.delete(f"{BASE}/agents/{info['id']}", headers=self.h).status_code, 200)
        self.assertEqual(self.send(token).status_code, 401)

    def test_nouvel_agent_revoque_le_precedent_de_la_machine(self):
        old, _ = self.create()
        new, _ = self.create()
        self.assertEqual(self.send(old).status_code, 401)
        self.assertEqual(self.send(new).status_code, 200)

    def test_releve_invalide_refuse(self):
        token, _ = self.create()
        self.assertEqual(self.send(token, {"data": "x"}).status_code, 400)
        self.assertEqual(self.send(token, {"data": {"disks": [{"s": 5}]}}).status_code, 400)  # champ « m » manquant
        r = self.anon.post(BASE + "/agent/report", content=b"pas du json", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(r.status_code, 400)
        big = {**REPORT, "pad": "x" * agents.MAX_BODY}
        self.assertEqual(self.send(token, big).status_code, 413)

    def test_releve_linux_accepte_et_range_comme_une_lecture_ssh(self):
        r = self.c.post(BASE + "/agents", json={"ip": "192.168.1.61", "name": "Box", "kind": "linux"}, headers=self.h)
        token = self.enrolled(r)
        body = {"version": "1", "os": "Debian 12", "host": "box", "interval": 900,
                "data": {"kind": "linux", "cmds": {health.REBOOT_CMD: [0, "yes\n"], health.LOAD_CMD: [0, "0.5 0.4 0.3 1/200 1\n4\n"]}}}
        self.assertEqual(self.send(token, body).status_code, 200)
        rep = common.agents_store().fresh_reports()["192.168.1.61"]
        self.assertTrue(rep["fresh"])
        hc = {"id": "box", "name": "Box · 192.168.1.61", "os": "linux", "ip": "192.168.1.61", "target": None, "off": False}
        h = health.host_from_agent(hc, rep)
        self.assertEqual((h["reachable"], h["os"], h["source"], h["reboot_required"]), (True, "linux", "agent", True))
        self.assertEqual(self.send(token, {**body, "data": {"kind": "linux", "cmds": {"a": "x"}}}).status_code, 400)

    def test_relire_maintenant_les_logiciels(self):
        import json as json_
        from unittest import mock
        d = Path(self.tmp.name)
        (d / "health").mkdir()
        host = {"id": "box", "name": "Box · 192.168.1.61", "reachable": True, "source": "agent", "tools": {"available": True, "items": [], "read_at": 1}}
        (d / "health" / "stats.json").write_text(json_.dumps({"timestamp": "t", "hosts": [host]}), encoding="utf-8")
        r = self.c.post(BASE + "/agents", json={"ip": "192.168.1.61", "name": "Box", "kind": "linux"}, headers=self.h)
        token = self.enrolled(r)
        body = lambda v: {"version": v, "os": "Debian 13", "host": "box", "interval": 900, "data": {"kind": "linux", "cmds": {health.REBOOT_CMD: [0, ""]}}}   # noqa: E731
        with mock.patch.dict(server.CFG, {"state_dir": str(d)}):
            self.assertNotIn("tools_refresh", self.send(token, body(agents.LINUX_VERSION)).json())   # nothing asked
            self.assertEqual(self.c.post(BASE + "/tools/refresh", json={"machine": "nowhere"}, headers=self.h).status_code, 404)
            r = self.c.post(BASE + "/tools/refresh", json={"machine": "box"}, headers=self.h)
            self.assertEqual(r.status_code, 200, r.text)
            self.assertEqual([(x["machine"], x["via"], x["pending"]) for x in r.json()["readings"]], [("Box", "agent", True)])
            again = self.c.post(BASE + "/tools/refresh", json={"machine": "192.168.1.61"}, headers=self.h)
            self.assertEqual(again.status_code, 429)   # 5 min between two
            self.assertGreater(again.json()["wait"], 0)
            self.assertNotIn("tools_refresh", self.send(token, body("14")).json())   # too old to understand it
            self.assertTrue(self.send(token, body(agents.LINUX_VERSION)).json().get("tools_refresh"))
            self.assertNotIn("tools_refresh", self.send(token, body(agents.LINUX_VERSION)).json())   # told once
            self.assertTrue(self.c.get(BASE + "/tools/refresh").json()["readings"][0]["pending"])
            reader = TestClient(api.app, client=("192.168.1.50", 50000))
            common.STORE.create_user("lecteur", PW, "viewer")
            reader.post(BASE + "/login", json={"username": "lecteur", "password": PW})
            self.assertEqual(reader.post(BASE + "/tools/refresh", json={}, headers={"X-CSRF-Token": reader.cookies["ms_csrf"]}).status_code, 403)

    def test_agent_linux_creation_scripts_et_type(self):
        r = self.c.post(BASE + "/agents", json={"ip": "192.168.1.62", "name": "Box", "kind": "linux"}, headers=self.h)
        self.assertEqual(r.status_code, 200, r.text)
        info, token = r.json()["info"], self.enrolled(r)
        self.assertEqual(info["kind"], "linux")
        self.assertEqual(info["latest_version"], agents.LINUX_VERSION)
        self.assertIn("/agent/install.sh", r.json()["command"])
        self.assertEqual(self.c.post(BASE + "/agents", json={"ip": "192.168.1.63", "name": "Box2", "kind": "bsd"}, headers=self.h).status_code, 400)
        for path in ("/agent/agent.py", "/agent/install.sh", "/myservices/agent/agent.py", "/myservices/agent/install.sh"):
            self.assertEqual(self.anon.get(path).status_code, 200, path)          # no session needed, like the Windows scripts
        self.assertEqual(self.anon.get("/agent/agent.py").text, agents.script("agent.py"))
        linux = {"version": "1", "os": "Debian 12", "host": "box", "interval": 900,
                 "data": {"kind": "linux", "cmds": {health.REBOOT_CMD: [0, "no\n"]}}}
        self.assertEqual(self.send(token, REPORT).status_code, 400)                # a Windows report on a Linux agent
        self.assertEqual(self.send(token, linux).status_code, 200)
        wtoken, _ = self.create("192.168.1.64")
        self.assertEqual(self.send(wtoken, linux).status_code, 400)                # and the other way round

    def test_mise_a_jour_d_un_agent_linux(self):
        r = self.c.post(BASE + "/agents", json={"ip": "192.168.1.62", "name": "Box", "kind": "linux"}, headers=self.h)
        token, info = self.enrolled(r), r.json()["info"]
        old = {"version": "0", "os": "Debian", "host": "box", "interval": 900, "data": {"kind": "linux", "cmds": {health.REBOOT_CMD: [0, "no\n"]}}}
        self.assertNotIn("update", self.send(token, old).json())                   # not requested, not automatic
        self.c.post(BASE + f"/agents/{info['id']}/update", headers=self.h)
        upd = self.send(token, old).json()["update"]
        self.assertEqual((upd["version"], upd["path"]), (agents.LINUX_VERSION, "/myservices/agent/agent.py"))
        self.assertEqual(upd["sha256"], agents.script_sha256("agent.py"))
        current = {**old, "version": agents.LINUX_VERSION}
        self.assertNotIn("update", self.send(token, current).json())               # up to date: nothing

    def test_un_releve_par_minute(self):
        agents.MIN_GAP = 60
        token, _ = self.create()
        self.assertEqual(self.send(token).status_code, 200)
        r = self.send(token)
        self.assertEqual((r.status_code, r.json().get("skipped")), (200, True))   # « already received »: no retry, no new run of the agent's task
        agents.MIN_GAP = 0
        self.assertEqual(self.send(token).status_code, 200)

    def test_faux_jetons_bloquent_l_ip(self):
        for _ in range(agents.BAD_MAX):
            self.assertEqual(self.send("msv_agent_faux").status_code, 401)
        r = self.send("msv_agent_faux")
        self.assertEqual((r.status_code, r.json()["code"]), (429, "TOO_MANY_BAD_TOKENS"))
        other = TestClient(api.app, client=("192.168.1.52", 50000))
        self.assertEqual(other.post(BASE + "/agent/report", json=REPORT, headers={"Authorization": "Bearer msv_agent_faux"}).status_code, 401)   # its own count

    def test_good_token_passes_whatever_bad_ones_came_from_its_address(self):
        """Behind a proxy every agent has the same address: one machine with a wrong token must not silence the others."""
        token, _ = self.create()
        for _ in range(12):
            last = self.send("msv_agent_wrong")
        self.assertEqual(last.status_code, 429)   # guessing is still stopped
        self.assertEqual(self.send(token).status_code, 200)
        made = self.c.post(BASE + "/agents", json={"ip": "192.168.1.78", "name": "New"}, headers=self.h).json()
        self.assertEqual(self.anon.post(BASE + "/agent/enroll", json={"code": made["code"]}).status_code, 200)   # a good code too

    def test_jeton_revoque_ne_compte_pas_comme_faux_jeton(self):
        token, info = self.create()
        self.c.delete(f"{BASE}/agents/{info['id']}", headers=self.h)
        for _ in range(agents.BAD_MAX + 2):
            self.assertEqual(self.send(token).status_code, 401)   # never 429: a known agent still retrying

    def test_nom_de_poste_different_refuse_jusqu_a_confirmation(self):
        token, info = self.create()
        self.assertEqual(self.send(token).status_code, 200)
        self.assertEqual(self.send(token, {**REPORT, "host": "gamer32"}).status_code, 200)   # case does not matter
        r = self.send(token, {**REPORT, "host": "AUTRE-PC"})
        self.assertEqual((r.status_code, r.json()["code"]), (409, "HOST_CHANGED"))
        a = next(x for x in self.c.get(BASE + "/agents").json()["agents"] if x["id"] == info["id"])
        self.assertEqual((a["hostname"], a["host_pending"]), ("GAMER32", "AUTRE-PC"))
        self.assertEqual(self.anon.post(BASE + f"/agents/{info['id']}/confirm-host").status_code, 401)
        self.assertEqual(self.c.post(BASE + f"/agents/{info['id']}/confirm-host", headers=self.h).status_code, 200)
        self.assertEqual(self.send(token, {**REPORT, "host": "AUTRE-PC"}).status_code, 200)
        self.assertEqual(self.c.post(BASE + f"/agents/{info['id']}/confirm-host", headers=self.h).status_code, 400)   # nothing pending

    def test_nom_de_poste_des_agents_v7(self):
        token, info = self.create()
        legacy = {**REPORT, "host": agents.LEGACY_HOST}
        self.assertEqual(self.send(token, legacy).status_code, 200)   # version 7 sends a placeholder: accepted, nothing learned
        a = next(x for x in self.c.get(BASE + "/agents").json()["agents"] if x["id"] == info["id"])
        self.assertIsNone(a["hostname"])
        self.assertEqual(self.send(token, REPORT).status_code, 200)   # the updated agent announces the real name: learned, no 409
        self.assertEqual(self.send(token, legacy).status_code, 200)   # an old agent still reports: not a name change
        self.assertEqual(self.send(token, {**REPORT, "host": "AUTRE-PC"}).status_code, 409)
        # a placeholder stored by an earlier server version is replaced by the real name
        with common.agents_store()._db() as db:
            db.execute("UPDATE agents SET hostname = ? WHERE id = ?", (agents.LEGACY_HOST, info["id"]))
        a = next(x for x in self.c.get(BASE + "/agents").json()["agents"] if x["id"] == info["id"])
        self.assertIsNone(a["hostname"])   # the placeholder is never shown as a host name
        self.assertEqual(self.send(token, REPORT).status_code, 200)
        a = next(x for x in self.c.get(BASE + "/agents").json()["agents"] if x["id"] == info["id"])
        self.assertEqual(a["hostname"], "GAMER32")

    def test_script_garde_son_propre_dossier(self):
        script = self.anon.get("/myservices/agent/agent.ps1").text
        self.assertIn("$Dir = $PSScriptRoot", script)   # a self-updated copy must not fall back to the installed agent's folder
        self.assertNotIn("Join-Path $env:ProgramData", script)

    def test_script_envoie_le_vrai_nom_du_poste(self):
        script = self.anon.get("/myservices/agent/agent.ps1").text
        self.assertIn("(Json ([Environment]::MachineName))", script)   # without the inner parentheses PowerShell sends the literal text

    def test_ancien_nom_de_retour_efface_l_avertissement(self):
        token, info = self.create()
        self.send(token)
        self.assertEqual(self.send(token, {**REPORT, "host": "AUTRE-PC"}).status_code, 409)
        self.assertEqual(self.send(token).status_code, 200)   # the real PC reports again under its known name
        a = next(x for x in self.c.get(BASE + "/agents").json()["agents"] if x["id"] == info["id"])
        self.assertEqual((a["hostname"], a["host_pending"]), ("GAMER32", None))

    def test_fusion_dans_la_sante(self):
        token, info = self.create()
        self.send(token)
        reports = common.agents_store().fresh_reports()
        a = reports["192.168.1.60"]
        self.assertTrue(a["fresh"])
        hc = {"id": "gamer32", "name": "Gamer32 · 192.168.1.60", "os": "windows", "ip": "192.168.1.60", "target": None, "off": True}
        h = health.host_from_agent(hc, a)
        self.assertEqual((h["reachable"], h["source"], h["level"]), (True, "agent", "ok"))
        self.assertEqual(h["res"], {"available": True, "cpu_pct": 12.0, "mem_pct": 41.5})
        self.assertEqual(h["disks"][0]["used_pct"], 70)
        # relevé périmé : injoignable
        a["fresh"] = False
        self.assertEqual(health.host_from_agent(hc, a)["level"], "down")

    def test_scripts_publics_sans_secret_et_en_ascii(self):
        for name in ("install", "agent"):
            r = self.anon.get(f"/myservices/agent/{name}.ps1")
            self.assertEqual(r.status_code, 200, name)
            self.assertTrue(r.text.isascii(), name)
            self.assertNotIn("msv_agent_" + "x", r.text)
        agent = self.anon.get("/myservices/agent/agent.ps1").text
        self.assertIn("Win32_LogicalDisk", agent)       # le relevé de health.WIN_PS est inclus
        self.assertNotIn("__VERSION__", agent)
        self.assertNotIn("#__COLLECT__", agent)
        self.assertEqual(self.anon.get("/myservices/agent/autre.ps1").status_code, 404)

    def test_windows_never_follows_a_redirect_with_a_secret(self):
        for name in ("agent.ps1", "install.ps1"):
            text = self.anon.get(f"/agent/{name}").text.replace("`\n", " ")
            calls = [line for line in text.splitlines() if "Invoke-RestMethod" in line]   # every request that carries the token or the code
            self.assertTrue(calls, name)
            for call in calls:
                self.assertIn("-MaximumRedirection 0", call, name)
            self.assertIn("$q.AllowAutoRedirect = $false", text, name)                    # the same on the agents' HTTPS port

    def test_install_ps1_refuse_ce_qui_n_est_pas_l_agent(self):
        """A wrong address answering a web page must not overwrite a working agent: checked before the script and the config are written."""
        text = self.anon.get("/agent/install.ps1").text
        self.assertLess(text.index("did not send the agent"), text.index("WriteAllText($AgentPath"))
        self.assertLess(text.index("did not send the agent"), text.index("'config.json'"))

    def test_installateur_windows_telecharge_l_agent_a_la_racine(self):
        """install.ps1 fetches agent.ps1 at the root like install.sh does: the dev server (Vite) and a server behind a proxy may not map /myservices/."""
        text = self.anon.get("/agent/install.ps1").text
        self.assertIn('"$Url/agent/agent.ps1"', text)
        self.assertNotIn("/myservices/", text)

    def test_commande_d_installation(self):
        r = self.c.post(BASE + "/agents", json={"ip": "192.168.1.60", "name": "Gamer32"},
                        headers={**self.h, "X-Forwarded-Proto": "https", "X-Forwarded-Host": "ms.lan"})
        cmd = r.json()["command"]
        self.assertIn("$env:MSV_URL = 'https://ms.lan'", cmd)
        self.assertIn(f"$env:MSV_CODE = '{r.json()['code']}'", cmd)
        self.assertIn("$env:MSV_URL/agent/install.ps1", cmd)          # root address; the old /myservices/agent/… one still works (test above)

    def test_https_address_of_myservices_is_proposed(self):
        """From the address of the page (settings), else from its own service behind the reverse proxy; nothing when it is not certain."""
        row = {"domains": ["*.lan", "ms.lan"], "enabled": True, "ssl": True, "service": {"kind": "docker", "image": "ghcr.io/erreur32/myservices:latest"}}
        dev = {**row, "domains": ["dev.lan"], "service": {"kind": "docker", "image": "myservices:dev"}}
        other = {**row, "domains": ["ms2.lan"]}
        self.assertEqual(agents.https_address("", [dev, row]), "https://ms.lan")
        self.assertEqual(agents.https_address("https://page.lan/", [row]), "https://page.lan")
        self.assertEqual(agents.https_address("http://192.168.1.10:8090", [row]), "https://ms.lan")
        for hosts in ([], [dev], [row, other], [{**row, "ssl": False}], [{**row, "enabled": False}], [{**row, "domains": ["*.lan"]}], [{**row, "service": None}]):
            self.assertIsNone(agents.https_address("", hosts), hosts)
        with mock.patch.object(access, "read_produced", return_value={"hosts": [row]}):
            r = self.c.post(BASE + "/agents", json={"ip": "192.168.1.60", "name": "Gamer32", "url": "http://192.168.1.10:8090"}, headers=self.h).json()
        self.assertEqual((r["url"], r["https_url"]), ("http://192.168.1.10:8090", "https://ms.lan"))   # proposed, the address asked is not replaced here

    def test_adresse_corrigee_a_la_main(self):
        ok = self.c.post(BASE + "/agents", json={"ip": "192.168.1.60", "name": "Gamer32", "url": "http://192.168.1.10:8090/"}, headers=self.h)
        self.assertIn("$env:MSV_URL = 'http://192.168.1.10:8090'", ok.json()["command"])
        for bad in ("ftp://x", "http://x/chemin", "http://a b", "javascript:alert(1)", "http://x'; calc; '"):
            r = self.c.post(BASE + "/agents", json={"ip": "192.168.1.60", "name": "Gamer32", "url": bad}, headers=self.h)
            self.assertEqual(r.status_code, 400, bad)

    def test_premier_releve_lance_la_sante_une_fois(self):
        calls, chains = [], []
        old = (server.run_task, server.enabled, server.run_chain)
        server.run_task, server.enabled, server.run_chain = (lambda name, why, args=(): calls.append((name, args)) or True), (lambda name: True), (lambda names, why: chains.append(names))
        try:
            token, _ = self.create()
            self.send(token)
            self.send(token)
        finally:
            server.run_task, server.enabled, server.run_chain = old
        # Each report re-reads only this machine, from the report (--only, --agent: no SSH, no API call), the first one included
        # only the health calls count here: a background thread left by another test can call the patched run_task with "collect" in the same window
        self.assertEqual([c for c in calls if c[0] == "health"], [("health", ("--only", "192.168.1.60", "--agent"))] * 2)
        self.assertEqual(chains, [["collect"]])   # le premier relevé lance aussi la collecte (système, matériel, ports), une seule fois

    def reread(self, run_task, *ips):
        """Reports of known machines, at the same level as before: nothing urgent. Returns once the last timer has run."""
        sent = [(self.create(ip)[0]) for ip in ips]
        with mock.patch.object(server, "run_task", return_value=True), mock.patch.object(server, "enabled", lambda name: name == "health"):
            for token in sent:
                self.send(token)
        with mock.patch.object(server, "run_task", run_task), mock.patch.object(server, "enabled", lambda name: name == "health"), \
                mock.patch.object(server, "REREAD_WAIT", 0.3), mock.patch.object(server, "REREAD_BUSY", 0.05):
            for token in sent:
                self.send(token)
            end = time.time() + 5
            while server.AGENT_READS.waiting() and time.time() < end:
                time.sleep(0.02)

    def test_reports_close_together_are_read_in_one_pass(self):
        calls = []
        self.reread(lambda name, why, args=(): calls.append(args) or True, "192.168.1.61", "192.168.1.62", "192.168.1.63")
        self.assertEqual(calls, [("--only", "192.168.1.61,192.168.1.62,192.168.1.63", "--agent")])

    def test_report_received_during_a_reading_is_not_lost(self):
        calls = []
        self.reread(lambda name, why, args=(): calls.append(args) or len(calls) > 2, "192.168.1.61")   # busy twice, then free
        self.assertEqual(calls, [("--only", "192.168.1.61", "--agent")] * 3)

    def test_verifier_une_machine_lue_par_son_agent(self):
        from msv.machines import machines_admin
        token, info = self.create()
        m = {"name": "Gamer32", "os": "windows", "ssh": None}
        lines, failed = machines_admin._check_agent("192.168.1.60", m, common.agents_store())
        self.assertEqual(failed, 1)
        self.assertIn("aucun relevé reçu", lines[0])
        self.send(token)
        lines, failed = machines_admin._check_agent("192.168.1.60", m, common.agents_store())
        self.assertEqual((failed, lines[0].startswith("✓ Gamer32 : agent actif")), (0, True))
        self.assertEqual(machines_admin._check_agent("192.168.1.99", m, common.agents_store()), ([], 0))  # pas d'agent pour cette IP

    def test_sante_relue_quand_le_niveau_change(self):
        calls, chains = [], []
        old = (server.run_task, server.enabled, server.run_chain)
        server.run_task, server.enabled, server.run_chain = (lambda name, why, args=(): calls.append((why, args)) or True), (lambda name: True), (lambda names, why: chains.append(why))
        try:
            token, _ = self.create()
            self.send(token)                       # premier relevé
            self.send(token)                       # même niveau : rien
            bad = {**REPORT, "data": {**DATA, "disks": [{"m": "C:", "s": 500e9, "f": 10e9}]}}
            self.send(token, bad)                  # disque à 98 % : critique
            self.send(token, bad)                  # toujours critique : rien
            self.send(token)                       # retour à la normale
            self.send(token, {**REPORT, "version": "9"})   # agent réinstallé dans une autre version : la collecte est relancée
        finally:
            server.run_task, server.enabled, server.run_chain = old
        self.assertEqual(len(chains), 2)           # premier relevé, puis changement de version (pas à chaque relevé)
        self.assertIn("version 9", chains[1])
        self.assertEqual({args for _, args in calls}, {("--only", "192.168.1.60", "--agent")})   # never a full pass, even when the level changes
        self.assertEqual(len(calls), 6)
        moved = [why for why, _ in calls if "→" in why]
        self.assertEqual(len(moved), 3)            # the reason names the first report and each change of level
        self.assertIn("ok → crit", moved[1])
        self.assertIn("crit → ok", moved[2])

    def test_systeme_et_ports_du_releve(self):
        data = {**DATA, "os": {"n": "Microsoft Windows 11 Professionnel", "v": "10.0.26100", "b": "26100", "h": "GAMER32"},
                "boot": "2026-10-10T08:00:00.0000000Z",
                "ports": [{"p": 445, "a": "0.0.0.0", "n": "System"}, {"p": 8080, "a": "127.0.0.1", "n": "node"},
                          {"p": 8080, "a": "0.0.0.0", "n": "node"}, {"p": 135, "a": "0.0.0.0", "n": "svchost"},
                          {"p": 2869, "a": "::", "n": "System"}, {"p": 5357, "a": "::", "n": "System"},
                          {"p": 49670, "a": "0.0.0.0", "n": "lsass"}, {"p": 32400, "a": "::", "n": "Plex Media Server"}, {"p": "x"}]}
        rep = {**REPORT, "data": data}
        self.assertEqual(agents.ports_of(rep), {445: {"name": "System", "lan": True, "addr": "0.0.0.0"}, 8080: {"name": "node", "lan": True, "addr": "0.0.0.0"},
                                               32400: {"name": "Plex Media Server", "lan": True, "addr": "::"}})
        s = agents.system_of(rep)
        self.assertEqual((s["os"], s["kernel"]), ("Microsoft Windows 11 Professionnel 24H2", "10.0.26100 (build 26100)"))
        self.assertGreater(s["uptime_s"], 0)
        self.assertEqual(agents.ports_of({}), {})
        self.assertIsNone(agents.system_of({"data": DATA}))
        h = health.parse_windows(data)
        self.assertEqual(h["system"]["build"], "26100")

    def test_materiel_du_releve(self):
        hw = {"m": "Dell Inc.", "mo": "OptiPlex 7090", "bios": "1.12.0", "cpu": "Intel(R) Core(TM) i7", "cc": 8, "cl": 16, "ram": 31.8,
              "dom": "WORKGROUP: HOME", "wu": "2026-10-01",
              "gpu": {"n": "NVIDIA GeForce", "r": "1920x1080"},  # un seul élément : objet et non liste
              "net": [{"n": "Ethernet", "ip": "192.168.1.60"}, {"n": "VPN", "ip": "10.0.0.5"}, {"n": "Mauvaise", "ip": "fe80::1"}]}
        rep = {**REPORT, "data": {**DATA, "hw": hw}}
        h = agents.hardware_of(rep)
        self.assertEqual((h["maker"], h["model"], h["bios"], h["cores"], h["threads"], h["ram_gb"]),
                         ("Dell Inc.", "OptiPlex 7090", "1.12.0", 8, 16, 31.8))
        self.assertEqual(h["gpu"], [{"name": "NVIDIA GeForce", "res": "1920x1080"}])
        self.assertEqual([n["ip"] for n in h["net"]], ["192.168.1.60", "10.0.0.5"])  # IPv6 écartée
        self.assertEqual(health.parse_windows({**DATA, "hw": hw})["hardware"], h)
        self.assertEqual(h["last_update"], "2026-10-01")

    def test_materiel_tolerant(self):
        self.assertIsNone(agents.hardware_of(None))
        self.assertIsNone(agents.hardware_of({"data": DATA}))
        self.assertIsNone(agents.hardware_of({"data": {"hw": "n'importe quoi"}}))
        self.assertIsNone(agents.hardware_of({"data": {"hw": {}}}))
        h = agents.hardware_of({"data": {"hw": {"mo": "PC", "ram": "x", "cc": -1, "gpu": [1, None, {"r": "1x1"}], "net": ["a", {"n": "x"}]}}})
        self.assertEqual((h["model"], h["ram_gb"], h["cores"], h["gpu"], h["net"]), ("PC", None, None, [], []))
        self.assertIsNone(health.parse_windows(DATA)["hardware"])

    def test_services_windows_arretes_normalement_ignores(self):
        svc = [{"n": "Panne", "d": "Vraie panne", "e": 1067, "t": False},
               {"n": "JamaisLance", "d": "Jamais démarré", "e": 1077, "t": False},
               {"n": "SurEvenement", "d": "Lancé sur événement", "e": 1, "t": True},
               {"n": "AncienAgent", "d": "Relevé sans t", "e": 2}, "illisible"]
        h = health.parse_windows({**DATA, "svc": svc})
        self.assertEqual([u["unit"] for u in h["systemd"]["failed"]], ["Panne", "AncienAgent"])
        self.assertEqual(health.systemd_level(h["systemd"]), "warn")

    def test_mise_a_jour_de_l_agent_automatique_ou_demandee(self):
        token, info = self.create()
        old = {**REPORT, "version": "1"}
        self.assertNotIn("update", self.send(token, old).json())                                   # rien demandé : jamais de mise à jour d'office
        self.assertFalse(info["auto_update"])
        self.assertTrue(self.c.post(BASE + f"/agents/{info['id']}/update", headers=self.h).json()["ok"])   # « Mettre à jour maintenant »
        upd = self.send(token, old).json()["update"]
        self.assertEqual((upd["version"], upd["path"]), (agents.VERSION, "/myservices/agent/agent.ps1"))
        self.assertEqual(upd["sha256"], agents.script_sha256())                                    # l'agent contrôlera l'empreinte avant de remplacer son fichier
        self.assertIn("update", self.send(token, old).json())                                      # demande gardée tant que l'agent est ancien
        self.assertNotIn("update", self.send(token, {**REPORT, "version": agents.VERSION}).json())  # à jour : rien, et la demande est classée
        self.assertNotIn("update", self.send(token, old).json())
        self.assertEqual(self.c.patch(BASE + f"/agents/{info['id']}", json={"auto_update": True}, headers=self.h).status_code, 200)
        self.assertIn("update", self.send(token, old).json())                                      # automatique : à chaque relevé d'un agent ancien
        self.assertNotIn("update", self.send(token, {**REPORT, "version": agents.VERSION}).json())
        self.assertTrue(next(a for a in self.c.get(BASE + "/agents", headers=self.h).json()["agents"] if a["id"] == info["id"])["auto_update"])

    def test_machine_that_refuses_updates_is_offered_nothing(self):
        token, info = self.create()
        listed = lambda: next(a for a in self.c.get(BASE + "/agents", headers=self.h).json()["agents"] if a["ip"] == info["ip"])  # noqa: E731
        ask = lambda: self.c.post(BASE + f"/agents/{listed()['id']}/update", headers=self.h)  # noqa: E731
        self.assertIsNone(listed()["updates"])                                      # nothing said before the first report
        old = {**REPORT, "version": "1"}
        self.send(token, old)
        self.assertTrue(listed()["updates"])                                        # an agent older than this choice accepts
        self.assertEqual(ask().status_code, 200)
        self.assertNotIn("update", self.send(token, {**old, "updates": False}).json())   # asked before the machine said no
        self.assertFalse(listed()["updates"])
        self.assertEqual(ask().status_code, 400)
        self.c.patch(BASE + f"/agents/{info['id']}", json={"auto_update": True}, headers=self.h)
        self.assertNotIn("update", self.send(token, {**old, "updates": False}).json())   # automatic: refused too
        self.assertFalse(listed()["update_stuck"])
        self.create()                                                               # a new command keeps what the machine said
        self.assertFalse(listed()["updates"])

    def test_code_of_the_command_exchanged_without_a_session(self):
        r = self.c.post(BASE + "/agents", json={"ip": "192.168.1.77", "name": "Coded"}, headers=self.h).json()
        self.assertNotIn("token", r)   # the code is all the page needs: the token is made on the machine's request, and shown to nobody
        got = self.anon.post(BASE + "/agent/enroll", json={"code": r["code"]})
        self.assertEqual(got.status_code, 200, got.text)
        self.assertEqual(self.send(got.json()["token"]).status_code, 200)
        self.assertEqual(self.anon.post(BASE + "/agent/enroll", json={"code": r["code"]}).status_code, 401)   # once
        with mock.patch.object(agents, "BAD_MAX", 1):
            self.assertEqual(self.anon.post(BASE + "/agent/enroll", json={"code": "msv_code_guess"}).status_code, 429)

    def test_code_of_the_command_is_worth_nothing_after_an_hour(self):
        made = self.c.post(BASE + "/agents", json={"ip": "192.168.1.79", "name": "Late"}, headers=self.h).json()
        now = time.time()
        with mock.patch.object(agents.time, "time", return_value=now + 3700):
            self.assertEqual(self.anon.post(BASE + "/agent/enroll", json={"code": made["code"]}).status_code, 401)
        self.assertEqual(self.anon.post(BASE + "/agent/enroll", json={"code": made["code"]}).status_code, 200)

    def test_update_offered_but_not_taken_is_told(self):
        token, info = self.create()
        listed = lambda: next(a for a in self.c.get(BASE + "/agents", headers=self.h).json()["agents"] if a["id"] == info["id"])
        old = {**REPORT, "version": "1"}
        self.c.post(BASE + f"/agents/{info['id']}/update", headers=self.h)
        self.send(token, old)
        self.assertFalse(listed()["update_stuck"])                                  # just offered: it is applied after this report
        with common.AGENTS._db() as db:                                             # the first offer two intervals ago, the agent still old
            db.execute("UPDATE agents SET update_offered = update_offered - 2 * interval WHERE id = ?", (info["id"],))
        self.send(token, old)
        self.assertTrue(listed()["update_stuck"])
        self.send(token, {**REPORT, "version": agents.VERSION})
        self.assertFalse(listed()["update_stuck"])                                  # taken at last: nothing to tell, and the offer is cleared
        with common.AGENTS._db() as db:
            self.assertIsNone(db.execute("SELECT update_offered FROM agents WHERE id = ?", (info["id"],)).fetchone()[0])

    def test_mise_a_jour_reservee_a_une_session_admin_et_aux_agents_actifs(self):
        token, info = self.create()
        self.assertEqual(self.anon.post(BASE + f"/agents/{info['id']}/update").status_code, 401)
        self.assertEqual(self.anon.patch(BASE + f"/agents/{info['id']}", json={"auto_update": True}).status_code, 401)
        self.c.delete(BASE + f"/agents/{info['id']}", headers=self.h)
        self.assertEqual(self.c.post(BASE + f"/agents/{info['id']}/update", headers=self.h).status_code, 400)   # révoqué : rien à mettre à jour
        self.assertEqual(self.c.patch(BASE + f"/agents/{info['id']}", json={"auto_update": True}, headers=self.h).status_code, 400)

    def test_version_ancienne_signalee(self):
        token, info = self.create()
        self.send(token, {**REPORT, "version": "1"})
        a = next(x for x in self.c.get(BASE + "/agents", headers=self.h).json()["agents"] if x["id"] == info["id"])
        self.assertEqual((a["outdated"], a["latest_version"]), (True, agents.VERSION))

    def test_docker_et_services_du_pc(self):
        rep = {"data": {"dk": ["plex|plexinc/pms-docker|0.0.0.0:32400->32400/tcp, :::32400->32400/tcp|Up 2 hours|bridge", "|sans nom"],
                         "sv": [{"n": "AdGuardHome", "d": "AdGuard Home"}, {"n": "", "d": "x"}, "pas un objet"]}}
        c = agents.docker_of(rep)
        self.assertEqual([(x["name"], x["image"], x["ports"], x["network"]) for x in c], [("plex", "plexinc/pms-docker", [(32400, 32400)], "bridge")])
        self.assertEqual(agents.services_of(rep), [{"name": "AdGuardHome", "display": "AdGuard Home"}])
        self.assertIsNone(agents.docker_of({"data": {}}))                  # agent ancien ou Docker absent : on ne dit rien
        self.assertEqual(agents.docker_of({"data": {"dk": []}}), [])       # Docker présent, sans conteneur
        self.assertEqual(agents.services_of({"data": {}}), [])
        self.assertEqual(agents.docker_of({"data": {"dk": "seule|ligne|0.0.0.0:80->80/tcp|Up|bridge"}})[0]["ports"], [(80, 80)])   # PowerShell : un seul élément = texte

    def test_script_ascii_et_version(self):
        self.assertEqual(agents.VERSION, "25")
        self.assertEqual(agents.VERSION, agents.LINUX_VERSION)   # one number for both agents: never ask the user which is newer
        agents.script("agent.ps1").encode("ascii")

    def test_titres_de_mises_a_jour_au_format_powershell_5_1(self):
        # PowerShell 5.1 envoie parfois {"value": [...], "Count": n} (tableau relu d'un fichier JSON) ou des éléments non textuels
        for upd, want in (([ "KB1", "KB2" ], ["KB1", "KB2"]), ({"value": ["KB1", "KB2"], "Count": 2}, ["KB1", "KB2"]),
                          ([{"value": ["KB1", "KB2"], "Count": 2}], ["KB1", "KB2"]), ([{"Title": "KB9"}], ["KB9"]),
                          ("KB3", ["KB3"]), ([], []), (None, None), (7, None), ([None, " ", "KB4"], ["KB4"])):
            self.assertEqual(health._titles(upd), want, upd)
        h = health.parse_windows({**DATA, "upd": [{"value": ["Mise a jour A", "Mise a jour B"], "Count": 2}]})
        self.assertEqual(h["apt"]["sample"], ["Mise a jour A", "Mise a jour B"])
        self.assertEqual(h["apt"]["upgradable"], 2)

    def test_la_page_sante_ne_plante_pas_sur_un_releve_mal_forme(self):
        raw = {**DATA, "upd": [{"value": ["Mise a jour A"], "Count": 1}]}
        host = {"id": "pc", "name": "PC · 192.168.1.60", "os": "windows", "reachable": True, **health.parse_windows(raw)}
        host["level"] = health.host_level(host)
        self.assertIn("Mise a jour A", health.render_html({"timestamp": "2026-10-11T00:00:00+00:00", "hosts": [host], "overall_level": host["level"]}))

    def test_fraicheur(self):
        token, info = self.create()
        self.send(token)
        with common.agents_store()._db() as db:
            db.execute("UPDATE agents SET last_seen = ?", (time.time() - agents.FRESH_MULT * 900 - 5,))
        self.assertFalse(common.agents_store().fresh_reports()["192.168.1.60"]["fresh"])
        self.assertEqual(common.agents_store().listing()[0]["state"], "silencieux")


if __name__ == "__main__":
    unittest.main()
