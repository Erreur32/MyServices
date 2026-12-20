"""npm-api.sh kept up to date: the version an agent reports, what the server offers it, the agent replacing the script it installed (and
putting the old one back when NPM stops answering), the version tip and the update without account of the SSH mode, the script of the image.

  python3 -m unittest tests.test_npm_script_update
"""
import hashlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.machines import agent_signing, agents  # noqa: E402
from msv.remote import npmapi  # noqa: E402

OLD = b'#!/bin/bash\nVERSION="3.6.9"\necho old\n'
NEW = b'#!/bin/bash\nVERSION="3.7.2"\necho new\n'


def report(options: dict) -> dict:
    return {"data": {"kind": "linux", "cmds": {"options": [0, json.dumps(options)]}}}


def agent_ns() -> dict:
    ns = {"__name__": "agent_test", "__file__": "/tmp/agent.py"}
    exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
    return ns


class ServerState(unittest.TestCase):
    def test_state_of_the_script(self):
        own = agents.npm_state(report({"npm": "", "npmVersion": "3.6.9", "npmAuto": True}))
        self.assertEqual(own, {"version": "3.6.9", "latest": npmapi.SCRIPT_VERSION, "own": True, "refused": False, "auto": True, "outdated": True})
        self.assertFalse(agents.npm_state(report({"npm": "", "npmVersion": npmapi.SCRIPT_VERSION}))["outdated"])
        self.assertTrue(agents.npm_state(report({"npm": ""}  | {"npmVersion": "3.6.9"}))["auto"])   # said nothing: on, the default

    def test_a_copy_set_by_hand_is_never_automatic(self):
        hand = agents.npm_state(report({"npm": "/home/u/npm-api.sh", "npmVersion": "3.4.2", "npmAuto": True}))
        self.assertEqual((hand["own"], hand["auto"], hand["outdated"]), (False, False, True))

    def test_unknown_version_is_not_outdated(self):
        got = agents.npm_state(report({"npm": "/home/u/npm-api.sh", "npmVersion": None}))
        self.assertEqual((got["version"], got["outdated"]), (None, False))

    def test_no_state_without_npm_or_from_an_older_agent(self):
        self.assertIsNone(agents.npm_state(report({"sudo": True})))
        self.assertIsNone(agents.npm_state(report({"npm": ""})))   # agent 17: no npmVersion sent
        self.assertIsNone(agents.npm_state(None))

    def test_next_command_keeps_the_update_off(self):
        self.assertFalse(agents.options_of(report({"npm": "", "npmAuto": False}))["npmAuto"])
        self.assertNotIn("npmAuto", agents.options_of(report({"npm": "", "npmAuto": True})))
        self.assertNotIn("npmAuto", agents.options_of(report({"npm": "/srv/npm-api.sh", "npmAuto": False})))


class ServerOffer(unittest.TestCase):
    def offer(self, options, requested=False, served=b"x"):
        with mock.patch.object(npmapi, "served_script", return_value=served):
            return agents.npm_update(report(options), requested)

    def test_offered_to_its_own_old_script(self):
        got = self.offer({"npm": "", "npmVersion": "3.6.9", "npmAuto": True})
        self.assertEqual(got, {"version": npmapi.SCRIPT_VERSION, "path": "/myservices/agent/npm-api.sh", "sha256": npmapi.SCRIPT_SHA256, "sig": agent_signing.signature("npm-api.sh", npmapi.SCRIPT_VERSION, npmapi.SCRIPT_SHA256)})

    def test_auto_off_only_when_asked(self):
        options = {"npm": "", "npmVersion": "3.6.9", "npmAuto": False}
        self.assertIsNone(self.offer(options))
        self.assertIsNotNone(self.offer(options, requested=True))

    def test_never_offered(self):
        self.assertIsNone(self.offer({"npm": "", "npmVersion": npmapi.SCRIPT_VERSION}))              # up to date
        self.assertIsNone(self.offer({"npm": "/home/u/npm-api.sh", "npmVersion": "3.4.2"}, True))    # set by hand: never replaced
        self.assertIsNone(self.offer({"npm": "", "npmVersion": "3.6.9"}, served=None))               # this image has no script

    def test_served_script_checked_by_its_fingerprint(self):
        npmapi.served_script.cache_clear()
        try:
            with tempfile.TemporaryDirectory() as d:
                f = Path(d, "npm-api.sh")
                f.write_bytes(b"not the tag")
                with mock.patch.object(npmapi, "SERVED", str(f)):
                    self.assertIsNone(npmapi.served_script())
                npmapi.served_script.cache_clear()
                with mock.patch.object(npmapi, "SERVED", str(f)), mock.patch.object(npmapi, "SCRIPT_SHA256", hashlib.sha256(b"not the tag").hexdigest()):
                    self.assertEqual(npmapi.served_script(), b"not the tag")
        finally:
            npmapi.served_script.cache_clear()


class AgentSide(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name
        os.makedirs(Path(self.dir, "npm"))
        self.path = str(Path(self.dir, "npm", "npm-api.sh"))
        Path(self.path).write_bytes(OLD)
        self.ns = agent_ns()
        self.ns.update(DIR=self.dir, log=lambda m: self.logs.append(m), SIGN_KEY="")   # fake scripts, not signed: see test_agent_signing
        self.logs = []
        self.cfg = {"url": "http://msv:8090", "token": "msv_agent_x", "npm": {"path": self.path, "user": "", "auto": True}}

    def tearDown(self):
        self.tmp.cleanup()

    def update(self, served=NEW, sha=None, npm_answer=(0, "[]")):
        upd = {"version": "3.7.2", "path": "/myservices/agent/npm-api.sh", "sha256": sha or hashlib.sha256(served).hexdigest()}
        body = mock.MagicMock()
        body.__enter__.return_value.read.return_value = served
        self.ns["run"] = lambda cmd, timeout: (0, "") if cmd.startswith("bash -n") else npm_answer
        with mock.patch("urllib.request.OpenerDirector.open", return_value=body) as got:
            self.ns["npm_update"](self.cfg, upd)
        return got

    def test_reports_its_version_and_choice(self):
        opts = self.ns["install_options"]({"npm": {"path": self.path, "auto": False}}, 0)
        self.assertEqual((opts["npm"], opts["npmVersion"], opts["npmAuto"]), ("", "3.6.9", False))
        self.assertIsNone(self.ns["npm_version"]("/nowhere/npm-api.sh"))

    def test_replaces_and_keeps_the_old_one(self):
        got = self.update()
        self.assertEqual(got.call_args[0][0], "http://msv:8090/myservices/agent/npm-api.sh")
        self.assertEqual(Path(self.path).read_bytes(), NEW)
        self.assertEqual(Path(self.path + ".bak").read_bytes(), OLD)
        self.assertTrue(os.access(self.path, os.X_OK))

    def test_wrong_fingerprint_changes_nothing(self):
        self.update(sha="0" * 64)
        self.assertEqual(Path(self.path).read_bytes(), OLD)
        self.assertIn("SHA-256", self.logs[-1])

    def test_old_one_back_when_npm_stops_answering(self):
        self.update(npm_answer=(1, "401 Unauthorized"))
        self.assertEqual(Path(self.path).read_bytes(), OLD)
        self.assertIn("UNDONE", self.logs[-1])

    def test_a_line_before_the_json_is_not_a_failure(self):
        answers = iter([(0, "Token generated\n[]"), (0, "[]")])
        self.ns["run"] = lambda cmd, timeout: (0, "") if cmd.startswith("bash -n") else next(answers)
        body = mock.MagicMock()
        body.__enter__.return_value.read.return_value = NEW
        with mock.patch("urllib.request.OpenerDirector.open", return_value=body):
            self.ns["npm_update"](self.cfg, {"version": "3.7.2", "path": "/myservices/agent/npm-api.sh", "sha256": hashlib.sha256(NEW).hexdigest()})
        self.assertEqual(Path(self.path).read_bytes(), NEW)

    def test_never_a_script_it_did_not_install(self):
        self.cfg["npm"]["path"] = "/home/u/npm-api.sh"
        self.assertFalse(self.update().called)
        self.cfg["npm"]["path"] = self.path
        with mock.patch("urllib.request.urlopen") as got:
            self.ns["npm_update"](self.cfg, {"path": "/elsewhere/npm-api.sh", "sha256": "x"})
        self.assertFalse(got.called)


class SshMode(unittest.TestCase):
    def test_version_tip(self):
        self.assertEqual(npmapi._version_tip(["EXEC", "VER 3.4.2"])["level"], "warn")
        self.assertIn("compte NPM inutile", npmapi._version_tip(["VER 3.4.2"])["text"])
        self.assertEqual(npmapi._version_tip([f"VER {npmapi.SCRIPT_VERSION}"])["level"], "ok")
        self.assertIsNone(npmapi._version_tip(["EXEC"]))

    def test_behind(self):
        self.assertTrue(npmapi.behind("3.6.9"))
        self.assertFalse(npmapi.behind(npmapi.SCRIPT_VERSION))
        self.assertFalse(npmapi.behind("9.0.0"))
        self.assertFalse(npmapi.behind(None))

    def test_update_without_account_sends_no_conf(self):
        self.assertEqual(npmapi._new_conf("127.0.0.1", 81, "", ""), "")
        self.assertIn("API_USER='a@b'", npmapi._new_conf("127.0.0.1", 81, "a@b", "pw"))
        with self.assertRaises(npmapi.NPMError):
            npmapi._new_conf("127.0.0.1", 81, "a@b", "")
        with self.assertRaises(npmapi.NPMError):
            npmapi._new_conf("127.0.0.1", 81, "", "pw")

    def test_install_stops_before_anything_without_conf(self):
        self.assertIn('[ ! -e "$DIR/npm-api.conf" ] && [ -z "$CONF" ]', npmapi._INSTALL)
        self.assertLess(npmapi._INSTALL.index("exit 4"), npmapi._INSTALL.index('mkdir -p "$DIR"'))


class Image(unittest.TestCase):
    def test_build_reads_the_fixed_version(self):
        import re
        src = Path(npmapi.__file__).read_text(encoding="utf-8")
        self.assertEqual(re.search(r'^SCRIPT_VERSION = "([0-9.]+)"$', src, re.M)[1], npmapi.SCRIPT_VERSION)
        self.assertEqual(re.search(r'^SCRIPT_SHA256 = "([0-9a-f]{64})"$', src, re.M)[1], npmapi.SCRIPT_SHA256)

    def test_install_sh_writes_the_choice(self):
        text = agents.script("install.sh")
        self.assertIn('"auto": %s', text)
        self.assertIn('[[ "${MSV_NPM_AUTO:-1}" = 0 ]] && NPM_AUTO=false', text)


class InstallAddress(unittest.TestCase):
    """The NPM address of `MSV_NPM=install`, run for real in bash with a fake curl: taken from the conf a new command keeps, replaced by the
    one given, and refused before anything is set when nothing answers there"""

    def run_block(self, conf: str | None, url: str = "", answers: bool = True) -> tuple[int, str, str]:
        import re
        import subprocess
        text = (Path(__file__).resolve().parent.parent / "agent" / "install.sh").read_text()
        block = text[text.index('[[ "${MSV_NPM_URL:-http://127.0.0.1:81}"'):text.index("elif [[ -n \"$NPM\" ]]; then")]
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "npm").mkdir()
            (Path(d) / "bin").mkdir()
            if conf is not None:
                (Path(d) / "npm" / "npm-api.conf").write_text(conf)
            fake = Path(d) / "bin" / "curl"
            fake.write_text(f'#!/bin/bash\necho "$@" > {d}/asked\nprintf {"200" if answers else "000"}\n')
            fake.chmod(0o755)
            env = {"PATH": f"{d}/bin:{os.environ['PATH']}", "DIR": d, **({"MSV_NPM_URL": url} if url else {})}
            script = 'die() { echo "x $*" >&2; exit 1; }\n' + block + 'echo "$NPM_HOST:$NPM_PORT"\n'
            r = subprocess.run(["bash", "-c", script], env=env, capture_output=True, text=True, timeout=20)
            asked = (Path(d) / "asked").read_text() if (Path(d) / "asked").exists() else ""
        self.assertFalse(re.search(r"[\u2013\u2014]", r.stderr))
        return r.returncode, r.stdout.strip() + r.stderr.strip(), asked

    def test_new_command_without_address_keeps_the_conf_one(self):
        code, out, asked = self.run_block("NGINX_IP='127.0.0.1'\nNGINX_PORT=\"8081\"\nAPI_USER='a'\n")
        self.assertEqual((code, out), (0, "127.0.0.1:8081"))
        self.assertIn("http://127.0.0.1:8081/api/", asked)

    def test_address_given_wins_over_the_conf(self):
        code, out, _ = self.run_block("NGINX_IP='127.0.0.1'\nNGINX_PORT='81'\n", url="http://10.0.0.5:8090")
        self.assertEqual((code, out), (0, "10.0.0.5:8090"))

    def test_first_install_default_address(self):
        self.assertEqual(self.run_block(None)[:2], (0, "127.0.0.1:81"))

    def test_nothing_answers_stops_before_anything_is_set(self):
        code, out, _ = self.run_block(None, url="http://127.0.0.1:81", answers=False)
        self.assertEqual(code, 1)
        self.assertIn("NPM does not answer at http://127.0.0.1:81", out)

    def test_unreadable_conf_address_is_refused(self):
        code, out, _ = self.run_block("NGINX_IP='$(reboot)'\nNGINX_PORT='81'\n")
        self.assertEqual(code, 1)
        self.assertIn("unreadable", out)

    def run_check(self, first: str, then: str, new_conf: int) -> tuple[int, str, bool]:
        """The end of the install (NPM read once by the agent's account), under the script's own `set -euo pipefail`, with a fake su"""
        import subprocess
        text = (Path(__file__).resolve().parent.parent / "agent" / "install.sh").read_text()
        block = text[text.index("  npm_lists() {"):text.index("\n  fi\n", text.index("  npm_lists() {")) + 6]
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "bin").mkdir()
            conf = Path(d) / "npm-api.conf"
            conf.write_text("API_USER=a\n")
            npm = Path(d) / "npm-api.sh"   # its first run prints `first`, the next ones `then`
            npm.write_text(f'#!/bin/bash\nif [ -e {d}/ran ]; then printf %s \'{then}\'; else touch {d}/ran; printf %s \'{first}\'; fi\n')
            npm.chmod(0o755)
            su = Path(d) / "bin" / "su"
            su.write_text('#!/bin/bash\nshift 4; bash -c "$1"\n')   # su -s /bin/bash <user> -c <command>
            su.chmod(0o755)
            script = ('set -euo pipefail\ndie() { echo "x $*" >&2; exit 1; }\nok() { echo "+ $*"; }\n'
                      f'USER_NAME=a NPM={npm} NPM_CONF={conf} NPM_HOST=127.0.0.1 NPM_PORT=81 NEW_CONF={new_conf}\n' + block + "echo end\n")
            r = subprocess.run(["bash", "-c", script], env={"PATH": f"{d}/bin:{os.environ['PATH']}"}, capture_output=True, text=True, timeout=20)
            return r.returncode, r.stdout + r.stderr, conf.exists()

    def test_first_run_token_line_then_list_passes(self):
        code, out, kept = self.run_check(" Generating a new API token...\n[]", "[]", 1)
        self.assertEqual(code, 0, out)
        self.assertIn("+ NPM answers", out)
        self.assertIn("end", out)
        self.assertTrue(kept)

    def test_refused_account_stops_and_drops_the_new_conf(self):
        code, out, kept = self.run_check("x", "x", 1)
        self.assertEqual(code, 1)
        self.assertIn("refused the account", out)
        self.assertFalse(kept)

    def test_refused_with_a_conf_already_there_keeps_it(self):
        self.assertEqual(self.run_check("x", "x", 0)[::2], (1, True))

    def test_new_address_rewrites_only_host_and_port_and_a_refused_account_is_asked_again(self):
        text = (Path(__file__).resolve().parent.parent / "agent" / "install.sh").read_text()
        self.assertIn("-e \"s|^NGINX_IP=.*|NGINX_IP='$NPM_HOST'|\" -e \"s|^NGINX_PORT=.*|NGINX_PORT='$NPM_PORT'|\"", text)
        self.assertIn('(( NEW_CONF )) && rm -f "$NPM_CONF"', text)
        self.assertNotIn("! NPM did not answer", text)


if __name__ == "__main__":
    unittest.main()
