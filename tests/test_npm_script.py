"""NPM : modes de lecture (API directe, API par SSH, script npm-api.sh), script lancé par SSH, conseils sur son chemin et passage
à l'API avec le compte de npm-api.conf, sur de faux « ssh » et « sh ».

  python3 -m unittest discover -s tests
"""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import connectors  # noqa: E402
from msv.remote import npmapi  # noqa: E402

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

NPM = connectors.TYPES["npm"]


class ByAgent(unittest.TestCase):
    INST = {"name": "vps", "agent": "203.0.113.7"}

    def fetch(self, rep):
        with mock.patch("msv.machines.agent_reports.fresh_reports", return_value=rep):
            return npmapi.fetch(self.INST)

    @staticmethod
    def report(cmds):
        return {"203.0.113.7": {"fresh": True, "report": {"data": {"kind": "linux", "cmds": cmds}}}}

    def test_lists_of_the_report(self):
        cmds = {f"npm {opt}": [0, "[]"] for _, opt in npmapi.LISTS.values()}
        cmds["npm --host-list"] = [0, '[{"id": 1}]']
        got = self.fetch(self.report(cmds))
        self.assertEqual(got["hosts"], [{"id": 1}])
        self.assertEqual(set(got), set(npmapi.LISTS))

    def test_errors_say_why(self):
        with self.assertRaisesRegex(npmapi.NPMError, "relevé récent"):
            self.fetch({})
        nothing = self.report({})
        with self.assertRaisesRegex(npmapi.NPMError, "MSV_NPM"):
            self.fetch(nothing)
        bad = self.report({f"npm {opt}": [1, "sudo: a password is required"] for _, opt in npmapi.LISTS.values()})
        with self.assertRaisesRegex(npmapi.NPMError, "password is required"):
            self.fetch(bad)

    def test_mode_needs_only_the_address(self):
        self.assertEqual(NPM.mode_of({"agent": "203.0.113.7"}), "agent")
        self.assertEqual(NPM.validate({"agent": "203.0.113.7"}), [])


class Modes(unittest.TestCase):
    def test_trois_modes_declares_et_champs_connus(self):
        names = {f.name for f in NPM.fields}
        self.assertEqual([m["id"] for m in NPM.modes], ["direct", "ssh", "script", "agent"])
        for m in NPM.modes:
            self.assertTrue(set(m["fields"]) <= names and set(m["required"]) <= set(m["fields"]), m["id"])

    def test_mode_deduit_des_reglages(self):
        self.assertEqual(NPM.mode_of({"url": "http://x"}), "direct")
        self.assertEqual(NPM.mode_of({"url": "http://127.0.0.1:81", "ssh": "nas"}), "ssh")
        self.assertEqual(NPM.mode_of({"api": "/opt/npm-api/npm-api.sh", "ssh": "nas"}), "script")

    def test_validation_selon_le_mode(self):
        self.assertEqual(NPM.validate({"url": "http://x", "user": "a@b", "password": "p"}), [])
        self.assertEqual(NPM.validate({"api": "/opt/npm-api/npm-api.sh"}), [])
        self.assertEqual(NPM.validate({"api": "/opt/npm-api/npm-api.sh", "ssh": "nas"}), [])
        self.assertIn("« Mot de passe NPM » requis", NPM.validate({"url": "http://x", "user": "a@b"}))
        self.assertIn("« Mot de passe NPM » requis", NPM.validate({"url": "http://x", "user": "a@b", "ssh": "nas"}))  # mode SSH : même exigence
        self.assertEqual(len(NPM.validate({})), 3)  # mode direct : url, compte, mot de passe

    def test_script_on_its_way_out_and_direct_api_advised(self):
        self.assertEqual([m["id"] for m in NPM.modes if not m.get("legacy")], ["direct", "ssh"])
        self.assertEqual([m["id"] for m in NPM.modes if m.get("recommended")], ["direct"])

    def test_schema_expose_les_modes_a_la_page(self):
        from connectors import settings
        npm = next(t for t in settings.schema() if t["type"] == "npm")
        self.assertEqual([m["id"] for m in npm["modes"]], ["direct", "ssh", "script", "agent"])
        adguard = next(t for t in settings.schema() if t["type"] == "adguard")   # its agent, its API, or AdGuardHome.yaml over SSH
        self.assertEqual([m["id"] for m in adguard["modes"]], ["agent", "direct", "ssh"])
        self.assertTrue(all(not t["modes"] for t in settings.schema() if t["type"] not in ("npm", "adguard", "borgmatic")))


class ScriptParSsh(unittest.TestCase):
    def test_script_lance_sur_la_machine_et_pas_ici(self):
        seen = []

        def fake(argv, **kw):
            seen.append(argv)
            return mock.Mock(returncode=0, stdout="[]", stderr="")
        with mock.patch.object(npmapi.subprocess, "run", fake):
            npmapi._script("/home/u/npm-api/npm-api.sh", "--host-list", "nas")
            npmapi._script("/opt/npm-api/npm-api.sh", "--host-list")
        from msv.remote.sshmux import SSH_MUX
        n = 1 + len(SSH_MUX)
        self.assertEqual(seen[0][:n + 4], ["ssh", *SSH_MUX, "-o", "BatchMode=yes", "-o", "ConnectTimeout=5"])   # one shared connection per machine
        self.assertEqual(seen[0][n + 4], "nas")
        self.assertIn("--json --host-list", seen[0][n + 5])
        self.assertEqual(seen[1], ["/opt/npm-api/npm-api.sh", "--json", "--host-list"])

    def test_fetch_transmet_la_machine(self):
        with mock.patch.object(npmapi, "_script", return_value=[]) as sc:
            npmapi.fetch({"name": "n", "api": "/x/npm-api.sh", "ssh": "nas"})
        self.assertTrue(all(c.args[2] == "nas" for c in sc.call_args_list))


class FirstRun(unittest.TestCase):
    """npm-api.sh v3.7.2 without a valid token (first run after its install) writes its progress on stdout, before the JSON, with code 0."""
    INST = {"name": "lan", "api": "/opt/npm-api/npm-api.sh", "ssh": "nas"}
    PREAMBLE = ("\n \U0001f504 \x1b[93mGenerating a new API token...\x1b[0m\n \u2705 \x1b[32mNew token successfully generated and stored.\x1b[0m\n"
                " \U0001f4c5 Token expiry date: \x1b[93m2027-12-01T00:00:00Z\x1b[0m\n")   # recorded from the real script

    def fetch(self, *outputs, code=0):
        runs = [mock.Mock(returncode=code, stdout=o, stderr="") for o in outputs]
        with mock.patch.object(npmapi.subprocess, "run", side_effect=runs):
            return npmapi.fetch(self.INST)

    def test_new_token_message_does_not_hide_the_hosts(self):
        got = self.fetch(self.PREAMBLE + '[\n  {\n    "id": 1\n  }\n]\n', "[]", "[]", "[]", "[]")
        self.assertEqual(got["hosts"], [{"id": 1}])

    def test_unreadable_answer_does_not_show_the_configuration_of_the_sites(self):
        with self.assertRaises(npmapi.NPMError) as e:
            self.fetch('[ { "id": 1, "advanced_config": "proxy_set_header X-Key factice;" ')
        self.assertNotIn("factice", str(e.exception))
        self.assertIn("--host-list", str(e.exception))

    def test_refused_login_keeps_its_reason(self):
        with self.assertRaisesRegex(npmapi.NPMError, "Status: 401"):
            self.fetch("\n \u274c \x1b[31mFailed to generate temporary token. Status: 401\x1b[0m\n", code=1)


class Conseils(unittest.TestCase):
    def tips(self, out, code=0, ssh="nas", path="/home/u/npm-api/npm-api.sh"):
        with mock.patch.object(npmapi, "_run_remote", return_value=(code, out)):
            return npmapi.check_script(path, ssh)

    def levels(self, tips):
        return [t["level"] for t in tips]

    def test_tout_est_la(self):
        t = self.tips('EXEC\nCONF\nCURL\nJQ\nNGINX_IP="127.0.0.1"\nNGINX_PORT="81"\nAPI_USER="admin@x"')
        self.assertEqual(self.levels(t), ["ok"] * 5)
        self.assertIn("NPM 127.0.0.1:81, compte admin@x", t[-1]["text"])
        self.assertIn("sur nas", t[0]["text"])

    def test_pas_de_mot_de_passe_dans_les_conseils(self):
        t = self.tips('EXEC\nCONF\nCURL\nJQ\nAPI_USER="a"\nAPI_PASS="secret-factice"')
        self.assertNotIn("secret-factice", str(t))

    def test_script_introuvable_dans_le_conteneur_explique_quoi_faire(self):
        t = self.tips("MISSING", ssh=None, path="/opt/npm-api/npm-api.sh")
        self.assertEqual(self.levels(t), ["bad"])
        self.assertIn("conteneur", t[0]["text"])

    def test_introuvable_sur_la_machine(self):
        t = self.tips("MISSING")
        self.assertIn("corrigez le chemin", t[0]["text"])

    def test_non_executable_conf_et_outils_manquants(self):
        self.assertIn("chmod +x", self.tips("NOEXEC")[0]["text"])
        t = self.tips("EXEC\nCURL")
        self.assertEqual(self.levels(t), ["ok", "warn", "ok", "bad"])
        self.assertIn("jq absent", t[3]["text"])

    def test_machine_injoignable(self):
        t = self.tips("ssh: connect to host x port 22: Connection refused", code=255)
        self.assertEqual(self.levels(t), ["bad"])
        self.assertIn("injoignable", t[0]["text"])

    def test_chemin_refuse(self):
        for bad in ("", "/opt/x/autre.sh", "/opt/npm-api/npm-api.sh; rm -rf /", "/opt/ npm-api.sh"):
            self.assertEqual(self.levels(npmapi.check_script(bad, "nas")), ["bad"], bad)


class ToTheApi(unittest.TestCase):
    """« Move to the direct API »: the account of npm-api.conf is taken over, and nothing changes unless NPM answers."""
    CONF = "NGINX_IP='127.0.0.1'\nNGINX_PORT=\"8090\"\nAPI_USER='a@example.test'  # account\nAPI_PASS='fac'\\''tice'\n"

    def setUp(self):
        import json
        import tempfile
        from connectors import settings
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.file = Path(d.name) / "config.json"
        self.file.write_text(json.dumps({"npm": [{"name": "lan", "ssh": "nas", "api": "/opt/npm-api/npm-api.sh", "ip": "192.168.1.9"}]}), encoding="utf-8")
        for target, value in ((settings, {"config_file": lambda: self.file}),):
            for name, v in value.items():
                p = mock.patch.object(target, name, v)
                p.start()
                self.addCleanup(p.stop)
        p = mock.patch("msv.machines.machines_admin.aliases", return_value=[{"alias": "nas", "host": "nas.lan", "ip": "192.168.1.20"}])
        p.start()
        self.addCleanup(p.stop)
        self.settings = settings

    def move(self, answers, conf=CONF, code=0):
        """answers(inst) says whether NPM can be read this way."""
        def request(inst, path, body=None, token=None):
            if not answers(inst):
                raise npmapi.NPMError("NPM lan : injoignable")
            return {"token": "t"} if body else []
        with mock.patch.object(npmapi, "_run_remote", return_value=(code, conf)), mock.patch.object(npmapi, "_request", request), \
                mock.patch.object(NPM, "version", return_value="2.13.0"):
            return self.settings.npm_to_api("lan")

    def test_direct_api_with_the_account_of_the_script(self):
        self.assertEqual(self.move(lambda i: not i.get("ssh"))["mode"], "direct")
        got = self.settings.get("npm", "lan", plain=True)
        self.assertEqual(got, {"name": "lan", "type": "npm", "url": "http://192.168.1.20:8090", "user": "a@example.test", "password": "fac'tice", "ip": "192.168.1.9"})
        self.assertNotIn("tice", self.file.read_text(encoding="utf-8"))   # encrypted, as any password typed in the form

    def test_port_closed_to_the_network_goes_through_ssh(self):
        self.assertEqual(self.move(lambda i: i.get("ssh"))["mode"], "ssh")
        got = self.settings.get("npm", "lan", plain=True)
        self.assertEqual((got["url"], got["ssh"], "api" in got), ("http://127.0.0.1:8090", "nas", False))

    def test_nothing_changes_when_npm_does_not_answer(self):
        before = self.file.read_text(encoding="utf-8")
        with self.assertRaisesRegex(self.settings.SettingsError, "injoignable"):
            self.move(lambda i: False)
        self.assertEqual(self.file.read_text(encoding="utf-8"), before)

    def test_unreadable_conf_says_what_to_do_and_never_the_password(self):
        for conf, code in (("", 0), ("API_PASS='tice'\n", 0), ("API_PASS='tice'\n", 1)):
            with self.assertRaises(self.settings.SettingsError) as e:
                self.move(lambda i: True, conf, code)
            self.assertIn("npm-api.conf", str(e.exception))
            self.assertNotIn("tice", str(e.exception))


class ReglagesEtRoutes(unittest.TestCase):
    def test_alias_inconnu_refuse(self):
        from connectors import settings
        with mock.patch("msv.machines.machines_admin.aliases", return_value=[{"alias": "nas"}]):
            with self.assertRaises(settings.SettingsError):
                settings.npm_script_check("/x/npm-api.sh", "pirate.example")
            with mock.patch.object(npmapi, "check_script", return_value=[{"level": "ok", "text": "ok"}]) as ck:
                self.assertTrue(settings.npm_script_check("/x/npm-api.sh", "nas")["ok"])
                self.assertEqual(ck.call_args.args[1], "nas")
                settings.npm_script_check("/x/npm-api.sh", "")
                self.assertIsNone(ck.call_args.args[1])  # vide = dans le conteneur


@unittest.skipIf(api is None, "FastAPI absent : tests à lancer dans l'image")
class Droits(unittest.TestCase):
    def test_bascule_refusee_a_un_jeton_d_api_meme_admin(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            server.STATIC = server.WEB = Path(d)
            common.AUTH = True
            common.STORE = auth.Store(Path(d) / "myservices.db")
            common.TOKENS = tokens.Tokens(Path(d) / "myservices.db")
            common.STORE.create_user("admin", "un mot de passe long", "admin")
            c = TestClient(api.app, client=("192.168.1.50", 50000))
            c.post("/myservices/api/v1/login", json={"username": "admin", "password": "un mot de passe long"})
            raw, _ = common.TOKENS.create("api", "ci", "admin", 30, "admin")
            body = {"name": "lan"}
            url = "/myservices/api/v1/connectors/settings/npm/script/to-api"
            r = TestClient(api.app, client=("192.168.1.51", 50000)).post(url, json=body, headers={"Authorization": f"Bearer {raw}"})
            self.assertEqual(r.status_code, 403)
            self.assertIn("session requise", r.text)
            r = c.post(url, json={}, headers={"X-CSRF-Token": c.cookies["ms_csrf"]})  # corps incomplet
            self.assertEqual(r.status_code, 422)


if __name__ == "__main__":
    unittest.main()
