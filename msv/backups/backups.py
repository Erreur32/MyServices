#!/usr/bin/env python3
"""Veille sauvegardes : état des backups de chaque machine, leurs copies et l'espace disque.

Facultatif : tourne seulement si backups-meta.json existe (config.json : backups_meta ; modèle
backups-meta.example.json). Installé par install.sh (myservices-backups.timer, root, 07:05 et 19:05).
Lecture seule, sans LLM. Pour chaque machine de backups-meta.json (alias SSH de /root/.ssh/config,
null ou "local" = la collectrice) :
  - un agent Python envoyé par stdin liste les archives de chaque emplacement (date, taille),
    les disques locaux (df) et les lignes de cron liées aux sauvegardes ;
  - une machine « mount » (NAS, partage monté sur la collectrice) n'est lue que par son point de montage ;
  - Syncthing est interrogé par son API REST locale sur les nœuds qui l'hébergent
    (dossiers, pairs connectés, % de complétion) ;
  - Home Assistant (sans SSH) par son API REST : capteurs du gestionnaire de sauvegardes et disque ;
  - les dossiers de sauvegarde présents sur les disques locaux (motifs discover) sont listés,
    pour repérer ceux qu'aucun jeu ne surveille.
Chaque jeu de sauvegarde (origine + copies) reçoit un niveau ok / warn / crit selon l'âge
des archives, le retard des copies sur la source et le nombre de copies hors machine.

Sortie : <web_dir>/backups.json, lu par l'onglet Backups (backups_url = "backups.json").
Si <web_dir>/backups.json est un lien (script de sauvegardes externe), rien n'est écrit.
"""
from __future__ import annotations

import fnmatch
import json
import os
import re
import shlex
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path

from msv.backups import agent_reads
from msv.core import nosudo
from msv.core.config import CFG, HERE
from connectors.backup_apis import DSM_FAIL, HomeAssistant, PbsBackups, SynologyBackups, Veeam
from connectors.base import ConnectorError, Context
from msv.remote.sshmux import SSH_MUX, ssh_run
from msv.core.plural import plural

CONNECTOR_OF = {Veeam: ("veeam",), HomeAssistant: ("home-assistant",), PbsBackups: ("proxmox-backup",), SynologyBackups: ("synology",)}  # types de config.json dont un hôte « connector » reprend les réglages
META = Path(CFG["backups_meta"])
OUT_JSON = Path(CFG["web_dir"]) / "backups.json"
SSH_OPTS = [*SSH_MUX, "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "-o", "ServerAliveInterval=15"]
TIMEOUT = 240
DISK_WARN, DISK_CRIT = 80, 90
GRACE_H = 6  # une copie a ce délai pour rattraper une archive toute neuve
EVERY_DAYS_MAX = 31   # a copy that runs less often than monthly is not followed on its rhythm
RANK = {"ok": 0, "archive": 0, "na": 0, "off": 0, "wait": 0, "warn": 1, "crit": 2, "down": 3}   # off: its connector switched off in Settings, nothing read, no alert; wait: its agent has not read this folder yet
STOPPED = "coupé dans Réglages"   # end of the message of a machine read by a connector switched off
NOT_FOLLOWED = "machine non suivie"   # a machine whose « Machine suivie » is off: not read at all, no alert, until it is followed again


def not_read(err: str) -> bool:
    """A source not read on purpose: its connector switched off, or its machine not followed"""
    return err.endswith((STOPPED, NOT_FOLLOWED))


def _reference_files(src_files: list, each: bool, grace: float, now: float) -> list:
    """The source files a copy is judged against: all of them when each is checked, else the newest one (for a copy that runs weekly, the newest
    one old enough for its next run to have passed)."""
    if each:
        return src_files
    if grace == GRACE_H * 3600:
        return src_files[:1]
    return [f for f in src_files if now - f["mtime"] >= grace][:1]


# a weekday before the time of the « via » (« lun. 05:00 », « Mon 05:00 »): the copy runs once a week; whole words only (« Monitor 05:00 » is not one)
WEEKDAYS = frozenset("lun mar mer jeu ven sam dim lundi mardi mercredi jeudi vendredi samedi dimanche "
                     "mon tue wed thu fri sat sun monday tuesday wednesday thursday friday saturday sunday".split())


def every_days_of(loc: dict) -> int:
    """Days between two runs of a copy: its setting, else 7 when its « via » names a weekday, else 1 (daily).
    shortcut: a weekday in the « via » cannot be overridden to daily by the setting (1 is not stored), edit the « via » text then"""
    days = loc.get("every_days")
    if isinstance(days, int) and days > 1:
        return days
    words = (loc.get("via") or "").lower().replace(".", " ").split()
    return 7 if any(w in WEEKDAYS and COPY_TIME_RE.fullmatch(t) for w, t in zip(words, words[1:])) else 1


def copy_grace_s(loc: dict) -> int:
    """Seconds a copy has to catch up with a fresh archive: a few hours, plus the days between two runs of a copy that is not daily (every_days)."""
    days = every_days_of(loc)
    extra = days * 86400 if 1 < days <= EVERY_DAYS_MAX else 0
    return GRACE_H * 3600 + extra


COPY_TIME_RE = re.compile(r"\b([01]?\d|2[0-3]):([0-5]\d)\b")


def copy_due(loc: dict, mtime: float) -> float:
    """When a copy must hold an archive made at `mtime`: its grace after it (copy_grace_s), and for a copy whose « via » gives its time, not before
    GRACE_H after its first run that follows the archive."""
    due = mtime + copy_grace_s(loc)
    times = COPY_TIME_RE.findall(loc.get("via") or "")
    if times:   # shortcut: the time of the copy is the last HH:MM of the free text « via », add a field if a text holds another time
        run = datetime.fromtimestamp(mtime).replace(hour=int(times[-1][0]), minute=int(times[-1][1]), second=0, microsecond=0)
        if run.timestamp() <= mtime:
            run += timedelta(days=1)
        due = max(due, run.timestamp() + GRACE_H * 3600)
    return due


# ───────────── Agent exécuté sur chaque machine (python3 -) ─────────────

AGENT = r'''
import fnmatch, json, os, pwd, re, shlex, subprocess, sys
req = json.loads(sys.argv[1])
def sh(cmd, t=20):
    try:
        r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=t)
        return r.returncode, r.stdout
    except Exception as e:
        return 1, str(e)
out = {"user": pwd.getpwuid(os.getuid()).pw_name, "hostname": os.uname().nodename, "locs": {}, "disks": [], "crons": [], "cron_root": None}

for key, loc in req.get("locs", {}).items():
    base = loc["path"].rstrip("/")
    try:
        if not os.path.isdir(base):
            out["locs"][key] = {"exists": False}; continue
    except OSError as e:
        out["locs"][key] = {"exists": False, "error": str(e)}; continue
    if not os.access(base, os.R_OK | os.X_OK):
        out["locs"][key] = {"exists": True, "unreadable": True}; continue
    depth, pat, files, err = loc.get("depth", 1), loc.get("pattern", "*"), [], None
    skip = loc.get("exclude", [])
    bd = base.count("/")
    for root, dirs, fs in os.walk(base, onerror=lambda e: None):
        d = root.rstrip("/").count("/") - bd
        dirs[:] = [x for x in dirs if not x.startswith(".st")] if d + 1 < depth else []
        for f in fs:
            if f.startswith(".") or not fnmatch.fnmatch(f, pat) or any(fnmatch.fnmatch(f, x) for x in skip):
                continue
            p = os.path.join(root, f)
            try:
                st = os.stat(p)
            except OSError:
                continue
            files.append((os.path.relpath(p, base), int(st.st_mtime), st.st_size))
    files.sort(key=lambda x: -x[1])
    out["locs"][key] = {"exists": True, "count": len(files), "size": sum(f[2] for f in files),
                        "files": [{"name": n, "mtime": m, "size": s} for n, m, s in files[:60]]}

if req.get("disks"):
    mount = req.get("mount")
    if mount:
        sh("ls %s >/dev/null 2>&1" % shlex.quote(mount))
        rc, txt = sh("df -P -B1 -T %s | tail -n +2" % shlex.quote(mount))
    else:
        rc, txt = sh("df -P -B1 -T -x tmpfs -x devtmpfs -x overlay -x squashfs -x efivarfs -x cifs -x nfs -x nfs4 -x autofs -x fuse.sshfs | tail -n +2")
    for line in txt.splitlines():
        # le nom de partage CIFS peut contenir des espaces : on se cale sur la 1re colonne numérique (taille)
        p = line.split()
        i = next((k for k, x in enumerate(p) if k >= 2 and x.isdigit()), None)
        if i is None or len(p) < i + 5:
            continue
        dev, fs, size, used, avail, mnt = " ".join(p[:i - 1]), p[i - 1], int(p[i]), int(p[i + 1]), int(p[i + 2]), " ".join(p[i + 4:])
        if not mount and (size < 2 << 30 or mnt.startswith("/boot") or fs in ("vfat", "fuse")):
            continue
        out["disks"].append({"dev": dev, "fs": fs, "mount": mnt, "size": size, "used": used, "avail": avail,
                             "pct": round(used * 100 / size, 1) if size else 0})

if req.get("crons"):
    RX = re.compile(r"backup|rsync|vzdump|rclone|borg|restic|dump|sync", re.I)
    NOISE = re.compile("|".join([r"dpkg-db-backup|e2scrub|sysstat|munin|logcheck|myservices-backups|^\s*(#|$|SHELL=|PATH=|MAILTO=|TZ=)"] + req.get("cron_ignore", [])), re.I)
    def add(src, txt):
        for l in txt.splitlines():
            if RX.search(l) and not NOISE.search(l):
                out["crons"].append({"src": src, "line": " ".join(l.split())})
    rc, txt = sh("crontab -l 2>/dev/null")
    add("crontab " + out["user"], txt)
    if out["user"] != "root" and req.get("root_cron", True):   # cron_via: root's crontab is read through Proxmox, a refused sudo is mailed
        rc, txt = sh("sudo -n crontab -l -u root 2>&1")
        if rc == 0 or "no crontab for root" in txt:  # crontab vide : lisible, rien à lister
            add("crontab root", txt)
        else:
            out["cron_root"] = "non lisible"
    for f in ["/etc/crontab"] + sorted(os.path.join("/etc/cron.d", x) for x in (os.listdir("/etc/cron.d") if os.path.isdir("/etc/cron.d") else [])):
        try:
            add(f, open(f).read())
        except OSError:
            pass
    if os.path.exists("/etc/pve/jobs.cfg"):
        for blk in open("/etc/pve/jobs.cfg").read().split("\n\n"):
            if blk.startswith("vzdump"):
                kv = dict(l.split(None, 1) for l in blk.splitlines()[1:] if len(l.split(None, 1)) == 2)
                out["crons"].append({"src": "Proxmox (jobs.cfg)", "line": "vzdump %s VM %s -> %s (%s, %s)" % (
                    kv.get("schedule", "?"), kv.get("vmid", "?"), kv.get("storage", "?"), kv.get("prune-backups", ""), "actif" if kv.get("enabled", "1") == "1" else "désactivé")})
    for period in ("hourly", "daily", "weekly", "monthly"):   # scripts dropped in /etc/cron.<period>: readable by any account, only their name tells what they do
        folder = "/etc/cron." + period
        for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
            if RX.search(name) and not NOISE.search(name):
                out["crons"].append({"src": "cron." + period, "line": name})
    try:
        add("/etc/anacrontab", open("/etc/anacrontab").read())
    except OSError:
        pass
    for scope, label in (("", "timer systemd"), ("--user ", "timer systemd (compte)")):
        rc, txt = sh("systemctl %slist-timers --all --no-legend --no-pager 2>/dev/null" % scope)
        for l in txt.splitlines():
            if RX.search(l) and not NOISE.search(l):
                unit = [w for w in l.split() if w.endswith(".timer")]
                out["crons"].append({"src": label, "line": unit[0] if unit else l})
if req.get("discover"):
    # Dossiers de sauvegarde présents sur les disques locaux (pas sur les partages réseau montés)
    import glob
    net = [l.split()[1] for l in open("/proc/mounts") if l.split()[2] in ("cifs", "smb3", "nfs", "nfs4", "fuse.sshfs", "autofs")]
    found = set()
    for g in req["discover"]:
        for d in glob.glob(g):
            if os.path.isdir(d) and not os.path.islink(d) and not any(d == m or d.startswith(m + "/") for m in net):
                found.add(d.rstrip("/"))
    # on garde les dossiers les plus profonds : /mnt/x/backup_server est remplacé par ses sous-dossiers
    found = [d for d in found if not any(o.startswith(d + "/") for o in found)]
    out["local"] = []
    for d in sorted(found):
        rc, du = sh("timeout 120 du -sb %s 2>/dev/null | tail -1" % shlex.quote(d), 130)
        rc2, nw = sh("timeout 120 find %s -type f ! -path '*/.st*' -printf '%%T@ %%P\\n' 2>/dev/null | sort -n | tail -1" % shlex.quote(d), 130)
        size = int(du.split()[0]) if du.split() and du.split()[0].isdigit() else None
        nw = nw.strip().split(" ", 1)
        out["local"].append({"path": d, "size": size, "newest": int(float(nw[0])) if nw[0] else None,
                             "newest_name": nw[1] if len(nw) > 1 else "", "readable": os.access(d, os.R_OK | os.X_OK)})

if req.get("vzdump") and os.path.isdir("/etc/pve"):
    # Proxmox VE dumps (vzdump without Proxmox Backup): every storage holding backups keeps them in <path>/dump,
    # one group per guest (vzdump-qemu-100-2026_10_12-03_00_02.vma.zst, .log and .notes beside it)
    import glob
    stores, cur = {}, None
    try:
        for l in open("/etc/pve/storage.cfg"):
            if l.strip() and not l[0].isspace() and ":" in l:
                t, sid = l.split(":", 1)
                cur = stores.setdefault(sid.strip(), {"type": t.strip(), "content": "", "path": "/var/lib/vz" if sid.strip() == "local" else ""})
            elif cur is not None and len(l.split(None, 1)) == 2:
                k, v = l.split(None, 1)
                cur[k] = v.strip()
    except OSError:
        out["vzdump_error"] = "/etc/pve/storage.cfg non lisible"
    dirs = {"/var/lib/vz/dump": ("local", False)} if os.path.isdir("/var/lib/vz/dump") else {}
    for sid, s in stores.items():
        if "backup" in s["content"].split(",") and s["path"]:
            dirs[s["path"].rstrip("/") + "/dump"] = (sid, s["type"] in ("nfs", "cifs", "cephfs", "glusterfs"))
    names = {}
    for kind, sub, key in (("qemu", "qemu-server", "name"), ("lxc", "lxc", "hostname")):
        for f in glob.glob("/etc/pve/nodes/*/%s/*.conf" % sub):
            try:
                m = re.search(r"^%s:\s*(\S+)" % key, open(f).read().split("\n[")[0], re.M)
            except OSError:
                continue
            if m:
                names[(kind, os.path.basename(f)[:-5])] = m.group(1)
    rx = re.compile(r"^vzdump-(qemu|lxc|openvz)-(\d+)-\d{4}_\d\d_\d\d-\d\d_\d\d_\d\d\.(vma|tar|tgz)(\.(zst|gz|lzo))?$")
    groups = {}
    for d, (sid, network) in dirs.items():
        try:
            fs = os.listdir(d)
        except OSError:
            continue
        for f in fs:
            m = rx.match(f)
            if not m:
                continue
            try:
                st = os.stat(os.path.join(d, f))
            except OSError:
                continue
            g = groups.setdefault((d, m.group(1), m.group(2)), {"dir": d, "storage": sid, "network": network, "kind": m.group(1), "vmid": m.group(2),
                                                               "name": names.get((m.group(1), m.group(2)), ""), "count": 0, "newest": 0, "newest_name": "", "size": 0})
            g["count"] += 1
            if st.st_mtime > g["newest"]:
                g.update(newest=int(st.st_mtime), newest_name=f, size=st.st_size)
    out["vzdump"] = sorted(groups.values(), key=lambda g: (g["dir"], int(g["vmid"])))

if req.get("find"):
    # Copies of followed archives: folders holding a file with one of these names, network shares included (a NAS mounted in CIFS / NFS
    # is the usual place of a copy). Bounded: depth, time budget, number of hits.
    import time
    want, t0, hits = set(req["find"]["names"]), time.time(), {}
    net = [l.split()[1] for l in open("/proc/mounts") if l.split()[2] in ("cifs", "smb3", "nfs", "nfs4", "fuse.sshfs")]
    roots = sorted({r for r in req["find"]["roots"] + net if os.path.isdir(r)})
    roots = [r for r in roots if not any(r != o and r.startswith(o.rstrip("/") + "/") for o in roots)]
    for root in roots:
        bd = root.rstrip("/").count("/")
        for cur, dirs, fs in os.walk(root, onerror=lambda e: None):
            if time.time() - t0 > req["find"].get("budget", 60) or len(hits) > 200:
                dirs[:] = []; break
            dirs[:] = [x for x in dirs if not x.startswith(".")] if cur.rstrip("/").count("/") - bd < req["find"].get("depth", 5) else []
            for f in fs:
                if f in want:
                    hits.setdefault(f, []).append({"dir": cur, "network": any(cur == m or cur.startswith(m.rstrip("/") + "/") for m in net)})
    out["found"] = hits

print(json.dumps(out))
'''

# API REST Syncthing locale (clé lue dans config.xml du nœud)
ST_AGENT = r'''
import json, re, ssl, sys, urllib.request
conf = open(sys.argv[1]).read()
key = re.search(r"<apikey>([^<]+)", conf).group(1)
gui = re.search(r"<gui[^>]*>.*?</gui>", conf, re.S).group(0)
host, port = re.search(r"<address>([^<]+)", gui).group(1).rsplit(":", 1)
if host in ("0.0.0.0", "", "[::]"):
    host = "127.0.0.1"
base = ("https" if 'tls="true"' in gui else "http") + "://%s:%s/rest" % (host, port)
ctx = ssl._create_unverified_context()
def g(p):
    r = urllib.request.Request(base + p, headers={"X-API-Key": key})
    return json.load(urllib.request.urlopen(r, context=ctx, timeout=15))
st = g("/system/status"); me = st["myID"]
cfg = g("/config"); conns = g("/system/connections")["connections"]; stats = g("/stats/folder")
names = {d["deviceID"]: d["name"] for d in cfg["devices"]}
out = {"me": names.get(me, me[:7]), "uptime": st.get("uptime"), "devices": [], "folders": []}
for d in cfg["devices"]:
    if d["deviceID"] == me:
        continue
    c = conns.get(d["deviceID"], {})
    out["devices"].append({"name": d["name"], "id": d["deviceID"][:7], "connected": bool(c.get("connected")),
                           "address": c.get("address") or "", "paused": d.get("paused", False)})
for f in cfg["folders"]:
    s = {} if f["paused"] else g("/db/status?folder=" + f["id"])
    peers = []
    for x in f["devices"]:
        if x["deviceID"] == me:
            continue
        try:
            c = g("/db/completion?folder=%s&device=%s" % (f["id"], x["deviceID"]))
        except Exception:
            c = {}
        peers.append({"name": names.get(x["deviceID"], x["deviceID"][:7]), "completion": round(c.get("completion", 0), 1),
                      "need_bytes": c.get("needBytes", 0)})
    out["folders"].append({"id": f["id"], "label": f["label"], "path": f["path"], "type": f["type"], "paused": f["paused"],
                           "state": s.get("state"), "global_bytes": s.get("globalBytes", 0), "need_bytes": s.get("needBytes", 0),
                           "errors": s.get("errors", 0) + s.get("pullErrors", 0), "last_scan": stats.get(f["id"], {}).get("lastScan"),
                           "peers": peers})
print(json.dumps(out))
'''


def run_py(ssh: str | None, src: str, arg: str, sudo: str | None = None) -> tuple[dict | None, str]:
    """Exécute un script Python (stdin) en local ou via SSH ; renvoie (json, erreur)."""
    py = (f"sudo -u {sudo} " if sudo else "") + "python3 - " + shlex.quote(arg)
    cmd = ["bash", "-c", py] if ssh in (None, "local") else ["ssh", *SSH_OPTS, ssh, py]
    try:
        r = ssh_run("backups", str(ssh), cmd, input=src, capture_output=True, text=True, timeout=TIMEOUT)
    except subprocess.TimeoutExpired:
        return None, f"timeout après {TIMEOUT}s"
    if r.returncode != 0:
        return None, (r.stderr.strip().splitlines() or [f"code {r.returncode}"])[-1][:200]
    # Un bandeau de connexion (fastfetch, motd dans ~/.bashrc) peut précéder la réponse : elle est sur la dernière ligne JSON
    for line in reversed(r.stdout.splitlines()):
        if line.startswith("{"):
            try:
                return json.loads(line), ""
            except ValueError:
                break
    return None, "réponse illisible"


def qm_crontab(spec: str) -> list[dict]:
    """Crontab root d'une VM lue par le guest agent depuis Proxmox (spec = alias:vmid)."""
    alias, vmid = spec.split(":")
    if not vmid.isdigit() or alias.startswith("-"):   # VM id put in a remote command: digits only; an alias is never an ssh option
        return []
    if nosudo.skipped(alias, "qm"):   # refused lately: not asked again at every pass
        return []
    try:
        r = ssh_run("backups cron", alias, ["ssh", *SSH_OPTS, alias, f"qm guest exec {vmid} -- crontab -l"],  # NOSONAR S6350: vmid checked as digits and alias never an option, just above
                           capture_output=True, text=True, timeout=60)
        nosudo.record(alias, "qm", "Permission denied" in (r.stderr or ""))
        txt = json.loads(r.stdout).get("out-data", "")
    except Exception:
        return []
    return [{"src": "crontab root (qm guest exec)", "line": " ".join(l.split())} for l in txt.splitlines()
            if l.strip() and not l.lstrip().startswith("#") and any(k in l.lower() for k in ("backup", "rsync", "dump"))]


def switched_off(types, name) -> bool:
    """A connector of config.json switched off in Settings (config.load leaves it out of CFG): its settings are kept, nothing is read."""
    from connectors import settings
    try:
        return any((settings.get(t, name) or {}).get("enabled") is False for t in types)
    except Exception:   # config.json unreadable: said elsewhere
        return False


def connector_missing(prefix: str, types, name) -> str:
    return f"{prefix} : connecteur « {name} » {STOPPED}" if switched_off(types, name) else f"{prefix} : connecteur « {name} » absent de config.json"


def api_collect(cls, h: dict, prefix: str) -> tuple[dict | None, str]:
    """Machine lue par API (connecteur Veeam ou Home Assistant) : (données, "") ou (None, message)."""
    conf = {"name": h["id"], **{k: h[k] for k in ("url", "secrets", "api_version") if k in h}}
    if h.get("connector"):  # compte réglé dans la page (connecteur de config.json, secrets déjà déchiffrés en mémoire)
        c = next((c for c in CFG.get("connectors") or [] if c.get("name") == h["connector"] and c.get("type") in CONNECTOR_OF[cls]), None)
        if c is None:
            return None, connector_missing(prefix, CONNECTOR_OF[cls], h["connector"])
        conf.update({k: c[k] for k in ("url", "user", "password", "token", "api_version", "secret", "verify_tls", "mcp_url") if c.get(k)})
    try:
        return cls(conf, Context()).collect(), ""
    except ConnectorError as e:
        return None, f"{prefix} : {e}"[:200]
    except Exception as e:  # bug du connecteur : machine « injoignable », les autres sont lues
        return None, f"{prefix} : erreur interne ({type(e).__name__}: {e})"[:200]


def agent_collect(h: dict) -> tuple[dict | None, str]:
    """Windows PC followed by its MyServices agent: the last Veeam Agent and Windows Server Backup runs of its last report (nothing is
    asked of the PC, the agent sends them anyway). The report is used even when the agent went silent: the age of the run says it."""
    from msv.machines import agents
    from msv.core.auth import db_path
    try:
        rep = agents.Agents(db_path(CFG)).fresh_reports().get(h.get("ip") or "")
    except Exception as e:  # base absente ou illisible
        return None, f"agent : base illisible ({type(e).__name__})"
    if not rep or not rep["report"]:
        return None, "agent : aucun relevé de l'agent MyServices de ce PC"
    runs = {b["tool"]: {"last_run": b["at"], "ok": b["ok"], "warn": b["warn"], "message": b["message"]}
            for b in agents.windows_backups_of(rep["report"])}
    return {"user": "agent MyServices", "locs": {}, "disks": [], "crons": [], "cron_root": None, "agent_backups": runs}, ""


def remote_collect(h: dict, locs: list[tuple[str, dict]]) -> tuple[dict | None, str]:
    """Box read over FTP / FTPS / Samba (connector « backup-folder » of config.json): the followed folders in the shape of the SSH agent."""
    from connectors.remote_folder import RemoteFolder
    c = next((c for c in CFG.get("connectors") or [] if c.get("name") == h.get("connector") and c.get("type") == RemoteFolder.type), None)
    if c is None:
        return None, connector_missing("dossier distant", (RemoteFolder.type,), h.get("connector"))
    conn = RemoteFolder(dict(c), Context())
    out: dict = {"user": conn.proto.upper(), "locs": {}, "disks": [], "crons": [], "cron_root": None}
    try:
        for key, loc in locs:
            out["locs"][key] = conn.scan(loc["path"], loc.get("depth", 1), loc.get("pattern", "*"), loc.get("exclude"))
    except ConnectorError as e:
        return None, f"dossier distant : {e}"[:200]
    except Exception as e:  # connector bug: this box is « unreachable », the others are read
        return None, f"dossier distant : erreur interne ({type(e).__name__}: {e})"[:200]
    return out, ""


# ───────────── Accès SSH d'une machine déclarée ─────────────

def ssh_aliases() -> set[str]:
    """Names defined by the « Host » lines of the SSH config of the app (no pattern)."""
    try:
        text = (Path.home() / ".ssh" / "config").read_text(encoding="utf-8")
    except OSError:
        return set()
    names: set[str] = set()
    for ln in text.splitlines():
        m = re.match(r"\s*Host\s+(.+)", ln, re.I)
        if m:
            names.update(x for x in m[1].split() if not set(x) & set("*?!"))
    return names


def machine_index():
    """Name and address index of the machines the app follows (services-meta): links a VM backed up by Veeam to its machine."""
    from msv.machines import matching
    try:
        machines = json.loads(Path(CFG["meta"]).read_text(encoding="utf-8")).get("machines", {})
    except (OSError, ValueError, KeyError, AttributeError):
        machines = {}
    return matching.index([{**m, "ip": ip} for ip, m in machines.items() if isinstance(m, dict)])


def veeam_machines(objects: list[dict], chosen: dict, idx) -> list[dict]:
    """Each object a Veeam job backs up, with the machine it is (« machine », « machine_by »: chosen, ip or name) and the machine it runs on
    (« runs_on »: the hypervisor, by the host address or name Veeam gives). A choice made in the wizard (« machines »: {object name: ip, or ""
    for none}) wins over the guess: Veeam names the VM, which may differ from the machine's name."""
    out = []
    for o in objects:
        if o["name"] in chosen:
            ip, by = chosen[o["name"]] or None, "chosen"   # "" = « no machine », chosen too
        else:
            ip, by = idx.find(ip=o["name"], names=(o["name"],))
        host = o.get("host")
        out.append({**o, "machine": ip, "machine_by": by, "runs_on": idx.find(ip=host, names=(host,))[0] if host else None})
    return out


def machine_aliases() -> dict[str, str]:
    """{ip: SSH alias} of the machines the app follows (services-meta), the ones with an access."""
    try:
        machines = json.loads(Path(CFG["meta"]).read_text(encoding="utf-8")).get("machines", {})
    except (OSError, ValueError, KeyError):
        return {}
    return {ip: m["ssh"] for ip, m in machines.items() if m.get("ssh") and not m.get("disabled")}


def moved_aliases(declared: list[dict], resolved: dict) -> dict[str, str]:
    """{declared alias: the access resolve_ssh found for it}, for the aliases this installation does not define"""
    out = {}
    for h in declared:
        new = (resolved.get(h["id"]) or {}).get("ssh")
        if h.get("ssh") and new and new != h["ssh"]:
            out[h["ssh"]] = new
    return out


def cron_via(value: str, moved: dict[str, str]) -> str:
    """« alias:vmid » of the Proxmox a VM's crontab is read through, its alias found again like the machine's own (resolve_ssh)"""
    alias, sep, vmid = value.partition(":")
    return moved.get(alias, alias) + sep + vmid


def not_followed() -> set[str]:
    """IP of the machines not followed any more (services-meta « disabled »): nothing is read on them"""
    try:
        machines = json.loads(Path(CFG["meta"]).read_text(encoding="utf-8")).get("machines", {})
    except (OSError, ValueError, KeyError):
        return set()
    return {ip for ip, m in machines.items() if m.get("disabled")}


def resolve_ssh(hosts: list[dict], by_ip: dict[str, str], known: set[str], docker: bool) -> list[dict]:
    """The access of each declared machine, found again from its address when the declared one cannot work here: an alias the SSH config of this
    installation does not define (a declaration brought from another install), or « local » in a container (the collector is not that machine).
    A machine without an address, an API or a mount is left as declared."""
    out = []
    for h in hosts:
        found = by_ip.get(h.get("ip") or "")
        declared = h.get("ssh")
        unusable = (declared in (None, "local") and docker) or (declared not in (None, "local") and declared not in known)
        out.append({**h, "ssh": found} if found and unusable and not h.get("api") and not h.get("mount") else h)
    return out


# ───────────── Lecture par l'agent ─────────────

# Head of the root script set by the agent's installer (/agent/backup-scan.py), in front of AGENT. The server chooses no place: followed folders must
# be in the list kept on the machine, new folders are looked for with the patterns below and that list, copies by name under that list and the
# network shares. Anything else it sends is dropped here, on the machine.
SCAN_HEAD = r'''
import json, os, sys
raw = json.load(sys.stdin)
with open("/etc/myservices-agent/backup-dirs") as f:
    dirs = [os.path.realpath(l.strip()) for l in f if l.strip().startswith("/")]
def listed(p):
    real = os.path.realpath(str(p))
    return any(real == d or real.startswith(d.rstrip("/") + "/") for d in dirs)
locs = {k: v for k, v in (raw.get("locs") or {}).items() if isinstance(v, dict) and listed(v.get("path", ""))}
names = [str(n) for n in (raw.get("names") or [])][:500]
sys.argv = ["scan", json.dumps({"locs": locs, "disks": bool(raw.get("disks")), "crons": bool(raw.get("crons")), "vzdump": True,
                                "discover": ["/home/backup*", "/home/*/backup*", "/root/*ackup*", "/mnt/*/backup*", "/mnt/*/*-backup/*", "/srv/*backup*",
                                             "/data/*backup*"] + dirs,
                                "find": {"names": names, "roots": dirs, "depth": 5, "budget": 60} if names else None})]
'''


def agent_request(ip: str) -> dict | None:
    """What the agent of this address is asked to read: followed folders, as data only. None when this machine has no folder declared."""
    meta = json.loads(META.read_text(encoding="utf-8"))
    hosts = {h["id"]: h for h in meta["hosts"]}
    hid = next((h["id"] for h in meta["hosts"] if h.get("ip") == ip and not h.get("api") and not h.get("mount")), None)
    if hid is None:
        return None
    req = scan_requests(meta, hosts)[hid]
    return {k: req[k] for k in ("locs", "disks", "crons")}


WIN_SEG = r'[^\\/:*?"<>|\r\n]+'
WIN_PATH_RE = re.compile(rf"^[A-Za-z]:\\(?:{WIN_SEG}(?:\\{WIN_SEG})*)?\\?$")   # D:\Backups\Server: a full Windows folder, no wildcard


def win_key(path: str) -> str:
    """A Windows path as compared: case ignored, « / » taken for « \\ », no trailing separator."""
    return str(path).replace("/", "\\").rstrip("\\").casefold()


def _win_file(f) -> tuple | None:
    """(name inside the folder, epoch, bytes) of one file of a Windows agent report; None when unreadable."""
    if not (isinstance(f, dict) and isinstance(f.get("r"), str) and isinstance(f.get("m"), (int, float))):
        return None
    size = f.get("s") or 0
    return (f["r"][:300], int(f["m"]), int(size)) if isinstance(size, (int, float)) else None


def _win_entry(e) -> dict | None:
    """One allowed folder of a Windows agent report (WIN_PS key bk), newest files first; None when it is not a full Windows folder."""
    path = e.get("p") if isinstance(e, dict) else None
    if not isinstance(path, str) or not WIN_PATH_RE.match(path):
        return None
    files = sorted((x for x in map(_win_file, e.get("f") if isinstance(e.get("f"), list) else []) if x), key=lambda f: -f[1])
    count, size = e.get("n"), e.get("s")
    return {"path": path, "missing": bool(e.get("x")), "readable": not e.get("u"), "files": files,
            "count": count if isinstance(count, int) else len(files), "size": size if isinstance(size, (int, float)) else None}


def windows_scan(data: dict) -> dict | None:
    """The backup folders of a Windows agent report (WIN_PS key bk, the folders its install allows) in the shape of AGENT: every folder as found
    (« local », what the page offers to follow), and under « win » the newest files of each, for windows_locs. None: no such block."""
    bk = data.get("bk")
    if not isinstance(bk, list):
        return None
    local, win = [], {}
    for entry in filter(None, map(_win_entry, bk[:20])):
        win[win_key(entry["path"])] = entry
        if not entry["missing"]:
            newest = entry["files"][0] if entry["files"] else (None, None)
            local.append({"path": entry["path"], "size": entry["size"], "newest": newest[1], "newest_name": newest[0] or "", "readable": entry["readable"]})
    return {"user": "SYSTEM", "locs": {}, "disks": [], "crons": [], "cron_root": None, "local": local, "win": win}


def _win_files(files: list, inside: str, loc: dict) -> list:
    """The files of an allowed folder that a followed location takes: under its subfolder (`inside`), within its depth, matching its pattern
    and none of its exclusions; names relative to the location."""
    depth, pat, skip = loc.get("depth", 1), str(loc.get("pattern", "*")).casefold(), [str(x).casefold() for x in loc.get("exclude", [])]
    cut = len(inside) + 1 if inside else 0
    out = []
    for rel, mtime, size in files:
        key = rel.replace("/", "\\").casefold()
        if inside and not key.startswith(inside + "\\"):
            continue
        sub = key[cut:]
        name = sub.rsplit("\\", 1)[-1]
        if sub.count("\\") < depth and fnmatch.fnmatchcase(name, pat) and not any(fnmatch.fnmatchcase(name, x) for x in skip):
            out.append((rel[cut:], mtime, size))
    return out


def _win_loc(loc: dict, entry: dict, inside: str) -> dict:
    """One followed location inside an allowed folder of a Windows PC: its pattern, depth and exclusions applied to the files the agent sent."""
    if entry["missing"]:
        return {"exists": False}
    if not entry["readable"]:
        return {"exists": True, "unreadable": True}
    files = _win_files(entry["files"], inside, loc)
    count, size = len(files), sum(f[2] for f in files)
    whole = not inside and loc.get("pattern", "*") == "*" and not loc.get("exclude") and loc.get("depth", 1) >= 5
    if whole and entry["size"] is not None:   # every file of the folder: the agent's own count and size, not only the newest it sent
        count, size = entry["count"], entry["size"]
    return {"exists": True, "count": count, "size": size, "files": [{"name": n, "mtime": m, "size": z} for n, m, z in files[:60]]}


def windows_locs(scan: dict, locs: dict) -> dict:
    """{key: result} of the followed locations inside a folder the PC allows; a location outside every one is left out (said « out of the
    agent's list » by agent_scan)."""
    out = {}
    for key, loc in locs.items():
        want = win_key(loc.get("path", ""))
        for base, entry in scan["win"].items():
            if want == base or want.startswith(base + "\\"):
                out[key] = _win_loc(loc, entry, want[len(base) + 1:] if want != base else "")
                break
    return out


def report_scan(rep: dict | None) -> dict | None:
    """The scan of the backup folders in a fresh agent report, in the shape of AGENT; None without one."""
    data = ((rep.get("report") or {}).get("data") or {}) if rep and rep.get("fresh") else {}
    if data.get("kind") != "linux" and "bk" in data:
        return windows_scan(data)
    got = (data.get("cmds") or {}).get("backups")
    if not isinstance(got, list) or len(got) != 2 or got[0] != 0:
        return None
    try:
        out = json.loads(got[1])
    except (TypeError, ValueError):
        return None
    if not isinstance(out, dict):
        return None
    locs = out.get("locs")   # what an agent sends is not trusted: one odd answer must not stop the pass of every machine
    out["locs"] = {k: v for k, v in locs.items() if isinstance(v, dict)} if isinstance(locs, dict) else {}
    return out


def plain_folder(path: str) -> str:
    """The folder a followed path starts from, without its wildcards: « /srv/*/dump » gives « /srv »."""
    kept = re.split(r"[*?\[]", path, maxsplit=1)[0]
    return kept if kept == path else kept.rsplit("/", 1)[0]


def agent_scan(h: dict, req: dict, reports: dict) -> dict | None:
    """The scan a fresh agent report carries, in the shape of AGENT. None to read over SSH: no such report, or folders the agent did not read on a
    machine that has SSH; without SSH they wait for its next report, or are shown as refused when they are out of its list."""
    out = None if h.get("mount") else report_scan(reports.get(h.get("ip") or ""))
    if out is None:
        return None
    if "win" in out:   # a Windows PC: the server applies each location to the files of the folders it allows
        out["locs"] = windows_locs(out, req["locs"])
    rep = reports[h["ip"]]["report"]
    later = agent_reads.unread(h["ip"], req["locs"])
    out["locs"] = {k: v for k, v in out.get("locs", {}).items() if k not in later}   # what it read under that key was another folder
    missing = [k for k in req["locs"] if k not in out["locs"]]
    if missing and h.get("ssh") not in (None, "local"):
        return None
    for k in missing:
        if k in later and not agent_reads.outside(rep, req["locs"][k].get("path") or ""):
            out["locs"][k] = {"exists": False, "waiting": True}
        else:
            out["locs"][k] = {"exists": False, "error": "dossier hors de la liste de l'agent (MSV_BACKUP_DIRS)", "refused": True}
    out.pop("win", None)
    return out


def settles(ip: str, report: dict, last: dict | None, req: dict) -> bool:
    """True when this agent report changes the state of a folder the last pass (backups.json) showed as waiting or refused: one pass is worth it.
    Nothing pending on this machine is the usual case, and costs nothing."""
    ids = {h.get("id") for h in (last or {}).get("hosts") or [] if h.get("ip") == ip}
    pending = {f"{s['id']}#{i}": "waiting" if loc.get("waiting") else "refused" for s in (last or {}).get("sets") or []
               for i, loc in enumerate(s.get("locations") or []) if loc.get("host") in ids and (loc.get("waiting") or loc.get("refused"))}
    if not any(k in req["locs"] for k in pending):
        return False
    scan = agent_scan({"ip": ip}, req, {ip: {"fresh": True, "report": report}})
    return scan is not None and any(k in scan["locs"] and not scan["locs"][k].get(was) for k, was in pending.items())


def agent_reports() -> dict:
    from msv.core.config import db_path
    from msv.machines.agent_reports import fresh_reports
    try:
        return fresh_reports(db_path(CFG))
    except Exception:   # base absente ou illisible : lecture par SSH
        return {}


# ───────────── Collecte ─────────────

def cron_pattern(line: str) -> str:
    """A cron line ignored from the page, as the pattern that finds it again whatever its spacing (the page shows it with single spaces)."""
    return r"\s+".join(re.escape(w) for w in line.split())


def scan_requests(meta: dict, hosts: dict[str, dict]) -> dict[str, dict]:
    """{id: what to read on that machine}."""
    # Machine « mount » (NAS monté sur la collectrice) : disque du point de montage seulement, ni cron ni discover
    reqs: dict[str, dict] = {hid: {"locs": {}, "disks": True, "crons": not h.get("mount"), "root_cron": not h.get("cron_via"), "mount": h.get("mount"),
                                   "discover": [] if h.get("mount") else meta.get("discover", []),
                                   "cron_ignore": meta.get("cron_ignore", []) + [cron_pattern(x) for x in meta.get("cron_ignore_lines", [])]}
                             for hid, h in hosts.items() if not h.get("api")}
    for s in meta["sets"]:
        for i, loc in enumerate(s["locations"]):
            if loc.get("path") and not loc.get("syncthing") and loc["host"] in reqs:
                reqs[loc["host"]]["locs"][f"{s['id']}#{i}"] = {k: loc[k] for k in ("path", "pattern", "depth", "exclude") if k in loc}
    return reqs


API_READERS = {"ha": (HomeAssistant, "API HA"), "veeam": (Veeam, "API Veeam"), "pbs": (PbsBackups, "API Proxmox Backup"),
               "synology": (SynologyBackups, "API Synology")}


def _api_results(meta: dict, hosts: dict, skip: set[str]) -> dict:
    """The machines read by an API, an agent or another install rather than over SSH; a machine not followed is not read"""
    res = {}
    for hid, h in hosts.items():
        api = h.get("api")
        if hid in skip and api:
            res[hid] = (None, NOT_FOLLOWED)
        elif api in API_READERS:
            cls, label = API_READERS[api]
            res[hid] = api_collect(cls, h, label)
        elif api == "agent":
            res[hid] = agent_collect(h)
        elif api == "remote":
            res[hid] = remote_collect(h, [(f"{s['id']}#{i}", loc) for s in meta["sets"] for i, loc in enumerate(s["locations"])
                                          if loc["host"] == hid and loc.get("path")])
        elif api == "none":  # origine sans accès (poste sauvegardé par Veeam) : rien à lire, pas « injoignable »
            res[hid] = ({"user": None, "locs": {}, "disks": [], "crons": [], "cron_root": None}, "")
    return res


def collect(meta: dict) -> tuple[dict, dict]:
    hosts = {h["id"]: h for h in resolve_ssh(meta["hosts"], machine_aliases(), ssh_aliases(), os.environ.get("MYSERVICES_DOCKER") == "1")}
    reqs, reports = scan_requests(meta, hosts), agent_reports()
    quiet = not_followed()
    skip = {hid for hid, h in hosts.items() if h.get("ip") and h["ip"] in quiet}

    def one(hid):
        if hid in skip:
            return hid, (None, NOT_FOLLOWED)
        scan = agent_scan(hosts[hid], reqs[hid], reports)
        if scan is None and hosts[hid].get("agent"):   # no SSH on this machine: never read here instead
            return hid, (None, "agent : pas de relevé récent des sauvegardes")
        if scan is not None:
            return hid, (scan, "")
        alias, req = hosts[hid].get("ssh"), reqs[hid]
        if nosudo.skipped(alias, "cron"):   # refused lately: sudo mails every refusal
            req = {**req, "root_cron": False}
        got = run_py(alias, AGENT, json.dumps(req))
        if req.get("crons") and req.get("root_cron") and got[0] and got[0].get("user") != "root":
            nosudo.record(alias, "cron", got[0].get("cron_root") == "non lisible")
        return hid, got

    def st(node):
        if node["host"] in skip:
            return node["host"], (None, NOT_FOLLOWED)
        return node["host"], run_py(hosts[node["host"]]["ssh"], ST_AGENT, node["conf"], node.get("sudo"))

    with ThreadPoolExecutor(max_workers=12) as ex:
        res = dict(ex.map(one, reqs))
        sres = dict(ex.map(st, meta.get("syncthing", [])))
    res.update(_api_results(meta, hosts, skip))
    moved = moved_aliases(meta["hosts"], hosts)
    for hid, h in hosts.items():
        if h.get("cron_via") and res.get(hid, (None,))[0]:
            res[hid][0]["crons"] += qm_crontab(cron_via(h["cron_via"], moved))
            res[hid][0]["cron_root"] = None
    return res, sres


# ───────────── Analyse ─────────────

CADENCE_WINDOW_DAYS = 120   # an archive older than this says nothing about the current rhythm (a forgotten file would stretch it)
CADENCE_RUNS = 8            # the rhythm is read on the most recent runs only


def cadence(files: list[dict]) -> float | None:
    """Observed rhythm of a folder, in days: median gap between the days archives were written (several files the same day = one run).
    Only the recent runs count: the files of the last CADENCE_WINDOW_DAYS days before the newest one, and at most CADENCE_RUNS runs. None with fewer than 3 runs."""
    if not files:
        return None
    newest = max(f["mtime"] for f in files)
    recent = [f for f in files if newest - f["mtime"] <= CADENCE_WINDOW_DAYS * 86400]
    days = sorted({f["mtime"] // 3600 // 6 for f in recent}, reverse=True)[:CADENCE_RUNS]   # 6-hour slots: one run, even if it writes for a while
    gaps = sorted((a - b) * 0.25 for a, b in zip(days, days[1:]))
    return round(gaps[len(gaps) // 2], 1) if len(gaps) >= 2 else None


def age_days(ts: int, now: float) -> float:
    return round((now - ts) / 86400, 1)


def level_for_age(age: float, max_age: float) -> str:
    return "ok" if age <= max_age else "warn" if age <= max_age * 2 else "crit"


def _host_level(off: bool, reachable: bool, levels: list) -> str:
    """Level of a backup host: « off » when stopped on purpose, « down » when unreachable, else the worst of its disks and sets."""
    if off:
        return "off"
    if not reachable:
        return "down"
    return max(levels, key=RANK.get)


def analyse(meta: dict, res: dict, sres: dict, now: float) -> dict:
    hosts = {h["id"]: h for h in meta["hosts"]}
    devmap = meta.get("syncthing_devices", {})
    sets_out, issues = [], []
    midx = None   # machines by name and address, read at the first Veeam job that backs up VMs

    for s in meta["sets"]:
        archived, max_age, each = s.get("archived", False), s.get("max_age_days", 8), s.get("mode") == "each"
        locs, src_files, api_runs = [], None, None
        for i, loc in enumerate(s["locations"]):
            L = {"host": loc["host"], "label": hosts[loc["host"]]["label"], "path": loc.get("path"), "via": loc.get("via", ""),
                 "role": "source" if i == 0 else "copie", "level": "na", "detail": "", "encrypted": bool(loc.get("encrypted")), "vzdump": loc.get("vzdump"),
                 "share": bool((i or loc.get("vzdump")) and loc.get("offsite"))}   # copy (or Proxmox dump) on a network share (NAS) mounted on the origin: off the machine all the same
            if loc.get("syncthing"):
                node = (sres.get(loc["from"]) or (None,))[0]
                f = next((x for x in (node or {}).get("folders", []) if x["id"] == loc["syncthing"]), None)
                peer = next((p for p in (f or {}).get("peers", []) if devmap.get(p["name"]) == loc["host"]), None)
                dev = next((d for d in (node or {}).get("devices", []) if devmap.get(d["name"]) == loc["host"]), None)
                if not peer:
                    L["level"], L["detail"] = "warn", "état Syncthing illisible"
                else:
                    L["completion"] = peer["completion"]
                    L["connected"] = bool(dev and dev["connected"])
                    L["level"] = "ok" if peer["completion"] >= 100 and L["connected"] else "warn"
                    L["detail"] = (f"{peer['completion']:g} % à jour" + ("" if L["connected"] else ", pair déconnecté"))
                locs.append(L)
                continue
            r, err = res.get(loc["host"], (None, "machine non lue"))
            data = (r or {}).get("locs", {}).get(f"{s['id']}#{i}")
            if loc.get("veeam_job") and r:
                # Job Veeam : âge du dernier passage ; Failed = crit, Warning = au moins warn
                j = r["veeam_jobs"].get(loc["veeam_job"])
                L["job"] = loc["veeam_job"]
                if not j:
                    L["level"], L["detail"] = "crit", f"job « {loc['veeam_job']} » absent de Veeam"
                elif not j["last_run"]:
                    L["level"], L["detail"] = "crit", "job jamais lancé"
                else:
                    L["age"] = age_days(j["last_run"], now)
                    L["newest"] = {"name": loc["veeam_job"], "mtime": j["last_run"], "size": 0}
                    L["level"] = "crit" if j["result"] == "Failed" else \
                        max(level_for_age(L["age"], max_age), "warn" if j["result"] == "Warning" else "ok", key=RANK.get)
                    L["detail"] = f"dernier passage : {j['result']}" + (f" ({j['status']})" if str(j["status"] or "inactive").lower() != "inactive" else "")
                    hist = j.get("history") or []
                    if fails := sum(1 for h in hist if h["result"] == "Failed"):
                        L["detail"] += f", {fails} échec{'s' if fails > 1 else ''} sur les {len(hist)} derniers passages"
                    if j.get("repository"):
                        L["repository"] = j["repository"]
                if j and j.get("objects"):
                    midx = midx or machine_index()
                    L["objects"] = veeam_machines(j["objects"], loc.get("machines") or {}, midx)
                    if i == 0:
                        api_runs = [{"name": loc["veeam_job"], "mtime": h["start"], "size": 0} for h in hist]
                # Le job écrit dans un dépôt Veeam (NAS, autre serveur) : copie hors machine, sauf "offsite": false
                L["offsite"] = loc.get("offsite", True)
                locs.append(L)
                continue
            if loc.get("synology_task") and r:
                # Hyper Backup task of a Synology: age of the last run; a failed or interrupted last run is critical, an unknown result at least a warning
                t = r["synology_tasks"].get(loc["synology_task"])
                if not t:
                    L["level"], L["detail"] = "crit", f"tâche « {loc['synology_task']} » absente de Hyper Backup"
                elif not t["last_run"]:
                    L["level"], L["detail"] = "crit", "tâche jamais lancée"
                else:
                    res_word = str(t["result"]).lower()
                    L["age"] = age_days(t["last_run"], now)
                    L["newest"] = {"name": loc["synology_task"], "mtime": t["last_run"], "size": 0}
                    if any(w in res_word for w in DSM_FAIL):
                        L["level"] = "crit"
                    else:
                        L["level"] = max(level_for_age(L["age"], max_age), "ok" if res_word in ("done", "success", "backingup", "resuming") else "warn", key=RANK.get)
                    L["detail"] = f"dernier passage : {t['result']}"
                # the task writes to another volume, a USB disk, another NAS or a cloud: a copy outside the machine, unless it is told otherwise or the target is local
                L["offsite"] = loc.get("offsite", str(t["target_type"] if t else "").lower() not in ("local", "usb", "share", "folder"))
                locs.append(L)
                continue
            if loc.get("agent_backup") and r:
                # Veeam Agent / Windows Server Backup seen by the Windows agent: age of the last run; a failure is critical
                b = r["agent_backups"].get(loc["agent_backup"])
                if not b or not b["last_run"]:
                    L["level"], L["detail"] = "crit", f"aucun passage de {loc['agent_backup']} dans le dernier relevé de l'agent"
                else:
                    L["age"] = age_days(b["last_run"], now)
                    L["newest"] = {"name": loc["agent_backup"], "mtime": b["last_run"], "size": 0}
                    if not b["ok"]:
                        L["level"], outcome = "crit", "échec"
                    elif b["warn"]:
                        L["level"], outcome = max(level_for_age(L["age"], max_age), "warn", key=RANK.get), "avertissements"
                    else:
                        L["level"], outcome = max(level_for_age(L["age"], max_age), "ok", key=RANK.get), "réussi"
                    L["detail"] = ("dernier passage : " + outcome
                                   + (f" ({b['message'][:120]})" if b["message"] and (not b["ok"] or b["warn"]) else ""))
                # the agent does not say where the backup is written (NAS, USB disk): its set asks for no copy elsewhere (expect_offsite false)
                locs.append(L)
                continue
            if loc.get("pbs_group") and r:
                # Groupe Proxmox Backup (magasin/type/id) : âge de la dernière sauvegarde
                g = r["pbs_groups"].get(loc["pbs_group"])
                if not g:
                    L["level"], L["detail"] = "crit", f"groupe « {loc['pbs_group']} » absent de Proxmox Backup"
                elif not g["last_run"]:
                    L["level"], L["detail"] = "crit", "aucune sauvegarde"
                else:
                    L["age"] = age_days(g["last_run"], now)
                    L["newest"] = {"name": loc["pbs_group"], "mtime": g["last_run"], "size": 0}
                    L["level"] = level_for_age(L["age"], max_age)
                    L["detail"] = plural(g["count"], "sauvegarde gardée", "sauvegardes gardées")
                L["offsite"] = loc.get("offsite", True)
                locs.append(L)
                continue
            if loc.get("ha_backup") and r:
                hb = r["ha_backup"]
                top = next((i for i in (hb.get("list") or {}).get("items") or [] if i.get("date")), None)
                if top:   # liste réelle des sauvegardes (module ha-mcp) : la plus récente, et où elle est copiée
                    L["age"] = age_days(top["date"], now)
                    L["newest"] = {"name": top["name"] or top["id"], "mtime": top["date"], "size": top["size"]}
                    L["level"] = level_for_age(L["age"], max_age)
                    L["count"] = hb["list"]["total"]
                    L["encrypted"] = bool(top["protected"])
                    L["offsite"] = bool(hb["list"]["offsite"])   # constaté, pas supposé : la plus récente existe aussi hors de Home Assistant
                    where = ", ".join(top["locations"]) or "?"
                    L["detail"] = (f"{plural(hb['list']['total'], 'sauvegarde')} ; la dernière est {'chiffrée' if top['protected'] else 'NON chiffrée'}, "
                                   f"stockée : {where}" + ("" if L["offsite"] else " (uniquement sur Home Assistant)"))
                    if hb["last_attempt"] and hb["last_ok"] and hb["last_attempt"] > hb["last_ok"] + 3600:
                        L["level"], L["detail"] = "crit", "le dernier essai de sauvegarde a échoué"
                    locs.append(L)
                    continue
                if not hb["last_ok"]:
                    L["level"], L["detail"] = "crit", "aucune sauvegarde réussie connue"
                else:
                    L["age"] = age_days(hb["last_ok"], now)
                    L["newest"] = {"name": "sauvegarde auto HA", "mtime": hb["last_ok"], "size": 0}
                    L["level"] = level_for_age(L["age"], max_age)
                    L["detail"] = "dernière sauvegarde auto réussie"
                    L["offsite"] = loc.get("offsite", False)  # « offsite »: true (Réglages) : la sauvegarde de HA compte comme copie hors de lui
                    if hb["last_attempt"] and hb["last_attempt"] > hb["last_ok"] + 3600:
                        L["level"], L["detail"] = "crit", "le dernier essai de sauvegarde a échoué"
                locs.append(L)
                continue
            if r is None:
                L["level"], L["detail"] = ("off", err) if not_read(err) else ("down", f"injoignable ({err})")
            elif data and data.get("waiting"):
                L["level"], L["detail"], L["waiting"] = "wait", f"l'agent de {L['label']} lira ce dossier à son prochain relevé", True
            elif data and data.get("refused"):
                L["level"], L["detail"] = "crit", f"dossier que l'agent de {L['label']} n'a pas encore le droit de lire : {loc['path']}"
                L["refused"] = plain_folder(loc["path"])
            elif not data or not data.get("exists"):
                L["level"], L["detail"] = "crit", f"dossier absent : {loc['path']} (à créer sur {L['label']})" if loc.get("path") else "dossier absent"
            elif data.get("unreadable"):
                L["level"], L["detail"] = "crit", f"dossier illisible par le compte {r.get('user') or '?'} : {loc['path']} (droits à donner sur {L['label']})"
                L["count"] = 0
            elif not data["count"]:
                L["level"], L["detail"] = "crit", "aucune archive"
                L["count"] = 0
            else:
                files = data["files"]
                L.update(count=data["count"], size=data["size"], newest=files[0])
                if i == 0:
                    L["recent"] = [f["name"] for f in files[:5]]   # names looked for when searching where the set is copied
                if each:
                    latest = {}
                    for f in files:
                        latest.setdefault(Path(f["name"]).name, f)
                    oldest = min(latest.values(), key=lambda f: f["mtime"])
                    L["age"] = age_days(oldest["mtime"], now)
                    L["oldest"] = oldest
                    L["level"] = level_for_age(L["age"], max_age)
                    L["detail"] = f"{plural(len(latest), 'archive')}, la plus ancienne : {oldest['name']}"
                else:
                    L["age"] = age_days(files[0]["mtime"], now)
                    L["level"] = level_for_age(L["age"], max_age)
                    L["detail"] = files[0]["name"]
                if i == 0:
                    src_files = files
                elif src_files:
                    # Copie jugée sur son retard par rapport à la source (l'âge de la source est jugé une fois, sur la source) :
                    # archive manquante ou plus ancienne, hors archives que la copie n'a pas encore pu prendre (copy_due)
                    L["level"], L["detail"] = "ok", "à jour avec la source"
                    # archives à nom fixe : comparées par nom ; archives datées : par chemin (dossiers datés à fichier commun)
                    key = (lambda f: Path(f["name"]).name) if each else (lambda f: f["name"])
                    cmap = {}
                    for f in files:
                        cmap.setdefault(key(f), f)
                    grace = copy_grace_s(loc)
                    # a copy that runs weekly never holds the newest archive: judged on the newest one old enough for its next run to have passed
                    ref = _reference_files(src_files, each, grace, now)
                    seen, late = set(), []
                    for f in ref:
                        n = key(f)
                        if n in seen or now < copy_due(loc, f["mtime"]):
                            continue
                        seen.add(n)
                        c = cmap.get(n)
                        size_differs = c and c["size"] != f["size"] and not L["encrypted"]  # gocryptfs ajoute ses en-têtes
                        if not c or c["mtime"] < f["mtime"] - 3600 or (size_differs and c["mtime"] <= f["mtime"]):
                            late.append(n)
                    if late:
                        L["late"] = late
                        L["level"] = "warn"
                        L["detail"] = f"en retard sur la source : {', '.join(late[:3])}" + (" …" if len(late) > 3 else "")
            if archived and L["level"] != "down":
                L["level"] = "archive"
            locs.append(L)

        src = locs[0]
        # Copie à jour hors machine ; un job Veeam en Warning compte (son niveau propre est déjà dans celui du jeu)
        offsite = [l for i, l in enumerate(locs) if (l["host"] != s["origin"] or l.get("share")) and
                   (i and l["level"] == "ok" or not i and (l.get("offsite") or l.get("share")) and l["level"] in ("ok", "warn"))]
        level, why = src["level"], []
        stopped = src["level"] in ("off", "wait")   # its source is read by a connector switched off, or not read yet: not judged until it is
        waiting = any(l["level"] == "wait" for l in locs[1:])
        if src["level"] in ("warn", "crit"):
            old = None if src.get("offsite") else src.get("oldest") or src.get("newest")  # job Veeam : son résultat
            if src.get("offsite") and src.get("age") is not None:
                src["detail"] += f", il y a {hage(src['age'])} (seuil {max_age} j)"
            why.append(f"source {src['label']} : " + (f"{Path(old['name']).name} date de {hage(src['age'])} (seuil {max_age} j)" if old else src["detail"]))
        expect = s.get("expect_offsite", True)  # False : jeu décrit depuis la page (un dossier) sans copie déclarée ailleurs : rien à exiger
        if archived:
            level = "archive"
        elif not stopped:
            if not offsite and expect and not waiting:
                cov = s.get("covered_by")
                lv = "warn" if cov else "crit"
                level = max(level, lv, key=RANK.get)
                why.append("aucune copie hors machine à jour" + (f" (couvert par le jeu {cov})" if cov else ""))
            for l in locs[1:]:
                if l["level"] in ("warn", "crit", "down"):
                    level = max(level, "warn", key=RANK.get)
                    why.append(f"copie {l['label']} : {l['detail']}")
        sets_out.append({"id": s["id"], "label": s["label"], "origin": s["origin"], "origin_label": hosts[s["origin"]]["label"],
                         "schedule": s.get("schedule", ""), "retention": s.get("retention", ""), "max_age_days": max_age,
                         "mode": "each" if each else "latest", "archived": archived, "level": level,
                         "offsite": len(offsite), "expect_offsite": expect, "locations": locs, "why": why, "size": src.get("size", 0),
                         "cadence_days": cadence(src_files or api_runs) if src_files or api_runs else None})
        for w in why:
            issues.append({"level": level, "set": s["label"], "set_id": s["id"], "text": w})

    meta_sets = {st["id"]: st for st in meta["sets"]}
    by_id = {st["id"]: st for st in sets_out}
    hosts_out = []
    for h in meta["hosts"]:
        r, err = res.get(h["id"], (None, "non lu"))
        mine = [x for x in sets_out if x["origin"] == h["id"] and not x["archived"]]
        disks = (r or {}).get("disks", [])
        dlevel = "ok"
        for d in disks:
            d["level"] = "crit" if d["pct"] >= DISK_CRIT else "warn" if d["pct"] >= DISK_WARN else "ok"
            dlevel = max(dlevel, d["level"], key=RANK.get)
            if d["level"] != "ok":
                issues.append({"level": d["level"], "set": h["label"], "host_id": h["id"], "ip": h.get("ip"), "kind": "disk",   # ip, kind: the home page leaves it to Health when Health reads that machine
                               "text": f"disque {d['mount']} rempli à {d['pct']:g} %"})
        local = []
        ignored = meta.get("discover_ignore", {}).get(h["id"], [])
        for x in (r or {}).get("local", []):
            if any(x["path"] == i or x["path"].startswith(i + "/") for i in ignored):
                continue
            cov = sorted({st["id"] for st in meta["sets"] for loc in st["locations"]
                          if loc["host"] == h["id"] and loc.get("path") and
                          (loc["path"].rstrip("/") == x["path"] or loc["path"].startswith(x["path"] + "/") or x["path"].startswith(loc["path"].rstrip("/") + "/"))})
            local.append(x | {"covered": cov, "age": age_days(x["newest"], now) if x["newest"] else None})
        # Dernier backup local : archive la plus récente parmi les sources des jeux produits par la machine
        srcs = [(x["locations"][0], x) for x in mine if x["locations"][0].get("newest")]
        last = max(srcs, key=lambda t: t[0]["newest"]["mtime"]) if srcs else None
        last_local = {"age": age_days(last[0]["newest"]["mtime"], now), "mtime": last[0]["newest"]["mtime"],
                      "set": last[1]["label"], "level": last[0]["level"]} if last else None
        # Copié ailleurs : une entrée par machine de destination (hors machine d'origine), le pire niveau l'emporte
        dests = {}
        for x in mine:
            cov = meta_sets[x["id"]].get("covered_by")
            # jeu couvert par un autre (ex. dump de la VM) : ses copies valent aussi pour cette machine
            locs_ = x["locations"][1:] + ([dict(l, via=f"{l['via']} (dump VM)") for l in by_id[cov]["locations"]] if cov in by_id else [])
            for l in locs_:
                if l["host"] == h["id"] and not l.get("share"):
                    continue
                dk = f"{l['host']}:share" if l.get("share") else l["host"]
                dd = dests.setdefault(dk, {"host": l["host"], "label": l["label"] + (" · partage réseau" if l.get("share") else ""), "vias": [], "sets": 0, "level": "ok", "age": None,
                                                  "encrypted": bool(l.get("encrypted"))})
                dd["sets"] += 1
                if l["via"] not in dd["vias"]:
                    dd["vias"].append(l["via"])
                dd["level"] = max(dd["level"], "warn" if l["level"] in ("crit", "down") else l["level"], key=RANK.get)
                if l.get("age") is not None:
                    dd["age"] = l["age"] if dd["age"] is None else min(dd["age"], l["age"])
        off = r is None and not_read(err)
        lv = _host_level(off, r is not None, [dlevel] + [x["level"] for x in mine])
        hosts_out.append({"id": h["id"], "label": h["label"], "ip": h.get("ip", ""), "kind": h.get("kind", ""), "note": h.get("note", ""),
                          "storage": bool(h.get("storage") or h.get("mount")),
                          "reachable": r is not None, "stopped": off, "error": "" if r else err, "user": (r or {}).get("user"),
                          "disks": disks, "crons": (r or {}).get("crons", []),
                          "cron_root": (r or {}).get("cron_root"), "cron_hint": h.get("cron_hint", ""),
                          "sets": [x["id"] for x in mine], "level": lv, "local": local,
                          "last_local": last_local, "copies": list(dests.values()),
                          "set_levels": {k: sum(1 for x in mine if x["level"] == k) for k in ("ok", "warn", "crit")}})
        if r is None and not off:
            issues.append({"level": "down", "set": h["label"], "host_id": h["id"], "text": f"machine injoignable ({err})"})

    stn = []
    for node in meta.get("syncthing", []):
        r, err = sres.get(node["host"], (None, "non lu"))
        stn.append({"host": node["host"], "label": hosts[node["host"]]["label"], "ok": r is not None, "error": err, **(r or {})})
        for d in (r or {}).get("devices", []):
            if not d["connected"] and not d["paused"]:
                issues.append({"level": "warn", "set": "Syncthing", "host_id": node["host"], "text": f"{hosts[node['host']]['label']} : pair {d['name']} déconnecté"})
        for f in (r or {}).get("folders", []):
            if f["errors"]:
                issues.append({"level": "warn", "set": "Syncthing", "host_id": node["host"], "text": f"{hosts[node['host']]['label']} : {f['label']} a {plural(f['errors'], 'erreur')}"})

    issues.sort(key=lambda i: -RANK[i["level"]])
    active = [x for x in sets_out if not x["archived"]]
    return {"generated": datetime.fromtimestamp(now).astimezone().isoformat(timespec="seconds"),
            "summary": {k: sum(1 for x in active if x["level"] == k) for k in ("ok", "warn", "crit")}
                       | {"sets": len(active), "archived": len(sets_out) - len(active), "hosts": len(hosts_out),
                          "volume": sum(x["size"] for x in active),
                          "no_offsite": sum(1 for x in active if not x["offsite"] and x["expect_offsite"]),
                          "offsite_unknown": sum(1 for x in active if not x["offsite"] and not x["expect_offsite"]),
                          "local_dirs": sum(len(h["local"]) for h in hosts_out),
                          "local_unlisted": sum(1 for h in hosts_out for x in h["local"] if not x["covered"] and x["size"])},
            "crypt_help": meta.get("crypt_help"),
            "hosts": hosts_out, "sets": sets_out, "syncthing": stn, "issues": issues}



def hage(a: float | None) -> str:
    if a is None:
        return ""
    if a < 1:
        return f"{max(1, round(a * 24))} h"
    return f"{a:.0f} j" if a >= 10 else f"{a:.1f} j".replace(".", ",")


def main() -> int:
    if OUT_JSON.is_symlink():  # backups_url branché sur un script externe : ne jamais écrire dedans
        sys.exit(f"{OUT_JSON} est un lien (script de sauvegardes externe) : backups.py ne tourne pas")
    try:
        meta = json.loads(META.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        sys.exit(f"{META} illisible : {e} (modèle : backups-meta.example.json)")
    now = datetime.now().timestamp()
    res, sres = collect(meta)
    d = analyse(meta, res, sres, now)
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT_JSON.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")  # NOSONAR S2083: path from the config or environment, never from a request; only the content comes from the user
    if os.geteuid() == 0:  # rendu au propriétaire du projet, comme data.json
        st = HERE.stat()
        os.chown(tmp, st.st_uid, st.st_gid)
    os.replace(tmp, OUT_JSON)
    sm = d["summary"]
    print(f"{d['generated']} backups : {sm['ok']} ok, {sm['warn']} warn, {sm['crit']} crit, "
          f"{plural(len(d['issues']), 'point')} d'attention", flush=True)
    return 0


if __name__ == "__main__":
    from msv.core import app_user
    app_user.drop_root()   # docker compose exec : root -> compte 10001 (sa config SSH, fichiers de /data restés à lui)
    sys.exit(main())
