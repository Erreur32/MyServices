"""Signed updates of the agents, and the one-time code of their install command.

  python3 -m unittest tests.test_agent_signing
"""
import base64
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.machines import agent_signing, agents  # noqa: E402
from scripts import release, sign_agents  # noqa: E402


def rsa_key():
    from cryptography.hazmat.primitives.asymmetric import rsa
    key = rsa.generate_private_key(public_exponent=agent_signing.EXPONENT, key_size=3072)
    return key, f"{key.public_key().public_numbers().n:x}"


def sign(key, name: str, version: str, sha: str) -> str:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding
    return base64.b64encode(key.sign(agent_signing.message(name, version, sha), padding.PKCS1v15(), hashes.SHA256())).decode()


class Signatures(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key, cls.public = rsa_key()

    def agent(self, public: str) -> dict:
        ns: dict = {"__name__": "agent_test", "__file__": "/nonexistent/agent.py"}   # a full path: coverage would look for a relative one in the repo
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        ns["SIGN_KEY"] = public
        return ns

    def offer(self, new: bytes, version: str = "99", name: str = "agent.py", key=None) -> dict:
        sha = hashlib.sha256(new).hexdigest()
        return {"version": version, "sha256": sha, "sig": sign(key or self.key, name, version, sha)}

    def test_only_the_signed_script_is_accepted(self):
        check, new = self.agent(self.public)["check_script"], b"print('new')"
        good = self.offer(new)
        check("agent.py", good, new, "20")
        other, _ = rsa_key()
        for why, upd in (("another key", self.offer(new, key=other)), ("no signature", {**good, "sig": None}), ("not base64", {**good, "sig": "!"}),
                         ("signature of another script", self.offer(new, name="npm-api.sh")), ("version changed", {**good, "version": "100"}),
                         ("a signed old script", self.offer(new, version="20"))):
            with self.subTest(why), self.assertRaises(ValueError):
                check("agent.py", upd, new, "20")
        with self.assertRaises(ValueError):
            check("agent.py", {**good, "sha256": "0" * 64}, new, "20")
        with self.assertRaises(ValueError):
            check("agent.py", good, b"print('evil')", "20")

    def test_an_image_without_a_key_checks_the_fingerprint_only(self):
        check, new = self.agent("")["check_script"], b"x"
        check("agent.py", {"version": "99", "sha256": hashlib.sha256(new).hexdigest()}, new, "20")
        with self.assertRaises(ValueError):
            check("agent.py", {"version": "99", "sha256": "0" * 64}, new, "20")

    def test_versions_are_compared_as_numbers(self):
        newer = self.agent("")["newer"]
        self.assertTrue(newer("10", "9"))
        self.assertTrue(newer("3.10.0", "3.9.2"))
        self.assertTrue(newer("3.7.2", None))
        self.assertFalse(newer("3.7.2", "3.7.2"))

    def test_server_sends_the_signature_of_the_very_script_it_serves(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(agent_signing, "FILE", Path(d, "signatures.json")):
            def write(scripts):
                agent_signing.FILE.write_text(json.dumps({"key": self.public, "scripts": scripts}))
                agent_signing.load.cache_clear()
            self.addCleanup(agent_signing.load.cache_clear)
            write({})
            self.assertEqual(agent_signing.unsigned(), list(agent_signing.served()))
            self.assertIn(f'SIGN_KEY = "{self.public}"', agents.script("agent.py"))
            self.assertIn(f"$SignKey = '{self.public}'", agents.script("agent.ps1"))
            good = {n: {"version": v, "sha256": s, "sig": sign(self.key, n, v, s)} for n, (v, s) in agent_signing.served().items()}
            write(good)
            self.assertEqual(agent_signing.unsigned(), [])
            version, sha = agent_signing.served()["agent.py"]
            self.assertEqual(agents.offer("agent.py", version, sha)["sig"], good["agent.py"]["sig"])
            self.assertIsNone(agents.offer("agent.py", version, "0" * 64)["sig"])   # changed since it was signed
            write({**good, "agent.py": {**good["agent.py"], "sig": good["agent.ps1"]["sig"]}})
            self.assertEqual(agent_signing.unsigned(), ["agent.py"])

    def test_committed_signatures_are_true(self):
        """Those of agent/signatures.json, once the author has a key. Out of date ones are for release.py: the code changes between two versions."""
        state = agent_signing.load()
        for name, got in state["scripts"].items():
            self.assertTrue(agent_signing.valid(state["key"], got["sig"], agent_signing.message(name, got["version"], got["sha256"])), name)


@unittest.skipUnless(shutil.which("openssl"), "openssl is on the machine that signs, not in the image")
class SigningTool(unittest.TestCase):
    """scripts/sign_agents.py for real, with a key and signatures of its own."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.key, state = Path(tmp.name, "keys", "k.key"), Path(tmp.name, "signatures.json")
        for p in (mock.patch.object(agent_signing, "FILE", state), mock.patch.object(sign_agents, "KEY", self.key), mock.patch("builtins.print")):
            p.start()
            self.addCleanup(p.stop)
        env = mock.patch.dict(os.environ)
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop("AGENT_SIGNING_PASS_FILE", None)
        agent_signing.load.cache_clear()
        self.addCleanup(agent_signing.load.cache_clear)

    def run_tool(self, *typed: str, check: bool = False) -> int:
        with mock.patch.object(sys, "argv", ["sign_agents.py", *(["--check"] if check else [])]), mock.patch("getpass.getpass", side_effect=typed):
            return sign_agents.main()

    def test_creates_the_key_signs_then_only_asks_the_passphrase(self):
        self.assertEqual(self.run_tool(check=True), 0)   # no key yet: nothing to say
        word = os.urandom(12).hex()
        self.assertEqual(self.run_tool(word, word), 0)
        self.assertEqual((self.key.stat().st_mode & 0o777, self.key.parent.stat().st_mode & 0o777), (0o600, 0o700))
        self.assertIn("ENCRYPTED", self.key.read_text().splitlines()[0])
        self.assertEqual(agent_signing.unsigned(), [])
        signed = agent_signing.FILE.read_text()
        self.assertEqual(self.run_tool(word), 0)
        self.assertEqual(agent_signing.FILE.read_text(), signed)
        self.assertEqual(self.run_tool(word + "x"), 1)   # wrong passphrase: the signatures stay
        self.assertEqual(agent_signing.FILE.read_text(), signed)
        with mock.patch.object(agents, "LINUX_VERSION", "999"):
            self.assertEqual(self.run_tool(check=True), 1)   # changed since it was signed
        with mock.patch.object(agent_signing, "served", side_effect=OSError), self.assertRaises(OSError):
            self.run_tool(word)
        self.assertEqual(agent_signing.FILE.read_text(), signed)   # stopped halfway: the old signatures are put back

    def test_passphrase_read_from_its_file(self):
        word, file = os.urandom(12).hex(), self.key.parent.parent / "k.pass"
        file.write_text(word + "\n")
        os.environ["AGENT_SIGNING_PASS_FILE"] = str(file)
        self.assertEqual(self.run_tool(), 1)
        self.assertFalse(self.key.exists())              # never a new key from a file
        del os.environ["AGENT_SIGNING_PASS_FILE"]
        self.assertEqual(self.run_tool(word, word), 0)
        signed = agent_signing.FILE.read_text()
        os.environ["AGENT_SIGNING_PASS_FILE"] = str(file)
        self.assertEqual(self.run_tool(), 0)             # nothing typed: asking would fail here
        self.assertEqual(agent_signing.unsigned(), [])
        for bad in (word + "x\n", ""):
            file.write_text(bad)
            self.assertEqual(self.run_tool(), 1)
        self.assertEqual(agent_signing.FILE.read_text(), signed)
        del os.environ["AGENT_SIGNING_PASS_FILE"]
        with self.assertRaises(StopIteration):           # without the variable, the passphrase is asked as before
            self.run_tool()

    def test_creates_nothing_without_a_good_passphrase(self):
        self.assertEqual(self.run_tool("short"), 1)
        self.assertEqual(self.run_tool("long enough 1", "long enough 2"), 1)
        self.assertFalse(self.key.exists())

    def test_another_key_is_refused(self):
        word = os.urandom(12).hex()
        agent_signing.FILE.write_text(json.dumps({"key": "abcdef", "scripts": {}}))
        self.assertEqual(self.run_tool(word, word), 1)
        self.assertEqual(json.loads(agent_signing.FILE.read_text())["key"], "abcdef")

    def test_unreadable_signatures_mean_no_key(self):
        agent_signing.FILE.write_text("not json")
        self.assertEqual(agent_signing.load(), {"key": "", "scripts": {}})


class ReleaseGuard(unittest.TestCase):
    def test_no_version_while_a_script_is_not_signed(self):
        for code, want in ((0, 0), (1, 1)):
            done = subprocess.CompletedProcess([], code, stdout="x to sign again: agent.py", stderr="")
            with self.subTest(code), mock.patch.object(release.subprocess, "run", return_value=done), mock.patch("builtins.print"):
                self.assertEqual(release.main(["--dry-run", "9.9.9"]), want)


class OneTimeCode(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = agents.Agents(Path(tmp.name, "a.db"))
        self.first, self.info = self.store.create("192.168.1.60", "PC", "admin")

    def test_a_code_works_once_and_replaces_the_token(self):
        code = self.store.issue_code(self.info["id"])
        token, info = self.store.enroll(code)
        self.assertEqual(info["id"], self.info["id"])
        self.assertEqual(self.store.check(token)["id"], self.info["id"])
        with self.assertRaises(agents.AgentError):
            self.store.check(self.first)
        self.assertIsNone(self.store.enroll(code))
        self.assertIsNone(self.store.enroll(""))

    def test_an_old_code_or_the_code_of_a_revoked_agent_is_refused(self):
        code = self.store.issue_code(self.info["id"])
        with mock.patch.object(agents.time, "time", return_value=agents.time.time() + agents.CODE_TTL + 1):
            self.assertIsNone(self.store.enroll(code))
        self.store.revoke(self.info["id"])
        self.assertIsNone(self.store.enroll(code))

    def test_install_sh_exchanges_the_code(self):
        """The block of the installer, run for real in bash with a fake curl."""
        text = agents.script("install.sh")
        block = text[text.index('if [[ -n "$CODE" ]]; then\n  TOKEN='):text.index("# Config: the token is in it,")]
        kept = '{"url": "http://h", "token": "msv_agent_old"}'
        for answer, conf, want in (('{"token": "msv_agent_new"}', kept, "msv_agent_new"), ("", kept, "msv_agent_old"),
                                   ("", kept.replace("//h", "//other"), ""), ("", "", ""), ('{"error": "x"}', "", "")):
            with self.subTest(answer=answer, conf=conf), tempfile.TemporaryDirectory() as d:
                Path(d, "curl").write_text(f"#!/bin/bash\ncat > {d}/sent\nprintf '%s' '{answer}'\n")
                Path(d, "curl").chmod(0o755)
                if conf:
                    Path(d, "config.json").write_text(conf)
                r = subprocess.run(["bash", "-c", f"set -euo pipefail\ndie() {{ exit 1; }}\nok() {{ :; }}\nASK=(curl)\nURL=http://h CODE=msv_code_x DIR={d}\n{block}\necho $TOKEN"],
                                   env={"PATH": f"{d}:{os.environ['PATH']}"}, capture_output=True, text=True, timeout=20)
                self.assertEqual(r.stdout.strip(), want, r.stderr)
                self.assertEqual(json.loads(Path(d, "sent").read_text()), {"code": "msv_code_x"})


if __name__ == "__main__":
    unittest.main()
