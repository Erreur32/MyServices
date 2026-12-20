"""Failed sign-ins (auth.Store: counted per account and address, per address, per account) and the visitor's real address behind a declared
proxy (common.ip_of, MYSERVICES_TRUSTED_PROXIES).
  To run in the image (FastAPI, argon2): python3 -m unittest discover -s tests
"""
import contextlib
import io
import ipaddress
import os
import sqlite3
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
try:
    from fastapi.testclient import TestClient
    from msv.api import api, common, server
    from msv.collect import system
    from msv.core import auth
except ImportError:
    api = None

PW = "un mot de passe long"
BAD = "faux faux faux faux"
BASE = "/api/v1"
HOME = "192.168.1.20"


@unittest.skipIf(api is None, "FastAPI absent: run in the image")
class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        old = common.STORE
        self.addCleanup(setattr, common, "STORE", old)
        self.store = common.STORE = auth.Store(os.path.join(tmp.name, "t.db"))
        self.store.create_user("admin", PW, "admin")
        self.store.create_user("jo", PW, "viewer")

    def sign_in(self, user="admin", pw=PW, ip=HOME, headers=None) -> int:
        c = TestClient(api.app, client=(ip, 50000))
        return c.post(BASE + "/login", json={"username": user, "password": pw}, headers=headers or {}).status_code

    def fail(self, times: int, user="admin", ip=HOME) -> list[int]:
        return [self.sign_in(user, BAD, ip) for _ in range(times)]


class Limits(Base):
    def test_five_failures_stop_that_account_from_that_address_only(self):
        self.assertEqual(self.fail(5), [401] * 5)
        self.assertEqual(self.sign_in(), 429)                       # even with the right password
        self.assertEqual(self.sign_in("ADMIN"), 429)                # the same account, written otherwise
        self.assertEqual(self.sign_in("jo"), 200)                   # someone else behind the same proxy
        self.assertEqual(self.sign_in(ip="192.168.1.21"), 200)      # the same person elsewhere

    def test_twenty_failures_stop_an_address_whatever_the_account(self):
        self.assertEqual([self.fail(1, f"nom{i}")[0] for i in range(20)], [401] * 20)
        self.assertEqual(self.sign_in("jo"), 429)

    def test_a_hundred_failures_stop_an_account_from_everywhere(self):
        for i in range(25):
            self.fail(4, ip=f"192.168.2.{i + 1}")
        self.assertEqual(self.sign_in(ip="192.168.3.1"), 429)
        self.assertEqual(self.sign_in("jo", ip="192.168.3.1"), 200)

    def test_the_server_unlocks_an_account_not_the_addresses(self):
        for i in range(25):
            self.fail(4, ip=f"192.168.2.{i + 1}")
        for i in range(5):
            self.fail(4, f"nom{i}", "192.168.3.2")
        self.assertEqual(self.manage("unlock", "Admin"), 0)                  # however it is written
        self.assertEqual(self.sign_in(ip="192.168.3.1"), 200)
        self.assertEqual(self.sign_in(ip="192.168.3.2"), 429)                # an address that guesses stays out
        self.assertIn("compte débloqué", [a["action"] for a in self.store.audit_log(200)])
        with self.assertRaises(SystemExit):
            self.manage("unlock", "nobody")

    def manage(self, *args) -> int:
        """`python3 -m msv.tools.manage <args>` on the database of the test."""
        from msv.tools import manage
        with mock.patch.object(manage, "DB", self.store.path), mock.patch.object(sys, "argv", ["manage", *args]), contextlib.redirect_stdout(io.StringIO()):
            return manage.main()

    def test_signing_in_elsewhere_gives_no_new_guesses(self):
        """A viewer who signs in between two series of guesses on the admin account."""
        self.fail(4)
        self.assertEqual(self.sign_in("jo"), 200)
        self.assertEqual(self.fail(2), [401, 429])

    def test_a_sign_in_clears_its_account_never_the_address(self):
        self.fail(4)
        self.assertEqual(self.sign_in(), 200)
        self.assertEqual(self.fail(4), [401] * 4)      # the account starts again from zero
        self.assertEqual(self.sign_in(), 200)
        for i in range(12):
            self.fail(1, f"nom{i}")
        self.assertEqual(self.sign_in("jo"), 429)      # 4 + 4 + 12 for the address

    def test_the_block_lasts_fifteen_minutes(self):
        now = auth.time.time()
        with mock.patch.object(auth.time, "time", return_value=now):
            self.fail(5)
        with mock.patch.object(auth.time, "time", return_value=now + 14 * 60):
            self.assertEqual(self.sign_in(), 429)
        with mock.patch.object(auth.time, "time", return_value=now + 15 * 60 + 1):
            self.assertEqual(self.sign_in(), 200)

    def test_ipv6_is_counted_by_network(self):
        with mock.patch.object(server, "ALLOW", [ipaddress.ip_network("fd00::/8")]):
            for i in range(5):
                self.fail(1, ip=f"fd00:1:2:3::{i + 1}")
            self.assertEqual(self.sign_in(ip="fd00:1:2:3:ffff::9"), 429)
            self.assertEqual(self.sign_in(ip="fd00:1:2:4::1"), 200)

    def test_guesses_sent_together_are_counted_before_they_are_checked(self):
        gate, seen = threading.Barrier(5, timeout=20), []

        def slow(*_):
            gate.wait()   # five checks under way: none has failed yet
            raise auth.VerifyMismatchError

        def guess():
            try:
                seen.append(self.store.verify("admin", BAD, HOME))
            except auth.TooManyFailures:
                seen.append("blocked")
        with mock.patch.object(auth, "_ph", mock.Mock(verify=slow)):
            threads = [threading.Thread(target=guess) for _ in range(5)]
            for t in threads:
                t.start()
            for t in threads:
                t.join()
            guess()
        self.assertEqual(seen, [None] * 5 + ["blocked"])

    def test_the_count_survives_a_restart(self):
        self.fail(5)
        common.STORE = auth.Store(self.store.path)
        self.assertEqual(self.sign_in(), 429)


class RealAddress(Base):
    PROXY = "192.168.1.150"

    def setUp(self):
        super().setUp()
        self.enterContext(mock.patch.dict(server.CFG, {"trusted_proxies": self.PROXY}))

    def seen(self, forwarded: str | None, peer: str | None = None) -> str | None:
        """The address written in the journal for a sign-in; None when it was refused."""
        ok = self.sign_in(ip=peer or self.PROXY, headers={"X-Forwarded-For": forwarded} if forwarded is not None else {}) == 200
        return self.store.audit_log(1)[0]["ip"] if ok else None

    def test_read_from_the_right_up_to_the_first_unknown_hop(self):
        self.assertEqual(self.seen("192.168.1.20"), "192.168.1.20")
        self.assertEqual(self.seen("10.9.9.9, 192.168.1.20"), "192.168.1.20")                     # the left part comes from the visitor
        self.assertEqual(self.seen(f"10.9.9.9, 192.168.1.20, {self.PROXY}"), "192.168.1.20")      # two declared proxies in a row
        self.assertEqual(self.seen(None), self.PROXY)

    def test_never_read_from_an_undeclared_address(self):
        self.assertEqual(self.seen("10.9.9.9", peer="192.168.1.20"), "192.168.1.20")
        with mock.patch.dict(server.CFG, {"trusted_proxies": ""}):
            self.assertEqual(self.seen("10.9.9.9"), self.PROXY)

    def test_other_headers_are_ignored(self):
        self.sign_in(ip=self.PROXY, headers={"X-Forwarded-For": "192.168.1.20", "X-Real-IP": "10.9.9.9", "CF-Connecting-IP": "10.9.9.9"})
        self.assertEqual(self.store.audit_log(1)[0]["ip"], "192.168.1.20")

    def test_allowed_networks_stay_closed(self):
        self.assertEqual(self.sign_in(ip=self.PROXY, headers={"X-Forwarded-For": "8.8.8.8"}), 403)               # an outside visitor
        self.assertEqual(self.sign_in(ip=self.PROXY, headers={"X-Forwarded-For": "192.168.1.20, 8.8.8.8"}), 403)  # who pretends
        self.assertEqual(self.sign_in(ip=self.PROXY, headers={"X-Forwarded-For": "not an address"}), 403)
        with mock.patch.dict(server.CFG, {"trusted_proxies": "8.8.8.8"}):
            self.assertEqual(self.sign_in(ip="8.8.8.8", headers={"X-Forwarded-For": "192.168.1.20"}), 403)        # a proxy that is not allowed itself

    def test_visitors_behind_the_proxy_are_counted_apart(self):
        for i in range(20):
            self.sign_in(f"nom{i}", BAD, self.PROXY, {"X-Forwarded-For": "192.168.1.66"})
        self.assertEqual(self.sign_in(ip=self.PROXY, headers={"X-Forwarded-For": "192.168.1.66"}), 429)
        self.assertEqual(self.sign_in(ip=self.PROXY, headers={"X-Forwarded-For": "192.168.1.20"}), 200)

    def test_a_list_that_trusts_everyone_is_refused(self):
        self.assertEqual([str(n) for n in server.proxies(" 192.168.1.150 , 172.18.0.0/16,")], ["192.168.1.150/32", "172.18.0.0/16"])
        self.assertEqual(server.proxies(""), ())
        for everyone in ("0.0.0.0/0", "::/0"):
            with self.assertRaises(ValueError):
                server.proxies(everyone)

    def test_a_wrong_list_trusts_nobody(self):
        for wrong in ("0.0.0.0/0", "pas une adresse"):
            with mock.patch.dict(server.CFG, {"trusted_proxies": wrong}):
                self.assertEqual(self.seen("10.9.9.9"), self.PROXY)

    def test_cookies_are_secure_when_a_declared_proxy_says_https(self):
        def secure(ip, headers):
            r = TestClient(api.app, client=(ip, 50000)).post(BASE + "/login", json={"username": "jo", "password": PW}, headers=headers)
            return all("secure" in c.lower() for c in r.headers.get_list("set-cookie"))
        https = {"X-Forwarded-For": "192.168.1.20", "X-Forwarded-Proto": "https"}
        self.assertTrue(secure(self.PROXY, https))
        self.assertFalse(secure(self.PROXY, {**https, "X-Forwarded-Proto": "http"}))
        self.assertFalse(secure("192.168.1.20", https))                       # not a declared proxy
        self.assertFalse(secure("192.168.1.20", {}))                          # plain http on the local network still signs in
        with mock.patch.dict(server.CFG, {"cookie_secure": "1"}):
            self.assertTrue(secure("192.168.1.20", {}))


@unittest.skipIf(api is None, "FastAPI absent: run in the image")
class AgentReadsFailure(unittest.TestCase):
    def test_a_process_that_cannot_start_does_not_lose_the_machines(self):
        reads = server.AgentReads()
        with mock.patch.object(server, "enabled", return_value=True), mock.patch.object(reads, "_later") as later, \
                mock.patch.object(server, "run_task", side_effect=OSError("no memory")):
            reads.add("192.168.1.20", "why", at_once=True)
        self.assertTrue(reads.waiting())
        later.assert_called_once_with(server.REREAD_BUSY)


class ProxySettings(Base):
    """Settings › Accounts: the same two settings as the compose file, which wins."""
    PROXY = "192.168.1.150"

    def setUp(self):
        super().setUp()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.file = Path(tmp.name) / "config.json"
        self.enterContext(mock.patch.dict(server.CFG, {"trusted_proxies": "", "cookie_secure": ""}))
        self.enterContext(mock.patch.dict(os.environ, {"MYSERVICES_CONFIG": str(self.file)}))
        for name in ("MYSERVICES_TRUSTED_PROXIES", "MYSERVICES_COOKIE_SECURE"):
            os.environ.pop(name, None)

    def client(self, user="admin", **headers):
        """Signed in through the proxy; the session goes on over http in this test, so the cookies are given back by hand."""
        c = TestClient(api.app, client=(self.PROXY, 50000), headers={"X-Forwarded-For": "192.168.1.20", **headers})
        r = c.post(BASE + "/login", json={"username": user, "password": PW})
        self.assertEqual(r.status_code, 200)
        c.headers["X-CSRF-Token"] = r.cookies["ms_csrf"]
        return c

    def test_saved_applied_and_shown(self):
        c = self.client()
        got = c.get(BASE + "/security/proxy").json()
        self.assertEqual((got["peer"], got["visitor"], got["forwarded"], got["proxies"]), (self.PROXY, self.PROXY, True, ""))
        got = c.put(BASE + "/security/proxy", json={"proxies": f" {self.PROXY} ,172.18.0.0/16,"}).json()
        self.assertEqual((got["proxies"], got["visitor"]), (f"{self.PROXY}, 172.18.0.0/16", "192.168.1.20"))   # at once, no restart
        self.assertIn(self.PROXY, self.file.read_text())
        self.assertEqual(c.put(BASE + "/security/proxy", json={"proxies": ""}).json()["visitor"], self.PROXY)

    def test_refused_when_it_would_lock_out(self):
        c = self.client()
        r = c.put(BASE + "/security/proxy", json={"cookie_secure": True})
        self.assertEqual(r.status_code, 400)                                                                # an http page
        self.assertIn("https", r.json()["error"])
        c.headers["X-Forwarded-For"] = "8.8.8.8"
        self.assertEqual(c.put(BASE + "/security/proxy", json={"proxies": self.PROXY}).status_code, 400)    # their own address is not allowed
        for wrong in ("0.0.0.0/0", "ms.lan"):
            self.assertEqual(c.put(BASE + "/security/proxy", json={"proxies": wrong}).status_code, 400)
        self.assertFalse(self.file.exists())

    def test_cookies_over_https_only_from_an_https_page(self):
        c = self.client(**{"X-Forwarded-Proto": "https"})
        self.assertTrue(c.put(BASE + "/security/proxy", json={"cookie_secure": True}).json()["cookie_secure"])

    def test_the_compose_file_wins(self):
        with mock.patch.dict(os.environ, {"MYSERVICES_TRUSTED_PROXIES": self.PROXY}), mock.patch.dict(server.CFG, {"trusted_proxies": self.PROXY}):
            c = self.client()
            got = c.put(BASE + "/security/proxy", json={"proxies": ""}).json()
        self.assertEqual((got["proxies"], got["proxies_fixed"]), (self.PROXY, True))

    def test_a_name_in_the_compose_file_is_told_and_the_cookies_stay_settable(self):
        with mock.patch.dict(os.environ, {"MYSERVICES_TRUSTED_PROXIES": "npm"}), mock.patch.dict(server.CFG, {"trusted_proxies": "npm"}):
            c = self.client(**{"X-Forwarded-Proto": "https"})
            self.assertTrue(c.get(BASE + "/security/proxy").json()["proxies_unread"])
            r = c.put(BASE + "/security/proxy", json={"proxies": "npm", "cookie_secure": True})
            self.assertEqual((r.status_code, r.json()["cookie_secure"]), (200, True))

    def test_an_import_keeps_the_proxy_and_cookies_of_this_installation(self):
        self.file.write_text('{"trusted_proxies": "10.0.0.0/8", "cookie_secure": "1", "session_days": 30}')
        server.CFG["trusted_proxies"] = self.PROXY
        before = dict(server.CFG)
        self.addCleanup(lambda: (server.CFG.clear(), server.CFG.update(before)))
        with mock.patch.object(server, "run_chain"):
            self.assertTrue(system.after_import(server, ["settings"])["reloaded"])
        self.assertEqual((server.CFG["trusted_proxies"], server.CFG["cookie_secure"], server.CFG["session_days"]), (self.PROXY, "", 30))

    def test_an_older_database_imported_does_not_break_the_sign_in(self):
        c = self.client()

        def apply(*_args):
            with contextlib.closing(sqlite3.connect(common.STORE.path)) as db:
                db.execute("ALTER TABLE login_failures DROP COLUMN account")   # before 0.67
                db.commit()
            return {}
        with mock.patch("msv.core.config_transfer.apply", apply), mock.patch("msv.api.routes.backups._archive_bytes", return_value=b""), \
                mock.patch("msv.core.auth.db_path", return_value=common.STORE.path), mock.patch.object(common, "db_path", return_value=common.STORE.path), \
                mock.patch.object(server, "run_chain"):
            r = c.post(BASE + "/system/import", json={"archive": "", "parts": ["accounts"], "password": PW})
            self.assertEqual(r.status_code, 200, r.text)
            self.client()   # signs in

    def test_an_admin_session_only(self):
        c = self.client("jo")
        self.assertEqual(c.get(BASE + "/security/proxy").status_code, 403)
        self.assertEqual(c.put(BASE + "/security/proxy", json={"proxies": self.PROXY}).status_code, 403)


if __name__ == "__main__":
    unittest.main()
