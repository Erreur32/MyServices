"""Two-factor sign-in (msv/core/totp.py, auth.Store, routes): RFC 6238 codes, drift and replay, recovery codes spent once, the sign-in
that asks for the code, the profile routes (password asked again, never an API token), an admin's reset.
  To run in the image (FastAPI, cryptography): python3 -m unittest discover -s tests
"""
import base64
import contextlib
import io
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.core import totp  # noqa: E402

try:
    from fastapi.testclient import TestClient
    from msv.api import api, common, server
    from msv.core import app_user, auth, tokens
    with mock.patch.object(app_user, "drop_root"):   # it would start the whole test run again as the app's account
        from msv.tools import manage
except ImportError:
    api = None

RFC_KEY = base64.b32encode(b"12345678901234567890").decode()   # the seed of RFC 6238 appendix B (SHA-1), in base32
PW = "un mot de passe long"
BASE = "/myservices/api/v1"


class Codes(unittest.TestCase):
    def test_rfc_vectors(self):
        for t, full in ((59, "94287082"), (1111111109, "07081804"), (1234567890, "89005924"), (2000000000, "69279037")):
            self.assertEqual(totp.code_at(RFC_KEY, t // 30), full[-6:], t)

    def test_drift_and_replay(self):
        now = 1_700_000_000
        step = int(now // 30)
        self.assertEqual(totp.match(RFC_KEY, totp.code_at(RFC_KEY, step), 0, now), step)
        self.assertEqual(totp.match(RFC_KEY, totp.code_at(RFC_KEY, step - 1), 0, now), step - 1)   # a clock 30 s late
        self.assertIsNone(totp.match(RFC_KEY, totp.code_at(RFC_KEY, step - 2), 0, now))
        self.assertIsNone(totp.match(RFC_KEY, totp.code_at(RFC_KEY, step), step, now))   # already used
        self.assertEqual(totp.match(RFC_KEY, totp.code_at(RFC_KEY, step)[:3] + " " + totp.code_at(RFC_KEY, step)[3:], 0, now), step)
        for bad in (None, "", "12345", "abcdef", "1234567"):
            self.assertIsNone(totp.match(RFC_KEY, bad, 0, now), bad)

    def test_uri_and_recovery_codes(self):
        u = totp.uri("ABC", "jo")
        self.assertTrue(u.startswith("otpauth://totp/MyServices:jo?"))
        self.assertIn("secret=ABC", u)
        codes = totp.recovery_codes()
        self.assertEqual(len(set(codes)), totp.RECOVERY_COUNT)
        self.assertRegex(codes[0], r"^[a-z2-9]{4}-[a-z2-9]{4}$")
        self.assertEqual(totp.recovery_hash("ABCD-efgh"), totp.recovery_hash("abcd efgh"))


@unittest.skipIf(api is None, "FastAPI absent: run in the image")
class SignIn(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.env = os.environ.get("MYSERVICES_SECRET_KEY")
        os.environ["MYSERVICES_SECRET_KEY"] = str(d / "secret.key")
        server.STATIC = server.WEB = d
        common.AUTH = True
        common.STORE = auth.Store(d / "myservices.db")
        common.TOKENS = tokens.Tokens(d / "myservices.db")
        common.STORE.create_user("jo", PW, "admin")
        common.STORE.create_user("max", PW, "admin")
        self.c = TestClient(api.app, client=("192.168.1.50", 50000))

    def tearDown(self):
        if self.env is None:
            os.environ.pop("MYSERVICES_SECRET_KEY", None)
        else:
            os.environ["MYSERVICES_SECRET_KEY"] = self.env
        self.tmp.cleanup()

    def sign_in(self, client, user="jo", otp=None):
        body = {"username": user, "password": PW, **({"otp": otp} if otp else {})}
        r = client.post(BASE + "/login", json=body)
        if r.status_code == 200:
            client.headers["X-CSRF-Token"] = client.cookies["ms_csrf"]
        return r

    def turn_on(self) -> tuple[str, list[str]]:
        self.sign_in(self.c)
        self.assertEqual(self.c.post(BASE + "/me/otp/setup", json={"password": "faux"}).status_code, 401)
        secret = self.c.post(BASE + "/me/otp/setup", json={"password": PW}).json()["secret"]
        self.assertEqual(self.c.post(BASE + "/me/otp/enable", json={"code": "000000"}).status_code, 400)
        step = int(time.time() // 30)
        r = self.c.post(BASE + "/me/otp/enable", json={"code": totp.code_at(secret, step)})
        self.assertEqual(r.status_code, 200)
        return secret, r.json()["recovery"]

    def test_secret_sealed_in_the_database(self):
        secret, _ = self.turn_on()
        with common.STORE._db() as db:
            stored = db.execute("SELECT otp_secret FROM users WHERE username = 'jo'").fetchone()[0]
        self.assertTrue(stored.startswith("enc:v1:"))
        self.assertNotIn(secret, stored)

    def test_sign_in_asks_for_the_code(self):
        secret, recovery = self.turn_on()
        other = TestClient(api.app, client=("192.168.1.60", 50000))
        r = self.sign_in(other)
        self.assertEqual((r.status_code, r.json().get("otp")), (401, True))
        self.assertNotIn("ms_session", r.cookies)
        self.assertEqual(self.sign_in(other, otp="123456").status_code, 401)
        nxt = totp.code_at(secret, int(time.time() // 30) + 1)   # the step after the one used to turn it on
        self.assertEqual(self.sign_in(other, otp=nxt).status_code, 200)
        third = TestClient(api.app, client=("192.168.1.61", 50000))
        self.assertEqual(self.sign_in(third, otp=nxt).status_code, 401)   # the same code twice: refused
        self.assertEqual(self.sign_in(third, otp=recovery[0].upper()).status_code, 200)
        fourth = TestClient(api.app, client=("192.168.1.62", 50000))
        self.assertEqual(self.sign_in(fourth, otp=recovery[0]).status_code, 401)   # a recovery code is spent once
        self.assertEqual(self.c.get(BASE + "/me/otp").json(), {"on": True, "pending": False, "recovery_left": 9})

    def test_lost_secret_key_leaves_recovery_codes(self):
        from cryptography.fernet import Fernet
        secret, recovery = self.turn_on()
        Path(os.environ["MYSERVICES_SECRET_KEY"]).write_bytes(Fernet.generate_key())   # data/ restored next to another key
        other = TestClient(api.app, client=("192.168.1.64", 50000))
        self.assertEqual(self.sign_in(other, otp=totp.code_at(secret, int(time.time() // 30) + 1)).status_code, 401)   # refused, no crash
        self.assertEqual(self.sign_in(other, otp=recovery[2]).status_code, 200)

    def test_lost_secret_key_is_said_once_the_password_is_right(self):
        self.turn_on()
        with mock.patch.object(totp, "readable", return_value=None):
            r = self.sign_in(self.c, otp="123456")
            self.assertEqual(r.status_code, 401)
            self.assertIn("code de secours", r.json()["error"])
            wrong = self.c.post(BASE + "/login", json={"username": "jo", "password": "faux faux faux", "otp": "123456"}).json()["error"]
            self.assertNotIn("code de secours", wrong)

    def test_admin_reset_closes_the_sessions(self):
        self.turn_on()
        self.assertEqual(self.c.get(BASE + "/me").status_code, 200)
        admin = TestClient(api.app, client=("192.168.1.64", 50000))
        self.sign_in(admin, user="max")
        self.assertEqual(admin.post(BASE + "/users/jo/otp/reset").status_code, 200)
        self.assertEqual(self.c.get(BASE + "/me").status_code, 401)

    def test_turn_off_needs_password_and_code(self):
        _, recovery = self.turn_on()
        self.assertEqual(self.c.post(BASE + "/me/otp/disable", json={"password": PW, "code": "999999"}).status_code, 401)
        self.assertEqual(self.c.post(BASE + "/me/otp/disable", json={"password": PW, "code": recovery[1]}).status_code, 200)
        self.assertFalse(self.c.get(BASE + "/me/otp").json()["on"])
        self.assertEqual(self.sign_in(TestClient(api.app, client=("192.168.1.63", 50000))).status_code, 200)

    def test_new_recovery_codes_replace_the_old(self):
        _, recovery = self.turn_on()
        r = self.c.post(BASE + "/me/otp/recovery", json={"password": PW, "code": recovery[2]})
        self.assertEqual(r.status_code, 200)
        self.assertNotIn(recovery[3], r.json()["recovery"])
        self.assertFalse(common.STORE.otp_check("jo", recovery[3], "192.168.1.50"))

    def test_admin_resets_another_account_only(self):
        self.turn_on()
        admin = TestClient(api.app, client=("192.168.1.64", 50000))
        self.sign_in(admin, user="max")
        self.assertEqual(admin.post(BASE + "/users/jo/otp/reset").status_code, 200)
        self.assertFalse(common.STORE.otp_status("jo")["on"])
        self.assertEqual(admin.post(BASE + "/users/max/otp/reset").status_code, 400)   # never on one's own account
        self.assertIn("otp", common.STORE.users()[0])

    def test_api_token_cannot_touch_it(self):
        raw, _ = common.TOKENS.create("api", "script", "admin", 30, "jo")
        r = TestClient(api.app, client=("192.168.1.65", 50000)).get(BASE + "/me/otp", headers={"Authorization": "Bearer " + raw})
        self.assertIn(r.status_code, (400, 401, 403))

    def test_turning_on_signs_out_the_other_browsers(self):
        other = TestClient(api.app, client=("192.168.1.67", 50000))
        self.sign_in(other)
        self.turn_on()
        self.assertEqual(other.get(BASE + "/me").status_code, 401)   # opened with the password alone
        self.assertEqual(self.c.get(BASE + "/me").status_code, 200)

    def test_wrong_codes_in_the_profile_lock_like_the_sign_in(self):
        for path in ("disable", "recovery"):
            with self.subTest(path):
                self.c = TestClient(api.app, client=(f"192.168.1.{70 + len(path)}", 50000))
                common.STORE.otp_off("jo")
                _, recovery = self.turn_on()
                for _ in range(10):
                    self.c.post(f"{BASE}/me/otp/{path}", json={"password": PW, "code": "wrong"})
                right = self.c.post(f"{BASE}/me/otp/{path}", json={"password": PW, "code": recovery[0]})
                self.assertEqual(right.status_code, 429)   # even the right code now waits

    def test_right_password_without_the_code_is_in_the_journal(self):
        self.turn_on()
        self.sign_in(TestClient(api.app, client=("192.168.1.69", 50000)))
        journal = self.c.get(BASE + "/audit").json()["audit"]
        self.assertIn(("mot de passe bon, code attendu", "jo", "192.168.1.69"), [(a["action"], a["username"], a["ip"]) for a in journal])

    def command(self, *args) -> int:
        """`python3 -m msv.tools.manage <args>` on the database of the test."""
        with mock.patch.object(manage, "DB", Path(self.tmp.name) / "myservices.db"), mock.patch.object(sys, "argv", ["manage", *args]), \
                contextlib.redirect_stdout(io.StringIO()):
            return manage.main()

    def test_command_line_lets_a_locked_out_admin_back_in(self):
        self.turn_on()
        self.assertEqual(self.command("otp-off", "jo"), 0)
        self.assertEqual(self.c.get(BASE + "/me").status_code, 401)   # sessions closed
        self.assertEqual(self.sign_in(TestClient(api.app, client=("192.168.1.66", 50000))).status_code, 200)   # the password alone
        self.assertIn(("double authentification coupée", "jo"), [(a["action"], a["detail"]) for a in common.STORE.audit_log(10)])


if __name__ == "__main__":
    unittest.main()
