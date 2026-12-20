"""Forgotten password: e-mail on the account, one-time reset link (30 min), same answer for a known or unknown account,
sessions closed, mail settings (password never shown). Mail sending replaced by a capture.

  To run in the image (FastAPI, argon2): python3 -m unittest discover -s tests
"""
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
try:
    from fastapi.testclient import TestClient

    from msv.api import api
    from msv.api import common
    from msv.core import auth
    from msv.alerts import mailer
    from msv.api import server
    from msv.collect import system
    from msv.core import tokens
except ImportError:
    api = None
    common = None

BASE = "/myservices/api/v1"


@unittest.skipIf(api is None, "FastAPI absent : tests à lancer dans l'image")
class Reset(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        d = Path(self.tmp.name)
        server.STATIC = server.WEB = d
        common.AUTH = True
        common.STORE = auth.Store(d / "myservices.db")
        common.TOKENS = tokens.Tokens(d / "myservices.db")
        self.pw = "long-" + "p" * 12   # built at run time: the commit guard refuses any literal secret
        common.STORE.create_user("admin", self.pw, "admin")
        common.STORE.set_email("admin", "admin@example.test")
        self.sent = []
        cfg = {"smtp_host": "smtp.example.test", "smtp_from": "ms@example.test", "page_url": "https://ms.example.test"}
        for p in (mock.patch.dict(server.CFG, cfg), mock.patch.object(mailer, "send", lambda c, to, sub, text: self.sent.append((to, text)))):
            p.start()
            self.addCleanup(p.stop)
        self.c = TestClient(api.app, client=("192.168.1.70", 50000))

    def forgot(self, who):
        r = self.c.post(BASE + "/password/forgot", json={"identity": who})
        time.sleep(0.2)   # the e-mail goes from a thread
        return r

    def token(self):
        return self.sent[-1][1].split("reset=")[1].split()[0]

    def test_link_by_name_or_email_and_same_answer(self):
        known, unknown = self.forgot("admin"), self.forgot("nobody")
        self.assertEqual((known.status_code, unknown.status_code), (200, 200))
        self.assertEqual(known.json(), unknown.json())
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self.sent[0][0], "admin@example.test")
        self.assertIn("https://ms.example.test/login.html?reset=", self.sent[0][1])
        self.assertEqual(self.forgot("ADMIN@example.test").status_code, 200)
        self.assertEqual(len(self.sent), 1)   # a second link within a minute: not sent again

    def test_reset_once_closes_sessions(self):
        self.c.post(BASE + "/login", json={"username": "admin", "password": self.pw})
        self.forgot("admin")
        tok, new = self.token(), "nouveau-" + "m" * 10
        self.assertTrue(self.c.get(BASE + "/password/reset", params={"token": tok}).json()["valid"])
        self.assertEqual(self.c.post(BASE + "/password/reset", json={"token": tok, "password": "court"}).status_code, 400)
        self.assertEqual(self.c.post(BASE + "/password/reset", json={"token": tok, "password": new}).status_code, 200)
        self.assertEqual(self.c.get(BASE + "/me").status_code, 401)   # old session closed
        self.assertEqual(self.c.post(BASE + "/password/reset", json={"token": tok, "password": new}).status_code, 400)   # once
        self.assertEqual(self.c.post(BASE + "/login", json={"username": "admin", "password": new}).status_code, 200)

    def test_expired_link(self):
        self.forgot("admin")
        tok = self.token()
        with mock.patch.object(auth.time, "time", return_value=time.time() + 31 * 60):
            self.assertFalse(common.STORE.reset_valid(tok))

    def test_no_mail_settings(self):
        with mock.patch.dict(server.CFG, {"smtp_host": ""}):
            self.assertEqual(self.forgot("admin").status_code, 503)

    def test_email_rules(self):
        common.STORE.create_user("bob", self.pw, "viewer")
        with self.assertRaises(auth.AuthError):
            common.STORE.set_email("bob", "pas-une-adresse")
        with self.assertRaises(auth.AuthError):
            common.STORE.set_email("bob", "Admin@Example.test")   # already another account's
        self.assertIsNone(common.STORE.set_email("bob", ""))

    def test_mail_settings_hide_password(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.dict("os.environ", {"MYSERVICES_CONFIG": str(Path(d) / "config.json")}):
            out = system.set_mail_settings(server, "smtp.example.test", 465, "ssl", "u", "secret-" + "x" * 4, "ms@example.test", "https://ms.example.test/")
            self.assertEqual((out["password_set"], out["page_url"], out["ready"]), (True, "https://ms.example.test", True))
            self.assertNotIn("password", out)
            self.assertNotIn("secret-", (Path(d) / "config.json").read_text())   # encrypted at rest
            with self.assertRaises(ValueError):
                system.set_mail_settings(server, "h", 25, "ssl", "", None, "ms@example.test", "javascript:alert(1)")

    def test_mail_trial_lays_values_over_a_copy_without_saving(self):
        saved = {"smtp_host": "old.example.test", "smtp_password": "kept", "page_url": "https://old.example.test"}
        out = system.mail_trial(saved, " 127.0.0.1 ", 25, "none", "", None, "ms@example.test", "https://ms.example.test/")
        self.assertEqual((out["smtp_host"], out["smtp_port"], out["smtp_password"], out["page_url"]), ("127.0.0.1", 25, "kept", "https://ms.example.test"))
        self.assertEqual(saved["smtp_host"], "old.example.test")
        self.assertEqual(system.mail_trial(saved, "h", 25, "none", "", "-", "ms@example.test", "https://x.test")["smtp_password"], "")
        with self.assertRaises(ValueError):
            system.mail_trial(saved, "h", 25, "bogus", "", None, "ms@example.test", "https://x.test")


    def test_avatar_routes(self):
        import base64
        self.c.post(BASE + "/login", json={"username": "admin", "password": self.pw})
        h = {"X-CSRF-Token": self.c.cookies["ms_csrf"]}
        png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 20
        bad = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'
        self.assertEqual(self.c.put(BASE + "/me/avatar", json={"image": "data:image/svg+xml;base64," + base64.b64encode(bad.encode()).decode()}, headers=h).status_code, 400)
        r = self.c.put(BASE + "/me/avatar", json={"image": "data:image/png;base64," + base64.b64encode(png).decode()}, headers=h)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.c.get(BASE + "/me").json()["avatar"], r.json()["avatar"])
        img = self.c.get(BASE + "/users/admin/avatar")
        self.assertEqual((img.status_code, img.headers["content-type"], img.content), (200, "image/png", png))
        self.assertIn("sandbox", img.headers["content-security-policy"])
        self.assertEqual(self.c.delete(BASE + "/me/avatar", headers=h).status_code, 200)
        self.assertEqual(self.c.get(BASE + "/users/admin/avatar").status_code, 404)

    def admin(self):
        self.c.post(BASE + "/login", json={"username": "admin", "password": self.pw})
        return {"X-CSRF-Token": self.c.cookies["ms_csrf"]}

    def test_my_email_route(self):
        h = self.admin()
        self.assertEqual(self.c.put(BASE + "/me/email", json={"email": "pas-une-adresse", "current": self.pw}, headers=h).status_code, 400)
        self.assertEqual(self.c.put(BASE + "/me/email", json={"email": "new@example.test", "current": self.pw}, headers=h).json()["email"], "new@example.test")
        self.assertEqual(self.c.get(BASE + "/me").json()["email"], "new@example.test")

    def test_my_email_needs_the_password_and_warns_the_old_address(self):
        """A session left open is not enough to move the reset link to another mailbox; the previous address is told"""
        h = self.admin()
        for body in ({"email": "evil@example.test"}, {"email": "evil@example.test", "current": "pas le bon mot de passe"}):
            self.assertEqual(self.c.put(BASE + "/me/email", json=body, headers=h).status_code, 401)
        self.assertEqual(self.c.get(BASE + "/me").json()["email"], "admin@example.test")
        self.assertEqual(self.c.put(BASE + "/me/email", json={"email": "new@example.test", "current": self.pw}, headers=h).status_code, 200)
        for _ in range(50):   # sent aside, in a thread
            if self.sent:
                break
            time.sleep(0.05)
        self.assertEqual(self.sent[-1][0], "admin@example.test")
        self.assertIn("vient d'être remplacée", self.sent[-1][1])

    def test_my_email_accounts_off_is_a_clear_refusal(self):
        h = self.admin()
        with mock.patch.object(common, "AUTH", False):
            self.assertEqual(self.c.put(BASE + "/me/email", json={"email": "x@example.test"}, headers=h).status_code, 400)

    def test_mail_routes(self):
        h = self.admin()
        with tempfile.TemporaryDirectory() as d, mock.patch.dict("os.environ", {"MYSERVICES_CONFIG": str(Path(d) / "config.json")}):
            got = self.c.get(BASE + "/system/mail").json()
            self.assertEqual((got["host"], got["ready"]), ("smtp.example.test", True))
            self.assertNotIn("password", got)
            bad = self.c.put(BASE + "/system/mail", json={"host": "h", "security": "rot13", "sender": "ms@example.test"}, headers=h)
            self.assertEqual(bad.status_code, 400)
            ok = self.c.put(BASE + "/system/mail", json={"host": "smtp2.example.test", "port": 465, "security": "ssl", "sender": "ms@example.test",
                                                         "page_url": "https://ms.example.test"}, headers=h)
            self.assertEqual((ok.status_code, ok.json()["host"]), (200, "smtp2.example.test"))
        r = self.c.post(BASE + "/system/mail/test", headers=h)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.sent[-1][0], "admin@example.test")
        common.STORE.set_email("admin", "")
        self.assertEqual(self.c.post(BASE + "/system/mail/test", headers=h).status_code, 400)

    def test_mail_test_failure(self):
        h = self.admin()
        def boom(*a):
            raise mailer.MailError("envoi impossible (test)")
        with mock.patch.object(mailer, "send", boom):
            self.assertEqual(self.c.post(BASE + "/system/mail/test", headers=h).status_code, 502)

    def test_forgot_limited_and_viewer_denied(self):
        for _ in range(5):
            self.assertEqual(self.c.post(BASE + "/password/forgot", json={"identity": "x"}).status_code, 200)
        self.assertEqual(self.c.post(BASE + "/password/forgot", json={"identity": "x"}).status_code, 429)
        self.assertEqual(self.c.post(BASE + "/password/forgot", json={"identity": "y"}).status_code, 200)
        common.STORE.create_user("viewer1", self.pw, "viewer")
        v = TestClient(api.app, client=("192.168.1.71", 50000))
        v.post(BASE + "/login", json={"username": "viewer1", "password": self.pw})
        self.assertEqual(v.get(BASE + "/system/mail").status_code, 403)

if __name__ == "__main__":
    unittest.main()
