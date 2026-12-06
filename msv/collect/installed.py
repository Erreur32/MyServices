"""Programs installed by hand (curl | bash, a downloaded binary): outside apt and Docker, so no other reading follows their updates.

One read-only command, run by the Linux agent like its other fixed commands and over SSH for a machine without agent (same text, same
output). It looks for the tools of CATALOG in the usual places, and for the ones a local admin lists in LOCAL_LIST on the machine itself:
the agent never runs anything the server sends, so a tool outside the catalog is added there, on the machine, never from the page.

It first prints the time of the reading (« D <epoch> », the machine's clock), then for each program found its path, the first lines of « <program> --version » (a few seconds at most) and, for a program that runs all
the time, the state of its systemd unit. A program is only run when it belongs to root or to the reading account and nobody else may write it:
a binary another account owns (a user's home, a daemon's own account) is reported, never run, unless an admin lists it in LOCAL_LIST.

The health pass then adds the latest stable release of each repository (GitHub, cached, conditional requests) and the state of each row.
The page, the alerts and the watcher apply the admin's choices (a version ignored, notifications muted, a row hidden: PREFS_FILE).

« Read again now » (page, MCP): the request is kept in REFRESH_FILE. A health pass then reads again over SSH a machine whose last reading is older
than the request, and asks GitHub again for the releases known since before it; an agent is told so in the answer to its next report, and runs its own
fixed command again (nothing comes from the server).
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

LOCAL_LIST = "/etc/myservices-agent/tools"
MARK = "# msv-tools"   # the start of the command: an agent installed with an older catalog reports under its own text (health.replay_runner)
VERSION_TIMEOUT = 3    # seconds for one « --version »
LATEST_TTL = 12 * 3600   # seconds a latest release is kept before being asked again
LATEST_PER_PASS = 15     # repositories asked at most in one pass: the anonymous GitHub quota (60 an hour) is shared by the whole network
SSH_TTL = 6 * 3600       # seconds between two readings of the same machine over SSH (the agent keeps its output as long: LINUX_AGENT_CACHE)
REFRESH_GAP = 300        # seconds between two « read again now » of the same machine (or of all of them)
REFRESH_KEEP = 24 * 3600   # a request older than this is forgotten
REFRESH_AGENT = 15       # first Linux agent that reads its programs again when asked (older ones keep their 6 h)
REFRESH_AGENT_WAIT = 70  # seconds the agent waits before its extra report (the server takes one report a minute: agents.MIN_GAP)
CLOCK_SLACK = 60         # seconds a machine's clock may be behind the server's: a reading that recent counts as made after the request


@dataclass(frozen=True)
class Tool:
    key: str                 # stable name (prefs, alerts)
    label: str
    repo: str                # owner/name on GitHub: where its latest stable release is read
    binary: str = ""         # file name when it differs from the key
    arg: str = "--version"
    unit: str = ""           # systemd unit of a program that runs all the time
    update: str = ""         # the official update command, shown to copy (never run)
    note: str = ""           # shown with the row (a version that follows its server, a major version...)
    hub: str = ""            # key of HUBS: the server this agent reports to
    follows: bool = False    # its version must match its server's: compared with the server's version when a connector gives it

    @property
    def bin(self) -> str:
        return self.binary or self.key

    @property
    def kind(self) -> str:
        return "continu" if self.unit else "outil"


@dataclass(frozen=True)
class Hub:
    key: str                 # the app's key in msv.machines.known_apps (its agents carry agent_of = this key)
    label: str
    connector: str = ""      # the connector that reads the server, and gives its version


HUBS = {h.key: h for h in (Hub("beszel", "Beszel", "beszel"), Hub("dockhand", "Dockhand", "dockhand"), Hub("pulse", "Pulse", "pulse"),
                           Hub("patchmon", "PatchMon"), Hub("homeassistant", "Home Assistant", "home-assistant"))}
_FOLLOWS = "Sa version suit celle du serveur {0} auquel il se rapporte : comparer avec la version du serveur avant de mettre à jour."
# Adding a tool changes the command text: raise agents.LINUX_VERSION so the agents fetch the new list (an older one keeps reading its own).
CATALOG: tuple[Tool, ...] = (
    Tool("croc", "croc", "schollz/croc", update="curl https://getcroc.com | bash -s -- -p /usr/local/bin",
         note="Une version majeure peut empêcher les échanges avec les machines restées sur la précédente : les mettre à jour ensemble."),
    Tool("beszel-agent", "Beszel agent", "henrygd/beszel", unit="beszel-agent", update="sudo /opt/beszel-agent/beszel-agent update", hub="beszel"),
    Tool("hawser", "Hawser", "Finsys/hawser", unit="hawser", hub="dockhand"),
    Tool("patchmon-agent", "PatchMon agent", "PatchMon/PatchMon", unit="patchmon-agent", note=_FOLLOWS.format("PatchMon"), hub="patchmon", follows=True),
    Tool("pulse-agent", "Pulse agent", "rcourtman/Pulse", unit="pulse-agent", note=_FOLLOWS.format("Pulse"), hub="pulse", follows=True),
    Tool("ollama", "Ollama", "ollama/ollama", unit="ollama", update="curl -fsSL https://ollama.com/install.sh | sh"),
    Tool("uv", "uv", "astral-sh/uv", update="uv self update"),
    Tool("yt-dlp", "yt-dlp", "yt-dlp/yt-dlp", update="sudo yt-dlp -U"),
    Tool("herdr", "herdr", "herdrdev/herdr"),
    Tool("superfile", "superfile", "yorukot/superfile", binary="spf"),
    Tool("yazi", "Yazi", "sxyazi/yazi"),
    Tool("llmfit", "llmfit", "AlexsJones/llmfit"),
    Tool("gdu", "gdu", "dundee/gdu"),
    Tool("starship", "Starship", "starship/starship", update="curl -sS https://starship.rs/install.sh | sh"),
    Tool("zellij", "Zellij", "zellij-org/zellij"),
    Tool("aichat", "AIChat", "sigoden/aichat"),
    Tool("bandwhich", "bandwhich", "imsnif/bandwhich"),
    Tool("cheat", "cheat", "cheat/cheat"),
    Tool("nnn", "nnn", "jarun/nnn", arg="-V"),
    Tool("sshm", "sshm", "Gu1llaum-3/sshm"),
    Tool("websocat", "websocat", "vi/websocat"),
    Tool("witr", "witr", "pranshuparmar/witr"),
    Tool("adguardvpn-cli", "AdGuard VPN CLI", "AdguardTeam/AdGuardVPNCLI"),
    Tool("docker-compose", "docker-compose (standalone)", "docker/compose",
         note="Binaire à part : « docker compose » (avec une espace) utilise en général le plugin de Docker, pas ce fichier."),
    Tool("go-hass-agent", "Go Hass Agent", "joshuar/go-hass-agent", arg="version", hub="homeassistant"),
    Tool("orla", "Orla", "harvard-cns/orla"),
    Tool("lazygit", "lazygit", "jesseduffield/lazygit"),
    Tool("lazydocker", "lazydocker", "jesseduffield/lazydocker"),
)
# Services read by a connector that gives their version: their latest release is read too, so « All services » can say an update is out
CONNECTOR_REPOS = {"hermes": "NousResearch/hermes-agent", "ollama": "ollama/ollama"}
BY_BIN = {t.bin: t for t in CATALOG}
BY_KEY = {t.key: t for t in CATALOG}
_SAFE = re.compile(r"[A-Za-z0-9._-]+")


def tools_cmd(catalog: tuple[Tool, ...] = CATALOG) -> str:
    """The read-only command: « D <epoch> » (when it ran), then « T <src> <name> <path> <ran> <output> <unit> <unit state> <extra> » per program
    found (tab-separated). src c: found from the catalog, l: listed in LOCAL_LIST. ran: 1 (run), as (run under the file's owner: setpriv, read
    by root; that account can change the file anyway, so running it as itself gives it nothing), owner (not run: another account may change it,
    or it is writable by others; the output is then « uid=<n> mode=<octal> », the cause), absent (listed, not there)."""
    entries = "\n".join(f"{t.bin} {t.arg} {t.unit or '-'}" for t in catalog if _SAFE.fullmatch(t.bin) and _SAFE.fullmatch(t.arg) and _SAFE.fullmatch(t.unit or "-"))
    return (
        f"{MARK} 1\n"
        "printf 'D\\t%s\\n' \"$(date +%s)\""
        "\n"
        "me=$(id -u)\n"
        "p() {\n"
        "  f=$3; s=\n"
        "  [ \"$5\" != - ] && s=$(systemctl show -p LoadState -p ActiveState -p UnitFileState \"$5\" 2>/dev/null | tr '\\n' ' ')\n"
        "  if [ ! -e \"$f\" ]; then printf 'T\\t%s\\t%s\\t%s\\tabsent\\t\\t%s\\t%s\\t%s\\n' \"$1\" \"$2\" \"$f\" \"$5\" \"$s\" \"$6\"; return; fi\n"
        "  o=$(stat -Lc '%u %g %a' \"$f\" 2>/dev/null); set -- \"$@\" $o; u=$7; g=$8; m=${9:-777}; r=owner; v=\"uid=$u mode=$m\"\n"
        "  w=$(( 8#$m & 18 ))\n"
        "  if [ -x \"$f\" ] && { [ \"$1\" = l ] || { { [ \"$u\" = 0 ] || [ \"$u\" = \"$me\" ]; } && [ $w = 0 ]; }; }; then\n"
        f"    r=1; v=$(timeout -k 1 {VERSION_TIMEOUT} \"$f\" $4 </dev/null 2>&1 | head -n 3 | tr '\\t\\n' '  ' | cut -c1-200)\n"
        "  elif [ -x \"$f\" ] && [ $w = 0 ] && [ \"$me\" = 0 ] && [ -n \"$u\" ] && command -v setpriv >/dev/null 2>&1; then\n"
        f"    r=as; v=$(cd / && HOME=/nonexistent timeout -k 1 {VERSION_TIMEOUT} setpriv --reuid=\"$u\" --regid=\"$g\" --clear-groups \"$f\" $4 </dev/null 2>&1 | head -n 3 | tr '\\t\\n' '  ' | cut -c1-200)\n"
        "  fi\n"
        "  printf 'T\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' \"$1\" \"$2\" \"$f\" \"$r\" \"$v\" \"$5\" \"$s\" \"$6\"\n"
        "}\n"
        "while read -r n a s; do\n"
        "  for f in /usr/local/bin/$n /usr/local/sbin/$n /opt/$n/$n /opt/$n/bin/$n /root/.local/bin/$n /home/*/.local/bin/$n; do\n"
        "    [ -f \"$f\" ] && p c \"$n\" \"$f\" \"$a\" \"$s\" ''\n"
        "  done\n"
        "done <<'EOF'\n"
        f"{entries}\n"
        "EOF\n"
        f"if [ -r {LOCAL_LIST} ]; then\n"
        "  while read -r n f x; do\n"
        "    case \"$n\" in ''|'#'*) continue;; esac\n"
        "    a=--version; s=-\n"
        "    for t in $x; do case $t in arg=*) a=${t#arg=};; unit=*) s=${t#unit=};; esac; done\n"
        "    p l \"$n\" \"$f\" \"$a\" \"$s\" \"$x\"\n"
        f"  done < {LOCAL_LIST}\n"
        "fi\n"
        "exit 0"
    )


TOOLS_CMD = tools_cmd()
_WORDS = re.compile(r"[\s,;:()\[\]/=]+")


def version_of(text: str) -> str | None:
    """The first version number of a « --version » output (« croc version v10.4.3 », « ollama version is 0.40.19 », « 2026.01.31 »): a word of
    2 to 4 numbers joined by dots, a leading « v » and a suffix (-rc1, +build) left out. Word by word, so no pattern can backtrack."""
    for word in _WORDS.split(text or ""):
        num = word.removeprefix("v").removeprefix("V").split("-")[0].split("+")[0].rstrip(".")
        parts = num.split(".")
        if 2 <= len(parts) <= 4 and all(p.isascii() and p.isdigit() for p in parts):
            return num
    return None


def parse_version(v: str | None) -> tuple[int, ...] | None:
    nums = re.findall(r"\d+", str(v or "").lstrip("vV").split("-")[0].split("+")[0])
    return tuple(int(n) for n in nums[:4]) if nums else None


def newer(latest: str | None, current: str | None) -> bool:
    """True only when `latest` is strictly newer (missing zeros count as zeros: 5.3 > 5.0, 1.14.2 > 1.14)."""
    a, b = parse_version(latest), parse_version(current)
    if not a or not b:
        return False
    n = max(len(a), len(b))
    return a + (0,) * (n - len(a)) > b + (0,) * (n - len(b))


def _extra(text: str) -> dict:
    """key=value words of a LOCAL_LIST line (repo, arg, unit, label)."""
    out = {}
    for w in (text or "").split():
        k, sep, v = w.partition("=")
        if sep and k in ("repo", "arg", "unit", "label") and v:
            out[k] = v[:120]
    return out


def _unit_state(raw: str) -> str | None:
    """active, failed, stopped (enabled but not running: the one to warn about), disabled (off on purpose), absent (no such unit); None when
    systemctl said nothing."""
    props = {k: v for k, _, v in (w.partition("=") for w in raw.split() if "=" in w)}
    if not props:
        return None
    if props.get("LoadState") != "loaded":
        return "absent"
    act = props.get("ActiveState", "")
    if act in ("active", "activating", "reloading"):
        return "active"
    if act == "failed":
        return "failed"
    return "stopped" if props.get("UnitFileState") in ("enabled", "enabled-runtime", "static", "alias", "indirect") else "disabled"


def parse(rc: int, out: str) -> dict:
    """{available, items, read_at} from the command's output; available False when the command did not run (an agent older than this reading).
    read_at: when the programs were read (epoch, the machine's clock), None for an agent older than the Linux agent 15."""
    if rc == 127 and MARK not in out and not out.startswith(("T\t", "D\t")):
        return {"available": False, "items": [], "read_at": None}
    items, seen, read_at = [], {}, None
    for ln in (out or "").splitlines():
        cols = ln.split("\t")
        if len(cols) == 2 and cols[0] == "D" and cols[1].strip().isdigit():
            read_at = int(cols[1])
            continue
        if len(cols) < 8 or cols[0] != "T":
            continue
        item = _item(cols)
        path = item["path"]
        if path not in seen:
            seen[path] = len(items)
            items.append(item)
        elif item["src"] == "l":   # a listed tool also found from the catalog: the admin's line wins
            items[seen[path]] = item
    return {"available": True, "items": items, "read_at": read_at}


def _cause(raw: str) -> dict:
    """Why a program was not run, from « uid=<n> mode=<octal> »: the account that owns its file, and whether others can write it."""
    got = {k: v for k, _, v in (w.partition("=") for w in (raw or "").split()) if v}
    uid, mode = got.get("uid", ""), got.get("mode", "")
    if not uid.isdigit() or not re.fullmatch(r"[0-7]{3,4}", mode):
        return {}
    return {"owner_uid": int(uid), "others_write": bool(int(mode, 8) & 0o22)}


def _item(cols: list[str]) -> dict:
    """One program from one line of the command's output."""
    src, name, path, ran, raw, unit, ustate = cols[1:8]
    extra = _extra(cols[8] if len(cols) > 8 else "")
    tool = BY_BIN.get(name) if src == "c" else BY_KEY.get(name) or BY_BIN.get(name)
    unit = "" if unit == "-" else unit
    if tool:
        ref = {"key": tool.key, "label": tool.label, "repo": tool.repo, "update": tool.update, "note": tool.note}
    else:
        ref = {"key": name[:80], "label": name[:80], "repo": "", "update": "", "note": ""}
    read = ran in ("1", "as")
    return {**ref, **(_cause(raw) if ran == "owner" else {}), "label": extra.get("label") or ref["label"], "repo": extra.get("repo") or ref["repo"], "path": path[:300], "src": src,
            "kind": "continu" if unit else "outil", "unit": unit or None, "unit_state": _unit_state(ustate) if unit else None,
            "version": version_of(raw) if read else None, "raw": raw.strip()[:200] if read else "", "read": ran}


# ───────────── Latest releases (GitHub) ─────────────

def _latest_file(state_dir: Path) -> Path:
    return Path(state_dir) / "tools-latest.json"


def _status_file(state_dir: Path) -> Path:
    return Path(state_dir) / "github-status.json"


def github_status(state_dir: Path) -> dict | None:
    """What GitHub answered at the last pass that asked it (github-status.json), with whether a token is set now: for the page and the MCP."""
    got = _read_json(_status_file(state_dir))
    return {**got, "token": bool(os.environ.get("MYSERVICES_GITHUB_TOKEN", "").strip())} if got else None


def _read_json(path: Path) -> dict:
    try:
        got = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return got if isinstance(got, dict) else {}


def _write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


RELEASE_MAX = 4_000_000   # bytes read of a release: Pulse's latest, with its long notes and assets, is over 600 KB


def _quota(headers) -> tuple[int | None, int | None]:
    """(requests left this hour, hourly limit) from GitHub's X-RateLimit headers; None when absent."""
    def num(k):
        try:
            return int((headers or {}).get(k))
        except (TypeError, ValueError):
            return None
    return num("X-RateLimit-Remaining"), num("X-RateLimit-Limit")


def _ask(repo: str, etag: str | None, opener) -> tuple[int, dict | None, str | None, tuple[int | None, int | None]]:
    """(HTTP status, release, ETag, quota) of the latest release; 304 when unchanged (it does not count against the quota)."""
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "myservices-tools-check"}
    if etag:
        headers["If-None-Match"] = etag
    if token := os.environ.get("MYSERVICES_GITHUB_TOKEN", "").strip():
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(f"https://api.github.com/repos/{repo}/releases/latest", headers=headers)
    try:
        with opener(req, timeout=8) as r:
            return r.status, json.loads(r.read(RELEASE_MAX)), r.headers.get("ETag"), _quota(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, None, None, _quota(e.headers)


def _keep(cache: dict, repo: str, status: int, rel, etag: str | None, now: float) -> None:
    """What GitHub answered for one repository, into the cache: 304 keeps the release known, 404 marks a repository with no release."""
    old = cache.get(repo) or {}
    if status == 304:
        cache[repo] = {**old, "at": now}
    elif status == 200 and isinstance(rel, dict) and rel.get("tag_name"):
        tag = str(rel["tag_name"])[:80]
        cache[repo] = {"tag": tag, "version": version_of(tag) or tag.lstrip("vV"), "url": str(rel.get("html_url") or "")[:300], "etag": etag, "at": now}
    elif status == 404:   # no release published: asked again only after the usual delay
        cache[repo] = {"missing": True, "at": now}


OUTCOME = {200: "ok", 304: "ok", 404: "none", 401: "refused"}   # 401: a token GitHub does not accept (expired, revoked)


def _refresh(cache: dict, repos: list[str], opener, now: float) -> tuple[bool, dict]:
    """Asks GitHub for each repository in turn, into the cache; stops at the quota or when GitHub is out of reach.
    Returns (cache changed, what GitHub answered: counts per outcome, quota left, for github-status.json)."""
    seen = {"at": now, "asked": 0, "ok": 0, "none": 0, "refused": 0, "other": 0, "unreadable": 0, "quota": False, "unreachable": False,
            "remaining": None, "limit": None}
    for repo in repos:
        try:
            status, rel, etag, (seen["remaining"], seen["limit"]) = _ask(repo, (cache.get(repo) or {}).get("etag"), opener)
        except ValueError:
            seen["unreadable"] += 1
            continue   # an answer that is not JSON (cut, a proxy page): this repository only, the next ones are still asked
        except OSError:
            seen["unreachable"] = True
            break   # GitHub out of reach: the next pass tries again
        seen["asked"] += 1
        if status in (403, 429):
            seen["quota"] = True
            break   # quota reached: the rest waits
        seen[OUTCOME.get(status, "other")] += 1
        _keep(cache, repo, status, rel, etag, now)
    return seen["asked"] > int(seen["quota"]), seen   # changed: at least one answer kept (a quota refusal keeps nothing)


def latest_releases(repos: set[str], state_dir: Path, fetch: bool | str = True, now: float | None = None, opener=urllib.request.urlopen,
                    since: float = 0) -> dict:
    """{repo: {version, tag, url, at}} of the repositories, from the cache; the oldest ones past LATEST_TTL are asked again (at most
    LATEST_PER_PASS a pass, none when fetch is False; only the ones never asked when fetch is "new"), and in both modes the ones asked before
    `since` (a « read again now »: asked_since()). GitHub out of reach keeps what was known."""
    now = now or time.time()
    path = _latest_file(state_dir)
    cache = _read_json(path)
    def due(r: str) -> bool:
        if r not in cache or cache[r].get("at", 0) < since:
            return True
        return fetch != "new" and now - cache[r].get("at", 0) > LATEST_TTL
    stale = sorted((r for r in repos if re.fullmatch(r"[\w.-]+/[\w.-]+", r) and due(r)), key=lambda r: ((cache.get(r) or {}).get("at", 0), r))
    changed, seen = _refresh(cache, stale[:LATEST_PER_PASS] if fetch else [], opener, now)
    if changed:
        _write_json(path, cache)
    if seen["asked"] or seen["unreachable"]:
        _write_json(_status_file(state_dir), seen)
    return {r: cache[r] for r in repos if r in cache and not cache[r].get("missing")}


def state_of(item: dict) -> str:
    """ok, maj (a newer stable release), err (the version could not be read), absent (listed, not there), owner (not run, and no hub gave its
    version), unknown (no release)."""
    if item.get("read") == "absent":
        return "absent"
    if item.get("read") == "owner" and not item.get("version"):
        return "owner"
    if not item.get("version"):
        return "err"
    if not item.get("latest"):
        return "unknown"
    return "maj" if newer(item["latest"], item["version"]) else "ok"


def fetch_mode(dry: bool, only: object) -> bool | str:
    """How a health pass asks GitHub: a dry run never, a pass of one machine (an agent report) only for the repositories never read,
    a full pass for every stale one."""
    if dry:
        return False
    return "new" if only else True


def connector_kinds(cfg: dict) -> set[str]:
    """The types of the connectors in use: the ones with a GitHub repository get their latest release on the page."""
    return {str(c.get("type")) for c in cfg.get("connectors") or [] if isinstance(c, dict)}


def hub_versions(data_json: Path) -> dict[str, str]:
    """{hub key: version of its server} from the connectors of the last collection (data.json); nothing when it cannot be read."""
    conns = _read_json(Path(data_json)).get("connectors")
    by_type: dict[str, str] = {}
    for c in conns if isinstance(conns, list) else []:
        if isinstance(c, dict) and c.get("ok", True) and c.get("version"):
            by_type.setdefault(str(c.get("type")), str(c["version"]))
    return {h.key: by_type[h.connector] for h in HUBS.values() if h.connector in by_type}


def _set_latest(item: dict, rel: dict, hubs: dict[str, str]) -> None:
    """The release a program is compared with: its GitHub latest, or its server's version for an agent that must follow it (when known)."""
    tool = BY_KEY.get(item.get("key") or "")
    hub = HUBS.get(tool.hub) if tool else None
    item["hub"], item["hub_label"], item["hub_connector"] = (hub.key, hub.label, hub.connector or None) if hub else (None, None, None)
    item["follows_hub"] = bool(hub and tool.follows)
    item["latest"], item["latest_url"], item["latest_from"] = rel.get("version"), rel.get("url"), "github"
    if item["follows_hub"] and hubs.get(hub.key):
        item["latest"], item["latest_url"], item["latest_from"] = hubs[hub.key], None, "hub"


def hub_reported(hosts: list[dict], reported: dict[str, dict[str, str]]) -> None:
    """The version of a hub's agent that is not run here (its file belongs to its own account: « owner ») or gave nothing readable, as its hub
    reports it: `reported` is {machine IP: {hub key: version}} (health.hub_agent_versions). In place; version_from says « hub »."""
    for h in hosts:
        got = reported.get(str(h.get("name", "")).rpartition(" · ")[2]) or {}
        for i in (h.get("tools") or {}).get("items") or []:
            tool = BY_KEY.get(i.get("key") or "")
            v = got.get(tool.hub) if tool and tool.hub and not i.get("version") else None
            if v:
                i["version"], i["version_from"] = version_of(v) or str(v)[:40], "hub"


def enrich(hosts: list[dict], state_dir: Path, fetch: bool | str = True, opener=urllib.request.urlopen, connectors: set[str] | None = None,
           hubs: dict[str, str] | None = None, since: float = 0, reported: dict[str, dict[str, str]] | None = None) -> dict:
    """Adds the latest release, the server it reports to and the state to every program of every machine (in place). Returns {repo: {version, url}}
    of those programs and of the connectors of CONNECTOR_REPOS in use (`connectors`: their types), for the page. `hubs`: hub_versions()."""
    repos = {i["repo"] for h in hosts for i in (h.get("tools") or {}).get("items") or [] if i.get("repo")}
    repos |= {CONNECTOR_REPOS[c] for c in connectors or () if c in CONNECTOR_REPOS}
    latest = latest_releases(repos, state_dir, fetch=fetch, opener=opener, since=since) if repos else {}
    hub_reported(hosts, reported or {})
    for h in hosts:
        for i in (h.get("tools") or {}).get("items") or []:
            _set_latest(i, latest.get(i.get("repo") or "") or {}, hubs or {})
            i["state"] = state_of(i)
    return {r: {"version": v.get("version"), "url": v.get("url")} for r, v in latest.items()}


# ───────────── Readings over SSH: one every SSH_TTL per machine ─────────────

def _ssh_file(state_dir: Path) -> Path:
    return Path(state_dir) / "tools-ssh.json"


def ssh_cached(state_dir: Path, alias: str | None, now: float | None = None, since: float = 0) -> list | None:
    """[rc, output] of the last reading of this machine over SSH while it is younger than SSH_TTL and than `since` (a « read again now »
    asked after it: asked_since()); None: to read again."""
    hit = _read_json(_ssh_file(state_dir)).get(str(alias))
    if isinstance(hit, list) and len(hit) == 3 and (now or time.time()) - hit[0] < SSH_TTL and hit[0] >= since:
        return [hit[1], hit[2]]
    return None


def ssh_store(state_dir: Path, alias: str | None, rc: int, out: str, now: float | None = None) -> None:
    if rc != 0:
        return
    path = _ssh_file(state_dir)
    cache = _read_json(path)
    cache[str(alias)] = [now or time.time(), rc, out[:50000]]
    try:
        _write_json(path, cache)
    except OSError:
        pass


# ───────────── « Read again now » ─────────────
# REFRESH_FILE: {"asked": {"*" or machine IP: epoch}, "told": {agent id: epoch the agent was told}}

ALL = "*"


def _refresh_file(state_dir: Path) -> Path:
    return Path(state_dir) / "tools-refresh.json"


def _recent(d, now: float) -> dict[str, float]:
    """The entries of a {key: epoch} younger than REFRESH_KEEP."""
    items = d.items() if isinstance(d, dict) else ()
    return {str(k): float(v) for k, v in items if isinstance(v, (int, float)) and now - float(v) < REFRESH_KEEP}


def _refresh_state(state_dir: Path, now: float) -> dict:
    got = _read_json(_refresh_file(state_dir))
    return {"asked": _recent(got.get("asked"), now), "told": _recent(got.get("told"), now)}


def refresh_wait(state_dir: Path, ip: str | None, now: float | None = None) -> int:
    """Seconds before this machine (None: all of them) may be asked again: REFRESH_GAP after the last request covering it; 0 when it may."""
    now = now or time.time()
    asked = _refresh_state(state_dir, now)["asked"]
    last = max(asked.get(ALL, 0), asked.get(str(ip), 0) if ip else 0)
    return max(0, int(last + REFRESH_GAP - now + 0.999))


def ask_refresh(state_dir: Path, ip: str | None, now: float | None = None) -> int:
    """Keeps a « read again now » of one machine (its IP) or of all of them (None). Returns 0, or the seconds to wait (REFRESH_GAP) when one
    was asked a moment ago: nothing is kept then."""
    now = now or time.time()
    wait = refresh_wait(state_dir, ip, now)
    if wait:
        return wait
    st = _refresh_state(state_dir, now)
    st["asked"][str(ip) if ip else ALL] = now
    _write_json(_refresh_file(state_dir), st)
    return 0


def asked_since(state_dir: Path, ip: str | None = None, now: float | None = None) -> float:
    """When a reading of this machine was last asked (epoch, 0: never); with no IP, the last request of any machine."""
    asked = _refresh_state(state_dir, now or time.time())["asked"]
    if ip is None:
        return max(asked.values(), default=0)
    return max(asked.get(ALL, 0), asked.get(str(ip), 0))


def agent_refresh_due(state_dir: Path, agent_id: int, ip: str, version: str, now: float | None = None) -> bool:
    """True once per request: the answer to this agent's report asks it to read its programs again (a Linux agent REFRESH_AGENT or newer)."""
    now = now or time.time()
    st = _refresh_state(state_dir, now)
    asked = max(st["asked"].get(ALL, 0), st["asked"].get(str(ip), 0))
    if not _able(version) or not asked or st["told"].get(str(agent_id), 0) >= asked:
        return False
    st["told"][str(agent_id)] = now
    try:
        _write_json(_refresh_file(state_dir), st)
    except OSError:
        return False   # not kept: telling it now would tell it at every report
    return True


def refresh_view(hosts: list[dict], agent_rows: list[dict] | None, state_dir: Path, now: float | None = None) -> list[dict]:
    """For each machine whose programs are read: how (ssh, agent), when (epoch, the machine's clock), and for a request not yet served when the
    reading is expected (epoch): about a minute over SSH, the agent's next report and its extra one, or the end of its 6 h for an older agent."""
    now = now or time.time()
    st = _refresh_state(state_dir, now)
    by_ip = {str(a.get("ip")): a for a in agent_rows or [] if a.get("kind") == "linux"}
    return [_reading(h, st, by_ip, now) for h in hosts if h.get("reachable") and (h.get("tools") or {}).get("available")]


def _reading(h: dict, st: dict, by_ip: dict, now: float) -> dict:
    """One machine of refresh_view()."""
    name = str(h.get("name", ""))
    ip = name.rpartition(" · ")[2] or str(h.get("ip") or "")
    asked = max(st["asked"].get(ALL, 0), st["asked"].get(ip, 0))
    read_at = h["tools"].get("read_at")
    via = h.get("source") or "ssh"
    a = by_ip.get(ip) if via == "agent" else None
    old = a is not None and not _able(a.get("version"))
    pending = bool(asked) and (read_at or 0) < asked - CLOCK_SLACK
    told = st["told"].get(str((a or {}).get("id")), 0)
    return {"id": h.get("id"), "machine": name.partition(" · ")[0], "ip": ip, "via": via, "read_at": read_at, "asked_at": asked or None,
            "pending": pending, "old_agent": old, "expected_at": _expected(a, old, read_at, asked, told, now) if pending else None}


def _able(version) -> bool:
    """A Linux agent that reads its programs again when asked."""
    try:
        return int(str(version).strip()) >= REFRESH_AGENT
    except ValueError:
        return False


def _expected(agent: dict | None, old: bool, read_at, asked: float, told: float, now: float) -> int:
    """When a reading asked at `asked` should be there (epoch): over SSH about a minute after; an agent sends it a little after the report
    that is told (its next one, or the one already told); an older agent at the end of its 6 h."""
    if not agent:
        return int(max(asked, now) + 60)
    if old:
        return int((read_at or now) + SSH_TTL)
    told_at = told if told >= asked else max(float(agent.get("last_seen") or now) + float(agent.get("interval") or 900), now)
    return int(told_at + REFRESH_AGENT_WAIT + 30)


# ───────────── The admin's choices ─────────────

PREF_KINDS = ("ignored", "muted", "hidden")


def prefs_file(state_dir: Path) -> Path:
    return Path(state_dir) / "tools-prefs.json"


def read_prefs(path: Path) -> dict:
    """{ignored: {row: version}, muted: [tool key], hidden: [row]}: a row is « machine id|path »."""
    got = _read_json(Path(path))
    ign = got.get("ignored")
    return {"ignored": {str(k): str(v) for k, v in ign.items()} if isinstance(ign, dict) else {},
            "muted": [str(x) for x in got.get("muted") or [] if isinstance(x, str)],
            "hidden": [str(x) for x in got.get("hidden") or [] if isinstance(x, str)]}


def set_pref(path: Path, kind: str, key: str, on: bool, value: str = "") -> dict:
    """Ignore a version of a row (value), mute a tool's notifications, or hide a row; on False undoes it."""
    if kind not in PREF_KINDS or not key or len(key) > 400 or len(value) > 80:
        raise ValueError("réglage invalide")
    cur = read_prefs(path)
    if kind == "ignored":
        cur["ignored"].pop(key, None)
        if on:
            if not value:
                raise ValueError("version attendue")
            cur["ignored"][key] = value
    else:
        items = [x for x in cur[kind] if x != key]
        cur[kind] = items + [key] if on else items
    _write_json(Path(path), cur)
    return cur


def row_key(host_id: str, item: dict) -> str:
    return f"{host_id}|{item.get('path')}"


def effective(item: dict, host_id: str, prefs: dict) -> str:
    """The row's state once the admin's choices apply: a version ignored makes it « ok » until a newer one comes out."""
    st = item.get("state") or state_of(item)
    if st == "maj" and prefs.get("ignored", {}).get(row_key(host_id, item)) == item.get("latest"):
        return "ok"
    return st
