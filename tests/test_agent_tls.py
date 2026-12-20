"""HTTPS port of the agents, with the certificate MyServices makes itself: msv/api/agent_tls.py, its routes, and the agents that trust it.
  To run in the image (FastAPI, uvicorn, cryptography): python3 -m unittest discover -s tests
"""
import json
import os
import shutil
import socket
import ssl
import subprocess
import tempfile
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

from msv.core import config_transfer as transfer
from msv.machines import agents

try:
    from fastapi.testclient import TestClient

    from msv.api import agent_tls, api, common
    from msv.api import server as core
    from msv.core import auth
except ImportError:
    api = None

BASE = "/api/v1"
PW = "correct horse battery"
HOME = "192.168.1.20"


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def open_port() -> str:
    """The agents' port, open on a free one: its address."""
    port = free_port()
    agent_tls.PORT.open(port)
    return f"https://127.0.0.1:{port}"


def linux_agent(folder: Path) -> dict:
    """The namespace of the Linux agent, as it is served."""
    ns = {"__name__": "agent", "__file__": str(folder / "agent.py")}
    exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
    return ns


@unittest.skipIf(api is None, "FastAPI absent: run in the image")
class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.conf = self.dir / "config.json"
        self.conf.write_text("{}")
        for p in (mock.patch.dict(os.environ, {"MYSERVICES_CONFIG": str(self.conf)}), mock.patch.dict(core.CFG, {"agent_port": 0}),
                  mock.patch.object(common, "STORE", auth.Store(str(self.dir / "t.db"))),
                  mock.patch.object(common, "AGENTS", agents.Agents(str(self.dir / "t.db"))),
                  mock.patch.object(agent_tls, "PORT", agent_tls.AgentPort())):
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(lambda: agent_tls.PORT.open(0))
        common.STORE.create_user("admin", PW, "admin")
        common.STORE.create_user("jo", PW, "viewer")

    def signed_in(self, user: str = "admin"):
        c = TestClient(api.app, client=(HOME, 50000))
        c.headers["X-CSRF-Token"] = c.post(BASE + "/login", json={"username": user, "password": PW}).cookies["ms_csrf"]
        return c


class Port(Base):
    def ask(self, url: str, **kw) -> int:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx.check_hostname = False
        ctx.load_verify_locations(cadata=agent_tls.PORT.who["cert"])
        try:
            with urllib.request.urlopen(urllib.request.Request(url, **kw), context=ctx, timeout=10) as r:
                return r.status
        except urllib.error.HTTPError as e:
            return e.code

    def test_only_the_addresses_of_the_agents(self):
        url = open_port()
        for path in ("/agent/install.sh", "/agent/agent.py", "/myservices/agent/agent.py", "/agent/cert.pem"):
            self.assertEqual(self.ask(url + path), 200, path)
        for path in ("/", "/login.html", "/healthz", BASE + "/me", BASE + "/agents", "/mcp", "/agent/../login.html"):
            self.assertEqual(self.ask(url + path), 404, path)
        self.assertEqual(self.ask(url + BASE + "/login", data=b"{}", method="POST"), 404)
        self.assertEqual(self.ask(url + BASE + "/agent/report", data=b"{}", method="POST"), 401)   # the app's own guard

    def test_no_forwarded_address_is_believed_there(self):
        url = open_port()
        with mock.patch.dict(core.CFG, {"trusted_proxies": "127.0.0.1"}):
            self.assertEqual(self.ask(url + "/agent/agent.py", headers={"X-Forwarded-For": "203.0.113.9"}), 200)

    def test_the_certificate_is_made_once_and_kept_private(self):
        url, first = open_port(), agent_tls.PORT.who["sha256"]
        self.assertEqual(agent_tls.pem_file().stat().st_mode & 0o777, 0o600)
        self.assertEqual(agent_tls.pem_file().parent, self.dir)
        moved = open_port()
        self.assertNotEqual(url, moved)
        self.assertEqual(agent_tls.PORT.who["sha256"], first)
        with self.assertRaises(urllib.error.URLError):      # the old port is closed
            self.ask(url + "/agent/agent.py")

    def test_a_taken_port_leaves_the_open_one(self):
        url = open_port()
        with socket.socket() as busy:
            busy.bind(("0.0.0.0", 0))
            busy.listen()
            taken = busy.getsockname()[1]
            with self.assertRaises(OSError):
                agent_tls.PORT.open(taken)
            self.assertEqual(self.ask(url + "/agent/agent.py"), 200)
            with mock.patch.dict(core.CFG, {"agent_port": taken}), mock.patch.object(core, "log"):
                agent_tls.apply()                           # at start: told, never fatal
            self.assertTrue(agent_tls.PORT.error)


class Enroll(Base):
    def test_a_huge_request_is_refused_before_it_is_read(self):
        c = TestClient(api.app, client=(HOME, 50000))
        endless = (b"x" * 1000 for _ in range(1000))
        path, kind = BASE + "/agent/enroll", {"Content-Type": "application/json"}
        self.assertEqual(c.post(path, content=b"x" * 100_000, headers=kind).status_code, 413)
        self.assertEqual(c.post(path, content=endless, headers=kind).status_code, 413)     # no size announced
        for wrong in (b"", b"not json", b"[]", b'{"code": 5}', b'{"code": "msv_code_guess"}'):
            self.assertEqual(c.post(path, content=wrong, headers=kind).status_code, 401, wrong)


class Agents(Base):
    def test_linux_agent_trusts_this_certificate_only(self):
        cfg = {"url": open_port(), "cert": agent_tls.PORT.who["cert"]}
        self.assertEqual(agent_tls.PORT.who["cert"].count("BEGIN"), 1)      # never the key
        common.AGENTS.create("127.0.0.1", "pc", "admin", "linux")
        code = common.AGENTS.issue_code(common.AGENTS.listing()[0]["id"])
        ns = linux_agent(self.dir)
        req = urllib.request.Request(cfg["url"] + BASE + "/agent/enroll", data=json.dumps({"code": code}).encode(), headers={"Content-Type": "application/json"})
        cfg["token"] = json.load(ns["fetch"](cfg, req))["token"]
        with self.assertRaises(urllib.error.HTTPError) as e:                 # reached, its token known, its empty report refused
            ns["post"](cfg, b"")
        self.assertNotEqual(e.exception.code, 401)
        other = agent_tls.identity(agent_tls.make_pem())["cert"]
        for wrong in ({**cfg, "cert": other}, {k: v for k, v in cfg.items() if k != "cert"}):
            with self.assertRaises(urllib.error.URLError) as e:
                ns["post"](wrong, b"")
            self.assertIn("CERTIFICATE_VERIFY_FAILED", str(e.exception))

    def test_linux_agent_refuses_a_certificate_without_https(self):
        ns = linux_agent(self.dir)
        ns["log"], conf = mock.Mock(), {"url": "http://192.168.1.10:8090", "token": "msv_agent_" + "x" * 8, "cert": "PEM"}
        (self.dir / "config.json").write_text(json.dumps(conf))
        ns["DIR"] = str(self.dir)
        self.assertIsNone(ns["load_config"]())

    @unittest.skipUnless(shutil.which("curl"), "curl absent")
    def test_install_command_checks_the_key(self):
        url = open_port()
        ask = lambda pin: subprocess.run(["curl", "-fsSk", "--proto", "=https", "--pinnedpubkey", pin, url + "/agent/cert.pem"], capture_output=True, text=True, timeout=20, check=False)  # noqa: E731
        self.assertEqual(ask(agent_tls.PORT.who["pin"]).stdout, agent_tls.PORT.who["cert"])
        refused = ask(agent_tls.identity(agent_tls.make_pem())["pin"])
        self.assertEqual((refused.returncode, refused.stdout), (90, ""))

    def test_windows_scripts_carry_the_check(self):
        for name in ("agent.ps1", "install.ps1"):
            text = agents.script(name)
            self.assertIn(agents.PIN_CLASS, text)
            self.assertNotRegex(text, r"__PIN|#__")
            self.assertTrue(text.isascii())
        self.assertNotIn("'", agents.PIN_CLASS)


class Settings(Base):
    def test_open_then_close_from_the_page(self):
        c, port = self.signed_in(), free_port()
        self.assertEqual(c.get(BASE + "/agents/https").json()["port"], 0)
        self.assertIsNone(c.post(BASE + "/agents", json={"ip": HOME, "name": "pc", "kind": "linux"}).json()["tls"])
        got = c.put(BASE + "/agents/https", json={"port": port}).json()
        self.assertEqual((got["port"], got["open"], got["error"]), (port, True, ""))
        self.assertEqual(json.loads(self.conf.read_text())["agent_port"], port)
        tls = c.post(BASE + "/agents", json={"ip": HOME, "name": "pc", "kind": "linux"}).json()["tls"]
        self.assertEqual((tls["port"], tls["sha256"]), (port, got["sha256"]))
        self.assertRegex(tls["pin"], r"^sha256//[A-Za-z0-9+/]{43}=$")
        self.assertFalse(c.put(BASE + "/agents/https", json={"port": 0}).json()["open"])
        self.assertNotIn("agent_port", json.loads(self.conf.read_text()))

    def test_refused_ports_and_people(self):
        c = self.signed_in()
        for port in (443, core.PORT):
            self.assertEqual(c.put(BASE + "/agents/https", json={"port": port}).status_code, 400)
        with socket.socket() as busy:
            busy.bind(("0.0.0.0", 0))
            busy.listen()
            self.assertEqual(c.put(BASE + "/agents/https", json={"port": busy.getsockname()[1]}).status_code, 409)
        with mock.patch.dict(os.environ, {agent_tls.ENV: "8443"}):
            self.assertEqual(c.put(BASE + "/agents/https", json={"port": free_port()}).status_code, 409)
            self.assertTrue(c.get(BASE + "/agents/https").json()["fixed"])
        self.assertEqual(json.loads(self.conf.read_text()), {})
        jo = self.signed_in("jo")
        self.assertEqual(jo.get(BASE + "/agents/https").status_code, 403)
        self.assertEqual(jo.put(BASE + "/agents/https", json={"port": free_port()}).status_code, 403)


class Transfer(Base):
    def test_the_certificate_travels_with_the_encryption_key(self):
        agent_tls.ensure_pem()
        places = transfer.Places(self.dir, self.dir / "state", self.dir / "t.db")
        files, _, _ = transfer.read_archive(transfer.export_config(places, ["secrets"]))
        self.assertEqual(files[transfer.TLS_FILE], agent_tls.pem_file().read_bytes())
        self.assertIsNone(transfer._tls_problem(files[transfer.TLS_FILE]))
        key = files[transfer.TLS_FILE].split(b"-----BEGIN CERT")[0]
        for bad in (b"", b"not a certificate", key, key + agent_tls.identity(agent_tls.make_pem())["cert"].encode()):
            self.assertIsNotNone(transfer._tls_problem(bad))


if __name__ == "__main__":
    unittest.main()
