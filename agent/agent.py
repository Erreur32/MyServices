#!/usr/bin/env python3
"""MyServices agent for Linux: runs a fixed list of read-only commands on this machine and sends their outputs to MyServices.

- Read-only: it runs only the commands listed below (the same ones MyServices runs over SSH), changes nothing and listens on no port.
- It never runs anything it is told by the server. The server only answers "ok", may offer a newer version of this very script
  (self-update, below), and may ask it to read the programs installed by hand again now rather than at the end of their 6 h ("read again
  now" in MyServices): it then forgets its own last output of that fixed command and sends one more report a little later.
- MyServices reads the outputs with the same code as an SSH session, so the machine looks the same whichever way it is followed.
- The machine may refuse any new script from the server ("updates": false in config.json, the default of a new install): nothing is then
  downloaded, whatever the server answers, and only the install command run again on the machine changes this script.
- A new script is installed only when it is signed by the author of MyServices (SIGN_KEY below, the public key this agent was installed with):
  a hacked server cannot run anything here.
- Slow commands (apt list, the big files of /var/log, SMART) run at most once per hour or every 6 h: their last output is kept in cache.json
  and sent again in between. The report is sent compressed (gzip).

Config: config.json next to this script ({url, token, interval}; cert: the certificate MyServices made itself, then the only one trusted). Python 3.6 or newer, standard library only.
Started by a systemd timer (see install.sh).
"""
import base64
import gzip
import hashlib
import json
import os
import re
import shlex
import shutil
import socket
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request

VERSION = "__VERSION__"
COMMANDS = __COMMANDS__                  # filled in by the server when it serves this file
SIGN_KEY = "__SIGN_KEY__"                  # public key of the updates (RSA modulus, hexadecimal); empty: an image built without one
SMART_LIST = __SMART_LIST__              # lists the disks; one SMART command per disk follows
SMART_FMT = __SMART_FMT__
SMART_FULL_FMT = __SMART_FULL_FMT__    # with the attributes (wear, bad sectors)
CACHED = __CACHED__                      # {command: seconds}: outputs kept and sent again for that long instead of running the command
SMART_CACHE = __SMART_CACHE__            # seconds: SMART of each disk
NPM_LISTS = __NPM_LISTS__                # options of npm-api.sh, read when the install gave its path (MSV_NPM)
DNS_EVERY = 3600                         # seconds between two reads of the local DNS records
BACKUP_EVERY = 6 * 3600                  # seconds between two scans of the backup folders (kept and sent again meanwhile)
NPM_MAX = 200000                         # characters of one NPM list (the server limit)
# The only lines of an advanced config the server needs; the others can hold secrets and stay on the machine
NPM_KEEP = re.compile(r"^\s*(location\s|proxy_pass\s|deny\s|return\s+444|\})")
NPM_KEEP_ANYWHERE = ("acl_", "CF-Connecting-IP")
DIR = os.path.dirname(os.path.abspath(__file__))
LOG_PATH = os.path.join(DIR, "agent.log")
CACHE_PATH = os.path.join(DIR, "cache.json")
BACKUP_STATE = os.path.join(DIR, "backups.json")   # what to read, and the last result
DNS_STATE = os.path.join(DIR, "dns.json")
SKIP_STATE = os.path.join(DIR, "skip.json")     # the applications MyServices said it does not need
SKIPPABLE = ("dns", "npm", "pve", "fail2ban")
FAIL2BAN_TEST = "[ -x /usr/bin/fail2ban-client ]"   # in the system command: its Fail2ban part starts there
SUDO_STATE = os.path.join(DIR, "sudo.json")
SUDO_EVERY = 6 * 3600                    # seconds between two checks of the sudo rules (each one is a line in the system log)
BACKUP_DIRS = "/etc/myservices-agent/backup-dirs"
BACKUP_DEFAULT_DIRS = ("/home/backup", "/var/backups", "/backup", "/backups")   # always in that list (install.sh)
BORGMATIC_FILE = "/var/lib/myservices-agent/borgmatic.json"   # left by the root timer of the install (MSV_BORGMATIC=1): Borg cannot run in this sandbox
MAX_OUT = 50000                          # characters kept per command (the server accepts 60000)
MAX_BODY = 240 * 1024                    # bytes: compressed report size kept under the server limit (256 KiB)
CUT_TO = 12000                           # characters an output is cut to, longest first, when the report is still too big
SLOW = ("docker stats", "apt list", "snap refresh", "nginx-proxy-manager", "# msv-tools")   # commands allowed more time (health.SLOW_CMDS)
TOOLS_MARK = "# msv-tools"               # the start of the command that reads the programs installed by hand (installed.MARK)
TOOLS_AGAIN_WAIT = 70                    # seconds before the extra report: the server takes one report a minute (agents.MIN_GAP)
TOOLS_AGAIN_MAX = 120                    # seconds of a first run past which no extra report is sent (the timer allows 300)


def log(msg):
    line = "%s %s" % (time.strftime("%Y-%m-%dT%H:%M:%S"), msg)
    print(line, flush=True)
    try:
        if os.path.exists(LOG_PATH) and os.path.getsize(LOG_PATH) > 200 * 1024:
            os.replace(LOG_PATH, LOG_PATH + ".old")
        with open(LOG_PATH, "a") as f:
            f.write(line + "\n")
    except OSError:
        pass


def run(cmd, timeout):
    """(return code, output) the way the SSH collection reads it: stdout when it worked, stdout + stderr when it failed."""
    try:
        r = subprocess.run(["bash", "-c", cmd], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)  # NOSONAR S6350: fixed commands of this file, and a path checked by the installer in a config only this account reads
    except subprocess.TimeoutExpired:
        return 124, "timeout apres %ds" % timeout
    except OSError as e:
        return 1, str(e)
    out = r.stdout.decode("utf-8", "replace")
    if r.returncode == 0:
        return 0, out
    return r.returncode, (out + r.stderr.decode("utf-8", "replace")).strip()


def load_cache(path=None):
    try:
        with open(path or CACHE_PATH) as f:
            got = json.load(f)
        return got if isinstance(got, dict) else {}
    except (OSError, ValueError):
        return {}


def save_cache(cache, path=None):
    path = path or CACHE_PATH
    try:
        tmp = path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(cache, f)
        os.replace(tmp, path)
    except OSError:
        pass   # no cache: the slow commands simply run again next time


def run_cached(cmd, timeout, ttl, cache, now):
    """(rc, output) of the command, from cache.json while it is younger than ttl seconds; only a success is kept."""
    hit = cache.get(cmd)
    if ttl and isinstance(hit, list) and len(hit) == 3 and now - hit[0] < ttl:
        return hit[1], hit[2]
    rc, out = run(cmd, timeout)
    out = out[:MAX_OUT]
    if ttl and rc == 0:
        cache[cmd] = [now, rc, out]
    return rc, out


def root_script(conf, stdin, timeout):
    """[rc, output] of a script set by the installer as root, through its exact sudo rule."""
    try:
        r = subprocess.run(["sudo", "-n", str(conf.get("python")), str(conf.get("script"))], input=stdin, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as e:
        return [1, str(e)[:500]]
    if r.returncode != 0:
        return [r.returncode, r.stderr.decode("utf-8", "replace")[-500:]]
    text = r.stdout.decode("utf-8", "replace")
    return [0, text] if len(text) <= NPM_MAX else [1, "answer too long"]


def dns_scan(conf, now):
    state = load_cache(DNS_STATE)
    if now - state.get("at", 0) < DNS_EVERY and state.get("result"):
        return state["result"]
    result = root_script(conf, b"", 60)
    save_cache({"at": now, "result": result}, DNS_STATE)
    return result


def keep_skip(asked):
    """Keeps what MyServices said it does not need (« skip » of its answer): known words only, nothing when it said nothing."""
    skip = [w for w in SKIPPABLE if isinstance(asked, list) and w in asked]
    if load_cache(SKIP_STATE).get("skip", []) != skip:
        save_cache({"skip": skip}, SKIP_STATE)
        log("not read, as MyServices needs none of it: %s" % (", ".join(skip) or "nothing, everything is read"))


def skipped():
    """The readings MyServices said it does not need, at its last answer."""
    kept = load_cache(SKIP_STATE).get("skip")
    return [w for w in SKIPPABLE if isinstance(kept, list) and w in kept]


def borgmatic_result():
    try:
        with open(BORGMATIC_FILE) as f:
            return [0, f.read(NPM_MAX)]
    except OSError:
        return None   # not read yet


def backup_scan(conf, now):
    """[rc, output] of the root scan of the backup folders, every BACKUP_EVERY or when the server asks for other folders. The scan is the script
    set by the installer, through its exact sudo rule; it refuses any folder outside the list kept on this machine, whatever the server asks."""
    state = load_cache(BACKUP_STATE)
    req = state.get("req")
    if not isinstance(req, dict):
        return None
    # Followed folders only: the archive names to look for change with every backup. `due`: read again once before each backups run of the server
    at, due = state.get("at", 0), req.get("due") if isinstance(req.get("due"), (int, float)) else 0
    if state.get("scanned") == req.get("locs") and now - at < BACKUP_EVERY and not at < due <= now and state.get("result"):
        return state["result"]
    result = root_script(conf, json.dumps(req).encode("utf-8"), 270)
    state.update(scanned=req.get("locs"), at=now, result=result)
    save_cache(state, BACKUP_STATE)
    return result


def keep_backup_request(req):
    state = load_cache(BACKUP_STATE)
    if state.get("req") != req:
        state["req"] = req
        save_cache(state, BACKUP_STATE)


def smart_rule(rules, options="-H"):
    disks = set(re.findall(r"smartctl\s+%s\s+/dev/([^\s,]+)" % options.replace(" ", r"\s+"), rules))
    return True if "*" in disks or "NOPASSWD: ALL" in rules else sorted(disks)


SUDO_MARKS = ("needrestart -b -r l", "fail2ban-client banned", " -tlnpH")   # the rules of MSV_SUDO (install.sh)


def sudo_rules(now):
    """What the sudo rules allow, read by `sudo -n -l` (it runs nothing and mails nothing) once every SUDO_EVERY: "on" when the install
    gave them (MSV_SUDO: one of SUDO_MARKS, each set only when its tool is there), "smart" (verdict only) and "smartFull" when smartctl is allowed (MSV_SMART): the
    list of its disks, or True for every disk (a rule with a wildcard, set by an install older than agent 19)."""
    state = load_cache(SUDO_STATE)
    if now - state.get("at", 0) >= SUDO_EVERY or "smartFull" not in state:
        rules = run("sudo -n -l", 10)[1]
        state = {"at": now, "on": any(r in rules for r in SUDO_MARKS), "smart": smart_rule(rules), "smartFull": smart_rule(rules, "-H -A")}
        save_cache(state, SUDO_STATE)
    return state


def has_sudo(now):
    return bool(sudo_rules(now).get("on"))


def extra_backup_dirs():
    try:
        with open(BACKUP_DIRS) as f:
            return [d for d in f.read().split() if d not in BACKUP_DEFAULT_DIRS]
    except OSError:
        return []


def install_options(cfg, now):
    """What this install reads, so that the page ticks the same boxes for its next command. Options and paths only, never the token."""
    rights = sudo_rules(now)
    out = {"sudo": has_sudo(now), "smart": bool(rights.get("smart") or rights.get("smartFull")), "dns": isinstance(cfg.get("dns"), dict), "borgmatic": bool(cfg.get("borgmatic")), "backups": isinstance(cfg.get("backups"), dict)}
    if out["backups"]:
        out["backupDirs"] = extra_backup_dirs()
    if isinstance(cfg.get("install"), int):
        out["install"] = cfg["install"]   # the number of install.sh that set this machine up
    if isinstance(cfg.get("npm"), dict):
        path = str(cfg["npm"].get("path"))
        out["npm"] = "" if path.startswith(DIR + os.sep) else path   # empty: set by the install, as the box says
        out["npmVersion"] = npm_version(path)   # None: a copy this account cannot read (home folder of its owner)
        out["npmAuto"] = cfg["npm"].get("auto") is not False
    return out


def npm_version(path):
    """The version written in npm-api.sh (VERSION="x.y.z"), read from the file, never by running it; None when it cannot be read."""
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            m = re.search(r'^VERSION="(\d+(?:\.\d+){1,3})"', f.read(), re.M)
        return m.group(1) if m else None
    except OSError:
        return None


def npm_answers(path):
    """True when npm-api.sh reads NPM: a list of JSON on a success."""
    rc, text = run("%s --json --access-list" % shlex.quote(path), 60)
    try:
        return rc == 0 and isinstance(json.loads(text), list)
    except ValueError:
        return False


def signed(name, version, sha, sig):
    """True when the author's key signed this very script in this version (RSA, PKCS#1 v1.5, SHA-256, see msv/machines/agent_signing.py)."""
    data = ("myservices-agent\n%s\n%s\n%s" % (name, version, sha)).encode()
    try:
        n, raw = int(SIGN_KEY, 16), base64.b64decode(str(sig or ""))
    except ValueError:
        return False
    size = (n.bit_length() + 7) // 8
    tail = bytes.fromhex("3031300d060960864801650304020105000420") + hashlib.sha256(data).digest()
    want = b"\x00\x01" + b"\xff" * (size - len(tail) - 3) + b"\x00" + tail
    return len(raw) == size and pow(int.from_bytes(raw, "big"), 65537, n).to_bytes(size, "big") == want


def newer(version, mine):
    """True for a version above the one in place: a signed old script, with its old faults, is not put back."""
    numbers = [re.findall(r"\d+", str(v or "")) for v in (version, mine)]
    return [int(x) for x in numbers[0]] > [int(x) for x in numbers[1]]


def check_script(name, upd, new, mine):
    """Raises ValueError unless the downloaded script is the announced one, signed, and newer than the one in place."""
    sha = hashlib.sha256(new).hexdigest()
    if sha != str(upd["sha256"]):
        raise ValueError("downloaded %s does not match the announced SHA-256" % name)
    if not SIGN_KEY:
        return
    if not signed(name, upd.get("version"), sha, upd.get("sig")):
        raise ValueError("%s is not signed by the author of MyServices: refused" % name)
    if not newer(upd.get("version"), mine):
        raise ValueError("%s %s is not newer than the one in place: refused" % (name, upd.get("version")))


def npm_update(cfg, upd):
    """Only for the npm-api.sh this agent installed (MSV_NPM=install), when the server says it is older than its fixed version and the update
    is automatic (the default) or asked: download it from the server, check its SHA-256, its signature and its syntax, keep the old one as npm-api.sh.bak,
    replace it, then read NPM once; on failure the old one is put back. npm-api.conf and the login token are never touched."""
    npm = cfg.get("npm") if isinstance(cfg.get("npm"), dict) else {}
    path = str(npm.get("path") or "")
    if upd.get("path") != "/myservices/agent/npm-api.sh" or not upd.get("sha256") or not path.startswith(os.path.join(DIR, "npm") + os.sep):
        return
    old = path + ".bak"
    try:
        with fetch(cfg, cfg["url"].rstrip("/") + upd["path"]) as r:  # NOSONAR S5144: same address as post(); fixed path checked above
            new = r.read()
        check_script("npm-api.sh", upd, new, npm_version(path))
        tmp = path + ".new"
        with open(tmp, "wb") as f:
            f.write(new)
        os.chmod(tmp, 0o700)   # run by this account only, as the install set it
        if run("bash -n %s" % shlex.quote(tmp), 30)[0] != 0:
            os.remove(tmp)
            raise ValueError("downloaded npm-api.sh has syntax errors")
        shutil.copy2(path, old)
        os.replace(tmp, path)
    except Exception as e:  # a failed update must never break the agent
        log("NPM-API.SH UPDATE FAILED: %s" % e)
        return
    if not (npm_answers(path) or npm_answers(path)):   # the first run may write a line before its JSON (new login token): once more
        os.replace(old, path)
        log("NPM-API.SH UPDATE UNDONE: version %s did not read NPM, the old one is back" % upd.get("version"))
        return
    log("npm-api.sh updated to version %s (old one kept as %s)" % (upd.get("version"), old))


def npm_clean(opt, text):
    """A list of npm-api.sh without what the server does not need: access lists reduced to id and name, no owner, advanced configs filtered."""
    rows = json.loads(text)
    if opt == "--access-list":
        return json.dumps([{"id": a.get("id"), "name": a.get("name")} for a in rows])
    for x in rows:
        x.pop("owner", None)
        x.pop("access_list", None)
        adv = x.get("advanced_config") or ""
        if adv.strip():
            kept = [ln for ln in adv.splitlines() if NPM_KEEP.search(ln) or any(k in ln for k in NPM_KEEP_ANYWHERE)]
            x["advanced_config"] = "\n".join(kept) or "# kept on the machine"
    return json.dumps(rows)


def npm_lists(npm):
    """{label: [rc, output]} of the local NPM. Not cached: nothing raw is left on the disk. The path comes from the install, never from the server."""
    out = {}
    for opt in NPM_LISTS:
        who = "sudo -n -u %s " % shlex.quote(str(npm["user"])) if npm.get("user") else ""  # NOSONAR S6350: account set by the installer, quoted; none: the script was installed for this account
        rc, text = run("%s%s --json %s" % (who, shlex.quote(str(npm.get("path"))), opt), 30)  # NOSONAR S6350: path checked by the installer, quoted, never from the server
        if rc == 0:
            try:
                text = npm_clean(opt, text)
            except (ValueError, AttributeError, TypeError):
                rc, text = 1, "npm-api.sh: unexpected answer"
        if len(text) > NPM_MAX:
            rc, text = 1, "npm-api.sh: list too long"
        out["npm " + opt] = [rc, text[-500:] if rc else text]
        if rc:
            break   # NPM down or refused: the next lists would fail the same way, up to 30 s each
    return out


def smart_disks(out, allowed):
    """Disks to ask SMART about: those of the list that a sudo rule names (allowed: smart_rule). Without its rule, sudo would refuse and
    mail a security alert at every run: a disk added after the install is not asked."""
    found = []
    for dev in out.split() if allowed else []:
        m = re.match(r"^(nvme\d+)n\d+$", dev)
        target = m.group(1) if m else dev
        if target not in found and re.fullmatch(r"[A-Za-z0-9_-]{1,32}", target) and (allowed is True or target in allowed):
            found.append(target)
    return found


def collect(skip=()):
    cmds, cache, now = {}, load_cache(), time.time()
    for cmd in COMMANDS:
        if "fail2ban" in skip and FAIL2BAN_TEST in cmd:   # kept under the name the server knows, its Fail2ban part only says so
            cmds[cmd] = list(run(cmd.replace(FAIL2BAN_TEST, FAIL2BAN_TEST + " && echo ELSEWHERE; false"), 20))
            continue
        cmds[cmd] = list(run_cached(cmd, 40 if any(s in cmd for s in SLOW) else 20, CACHED.get(cmd), cache, now))
    # SMART: one command per disk found (an NVMe namespace is asked through its controller), same rule as the SSH collection
    rc, out = cmds.get(SMART_LIST, [1, ""])
    rights = sudo_rules(now) if rc == 0 else {}
    full = smart_disks(out, rights.get("smartFull"))
    for target in full + [t for t in smart_disks(out, rights.get("smart")) if t not in full]:
        cmd = (SMART_FULL_FMT if target in full else SMART_FMT).format(target=target)
        cmds[cmd] = list(run_cached(cmd, 20, SMART_CACHE, cache, now))
    save_cache({k: v for k, v in cache.items() if k in cmds})   # a disk or a command gone: its output is dropped
    return cmds


def forget_tools():
    """Drops the kept output of the programs installed by hand: the next collect() runs that fixed command again."""
    cache = load_cache()
    kept = {k: v for k, v in cache.items() if not k.startswith(TOOLS_MARK)}
    if len(kept) != len(cache):
        save_cache(kept)


def pack(meta, cmds):
    """The report as gzip-compressed JSON; when it is still bigger than MAX_BODY, the longest outputs are cut (marked) one by one
    rather than losing the whole report."""
    while True:
        body = gzip.compress(json.dumps(dict(meta, data={"kind": "linux", "cmds": cmds})).encode("utf-8"))
        longest = max(cmds, key=lambda c: len(cmds[c][1]), default=None)
        if len(body) <= MAX_BODY or longest is None or len(cmds[longest][1]) <= CUT_TO:
            return body
        cmds[longest] = [cmds[longest][0], cmds[longest][1][:CUT_TO] + "\n[cut by the agent: report too big]"]


def os_name():
    try:
        with open("/etc/os-release") as f:
            for line in f:
                if line.startswith("PRETTY_NAME="):
                    return line.split("=", 1)[1].strip().strip('"')[:120]
    except OSError:
        pass
    return "Linux"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect is an error (HTTPError 3xx): urllib would show the token to the address it is sent to."""

    def redirect_request(self, *args):
        return None


def fetch(cfg, req):
    """Opens a request to MyServices, never redirected. With "cert" in config.json (reached on its HTTPS port for agents), that certificate is
    the only authority: its key is proved, whatever the address is called."""
    handlers = [NoRedirect]
    if cfg.get("cert"):
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)  # NOSONAR S5527: no name to check, the certificate loaded below is the only one trusted
        ctx.check_hostname = False
        ctx.load_verify_locations(cadata=cfg["cert"])
        handlers.append(urllib.request.HTTPSHandler(context=ctx))
    return urllib.request.build_opener(*handlers).open(req, timeout=30)  # NOSONAR S5144: address written by the installer in config.json, checked in load_config()


def post(cfg, body):
    """Sends the report; returns the server's answer. Raises HTTPError (3xx/4xx/5xx), URLError or OSError."""
    req = urllib.request.Request(cfg["url"].rstrip("/") + "/myservices/api/v1/agent/report", data=body, method="POST",  # NOSONAR S5144: address written by the installer in config.json, checked in load_config()
                                 headers={"Authorization": "Bearer " + cfg["token"], "Content-Type": "application/json; charset=utf-8",
                                          "Content-Encoding": "gzip"})
    with fetch(cfg, req) as r:
        return json.loads(r.read().decode("utf-8"))


def accepts_updates(cfg):
    """False when this machine refuses the scripts of the server (MSV_UPDATES=0); an install older than this choice accepts them."""
    return cfg.get("updates") is not False


def self_update(cfg, upd):
    """Only when the server asks (automatic update on, or "update now" clicked in MyServices): download the script from the server that
    already receives the reports, check its SHA-256, its signature and its syntax, then replace this very file. The next run uses it."""
    path = str(upd.get("path") or "")
    if not (path.startswith("/myservices/agent/") and path.endswith(".py") and upd.get("sha256")):
        return
    try:
        with fetch(cfg, cfg["url"].rstrip("/") + path) as r:  # NOSONAR S5144: same address as post(); the path is checked above (/myservices/agent/*.py)
            new = r.read()
        check_script("agent.py", upd, new, VERSION)
        compile(new, "agent.py", "exec")
        tmp = os.path.join(DIR, "agent.py.new")
        with open(tmp, "wb") as f:
            f.write(new)
        shutil.copymode(os.path.abspath(__file__), tmp)
        os.replace(tmp, os.path.abspath(__file__))
        log("agent updated to version %s" % upd.get("version"))
    except Exception as e:  # a failed update must never break the agent
        log("UPDATE FAILED: %s" % e)


def load_config():
    """config.json written by the installer (address of MyServices and token); None, after logging, when it is missing or malformed."""
    try:
        with open(os.path.join(DIR, "config.json")) as f:
            cfg = json.load(f)
        if not re.match(r"^https?://", str(cfg.get("url"))) or not re.match(r"^msv_agent_[A-Za-z0-9_-]+$", str(cfg.get("token"))):
            raise ValueError("config.json: bad url or token")
        if cfg.get("cert") and not cfg["url"].startswith("https://"):
            raise ValueError("config.json: a certificate needs an https url")
        return cfg
    except (OSError, ValueError) as e:
        log("FAILED: %s" % e)
        return None


def send(cfg, body, tries=3):
    """Sends the report with a few tries; the server's answer, or None after logging why it failed."""
    for i in range(1, tries + 1):
        try:
            answer = post(cfg, body)
            if not answer.get("ok"):
                raise ValueError("server answered without ok")
            return answer
        except urllib.error.HTTPError as e:
            if e.code < 400 or e.code in (401, 403, 404, 409, 413) or i == tries:   # redirect, revoked token, host name to confirm, ...: waiting will not help
                log("FAILED: HTTP %d %s" % (e.code, e.read().decode("utf-8", "replace")[:200]))
                return None
            log("try %d/%d failed (HTTP %d), new try in 15 s" % (i, tries, e.code))
        except (OSError, ValueError) as e:   # URLError is an OSError
            if i == tries:
                log("FAILED: %s" % e)
                return None
            log("try %d/%d failed (%s), new try in 15 s" % (i, tries, e))
        time.sleep(15)
    return None


def follow(cfg, answer):
    """What the server asked with its answer: keep a backups request, update npm-api.sh, then this script. True when this script was
    replaced: the run stops there."""
    keep_skip(answer.get("skip"))
    if isinstance(answer.get("backups"), dict) and isinstance(cfg.get("backups"), dict):
        keep_backup_request(answer["backups"])
    if not accepts_updates(cfg):
        if answer.get("update") or answer.get("npm_update"):
            log("update refused: this machine takes no script from the server (updates: false in config.json)")
        return False
    if isinstance(answer.get("npm_update"), dict):
        npm_update(cfg, answer["npm_update"])
    if isinstance(answer.get("update"), dict):
        self_update(cfg, answer["update"])
        return True
    return False


def applications(cfg, skip):
    """The applications this machine may read, but those the server said to leave out."""
    wanted = {w for w in ("npm", "dns", "pve") if isinstance(cfg.get(w), dict) and w not in skip}
    cmds = dict(npm_lists(cfg["npm"])) if "npm" in wanted else {}
    if "dns" in wanted:
        cmds["dns"] = dns_scan(cfg["dns"], time.time())
    if "pve" in wanted:
        cmds["pve"] = root_script(cfg["pve"], b"", 60)
    return cmds


def main(again=False):
    started = time.time()
    cfg = load_config()
    if cfg is None:
        return 1
    skip = skipped()
    cmds = collect(skip)
    cmds.update(applications(cfg, skip))
    borgmatic = borgmatic_result() if cfg.get("borgmatic") else None
    if borgmatic:
        cmds["borgmatic"] = borgmatic
    if isinstance(cfg.get("backups"), dict):
        scan = backup_scan(cfg["backups"], time.time())
        if scan:
            cmds["backups"] = scan
    cmds["options"] = [0, json.dumps(dict(install_options(cfg, time.time()), skipped=[w for w in skip if w == "fail2ban" or isinstance(cfg.get(w), dict)]))]
    body = pack({"version": VERSION, "os": os_name(), "host": socket.gethostname(), "interval": int(cfg.get("interval") or 900),
                 "updates": accepts_updates(cfg)}, cmds)
    answer = send(cfg, body)
    if answer is None:
        return 1
    log("report sent to %s (agent %s)" % (cfg["url"], VERSION))
    if follow(cfg, answer):
        return 0   # the new script reads them at its next run
    if tools_again(answer, started, again):
        return main(again=True)
    return 0


def tools_again(answer, started, again):
    """True when MyServices asked to read the programs installed by hand again now (once, and this run was short enough): their kept output
    is forgotten and one more report follows, TOOLS_AGAIN_WAIT later."""
    if again or answer.get("tools_refresh") is not True or time.time() - started >= TOOLS_AGAIN_MAX:
        return False
    forget_tools()
    log("programs installed by hand: read again now, as asked in MyServices")
    time.sleep(TOOLS_AGAIN_WAIT)
    return True


if __name__ == "__main__":
    sys.exit(main())
