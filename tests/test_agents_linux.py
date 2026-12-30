"""Linux agent, server side: a report carries the outputs of the commands the SSH collection runs, and the server replays them
through the same collectors (health.collect_linux). Nothing sent by an agent is ever executed here.

  python3 -m unittest tests.test_agents_linux
"""
import json
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.machines import agents  # noqa: E402
from msv.collect import health, installed  # noqa: E402

HOST = {"id": "box", "name": "Box", "mode": "ssh", "target": "box", "vm": False}
DF = ("/dev/sda1 100000 91000 9000 91% /\n/dev/sdb1 500000 100000 400000 20% /data\ntmpfs 800 0 800 0% /run\n---\n"
      "/dev/sda1 600000 50000 550000 9% /\n/dev/sdb1 900000 10000 890000 2% /data\n")
STAT1 = "cpu  100 0 100 800 0 0 0 0 0 0"
STAT2 = "cpu  150 0 150 1100 0 0 0 0 0 0"
MEM = "MemTotal: 16384000 kB\nMemAvailable: 8192000 kB\nSwapTotal: 2048000 kB\nSwapFree: 2048000 kB"
OUTPUTS = {
    health.DISKS_CMD: (0, DF),
    health.SYSTEMD_CMD: (0, "nginx.service loaded failed failed A high performance web server\n"),
    health.DOCKER_PS_CMD: (0, "web|Up 2 days|nginx:latest\ndb|Exited (1) 3 hours ago|postgres:16\n"),
    health.DOCKER_STATS_CMD: (0, "web|1.50%|40MiB / 8GiB|0.50%\n"),
    health.APT_CMD: (0, "Listing...\ncurl/stable 8.0 amd64 [upgradable from: 7.9]\n"),
    health.KERNEL_CMD: (0, ""),
    health.REBOOT_CMD: (0, "yes\n"),
    health.LOAD_CMD: (0, "0.50 0.40 0.30 1/200 123\n4\n"),
    health._RES_CMD: (0, f"{STAT1}\n{STAT2}\n{MEM}\n"),
    health._TEMP_CMD: (1, ""),
    health.VIRT_CMD: (0, "kvm\n"),
    health.SSH_AUTH_CMD: (0, "7\n"),
    health.SMART_LIST_CMD: (0, "sda\nnvme0n1\n"),
    health.GPU_CMD: (0, "NVIDIA T400, 9, 40, 200, 4096, 12.0\n---\n"),
    health.LOGS_CMD: (0, "3145728000 /var/log/big.log\n---\nArchived and active journals take up 1.5G in the file system.\n"),
    health.WEBLOG_CMD: (0, '{"at":1792678313,"sites":{"a.example.test":{"h":[[1792674000,12,0]],"ips":3,"dip":0,"dreq":0,"bots":1,"m10":[2,0]}},"ips":3,"top":[]}\n'),
    health.SYSTEM_CMD: (0, "@@now 1792678313\n@@pm2\nD 1158684 PM2 v5.4.3: God Daemon (/root/.pm2)\nE pm2-root.service enabled\n"
                           "U pm2-root.service active\n@@md\n@@zfs\n@@mnt\n@@ntp\nC none\nNTP=yes\nNTPSynchronized=yes\n@@tim\n@@uu\n@@snap\n@@who\n@@dkr\n"),
    installed.TOOLS_CMD: (0, "T\tc\tcroc\t/usr/local/bin/croc\t1\tcroc version v10.4.3 \t-\t\t\n"
                             "T\tc\thawser\t/usr/local/bin/hawser\t1\thawser version 0.2.29 \thawser\tLoadState=loaded ActiveState=active UnitFileState=enabled \t\n"),
    health.smart_full_cmd("sda"): (0, "SMART overall-health self-assessment test result: PASSED\n"),
    health.smart_full_cmd("nvme0"): (0, "SMART overall-health self-assessment test result: PASSED\n"),
}


def direct_runner(asked: list):
    def run(cmd, timeout=15):
        asked.append(cmd)
        return OUTPUTS.get(cmd, (127, "inconnu"))
    return run


class LinuxAgent(unittest.TestCase):
    def test_rejeu_identique_a_la_lecture_directe(self):
        asked: list = []
        direct = health.collect_linux(HOST, direct_runner(asked))
        # the agent records the fixed commands, plus one smart command per disk it finds: nothing else may be needed
        recorded = {c: list(OUTPUTS[c]) for c in health.LINUX_AGENT_COMMANDS}
        recorded.update({health.smart_full_cmd(t): list(OUTPUTS[health.smart_full_cmd(t)]) for t in ("sda", "nvme0")})
        missing = set(asked) - set(recorded)
        self.assertEqual(missing, set(), "a collector runs a command the agent does not record")
        replayed = health.collect_linux(HOST, health.replay_runner(recorded))
        self.assertEqual(replayed, direct)
        self.assertTrue(direct["reboot_required"])
        self.assertEqual(direct["ssh_auth"]["failed_24h"], 7)
        self.assertEqual([d["mount"] for d in direct["disks"]], ["/", "/data"])
        self.assertTrue(direct["smart"]["accessible"])
        self.assertEqual(direct["gpu"]["gpus"][0]["name"], "NVIDIA T400")   # same reading over SSH and through the agent
        self.assertTrue(direct["system"]["pm2"]["units"][0]["active"])
        self.assertEqual([(t["key"], t["version"], t["unit_state"]) for t in direct["tools"]["items"]], [("croc", "10.4.3", None), ("hawser", "0.2.29", "active")])
        self.assertTrue(all(len(c) <= agents.MAX_LINUX_CMD for c in health.LINUX_AGENT_COMMANDS))   # a report the server accepts

    def test_commande_non_relevee_echoue_comme_un_outil_absent(self):
        run = health.replay_runner({health.REBOOT_CMD: [0, "no\n"]})
        self.assertEqual(run(health.REBOOT_CMD), (0, "no\n"))
        self.assertEqual(run("rm -rf /")[0], 127)                       # an unknown command is never run, only looked up
        h = health.collect_linux(HOST, health.replay_runner({}))
        self.assertFalse(h["docker"]["accessible"])
        self.assertEqual(h["disks"], [])
        self.assertEqual(health.replay_runner(None)("x")[0], 127)       # junk in place of the table

    def test_validation_du_releve(self):
        ok = {"version": "1", "os": "Debian", "host": "box", "data": {"kind": "linux", "cmds": {health.REBOOT_CMD: [0, "no\n"]}}}
        self.assertIs(agents.validate_report(ok), ok)
        for bad in ({"kind": "linux"}, {"kind": "linux", "cmds": {}}, {"kind": "linux", "cmds": []},
                    {"kind": "linux", "cmds": {"a": "pas une liste"}}, {"kind": "linux", "cmds": {"a": [0]}},
                    {"kind": "linux", "cmds": {"a": ["0", "x"]}}, {"kind": "linux", "cmds": {"a": [True, "x"]}},
                    {"kind": "linux", "cmds": {"a": [0, 5]}}, {"kind": "linux", "cmds": {1: [0, "x"]}},
                    {"kind": "linux", "cmds": {"a": [0, "x" * (agents.MAX_LINUX_OUT + 1)]}},
                    {"kind": "linux", "cmds": {"c" * (agents.MAX_LINUX_CMD + 1): [0, "x"]}},
                    {"kind": "linux", "cmds": {f"c{i}": [0, "x"] for i in range(agents.MAX_LINUX_CMDS + 1)}}):
            with self.assertRaises(agents.AgentError, msg=str(bad)[:60]):
                agents.validate_report({"data": bad})

    def test_releve_windows_inchange(self):
        win = {"data": {"disks": [{"m": "C:", "s": 500e9, "f": 150e9}], "svc": [], "cpu": 1, "ncpu": 2, "mem": 3.0,
                        "boot": "2026-10-10T08:00:00.0000000Z", "reboot": False, "pd": [], "ev": [], "fail": 0, "upd": []}}
        self.assertIs(agents.validate_report(win), win)

    def test_niveau_et_lecture_d_un_releve_frais(self):
        report = {"data": {"kind": "linux", "cmds": {c: list(OUTPUTS[c]) for c in health.LINUX_AGENT_COMMANDS}}}
        self.assertIn(agents.report_level(report), ("ok", "warn", "crit"))
        hc = {**HOST, "ip": "192.168.1.9", "target": None}
        fresh = health.host_from_agent(hc, {"report": report, "fresh": True, "seen": 1.0})
        self.assertEqual((fresh["reachable"], fresh["os"], fresh["source"]), (True, "linux", "agent"))
        self.assertEqual(fresh["level"], health.host_level(fresh))
        self.assertTrue(fresh["reboot_required"])
        stale = health.host_from_agent(hc, {"report": report, "fresh": False, "seen": 1.0})
        self.assertFalse(stale["reachable"])
        self.assertEqual(stale["os"], "linux")   # an outdated Linux report is still a Linux machine
        # the other agent helpers must not choke on a Linux report
        self.assertEqual(agents.system_of(report)["kind"], "linux")   # the machine list shows the agent as its source
        self.assertEqual(agents.system_of({**report, "os": "Debian GNU/Linux 13 (trixie)"})["os"], "Debian GNU/Linux 13 (trixie)")
        self.assertEqual(agents.ports_of(report), {})
        self.assertIsNone(agents.docker_of(report))
        self.assertEqual(agents.services_of(report), [])
        self.assertIsNone(agents.hardware_of(report))


class LinuxAgentScripts(unittest.TestCase):
    """The scripts the server hands out: rendered, valid, and consistent with the collectors."""

    def test_agent_py_rendu_est_du_python_valide(self):
        text = agents.script("agent.py")
        for marker in ("__VERSION__", "__COMMANDS__", "__SMART_LIST__", "__SMART_FMT__", "__CACHED__", "__SMART_CACHE__"):
            self.assertNotIn(marker, text)
        code = compile(text, "agent.py", "exec")          # must be valid Python once rendered
        ns: dict = {"__name__": "agent_under_test", "__file__": "/nonexistent/agent.py"}
        exec(code, ns)
        self.assertEqual(ns["VERSION"], agents.LINUX_VERSION)
        self.assertEqual(ns["COMMANDS"], health.LINUX_AGENT_COMMANDS + agents.inventory_commands())
        self.assertEqual(ns["SMART_LIST"], health.SMART_LIST_CMD)
        self.assertEqual(ns["SMART_FMT"].format(target="sda"), health.smart_cmd("sda"))   # same SMART command as the SSH collection

    def test_agent_ne_lance_que_la_liste_fixe(self):
        ns: dict = {"__name__": "agent_under_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        asked = []
        ns["run"] = lambda cmd, timeout: (asked.append(cmd) or (0, "sda\nnvme0n1\nnvme0n1\n" if cmd == health.SMART_LIST_CMD else "x"))
        ns["sudo_rules"] = lambda now: {"on": True, "smart": True}   # the smartctl rule is there (MSV_SMART)
        cmds = ns["collect"]()
        self.assertEqual(ns["SMART_FULL_FMT"].format(target="sda"), health.smart_full_cmd("sda"))
        self.assertEqual(asked, health.LINUX_AGENT_COMMANDS + agents.inventory_commands()
                         + [health.smart_cmd("sda"), health.smart_cmd("nvme0")])   # one per disk, deduplicated
        self.assertEqual(set(cmds), set(asked))

    def test_agent_refuse_un_nom_de_disque_etrange(self):
        ns: dict = {"__name__": "agent_under_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        asked = []
        ns["run"] = lambda cmd, timeout: (asked.append(cmd) or (0, "sda;reboot\n$(id)\nsdb\n" if cmd == health.SMART_LIST_CMD else "x"))
        ns["sudo_rules"] = lambda now: {"on": True, "smart": True}   # the smartctl rule is there (MSV_SMART)
        ns["collect"]()
        self.assertEqual(asked[-1], health.smart_cmd("sdb"))
        self.assertFalse([c for c in asked if "sda;reboot" in c or "$(id)" in c])           # a disk name is never interpolated unchecked

    def agent(self, cache_path):
        ns: dict = {"__name__": "agent_under_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        ns["CACHE_PATH"] = cache_path
        return ns

    def test_v3_commandes_lentes_gardees_en_cache(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            ns = self.agent(str(Path(d) / "cache.json"))
            asked = []
            ns["run"] = lambda cmd, timeout: (asked.append(cmd) or (0, "sda\n" if cmd == health.SMART_LIST_CMD else "x"))
            ns["sudo_rules"] = lambda now: {"on": True, "smart": True}   # the smartctl rule is there (MSV_SMART)
            first = ns["collect"]()
            asked.clear()
            second = ns["collect"]()
            slow = set(health.LINUX_AGENT_CACHE) | set(agents.inventory_cache()) | {health.smart_cmd("sda")}
            self.assertFalse(slow & set(asked))                       # apt, big logs, machine info and SMART: not run again within their lifetime
            self.assertEqual(set(asked), set(health.LINUX_AGENT_COMMANDS + agents.inventory_commands()) - slow)
            self.assertEqual(first, second)                           # their outputs are sent again, the report stays complete
            asked.clear()
            from unittest import mock
            with mock.patch.object(ns["time"], "time", return_value=10 ** 10):   # far later: everything is run again
                ns["collect"]()
            self.assertLessEqual(slow, set(asked))

    def test_v3_un_echec_n_est_pas_garde(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            ns = self.agent(str(Path(d) / "cache.json"))
            asked = []
            ns["run"] = lambda cmd, timeout: (asked.append(cmd) or ((100, "E: lock") if cmd == health.APT_CMD else (0, "")))
            ns["collect"]()
            asked.clear()
            ns["collect"]()
            self.assertIn(health.APT_CMD, asked)

    def test_v3_releve_compresse_et_coupe_si_trop_gros(self):
        import gzip
        import json
        import random
        ns = self.agent("/nonexistent/cache.json")
        meta = {"version": "3", "host": "box"}
        small = json.loads(gzip.decompress(ns["pack"](meta, {"a": [0, "x" * 1000]})))
        self.assertEqual((small["data"]["kind"], small["data"]["cmds"]["a"][1]), ("linux", "x" * 1000))
        rnd = random.Random(1)
        noise = lambda n: "".join(rnd.choice("abcdefghijklmnopqrstuvwxyz0123456789") for _ in range(n))   # noqa: E731 (does not compress)
        big = {f"c{i}": [0, noise(49000)] for i in range(8)}
        body = ns["pack"](meta, big)
        self.assertLessEqual(len(body), ns["MAX_BODY"])
        got = json.loads(gzip.decompress(body))["data"]["cmds"]
        self.assertTrue(any("[cut by the agent" in v[1] for v in got.values()))
        self.assertEqual(set(got), set(big))                          # every command is still there, only some outputs are shorter

    def test_install_sh_syntaxe_et_contenu(self):
        text = agents.script("install.sh")
        self.assertTrue(text.startswith("#!/usr/bin/env bash"))
        self.assertIn("msv_agent_", text)
        self.assertNotIn("MSV_TOKEN=msv_agent_", text)           # no token ever written in the script itself
        import shutil
        import subprocess
        if shutil.which("bash"):
            r = subprocess.run(["bash", "-n"], input=text.encode(), capture_output=True)
            self.assertEqual(r.returncode, 0, r.stderr.decode())

    def test_http_hors_reseau_local_refuse_pareil_sur_linux_et_windows(self):
        """Plain http would send the token in clear across the internet: same rule in both installers (`[[ =~ ]]` runs the Linux one for real)."""
        import re
        import shutil
        import subprocess
        linux = re.search(r"LOCAL_HOST='(.+)'", agents.script("install.sh"))[1]
        self.assertEqual(linux, re.search(r"\$LocalHost = '(.+)'", agents.script("install.ps1"))[1])
        self.assertIn('"$ALLOW_HTTP" != 1', agents.script("install.sh"))
        self.assertIn("$env:MSV_ALLOW_HTTP -ne '1'", agents.script("install.ps1"))
        kept = ("192.168.1.10", "10.0.0.2", "172.16.0.1", "127.0.0.1", "100.100.1.1", "ms.lan", "ms.tail1234.ts.net", "myservices", "localhost", "[fd00::1]", "[::1]")
        refused = ("203.0.113.7", "ms.example.org", "172.32.0.1", "100.128.0.1", "[2001:db8::1]")
        for host in kept + refused:
            self.assertEqual(bool(re.search(linux, host)), host in kept, host)
            if shutil.which("bash"):
                r = subprocess.run(["bash", "-c", '[[ "$1" =~ $2 ]]', "x", host, linux])
                self.assertEqual(r.returncode == 0, host in kept, host)

    def test_install_sh_regles_sudo_exactes(self):
        """MSV_SUDO=1 allows exactly the commands the collection runs through sudo -n: a rule that drifts would silently stop working."""
        from connectors.process import LISTEN_SH
        text = agents.script("install.sh")
        for cmd in (health.NEEDRESTART_ARGS, health.FAIL2BAN_ARGS):
            self.assertIn(f'"{cmd}"', text)
            self.assertIn(f"sudo -n {cmd}", health.as_root(cmd))
        self.assertIn("sudo -n ss -tlnpH", LISTEN_SH)
        self.assertIn('"$p -tlnpH"', text)
        self.assertNotIn("ALL=(root) NOPASSWD: ALL", text)
        for tool in ("/usr/sbin/needrestart", "/usr/bin/fail2ban-client"):   # each rule only when its tool is here
            self.assertIn(f"[[ -x {tool} ]] && RULES+=", text)
        ns = {"__name__": "agent_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        for mark in ns["SUDO_MARKS"]:   # the agent sees its sudo by any of these rules, and the MSV_ADD block of install.sh too
            self.assertIn(mark.strip(), text)
            self.assertIn(f'has_rule "{mark}"' if mark.startswith(" ") else mark, text)

    def test_npm_filtre_ce_qui_quitte_la_machine(self):
        ns = {"__name__": "agent_test", "__file__": "/tmp/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        adv = "location / {\n  proxy_pass http://10.0.0.5:8080;\n  proxy_set_header Authorization \"Bearer s3cret\";\n}\nset $acl_lan 1;\nauth_basic_user_file /x;"
        out = json.loads(ns["npm_clean"]("--host-list", json.dumps([{"id": 1, "owner": {"email": "a@b"}, "access_list": {"id": 2}, "advanced_config": adv}, {"id": 2, "advanced_config": "add_header X secret;"}])))
        self.assertEqual(out[0], {"id": 1, "advanced_config": "location / {\n  proxy_pass http://10.0.0.5:8080;\n}\nset $acl_lan 1;"})
        self.assertEqual(out[1]["advanced_config"], "# kept on the machine")   # still seen as set by the checks
        self.assertEqual(json.loads(ns["npm_clean"]("--access-list", '[{"id": 2, "name": "lan", "items": [{"username": "u"}]}]')), [{"id": 2, "name": "lan"}])

    def test_install_sh_rendu_sans_marqueur_et_empreinte_du_script_npm(self):
        from msv.remote import npmapi
        text = agents.script("install.sh")
        self.assertNotIn("__NPM_", text)
        self.assertIn(npmapi.SCRIPT_SHA256, text)
        self.assertIn(npmapi.SCRIPT_URL, text)

    def test_hyperviseurs_lus_par_l_agent(self):
        from msv.remote import virt_ssh
        incus = '[{"name": "web", "status": "Running", "type": "container"}]'
        rep = {"data": {"kind": "linux", "cmds": {virt_ssh.AGENT_CMD: [0, f"##INCUS\n{incus}\n##VIRSH\nsudo: a password is required\n"]}}}
        rows = virt_ssh.agent_rows(rep, "nas", "10.0.0.9")
        self.assertEqual([(r["connector"], r["via"], r["ip"]) for r in rows], [("incus", "agent", "10.0.0.9")])
        self.assertEqual(agents.rights_gaps(rep), ["hypervisors"])
        self.assertEqual(virt_ssh.agent_rows({"data": {"kind": "linux", "cmds": {virt_ssh.AGENT_CMD: [0, ""]}}}, "nas", "10.0.0.9"), [])   # no hypervisor here
        for _, args in virt_ssh.AGENT_STEP.values():   # the install writes these exact rules
            self.assertIn(args.replace("qemu:", "qemu\\:").split(" ", 1)[1], agents.script("install.sh"))

    def test_scan_root_refuse_ce_qui_sort_de_la_liste(self):
        from msv.backups import backups
        with tempfile.TemporaryDirectory() as d:
            ok, other = Path(d, "ok"), Path(d, "other")
            for p in (ok, other):
                p.mkdir()
                (p / "a.tar").write_text("x")
            (ok / "out").symlink_to(other)
            lst = Path(d, "dirs")
            lst.write_text(f"{ok}\n")
            src = backups.SCAN_HEAD.replace("/etc/myservices-agent/backup-dirs", str(lst)) + backups.AGENT
            req = {"locs": {"a": {"path": str(ok)}, "b": {"path": str(other)}, "c": {"path": str(ok / "out")}}, "disks": False, "crons": False,
                   "discover": ["/*"], "find": {"names": ["a"], "roots": ["/"]}}
            r = subprocess.run([sys.executable, "-c", src], input=json.dumps(req), capture_output=True, text=True, timeout=20)
            out = json.loads(r.stdout)
            kept = [d["path"] for d in out["local"]]   # the fixed patterns of the scan may find real folders on the machine running the test
            self.assertIn(str(ok.resolve()), kept)
            self.assertNotIn(str(other.resolve()), kept)   # the patterns of the server are not used
        self.assertEqual(list(out["locs"]), ["a"])
        self.assertNotIn("found", out)                                             # no name to look for here

    def test_scan_root_cherche_les_copies_sous_la_liste_seulement(self):
        from msv.backups import backups
        with tempfile.TemporaryDirectory() as d:
            ok, other = Path(d, "ok"), Path(d, "other")
            for p in (ok, other):
                p.mkdir()
                (p / "a.tar").write_text("x")
            lst = Path(d, "dirs")
            lst.write_text(f"{ok}\n")
            src = backups.SCAN_HEAD.replace("/etc/myservices-agent/backup-dirs", str(lst)) + backups.AGENT
            req = {"names": ["a.tar"], "find": {"names": ["a.tar"], "roots": [str(other)]}}
            r = subprocess.run([sys.executable, "-c", src], input=json.dumps(req), capture_output=True, text=True, timeout=20)
        self.assertEqual([h["dir"] for h in json.loads(r.stdout)["found"]["a.tar"]], [str(ok.resolve())])

    def test_machine_sans_ssh_lue_par_l_agent_seulement(self):
        from unittest import mock
        from msv.backups import backups, backups_admin
        scan = {"user": "root", "locs": {}, "local": [{"path": "/home/backup", "size": 1, "newest": 2}]}
        rep = {"10.0.0.9": {"fresh": True, "report": {"data": {"cmds": {"backups": [0, json.dumps(scan)]}}}}}
        with mock.patch.object(backups, "agent_reports", return_value=rep), mock.patch.object(backups, "run_py") as ssh:
            got = backups_admin._scan(("10.0.0.9", {"name": "vps", "ssh": None}), ["/x"])
            self.assertIsNone(backups_admin._read_machine("10.0.0.8", None, {}, "local")[0])
            ssh.assert_not_called()
        self.assertEqual((got["ok"], got["folders"][0]["path"]), (True, "/home/backup"))

    def test_scan_de_l_agent_prefere_au_ssh(self):
        from msv.backups import backups
        scan = json.dumps({"user": "root", "locs": {"s#0": {"exists": True, "count": 1}}})
        rep = {"10.0.0.9": {"fresh": True, "report": {"data": {"cmds": {"backups": [0, scan]}}}}}
        req = {"locs": {"s#0": {"path": "/x"}}}
        self.assertEqual(backups.agent_scan({"ip": "10.0.0.9", "ssh": "nas"}, req, rep)["user"], "root")
        self.assertIsNone(backups.agent_scan({"ip": "10.0.0.8", "ssh": "nas"}, req, rep))
        self.assertIsNone(backups.agent_scan({"ip": "10.0.0.9", "ssh": "nas"}, {"locs": {"s#1": {}}}, rep))   # out of its list: SSH reads it
        refused = backups.agent_scan({"ip": "10.0.0.9"}, {"locs": {"s#1": {}}}, rep)                         # no SSH: said on the page
        self.assertIn("MSV_BACKUP_DIRS", refused["locs"]["s#1"]["error"])
        rep["10.0.0.9"]["report"]["data"]["cmds"]["backups"] = [1, "sudo: a password is required"]
        self.assertIsNone(backups.agent_scan({"ip": "10.0.0.9", "ssh": "nas"}, req, rep))

    @staticmethod
    def _agent_scanning(d):
        """The rendered agent with its backup state in `d` and a fake root scan: (namespace, scans made, scan config)."""
        ns = {"__name__": "agent_test", "__file__": "/tmp/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        ns["BACKUP_STATE"] = str(Path(d, "backups.json"))
        calls = []
        done = SimpleNamespace(returncode=0, stdout=b'{"locs": {}}', stderr=b"")
        ns["subprocess"] = SimpleNamespace(run=lambda *a, **k: (calls.append(k["input"]) or done), PIPE=-1, TimeoutExpired=TimeoutError)
        return ns, calls, {"python": "/usr/bin/python3", "script": "/x"}

    def test_agent_rescanne_quand_le_serveur_demande_autre_chose(self):
        with tempfile.TemporaryDirectory() as d:
            ns, calls, conf = self._agent_scanning(d)
            self.assertIsNone(ns["backup_scan"](conf, 1000))   # nothing asked yet
            ns["keep_backup_request"]({"locs": {"a": {}}})
            self.assertEqual(ns["backup_scan"](conf, 1000), [0, '{"locs": {}}'])
            ns["backup_scan"](conf, 2000)
            self.assertEqual(len(calls), 1)                    # kept
            ns["backup_scan"](conf, 1000 + ns["BACKUP_EVERY"])
            self.assertEqual(len(calls), 2)                    # too old
            ns["keep_backup_request"]({"locs": {"b": {}}})
            ns["backup_scan"](conf, 1000 + ns["BACKUP_EVERY"])
            self.assertEqual(len(calls), 3)                    # other folders

    def test_agent_relit_avant_chaque_releve_des_sauvegardes_du_serveur(self):
        with tempfile.TemporaryDirectory() as d:
            ns, calls, conf = self._agent_scanning(d)
            ns["keep_backup_request"]({"locs": {"a": {}}, "due": 5000})
            ns["backup_scan"](conf, 1000)
            ns["backup_scan"](conf, 4999)
            self.assertEqual(len(calls), 1)                    # before the time asked: kept
            ns["backup_scan"](conf, 5000)
            ns["backup_scan"](conf, 5900)
            self.assertEqual(len(calls), 2)                    # once after it, not at every report
            ns["keep_backup_request"]({"locs": {"a": {}}, "due": "soon"})
            ns["backup_scan"](conf, 6000)
            self.assertEqual(len(calls), 2)                    # a strange value is ignored

    def test_installeur_pose_pve_et_borgmatic_sans_entree_du_serveur(self):
        import subprocess
        from msv.remote.pve_ssh import PVE_CMD
        text = agents.script("install.sh")
        self.assertIn(PVE_CMD, text)
        self.assertNotIn("__PVE_CMD__", text)
        self.assertEqual(subprocess.run(["bash", "-n"], input=text.encode(), check=False).returncode, 0)
        self.assertIn("$BORG_UNIT.timer", text)

    def test_options_de_l_installation_sans_jeton(self):
        import tempfile as tf
        ns = {"__name__": "agent_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        with tf.TemporaryDirectory() as d:
            ns.update(DIR=d, SUDO_STATE=str(Path(d, "sudo.json")), BACKUP_DIRS=str(Path(d, "dirs")))
            Path(d, "dirs").write_text("/home/backup\n/backup\n/mnt/nas\n")
            calls = []
            ns["run"] = lambda cmd, timeout: calls.append(cmd) or (0, "    (root) NOPASSWD: /usr/sbin/needrestart -b -r l\n")
            cfg = {"token": "msv_agent_secret", "dns": {}, "backups": {}, "borgmatic": True, "npm": {"path": d + "/npm/npm-api.sh"}}
            got = ns["install_options"](cfg, 100000)
            ns["install_options"](cfg, 101000)
            self.assertEqual(len(calls), 1)    # one line in the system log, not one per report
            self.assertEqual(got, {"sudo": True, "smart": False, "dns": True, "borgmatic": True, "backups": True, "backupDirs": ["/mnt/nas"], "npm": "",
                                   "npmVersion": None, "npmAuto": True})   # no script in this folder: version unknown
            self.assertNotIn("secret", json.dumps(got))
            self.assertEqual(ns["install_options"]({"npm": {"path": "/srv/npm-api.sh"}}, 100000 + ns["SUDO_EVERY"])["npm"], "/srv/npm-api.sh")

    def test_token_never_follows_a_redirect(self):
        """An answer that sends the agent elsewhere must not carry its token there."""
        import threading
        from http.server import BaseHTTPRequestHandler, HTTPServer
        seen = []

        class Elsewhere(BaseHTTPRequestHandler):
            def do_GET(self):
                seen.append(self.headers.get("Authorization"))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"ok": true}')

            def log_message(self, *args):
                """Quiet."""

        class Redirects(Elsewhere):
            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                self.send_response(302)
                self.send_header("Location", f"http://localhost:{other.server_port}/")
                self.end_headers()

        ns = {"__name__": "agent_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        said = []
        ns["log"] = said.append
        with HTTPServer(("127.0.0.1", 0), Elsewhere) as other, HTTPServer(("127.0.0.1", 0), Redirects) as first:
            for s in (other, first):
                threading.Thread(target=s.serve_forever, daemon=True).start()
            answer = ns["send"]({"url": f"http://127.0.0.1:{first.server_port}", "token": "msv_agent_test"}, b"{}", tries=1)
            for s in (other, first):
                s.shutdown()
        self.assertEqual(seen, [])
        self.assertIsNone(answer)
        self.assertIn("302", said[0])

    def test_smart_only_with_its_sudo_rule(self):
        """Without the smartctl rule, sudo refuses and mails a security alert: the agent does not ask at all."""
        import tempfile as tf
        for rules, asked in (("    (root) NOPASSWD: /usr/sbin/needrestart -b -r l\n", False),
                             ("    (root) NOPASSWD: /usr/sbin/needrestart -b -r l, /usr/sbin/smartctl -H /dev/*\n", True)):
            ns = {"__name__": "agent_test", "__file__": "/nonexistent/agent.py"}
            exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
            with tf.TemporaryDirectory() as d:
                ns.update(DIR=d, SUDO_STATE=str(Path(d, "sudo.json")), COMMANDS=[ns["SMART_LIST"]], save_cache=lambda *a: None)
                ns["load_cache"] = lambda path=None: {} if path is None else json.loads(Path(path).read_text()) if Path(path).exists() else {}
                ran = []
                ns["run_cached"] = lambda cmd, *a: ran.append(cmd) or (0, "sda\n")
                ns["run"] = lambda cmd, timeout: (0, rules)
                got = ns["collect"]()
                self.assertEqual(any("smartctl -H /dev/sda" in c for c in got), asked, rules)

    def test_smart_asks_only_the_disks_its_rules_name(self):
        ns = {"__name__": "agent_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        rule = ns["smart_rule"]
        self.assertEqual(rule("(root) NOPASSWD: /usr/sbin/smartctl -H /dev/sda, /usr/sbin/smartctl\n    -H /dev/nvme0\n"), ["nvme0", "sda"])
        self.assertEqual(rule("(root) NOPASSWD: /usr/sbin/needrestart -b -r l"), [])
        self.assertIs(rule("(root) NOPASSWD: /usr/sbin/smartctl -H /dev/*"), True)   # rule of an older install
        self.assertIs(rule("(ALL) NOPASSWD: ALL"), True)
        self.assertEqual(ns["smart_disks"]("sda\nsdb\nnvme0n1\n", ["nvme0", "sda"]), ["sda", "nvme0"])   # sdb was added after the install
        self.assertEqual(ns["smart_disks"]("sda\n", []), [])
        both = "(root) NOPASSWD: /usr/sbin/smartctl -H -A /dev/sda, /usr/sbin/smartctl -H /dev/sdb"
        self.assertEqual((rule(both, "-H -A"), rule(both)), (["sda"], ["sdb"]))
        ns["sudo_rules"] = lambda now: {"on": False, "smart": ["sdb"], "smartFull": ["sda"]}
        ns["run"] = lambda cmd, timeout: (0, "sda\nsdb\n" if cmd == health.SMART_LIST_CMD else "x")
        self.assertEqual([c for c in ns["collect"]() if "smartctl -H" in c], [health.smart_full_cmd("sda"), health.smart_cmd("sdb")])

    def test_disk_without_its_rule_does_not_hide_the_others(self):
        good = "SMART overall-health self-assessment test result: PASSED"
        rec = {health.SMART_LIST_CMD: [0, "sda\nsdb\n"], health.smart_cmd("sda"): [0, good]}
        self.assertEqual(health.collect_smart(health.replay_runner(rec)),
                         {"accessible": True, "disks": [{"device": "sda", "healthy": True, "failed": False, "level": "ok"}], "unread": ["sdb"]})
        del rec[health.smart_cmd("sda")]
        self.assertEqual(health.collect_smart(health.replay_runner(rec)), {"accessible": False, "disks": [], "unread": ["sda", "sdb"], "reason": "right"})

    def test_install_sh_one_exact_smart_rule_per_disk(self):
        """The block of MSV_SMART=1, run for real in bash with a fake lsblk."""
        import os
        text = agents.script("install.sh")
        self.assertNotIn('"/usr/sbin/smartctl -H /dev/*"', text)
        block = text[text.index('if [[ "${MSV_SMART:-}" = 1 ]]'):text.index('if [[ "${MSV_SUDO:-}" = 1 ]]')]
        for disks, want in (("sda disk\\nsr0 rom\\nnvme0n1 disk\\nnvme0n2 disk\\nzram0 disk\\nsd;x disk\\n", ["nvme0", "sda"]), ("sr0 rom\\n", [])):
            with tempfile.TemporaryDirectory() as d:
                Path(d, "lsblk").write_text(f"#!/bin/bash\nprintf '{disks}'\n".replace("\\\\", "\\"))
                Path(d, "lsblk").chmod(0o755)
                r = subprocess.run(["bash", "-c", "set -euo pipefail\nRULES=()\n" + block + 'printf "%s\\n" ${RULES[@]+"${RULES[@]}"}'],
                                   env={"PATH": f"{d}:{os.environ['PATH']}", "MSV_SMART": "1"}, capture_output=True, text=True, timeout=20)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(r.stdout.split("\n")[:-1], [f"/usr/sbin/smartctl -H -A /dev/{x}" for x in want] or [""])
            self.assertEqual("no disk found" in r.stderr, not want)

    def test_install_sh_auto_ticks_only_what_the_machine_has(self):
        """The block of MSV_AUTO=1, run for real in bash: fake sudo and virtualization. An application is never ticked: its connector adds it."""
        import os
        text = agents.script("install.sh")
        block = text[text.index("# MSV_AUTO: tick only"):text.index("\nNPM=${MSV_NPM:-}")]
        show = 'echo "sudo=${MSV_SUDO:-} smart=${MSV_SMART:-} dns=${MSV_DNS:-} docker=${MSV_DOCKER:-} borg=${MSV_BORGMATIC:-} npm=${MSV_NPM:-}"'
        for extra, want in (({}, "sudo=1 smart= dns= docker= borg= npm="), ({"MSV_DNS": "1"}, "sudo=1 smart= dns=1 docker= borg= npm="),
                            ({"MSV_AUTO": "0"}, "sudo= smart= dns= docker= borg= npm=")):
            with tempfile.TemporaryDirectory() as d:
                for name, body in (("sudo", "exit 0"), ("systemd-detect-virt", "echo kvm"), ("docker", "[ \"$1\" = ps ] && printf 'npm jc21/nginx-proxy-manager:2\\n'; exit 0")):
                    Path(d, name).write_text(f"#!/bin/bash\n{body}\n")
                    Path(d, name).chmod(0o755)
                env = {"PATH": f"{d}:{os.environ['PATH']}", "MSV_AUTO": "1", **extra}
                r = subprocess.run(["bash", "-c", "set -euo pipefail\nok() { echo \"+ $*\"; }\nASK=(curl -fsS)\nURL=http://x\n" + block + "\n" + show],
                                   env=env, capture_output=True, text=True, timeout=30)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(r.stdout.strip().splitlines()[-1], want)   # NPM runs in Docker: never asked, never set

    def test_install_sh_takes_away_the_root_scripts_it_is_not_asked_for(self):
        text = agents.script("install.sh")
        block = text[text.index("(( DNS )) || rm -f"):text.index("if (( ${#RULES[@]} ))")]
        head = 'set -euo pipefail\nok() { echo "+ $*"; }\nin_docker_group() { :; }\ngpasswd() { echo "gpasswd $*" >&2; }\n'
        with tempfile.TemporaryDirectory() as d:
            names = {"DNS_SCAN": "dns", "PVE_SCAN": "pve", "SCAN": "backup"}
            for f in names.values():
                Path(d, f).write_text("x")
            Path(d, "npm").mkdir()
            env = {"PATH": "/usr/bin:/bin", "DIR": d, "NPM": "", "DNS": "0", "PVE": "0", "BACKUPS": "1", "USER_NAME": "agent", **{k: f"{d}/{f}" for k, f in names.items()}}
            r = subprocess.run(["bash", "-c", head + block + "\necho end"], env=env, capture_output=True, text=True, timeout=20)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(sorted(p.name for p in Path(d).iterdir()), ["backup", "npm"])   # the NPM account is never deleted, only said
            self.assertIn("NPM is no longer read", r.stdout)
            self.assertIn("left the docker group", r.stdout)   # its box unticked: this right is worth root
            again = subprocess.run(["bash", "-c", head + block + "\necho end"], env={**env, "NPM": "/x", "MSV_DOCKER": "1"}, capture_output=True, text=True, timeout=20)
        self.assertEqual(again.stdout, "end\n")

    def test_install_sh_sandbox_leaves_sudo_working(self):
        """Settings that turn NoNewPrivileges on by themselves break sudo: none of them may be in the unit that keeps sudo."""
        import re
        text = agents.script("install.sh")
        tight, loose = re.findall(r'HARDENING="([^"]+)"', text)
        self.assertIn("NoNewPrivileges=true", tight)
        self.assertIn("CapabilityBoundingSet=\n", tight)
        keys = [ln.split("=")[0] for ln in loose.splitlines() if not ln.startswith("#")]
        self.assertEqual(keys, ["CapabilityBoundingSet"])
        unit = text[text.index("ProtectSystem=strict"):]
        self.assertTrue(unit.startswith("ProtectSystem=strict\nProtectControlGroups=true\nReadWritePaths=$WRITABLE\n$HARDENING\nEOF"))

    def test_machine_that_refuses_updates_downloads_nothing(self):
        ns = {"__name__": "agent_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        done = []
        ns.update(log=lambda *a: None, self_update=lambda *a: done.append("agent"), npm_update=lambda *a: done.append("npm"),
                  keep_backup_request=lambda *a: done.append("backups"))
        answer = {"ok": True, "update": {"path": "x"}, "npm_update": {"path": "y"}, "backups": {}}
        self.assertFalse(ns["follow"]({"updates": False, "backups": {}}, answer))
        self.assertEqual(done, ["backups"])                                # a reading asked is still followed
        done.clear()
        self.assertTrue(ns["follow"]({"backups": {}}, answer))             # installed before this choice: as before
        self.assertEqual(done, ["backups", "npm", "agent"])

    def test_npm_script_of_a_machine_that_refuses_updates(self):
        from unittest import mock
        from msv.remote import npmapi
        rep = {"data": {"cmds": {"options": [0, json.dumps({"npm": "", "npmVersion": "0.1"})]}}}
        with mock.patch.object(npmapi, "served_script", return_value="x"):
            self.assertTrue(agents.npm_update(rep, False))
            self.assertIsNone(agents.npm_update({**rep, "updates": False}, True))
        state = agents.npm_state({**rep, "updates": False})
        self.assertEqual((state["refused"], state["auto"], state["outdated"]), (True, False, True))

    def test_install_sh_add_keeps_what_is_in_place(self):
        """MSV_ADD=smart, its block run for real: options read again from the files of root, and a config.json rewritten by the agent account gives nothing more."""
        text = agents.script("install.sh")
        block = text[text.index("ALLOW_HTTP=${MSV_ALLOW_HTTP:-}"):text.index("\nURL=${MSV_URL:-}")]
        rules = ("/usr/bin/fail2ban-client banned", "/usr/bin/python3 /scan/backup-scan.py")
        owner = "myservices-agent ALL=(bob) NOPASSWD: /home/bob/npm-api.sh --json --host-list\n"
        for npm, want_npm in ((owner, "/home/bob/npm-api.sh"), ("", "")):
            with tempfile.TemporaryDirectory() as d:
                d = Path(d)
                conf = {"url": "http://192.168.1.10:8090", "token": "msv_agent_abc", "interval": 600, "npm": {"path": "/bin/sh", "auto": False}, "dns": {}}
                (d / "config.json").write_text(json.dumps(conf))
                (d / "sudoers").write_text("".join(f"myservices-agent ALL=(root) NOPASSWD: {r}\n" for r in rules) + npm)
                (d / "backup-dirs").write_text("/home/backup\n/var/backups\n/backup\n/backups\n/srv/a\n/srv/b\n")
                (d / "smartctl").write_text("")
                (d / "smartctl").chmod(0o755)
                head = (f"set -euo pipefail\ndie() {{ echo \"x $*\" >&2; exit 1; }}\nok() {{ :; }}\nin_docker_group() {{ false; }}\nDIR={d}\nUSER_NAME=myservices-agent\nSUDOERS={d}/sudoers\n"
                        f"SCAN=/scan/backup-scan.py\nDNS_SCAN=/scan/dns-scan.py\nPVE_SCAN=/scan/pve-scan.sh\nETC_DIR={d}\nBORG_UNIT=none-such\n")
                tail = '\nfor v in TOKEN MINUTES SMART SUDO DNS BACKUPS BACKUP_DIRS BORGMATIC NPM NPM_URL NPM_AUTO CODE; do n=MSV_$v; echo "$v=${!n}"; done; for v in NO_PVE NO_FAIL2BAN; do echo "$v=${!v}"; done; echo "HTTP=$ALLOW_HTTP"'
                env = {"PATH": "/usr/bin:/bin:/usr/local/bin", "MSV_ADD": "smart", "MSV_URL": "http://192.168.1.10:8090", "MSV_DNS": "1"}
                run = lambda **more: subprocess.run(["bash", "-c", head + block.replace("/usr/sbin/smartctl", f"{d}/smartctl") + tail], env={**env, **more}, capture_output=True, text=True, timeout=20)  # noqa: E731
                r = run()
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertEqual(dict(ln.split("=", 1) for ln in r.stdout.splitlines()),
                                 {"TOKEN": "msv_agent_abc", "MINUTES": "10", "SMART": "1", "SUDO": "1", "DNS": "", "BACKUPS": "1", "BACKUP_DIRS": "/srv/a,/srv/b",
                                  "BORGMATIC": "", "NPM": want_npm, "NPM_URL": "", "NPM_AUTO": "0", "CODE": "", "NO_PVE": "1", "NO_FAIL2BAN": "", "HTTP": "1"})
                said = lambda **more: dict(ln.split("=", 1) for ln in run(**more).stdout.splitlines() if "=" in ln)   # noqa: E731
                got = said(MSV_ADD="backups", MSV_BACKUP_DIRS="/srv/c")
                self.assertEqual((got["BACKUP_DIRS"], got["SMART"], got["SUDO"]), ("/srv/a,/srv/b,/srv/c", "", "1"))   # added to the others, and nothing else
                got = said(MSV_ADD="npm", MSV_NPM_URL="http://10.0.0.2:81")
                self.assertEqual((got["NPM"], got["NPM_URL"], got["NPM_AUTO"]), ("install", "http://10.0.0.2:81", "0"))   # the refusal of updates is kept
                self.assertEqual(said(MSV_ADD="dns")["DNS"], "1")
                self.assertEqual(said()["NO_PVE"], "1")   # no such rule in place: not given by the way
                (d / "npm").mkdir()
                for name in ("npm-api.sh", "npm-api.sh.bak", "npm-api.conf"):
                    (d / "npm" / name).write_text("")
                got = said(MSV_ADD="", MSV_DROP="fail2ban,npm")
                self.assertEqual([p.name for p in (d / "npm").iterdir()], ["npm-api.conf"])   # its script goes, the NPM account is never deleted
                self.assertEqual((got["NO_FAIL2BAN"], got["NPM"], got["BACKUPS"], got["SMART"]), ("1", "", "1", ""))
                self.assertIn("MSV_BACKUP_DIRS", run(MSV_ADD="backups").stderr)
                self.assertIn("only smart", run(MSV_ADD="docker").stderr)
                self.assertIn("MSV_DROP", run(MSV_DROP="sudo;reboot").stderr)
                (d / "smartctl").unlink()
                self.assertIn("smartmontools", run().stderr)
                (d / "config.json").unlink()
                self.assertIn("No MyServices agent", run().stderr)

    def test_install_sh_first_report_waits_for_the_end_of_the_minute(self):
        """One report a minute is taken (MIN_GAP): the wait is run for real in bash, with a false sleep, from the log of the agent."""
        text = agents.script("install.sh")
        block = text[text.index("seconds_to_wait() {"):text.index('echo "  First report..."')]
        self.assertLessEqual(agents.MIN_GAP, 61)
        now = time.time()
        stamp = lambda age: time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(now - age))   # noqa: E731
        for same, log, waits in (("1", f"{stamp(400)} report sent to x\n{stamp(20)} report sent to x\n{stamp(1)} other line\n", True), ("1", f"{stamp(200)} report sent to x\n", False),
                                 ("1", "x[$(id)] report sent\n", False), ("1", None, False), ("", f"{stamp(20)} report sent to x\n", False)):
            with self.subTest(same=same, log=log), tempfile.TemporaryDirectory() as d:
                if log is not None:
                    Path(d, "agent.log").write_text(log)
                r = subprocess.run(["bash", "-c", f"set -euo pipefail\nDIR={d}\nUNIT=u\nSAME_TOKEN={same}\nsystemctl() {{ :; }}\nsleep() {{ echo SLEEP $1; }}\n" + block],
                                   capture_output=True, text=True, timeout=20)
                self.assertEqual(r.returncode, 0, r.stderr)
                slept = [int(ln.split()[1]) for ln in r.stdout.splitlines() if ln.startswith("SLEEP")]
                self.assertEqual(bool(slept), waits, r.stdout)
                if waits:
                    self.assertTrue(30 <= slept[0] <= 41, slept)

    def test_virtual_machine_told_by_its_agent(self):
        rep = lambda out: {"data": {"kind": "linux", "cmds": {health.VIRT_CMD: [0, out]}}}   # noqa: E731
        self.assertTrue(agents.is_vm(rep("kvm\n")))
        for rep_ in (rep("none\n"), rep(""), {}, None):
            self.assertFalse(agents.is_vm(rep_))

    def test_install_sh_updates_choice(self):
        """The block that decides it, run for real in bash: a new install refuses, an older one keeps accepting, a choice given wins."""
        text = agents.script("install.sh")
        block = text[text.index('case "${MSV_UPDATES:-}" in'):]
        block = block[:block.index("esac") + 4]
        old, yes, no = '{"url": "u", "token": "t"}', '{"url": "u", "updates": true}', '{"url": "u", "updates": false}'
        for conf, given, want in ((None, "", "false"), (old, "", "true"), (yes, "", "true"), (no, "", "false"),
                                  (None, "1", "true"), (no, "1", "true"), (old, "0", "false"), (None, "yes", "")):
            with tempfile.TemporaryDirectory() as d:
                if conf:
                    Path(d, "config.json").write_text(conf)
                r = subprocess.run(["bash", "-c", f'set -euo pipefail\ndie() {{ exit 1; }}\nDIR={d}\n{block}\necho $UPDATES'],
                                   env={"PATH": "/usr/bin:/bin", "MSV_UPDATES": given}, capture_output=True, text=True, timeout=20)
            self.assertEqual(r.stdout.strip(), want, (conf, given, r.stderr))

    def test_options_lues_par_le_serveur_sans_chemin_dangereux(self):
        rep = lambda o: {"data": {"cmds": {"options": [0, json.dumps(o)]}}}  # noqa: E731
        self.assertEqual(agents.options_of(rep({"sudo": True, "dns": False, "backups": True, "backupDirs": ["/mnt/nas", "/x; rm", 3], "npm": "/a/npm-api.sh"})),
                         {"sudo": True, "backups": True, "backupDirs": "/mnt/nas", "npm": "/a/npm-api.sh"})
        self.assertEqual(agents.options_of(rep({"npm": "/a;reboot", "dns": "yes"})), {})
        self.assertEqual(agents.options_of(rep({"npm": ""})), {"npm": ""})
        self.assertEqual(agents.options_of(None), {})
        self.assertEqual(agents.options_of({"data": {"cmds": {"options": [0, "not json"]}}}), {})
        self.assertEqual(agents.options_of(rep(["x"])), {})

    def test_install_number_written_sent_and_compared(self):
        text = agents.script("install.sh")
        self.assertNotIn("__INSTALL_REV__", text)
        self.assertIn(f"INSTALL_REV={agents.INSTALL_REV} ", text)
        self.assertIn('"install": %d', text)
        ns = {"__name__": "agent_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        ns["has_sudo"] = lambda now: False
        self.assertEqual(ns["install_options"]({"install": 1}, 0)["install"], 1)
        self.assertNotIn("install", ns["install_options"]({}, 0))
        rep = lambda o: {"data": {"cmds": {"options": [0, json.dumps(o)]}}}  # noqa: E731
        self.assertTrue(agents.install_behind(rep({"install": agents.INSTALL_REV - 1})))
        self.assertFalse(agents.install_behind(rep({"install": agents.INSTALL_REV})))
        self.assertFalse(agents.install_behind(rep({"sudo": True})))   # installed before the number: never asked for
        self.assertFalse(agents.install_behind(rep({"install": True})))
        self.assertFalse(agents.install_behind(None))
        self.assertNotIn("install", agents.options_of(rep({"install": 0, "sudo": True})))   # never put in the next command

    def test_npm_stops_at_the_first_list_that_fails(self):
        ns = {"__name__": "agent_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        calls = []
        ns["run"] = lambda cmd, timeout: calls.append(cmd) or (1, "curl: (7) Failed to connect to 127.0.0.1 port 81")
        out = ns["npm_lists"]({"path": "/opt/myservices-agent/npm/npm-api.sh"})
        self.assertEqual(len(calls), 1)
        self.assertEqual([v[0] for v in out.values()], [1])

    def test_npm_server_reports_the_failed_list_of_a_cut_report(self):
        from msv.remote import npmapi
        from unittest import mock
        first = next(iter(npmapi.LISTS.values()))[1]
        rep = {"fresh": True, "report": {"data": {"cmds": {f"npm {first}": [1, "curl: (7) Failed to connect"]}}}}
        with mock.patch("msv.machines.agent_reports.fresh_reports", return_value={"10.0.0.9": rep}):
            with self.assertRaisesRegex(npmapi.NPMError, "Failed to connect"):
                npmapi._from_agent({"agent": "10.0.0.9", "name": "npm"})
            rep["report"]["data"]["cmds"] = {}
            with self.assertRaisesRegex(npmapi.NPMError, "MSV_NPM"):
                npmapi._from_agent({"agent": "10.0.0.9", "name": "npm"})

    def test_options_keep_docker_ticked_when_the_agent_reads_containers(self):
        from connectors import docker_ssh
        ps = "web|nginx:1|0.0.0.0:8080->80/tcp|Up 2 days|site||||\n" + docker_ssh.ENV_MARK + "\n"
        rep = lambda rc, out: {"data": {"kind": "linux", "cmds": {"options": [0, json.dumps({"sudo": True})], docker_ssh.DOCKER_SH: [rc, out]}}}  # noqa: E731
        self.assertEqual(agents.options_of(rep(0, ps)), {"sudo": True, "docker": True})
        self.assertEqual(agents.options_of(rep(0, "")), {"sudo": True, "docker": True})   # no container for now: a new command must not take the right away
        self.assertEqual(agents.options_of(rep(1, "permission denied")), {"sudo": True})   # no docker group: the box stays off

    def test_scan_dns_lit_les_outils_sans_les_comptes(self):
        ns = {"__name__": "dns_test"}
        exec(compile(agents.script("dns-scan.py"), "<dns-scan>", "exec"), ns)
        yaml = "users:\n  - name: admin\n    password: $2a$secret\nfiltering:\n  rewrites:\n    - domain: A.lan\n      answer: 10.0.0.1\n  user_rules:\n    - '||x.com^'\n"
        ns["read"] = lambda p: yaml if p == ns["ADGUARD_FILES"][0] else None
        got = ns["adguard"]({})
        self.assertEqual([x["domain"] for x in got["rewrites"]], ["a.lan"])
        self.assertEqual(got["user_rules"], ["||x.com^"])
        self.assertNotIn("secret", json.dumps(got))
        toml = 'x = 1\n  hosts = [\n    "10.0.0.2 nas.lan nas",\n    "10.0.0.3 tv.lan"\n  ] ### CHANGED\n'
        self.assertEqual([(x["domain"], x["answer"]) for x in ns["pihole_records"](toml, "10.0.0.4 old.lan\n")],
                         [("nas.lan", "10.0.0.2"), ("nas", "10.0.0.2"), ("tv.lan", "10.0.0.3"), ("old.lan", "10.0.0.4")])
        self.assertEqual([(x["domain"], x["answer"]) for x in ns["dnsmasq_records"]("address=/a.lan/10.0.0.5\n#address=/b/1\nhost-record=c.lan,10.0.0.6\n")],
                         [("a.lan", "10.0.0.5"), ("c.lan", "10.0.0.6")])
        self.assertEqual([(x["domain"], x["answer"]) for x in ns["unbound_records"]('  local-data: "d.lan. 3600 IN A 10.0.0.7"\n  local-data: "e.lan A 10.0.0.8"\n')],
                         [("d.lan", "10.0.0.7"), ("e.lan", "10.0.0.8")])

    def test_scan_dns_lit_les_zones_bind(self):
        ns = {"__name__": "dns_test"}
        exec(compile(agents.script("dns-scan.py"), "<dns-scan>", "exec"), ns)
        files = {"/etc/bind/named.conf": 'include "/etc/bind/local.conf";\noptions { directory "/var/cache/bind"; };\n',
                 "/etc/bind/local.conf": '// comment\nzone "home.lan" { type master; file "db.home"; };\nzone "0.0.10.in-addr.arpa" { type master; file "db.rev"; };\n'
                                         'zone "fwd.lan" { type forward; forwarders { 10.0.0.9; }; };\n',
                 "/var/cache/bind/db.home": '$TTL 3600\n@ IN SOA ns.home.lan. a.home.lan. (\n  2026 ; serial\n  1h )\n@ IN NS ns\n  IN A 10.0.0.1\nnas 3600 IN A 10.0.0.2 ; note\n'
                                            '  AAAA fd00::2\nabs.other.lan. A 10.0.0.3\n$ORIGIN sub.home.lan.\ntv A 10.0.0.4\nwww CNAME nas\n'}
        zones, base = ns["bind_zones"](files.get)
        self.assertEqual(zones, [("home.lan", "db.home")])
        ns["read"] = files.get
        from unittest import mock
        with mock.patch("os.path.exists", side_effect=lambda path: path == "/etc/bind/named.conf"):
            got = ns["bind"]({})
        self.assertEqual([(x["domain"], x["answer"]) for x in got["rewrites"]],
                         [("home.lan", "10.0.0.1"), ("nas.home.lan", "10.0.0.2"), ("nas.home.lan", "fd00::2"), ("abs.other.lan", "10.0.0.3"), ("tv.sub.home.lan", "10.0.0.4")])
        self.assertEqual(base, "/var/cache/bind")

    @staticmethod
    def dns_scan(files):
        """The DNS scan as served, with a Docker made of {path in the container: text or {name: text}}."""
        import io
        import tarfile
        ns = {"__name__": "dns_test"}
        exec(compile(agents.script("dns-scan.py"), "<dns-scan>", "exec"), ns)

        def docker_raw(*args):
            if args[0] == "inspect":
                return b'[["-conf", "/conf/Corefile"], ""]'
            found = files.get(args[2].split(":", 1)[1])
            if args[0] != "cp" or found is None:
                return None
            buf = io.BytesIO()
            with tarfile.open(fileobj=buf, mode="w") as tar:
                for name, text in (found if isinstance(found, dict) else {"f": found}).items():
                    info = tarfile.TarInfo(name)
                    info.size = len(text.encode())
                    tar.addfile(info, io.BytesIO(text.encode()))
            return buf.getvalue()
        ns.update(docker_raw=docker_raw, read=lambda path: None, conf_files=lambda *patterns: "")
        return ns

    @staticmethod
    def pairs(got):
        return [(x["domain"], x["answer"]) for x in got["rewrites"]]

    def test_scan_dns_lit_unbound_dans_docker_sans_shell(self):
        ns = self.dns_scan({"/etc/unbound": {"unbound/unbound.conf": 'server:\n', "unbound/a.conf": 'local-data: "nas.lan. A 10.0.0.2"\n', "unbound/root.key": 'local-data: "no.lan A 1.1.1.1"\n'}})
        self.assertEqual(self.pairs(ns["unbound"]({"unbound": "dns"})), [("nas.lan", "10.0.0.2")])
        self.assertIsNone(ns["unbound"]({}))
        self.assertIsNone(self.dns_scan({})["unbound"]({"unbound": "dns"}))

    def test_scan_dns_lit_coredns(self):
        ns = self.dns_scan({
            "/conf/Corefile": '# main\n(common) {\n  errors\n  hosts {\n    10.0.0.9 snip.lan\n    fallthrough\n  }\n}\n'
                              'lan:53,\ndns://home.arpa {\n  import common\n  root /zones\n  hosts my.hosts lan {\n    10.0.0.3 tv.lan tv.other # note\n    ttl 60\n  }\n  file db.home home.arpa\n}\n'
                              '. {\n  forward . 1.1.1.1 {\n    max_fails 2\n  }\n  import extra.conf\n}\n',
            "/conf/extra.conf": "hosts {\n  10.0.0.8 any.example\n}\n",
            "/zones/my.hosts": "10.0.0.2 nas.lan # disk\n# 10.0.0.7 off.lan\n",
            "/zones/db.home": "@ IN SOA ns a 1 2 3 4 5\nprinter IN A 10.0.0.4\n"})
        self.assertEqual(self.pairs(ns["coredns"]({"coredns": "dns"})),
                         [("snip.lan", "10.0.0.9"), ("nas.lan", "10.0.0.2"), ("tv.lan", "10.0.0.3"), ("printer.home.arpa", "10.0.0.4"), ("any.example", "10.0.0.8")])
        self.assertIsNone(ns["coredns"]({}))
        self.assertEqual([ns["corefile_of"](a, "/") for a in (["-conf=/x"], ["--conf", "y"], ["-dns.port", "53"])], ["/x", "/y", "/Corefile"])

    def test_scan_dns_ignore_les_exporters(self):
        ns = self.dns_scan({})
        ns["docker"] = lambda *a: "exp ar51an/unbound-exporter\ndns klutchell/unbound:1\ncore coredns/coredns\n"
        self.assertEqual(ns["containers"](), {"unbound": "dns", "coredns": "core"})

    def test_connecteur_dns_agent_reunit_les_outils_et_adguard_passe_par_l_agent(self):
        from unittest import mock
        from connectors import adguard
        tools = {"pihole": {"rewrites": [{"domain": "a", "answer": "1", "enabled": True}], "user_rules": []}, "adguard": {"rewrites": [], "user_rules": ["r"], "version": "0.107"}}
        c = adguard.LocalDns({"name": "x", "ip": "10.0.0.2"}, mock.Mock())
        with mock.patch.object(adguard, "agent_dns", return_value=tools):
            got = c.collect()
            self.assertEqual((got["tools"], got["user_rules"]), (["adguard", "pihole"], ["r"]))
            ssh = mock.Mock()
            ag = adguard.AdGuard({"name": "x", "ip": "10.0.0.2", "ssh": "nas", "target": "c"}, ssh)
            self.assertEqual(ag.collect()["user_rules"], ["r"])
            self.assertEqual(ag.version(), "0.107")
            ssh.ssh.assert_not_called()
        with mock.patch.object(adguard, "agent_dns", return_value={}), self.assertRaisesRegex(adguard.ConnectorError, "droit à ajouter"):
            c.collect()

    def test_install_sh_regles_npm_exactes(self):
        from msv.remote import npmapi
        text = agents.script("install.sh")
        for _, opt in npmapi.LISTS.values():
            self.assertIn(opt, text.split("for o in ")[1].split(";")[0].split())
        self.assertIn('ALL=($NPM_USER) NOPASSWD: $NPM --json $o', text)

    def test_v5_services_en_marche(self):
        from msv.collect import hostinfo
        out = "##UNITS /lib/systemd/system/cron.service /etc/systemd/system/backup-job.service /usr/lib/systemd/system/getty@.service /usr/local/lib/systemd/system/tool.service\n"
        self.assertEqual(hostinfo.parse_units(out), [{"name": "backup-job", "own": True}, {"name": "cron", "own": False}, {"name": "getty", "own": False}, {"name": "tool", "own": True}])
        self.assertEqual(hostinfo.parse_units("##OS Debian\n"), [])
        remote = "##OS Debian\n##UP 1\n"
        inv = agents.linux_inventory({"data": {"kind": "linux", "cmds": {hostinfo.REMOTE: [0, remote], hostinfo.UNITS_SH: [0, out]}}})
        self.assertEqual(inv["info"]["units"], hostinfo.parse_units(out))
        self.assertIsNone(agents.linux_inventory({"data": {"kind": "linux", "cmds": {hostinfo.REMOTE: [0, remote]}}})["info"]["units"])   # agent 4: still served, the page asks for its update

    def test_v4_inventaire_lu_comme_par_ssh(self):
        from msv.collect import hostinfo
        from connectors import docker_ssh, process
        remote = ("##OS Debian GNU/Linux 12 (bookworm)\n##KERNEL 6.1.0\n##UP 3600\n##SVC apache2=active nginx=inactive\n"
                  "##SSHDR no\n##DOCKERBIN yes\n##DOCKER 1\n##VIRT kvm\n")
        ps = "web|nginx:1|0.0.0.0:8080->80/tcp, 127.0.0.1:3011->3000/tcp|Up 2 days|site||||\n" + docker_ssh.ENV_MARK + "\n"
        ss = 'LISTEN 0 511 0.0.0.0:80 0.0.0.0:* users:(("apache2",pid=1,fd=4))\nLISTEN 0 5 127.0.0.1:3011 0.0.0.0:*\n'
        report = {"data": {"kind": "linux", "cmds": {hostinfo.REMOTE: [0, remote], docker_ssh.DOCKER_SH: [0, ps],
                                                      docker_ssh.NET_SH: [0, "_host=192.168.1.61/24\n"], process.LISTEN_SH: [0, ss]}}}
        inv = agents.linux_inventory(report)
        self.assertEqual(inv["info"], {**hostinfo.parse_host_info(remote), "via": "agent", "units": None})
        self.assertEqual((inv["info"]["os"], inv["info"]["apache"]), ("Debian GNU/Linux 12 (bookworm)", True))
        self.assertEqual(inv["containers"], docker_ssh.parse_containers(ps))
        self.assertEqual((inv["containers"][0]["ports"], inv["containers"][0]["local_ports"]), ([(8080, 80)], [3011]))
        self.assertEqual(inv["internal"], {"192.168.1.61": "_host"})
        self.assertEqual(inv["ports"], {80: {"name": "apache2", "lan": True, "addr": "0.0.0.0"}})

    def test_v4_inventaire_absent_ou_docker_refuse(self):
        from connectors import docker_ssh
        self.assertIsNone(agents.linux_inventory({"data": {"disks": []}}))   # Windows report
        old = agents.linux_inventory({"data": {"kind": "linux", "cmds": {health.REBOOT_CMD: [0, "no\n"]}}})   # agent 3: nothing to read
        self.assertEqual(old, {"info": None, "containers": None, "internal": None, "ports": None})
        denied = {docker_ssh.DOCKER_SH: [1, "permission denied while trying to connect to the Docker daemon socket"]}
        self.assertIsNone(agents.linux_inventory({"data": {"kind": "linux", "cmds": denied}})["containers"])   # inaccessible, not absent
        missing = {docker_ssh.DOCKER_SH: [127, "sh: 1: docker: not found"]}
        self.assertEqual(agents.linux_inventory({"data": {"kind": "linux", "cmds": missing}})["containers"], [])   # no Docker here

    def test_open_ports_with_or_without_their_program(self):
        from connectors import process
        rep = lambda out, kind="linux": {"data": {"kind": kind, "cmds": {process.LISTEN_SH: [0, out]}}}  # noqa: E731
        ss = ('LISTEN 0 128 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=1,fd=3))\n'
              "LISTEN 0 128 127.0.0.1:8923 0.0.0.0:*\n"   # a program of another account: no name without root, open all the same
              "LISTEN 0 128 [::]:3000 [::]:*\n")
        self.assertEqual(agents.open_ports(rep(ss)), {22, 8923, 3000})
        self.assertIsNone(agents.open_ports({"data": {"kind": "linux", "cmds": {process.LISTEN_SH: [1, "ss: not found"]}}}))
        self.assertIsNone(agents.open_ports({"data": {"kind": "linux", "cmds": {}}}))
        self.assertIsNone(agents.open_ports(rep(ss, "windows")))
        self.assertIsNone(agents.open_ports(None))

    def test_host_network_port_kept_only_when_open(self):
        from msv.collect import myservices
        self.assertFalse(myservices.env_port_open({22, 3000}, 3025))   # an agent that only connects out: PORT of its image, nothing listens
        self.assertTrue(myservices.env_port_open({22, 3025}, 3025))
        self.assertTrue(myservices.env_port_open(None, 3025))          # no fresh agent report: kept, as before

    def test_inventaire_servi_par_l_agent_seulement_complet(self):
        from msv.collect import hostinfo
        from connectors import docker_ssh, process
        remote = "##OS Debian\n##KERNEL 6.1\n##UPTIME 100\n"
        full = {hostinfo.REMOTE: [0, remote], docker_ssh.DOCKER_SH: [0, docker_ssh.ENV_MARK + "\n"], docker_ssh.NET_SH: [0, "_host=10.0.0.5/24\n"],
                process.LISTEN_SH: [0, 'LISTEN 0 128 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=1,fd=3))\n']}
        rep = lambda cmds: {"data": {"kind": "linux", "cmds": cmds}}  # noqa: E731
        self.assertTrue(agents.serves_inventory(rep(full)))
        self.assertEqual(agents.listening_ports(rep(full)), {22})
        for missing in (hostinfo.REMOTE, docker_ssh.NET_SH, process.LISTEN_SH):   # a missing section: SSH keeps reading, no port is taken for closed
            part = {k: v for k, v in full.items() if k != missing}
            self.assertFalse(agents.serves_inventory(rep(part)))
        self.assertIsNone(agents.listening_ports(rep({k: v for k, v in full.items() if k != process.LISTEN_SH})))
        self.assertFalse(agents.serves_inventory({"data": {"disks": []}}))
        self.assertEqual(agents.inventory_gaps({"data": {"disks": []}}), [])
        self.assertEqual(agents.inventory_gaps(rep(full)), [])
        nameless = {**full, process.LISTEN_SH: [0, "LISTEN 0 128 0.0.0.0:22 0.0.0.0:*\n"]}   # `ss` without root: ports, no process
        self.assertEqual(agents.inventory_gaps(rep(nameless)), ["sudo"])
        self.assertEqual(agents.inventory_gaps(rep({k: v for k, v in full.items() if k != docker_ssh.NET_SH})), ["docker"])

    def test_droits_manquants_lus_dans_la_section_sante(self):
        rep = lambda out: {"data": {"kind": "linux", "cmds": {health.SYSTEM_CMD: [0, out]}}}  # noqa: E731
        self.assertEqual(agents.rights_gaps(rep("@@nr\nNOSUDO\n@@f2b\nNOSUDO\n")), ["needrestart", "fail2ban"])
        self.assertEqual(agents.rights_gaps(rep("@@nr\nNEEDRESTART-KSTA: 1\n@@f2b\nNOANSWER\n")), [])
        self.assertEqual(agents.rights_gaps(rep("@@nr\n@@f2b\n")), [])   # tools not installed
        self.assertEqual(agents.rights_gaps(rep("@@now 1\n")), [])        # agent too old for these sections
        self.assertEqual(agents.rights_gaps({"data": {"disks": []}}), [])  # Windows report
        self.assertEqual(agents.rights_gaps(None), [])

    def test_v4_info_machine_gardee_une_heure(self):
        from msv.collect import hostinfo
        ns: dict = {"__name__": "agent_under_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        self.assertEqual(ns["CACHED"][hostinfo.REMOTE], 3600)
        self.assertIn(hostinfo.UNITS_SH, ns["COMMANDS"])
        self.assertTrue(all(len(c) <= agents.MAX_LINUX_CMD for c in ns["COMMANDS"]))   # every command fits the server limit

    def test_commande_d_installation(self):
        win = agents.install_command("http://192.168.1.10:8090", "msv_code_x")
        self.assertIn("iex (iwr", win)
        lin = agents.install_command("http://192.168.1.10:8090", "msv_code_x", "linux")
        self.assertIn("export MSV_CODE='msv_code_x'", lin)
        self.assertIn("/agent/install.sh", lin)
        self.assertIn('sudo env MSV_URL="$MSV_URL" MSV_CODE="$MSV_CODE" bash', lin)
        self.assertNotIn("iex", lin)

    def test_versions_et_empreintes_par_type(self):
        self.assertEqual(agents.version_of("linux"), agents.LINUX_VERSION)
        self.assertEqual(agents.version_of("windows"), agents.VERSION)
        self.assertNotEqual(agents.script_sha256("agent.py"), agents.script_sha256("agent.ps1"))
        first, second = agents.script_sha256("agent.py"), agents.script_sha256("agent.py")
        self.assertEqual(first, second)   # stable: the agent compares it to what it downloads


class HubAgentVersions(unittest.TestCase):
    """health.hub_agent_versions: the version of each Beszel agent from the connector's last good reading, never a new call."""

    def test_depuis_le_dernier_releve_du_connecteur(self):
        from unittest import mock
        import connectors
        conn = SimpleNamespace(type="beszel", name="hub")
        other = SimpleNamespace(type="homeassistant", name="ha")
        with tempfile.TemporaryDirectory() as d:
            state = Path(d) / "connectors.json"
            state.write_text(json.dumps({"beszel/hub": {"ok": True, "last": {"systems": [
                {"name": "Jarvis", "host": "10.0.0.1", "agent": "0.21.2"}, {"name": "tower", "host": "tower.lan", "agent": "0.20.0"},
                {"name": "nobody", "host": "10.0.0.99", "agent": "0.1"}, {"name": "Old", "host": "10.0.0.3"}]}}}), encoding="utf-8")
            meta = {"machines": {"10.0.0.1": {"name": "Jarvis"}, "10.0.0.2": {"name": "Tower"}, "10.0.0.3": {"name": "Old"}}}
            with mock.patch.object(health, "CONNECTORS_STATE", state), mock.patch.object(connectors, "instances", return_value=[conn, other]):
                got = health.hub_agent_versions(meta)
            with mock.patch.object(connectors, "instances", side_effect=connectors.ConnectorError("x")):
                self.assertEqual(health.hub_agent_versions(meta), {})
        self.assertEqual(got, {"10.0.0.1": {"beszel": "0.21.2"}, "10.0.0.2": {"beszel": "0.20.0"}})   # by address, else by name; none without a version


class AgentToolsRefresh(unittest.TestCase):
    """Agent 15: « read again now » forgets its kept reading of the programs installed by hand and sends one more report, once."""

    def agent(self, answers):
        ns: dict = {"__name__": "agent_under_test", "__file__": "/nonexistent/agent.py"}
        exec(compile(agents.script("agent.py"), "agent.py", "exec"), ns)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        ns["CACHE_PATH"] = str(Path(self.tmp.name) / "cache.json")
        ns["save_cache"]({installed.TOOLS_CMD: [1.0, 0, "D\t1\n"], health.APT_CMD: [1.0, 0, "apt"]})
        sent, slept, clock = [], [], {"t": 1000.0}
        ns["load_config"] = lambda: {"url": "http://x", "token": "t"}
        ns["collect"] = lambda skip=(): {"c": [0, "x"]}
        ns["log"] = lambda msg: None
        ns["send"] = lambda cfg, body: sent.append(body) or answers.pop(0)
        ns["time"] = SimpleNamespace(time=lambda: clock["t"], sleep=lambda s: slept.append(s))
        return ns, sent, slept

    def test_une_relecture_puis_un_releve_de_plus(self):
        ns, sent, slept = self.agent([{"ok": True, "tools_refresh": True}, {"ok": True, "tools_refresh": True}])
        self.assertEqual(ns["main"](), 0)
        self.assertEqual((len(sent), slept), (2, [ns["TOOLS_AGAIN_WAIT"]]))   # never a third: the second run does not loop
        self.assertEqual(list(ns["load_cache"]()), [health.APT_CMD])   # its own reading forgotten, the others kept
        self.assertEqual(ns["TOOLS_MARK"], installed.MARK)

    def test_rien_sans_demande_ni_avec_une_mise_a_jour(self):
        ns, sent, slept = self.agent([{"ok": True}])
        ns["main"]()
        self.assertEqual((len(sent), slept, len(ns["load_cache"]())), (1, [], 2))
        ns, sent, slept = self.agent([{"ok": True, "tools_refresh": True, "update": {"path": "/nope"}}])
        ns["main"]()
        self.assertEqual((len(sent), slept), (1, []))   # the update first: the request waits for the next report

    def test_pas_de_releve_de_plus_apres_une_longue_collecte(self):
        ns, sent, slept = self.agent([{"ok": True, "tools_refresh": True}])
        calls = []   # the start of the run, then every later reading of the clock past TOOLS_AGAIN_MAX
        ns["time"] = SimpleNamespace(time=lambda: calls.append(1) or (1000.0 if len(calls) == 1 else 1000.0 + ns["TOOLS_AGAIN_MAX"] + 1),
                                     sleep=lambda s: slept.append(s))
        ns["main"]()
        self.assertEqual((len(sent), slept), (1, []))


if __name__ == "__main__":
    unittest.main()
