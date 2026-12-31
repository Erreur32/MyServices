"""Infos machines pour MyServices : accès SSH, sécurité sshd, OS, Docker, vhosts Apache.

Tout est en LECTURE SEULE : une seule commande SSH par machine (mise en cache avec
l'inventaire docker), plus la lecture locale de ~/.ssh/config et ~/.ssh/known_hosts.
Jamais de clé privée ni de contenu secret : seulement le chemin de la clé et
l'empreinte de sa partie publique.
"""
from __future__ import annotations

import os
import re
import subprocess
import time
from pathlib import Path

from msv.core.config import CFG
from msv.remote.sshmux import SSH_MUX, ssh_run

SSH_DIR = Path.home() / ".ssh"

# Exécuté sur chaque machine (bash) ; chaque ligne commence par un marqueur ##XXX
REMOTE = r"""
echo "##OS $(. /etc/os-release 2>/dev/null; echo "$PRETTY_NAME")"
echo "##KERNEL $(uname -r)"
echo "##UP $(cut -d. -f1 /proc/uptime)"
echo "##SVC$(for u in apache2 nginx httpd caddy traefik haproxy lighttpd; do printf ' %s=%s' $u "$(systemctl is-active $u 2>/dev/null)"; done)"
echo "##SSHDR $( [ -r /etc/ssh/sshd_config ] && echo yes || echo no)"
echo "##SSHD $(grep -h -E -i '^[[:space:]]*(Port|PermitRootLogin|PasswordAuthentication)[[:space:]]' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf 2>/dev/null | tr -s ' \t' ' ' | paste -sd';')"
echo "##DOCKERBIN $(command -v docker >/dev/null 2>&1 && echo yes || echo no)"
echo "##DOCKER $(docker ps -q 2>/dev/null | wc -l)"
echo "##VIRT $(systemd-detect-virt 2>/dev/null)"
echo "##GPU $(lspci 2>/dev/null | grep -E -i 'vga compatible|3d controller|display controller' | cut -d' ' -f2- | head -4 | paste -sd'|')"
echo "##ESXI $(vmware -v 2>/dev/null)"
echo "##PVE $( [ -d /etc/pve ] && command -v pvesh >/dev/null 2>&1 && echo yes || echo no)"
echo "##HV $(for t in virsh incus lxc VBoxManage; do command -v $t >/dev/null 2>&1 && printf '%s ' $t; done)"
for n in /sys/class/net/*; do   # physical wired interfaces: negotiated speed and duplex (sysfs), what the card can do (ethtool, when installed)
  i=${n##*/}; [ -e "$n/device" ] && [ ! -d "$n/wireless" ] && [ "$i" != lo ] || continue
  sp=$(cat "$n/speed" 2>/dev/null); dp=$(cat "$n/duplex" 2>/dev/null); st=$(cat "$n/operstate" 2>/dev/null); mac=$(cat "$n/address" 2>/dev/null)
  mx=$(ethtool "$i" 2>/dev/null | awk '/Supported link modes/{f=1} /Supported pause/{f=0} f' | grep -o '[0-9]\+base' | tr -d 'base' | sort -n | tail -1)
  echo "##NIC $i ${mac:--} ${st:--} ${sp:--} ${dp:--} ${mx:--}"
done
echo "##NPM $(docker ps --format '{{.Image}}' 2>/dev/null | grep -c nginx-proxy-manager)"
echo "##LISTEN $(grep -h -E -i '^[[:space:]]*Listen[[:space:]]' /etc/apache2/ports.conf 2>/dev/null | awk '{print $2}' | sort -u | paste -sd' ')"
for f in /etc/apache2/sites-enabled/*.conf; do
  [ -e "$f" ] || continue
  if [ -r "$f" ]; then echo "##F $f"; grep -E -i '^[[:space:]]*(<VirtualHost|ServerName|ServerAlias|DocumentRoot)' "$f"
  else echo "##U $f"; fi
done
for f in /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf; do
  [ -f "$f" ] || continue
  if [ -r "$f" ]; then echo "##NF $f"; grep -E -i '^[[:space:]]*(server[[:space:]]*\{|listen[[:space:]]|server_name[[:space:]])' "$f"
  else echo "##NU $f"; fi
done
"""

# Apart from REMOTE on purpose: the server finds an agent's outputs by the text of the command, a changed REMOTE would cost old agents their inventory
UNITS_SH = r"""echo "##UNITS $(systemctl show -p FragmentPath $(systemctl list-units --type=service --state=running --plain --no-legend --no-pager 2>/dev/null | awk '{print $1}') 2>/dev/null | sed -n 's/^FragmentPath=//p' | tr '\n' ' ')"
"""
PACKAGED_UNITS = ("/lib/", "/usr/lib/", "/run/")   # unit files shipped by a package or generated; the others were added by hand

# Apart from REMOTE for the same reason (Linux agent 17): every interface but lo with its state, MAC and addresses, the default routes, and the
# DNS servers really asked (systemd-resolved's, else /etc/resolv.conf). ##NETV marks a machine that ran it: absent, the page says the agent is too old.
ADDR_SH = r"""echo "##NETV 1"
for n in /sys/class/net/*; do
  i=${n##*/}; [ "$i" = lo ] && continue
  k=sw; [ -e "$n/device" ] && k=hw; [ -d "$n/wireless" ] && k=wifi
  echo "##IF $i $(cat "$n/operstate" 2>/dev/null || echo -) $(cat "$n/address" 2>/dev/null || echo -) $k"
done
ip -o addr show 2>/dev/null | awk '{s="-"; for(k=1;k<NF;k++) if($k=="scope") s=$(k+1); print "##IP", $2, $3, $4, s}'
ip -o -4 route show default 2>/dev/null | head -1 | sed 's/^/##GW4 /'
ip -o -6 route show default 2>/dev/null | head -1 | sed 's/^/##GW6 /'
command -v resolvectl >/dev/null 2>&1 && resolvectl dns 2>/dev/null | sed 's/^/##RDNS /'
grep -E '^[[:space:]]*nameserver[[:space:]]' /etc/resolv.conf 2>/dev/null | awk '{print "##NS", $2}'
"""
VIRTUAL_PREFIXES = ("docker", "br-", "veth", "virbr", "vnet", "tap", "fwbr", "fwpr", "fwln", "cali", "flannel.", "cni", "lxcbr")   # Docker, containers, VM taps, Proxmox firewall
STUB_RESOLVERS = ("127.0.0.53", "127.0.0.54")   # the local relay of systemd-resolved: says nothing of the real servers


def _route_line(line: str) -> dict | None:
    """« default via 192.168.1.1 dev eno1 proto dhcp … » -> {"ip", "dev"}; None without a gateway."""
    words = line.split()
    via = words[words.index("via") + 1] if "via" in words[:-1] else None
    dev = words[words.index("dev") + 1] if "dev" in words[:-1] else None
    return {"ip": via, "dev": dev} if via else None


def _resolved_line(line: str) -> tuple[str | None, list[str]] | None:
    """One line of `resolvectl dns` -> (its interface or None for « Global », its servers), the « #name » and « %interface » suffixes dropped;
    None for another line."""
    head, sep, rest = line.partition(":")
    if not sep or not head.startswith(("Global", "Link")):
        return None
    link = head[head.find("(") + 1:head.rfind(")")] if "(" in head else None
    return link, [w.split("#")[0].split("%")[0] for w in rest.split()]


def _resolved_servers(lines: list[str]) -> list[dict]:
    """The lines of `resolvectl dns` (« Global: 1.1.1.1 », « Link 2 (eno1): 192.168.1.10 fd00::1 ») -> [{"ip", "link"}], each server once."""
    out, seen = [], set()
    for link, ips in filter(None, map(_resolved_line, lines)):
        for ip in ips:
            if ip and ip not in seen:
                seen.add(ip)
                out.append({"ip": ip, "link": link})
    return out


def _add_address(ifs: dict, words: list[str]) -> None:
    """One « ##IP name family address/prefix scope » line into its interface (created when the sysfs loop missed it); link-local left out."""
    name, family, addr, scope = words[0].split("@")[0], words[1], words[2], words[3]
    if scope == "link" or family not in ("inet", "inet6"):
        return
    it = ifs.setdefault(name, {"name": name, "up": None, "mac": None, "kind": "sw", "v4": [], "v6": []})
    it["v4" if family == "inet" else "v6"].append(addr)


MAC_RE = re.compile(r"([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}")


def _iface(words: list[str]) -> dict:
    """One « ##IF name state mac kind » line -> its interface, without addresses yet."""
    mac = words[2].lower() if MAC_RE.fullmatch(words[2]) and words[2] != "00:00:00:00:00:00" else None
    return {"name": words[0], "up": words[1] in ("up", "unknown"), "mac": mac, "kind": words[3] if words[3] in ("hw", "wifi") else "sw", "v4": [], "v6": []}


def _addr_lines(out: str) -> tuple[dict, dict, list[str], list[str]]:
    """The lines of ADDR_SH sorted out: ({name: interface}, {"gw4"/"gw6": route}, resolvectl lines, resolv.conf servers)."""
    ifs, gw, rdns, ns = {}, {}, [], []
    for line in out.split("\n"):
        tag, _, rest = line.partition(" ")
        words = rest.split()
        if tag == "##IF" and len(words) == 4:
            ifs[words[0]] = _iface(words)
        elif tag == "##IP" and len(words) == 4 and words[0] != "lo":
            _add_address(ifs, words)
        elif tag in ("##GW4", "##GW6"):
            gw[tag[2:].lower()] = _route_line(rest)
        elif tag == "##RDNS":
            rdns.append(rest)
        elif tag == "##NS" and words:
            ns.append(words[0])
    return ifs, gw, rdns, ns


def parse_addr(out: str) -> dict | None:
    """The output of ADDR_SH -> {"ifaces": [{name, up, mac, kind (hw, wifi, sw), virtual, v4, v6}], "gw4", "gw6", "resolvers": [{ip, link, stub}],
    "resolver_source": "resolved" | "resolv.conf" | None}; None when the machine did not run it (old agent)."""
    if "##NETV" not in out:
        return None
    ifs, gw, rdns, ns = _addr_lines(out)
    resolvers, source = _resolved_servers(rdns), "resolved"
    if not resolvers:
        resolvers = [{"ip": ip, "link": None} for ip in dict.fromkeys(ns)]
        source = "resolv.conf" if resolvers else None
    for r in resolvers:
        r["stub"] = r["ip"] in STUB_RESOLVERS
    for it in ifs.values():
        it["virtual"] = it["kind"] == "sw" and it["name"].startswith(VIRTUAL_PREFIXES)
    return {"ifaces": sorted(ifs.values(), key=lambda x: x["name"])[:64], "gw4": gw.get("gw4"), "gw6": gw.get("gw6"),
            "resolvers": resolvers[:8], "resolver_source": source}


# Emulated display adapters of virtual machines: not a real GPU, not worth a line. A machine without the PCI names gives the raw numbers
# (« Device 1234:1111 », the standard display of QEMU): QEMU, virtio, QXL, Cirrus, VMware, VirtualBox, Hyper-V
VIRTUAL_GPU = re.compile(r"virtio|qxl|cirrus|bochs|vmware svga|vga adapter|hyper-v|virtualbox|microsoft corporation", re.I)
VIRTUAL_PCI = re.compile(r"\b(?:1234:1111|1af4:10|1b36:0100|1013:00b8|15ad:0[47]|80ee:beef|1414:)", re.I)


def drop_revision(name: str) -> str:
    """« Intel HD Graphics 630 (rev 04) » -> « Intel HD Graphics 630 »: each « (rev <hex>) » and the blanks before it."""
    at = name.find("(rev ")
    while at >= 0:
        end = at + 5
        while end < len(name) and name[end] in "0123456789abcdef":
            end += 1
        if end > at + 5 and name[end:end + 1] == ")":
            head = name[:at].rstrip()
            name, at = head + name[end + 1:], len(head)
        else:
            at += 1
        at = name.find("(rev ", at)
    return name


def parse_gpus(raw: str) -> list[str]:
    """Graphics adapters from the « lspci » lines (« VGA compatible controller: Intel Corporation HD Graphics 630 (rev 04) »): the model only,
    the vendor name shortened, the revision dropped. Empty when lspci is missing or finds nothing (a headless machine shows no GPU)."""
    out = []
    for item in filter(None, (x.strip() for x in raw.split("|"))):
        name = item.split(": ", 1)[-1]
        name = drop_revision(name)
        name = re.sub(r"\b(Corporation|Corp\.|Inc\.?|Co\., Ltd\.|Advanced Micro Devices, Inc\. \[AMD/ATI\])\s*", lambda m: "AMD " if m.group(1).startswith("Advanced") else "", name).strip()
        if name and not VIRTUAL_GPU.search(name) and not VIRTUAL_PCI.search(name) and name not in out:
            out.append(name[:80])
    return out


def ping_ttl(stdout: str) -> int | None:
    """TTL de la réponse d'un ping (128 : Windows, 64 : Linux / macOS, 255 : matériel réseau), None si absent."""
    m = re.search(r"ttl=(\d+)", stdout or "", re.I)
    return int(m.group(1)) if m else None


def default_gateway() -> str | None:
    """Adresse de la passerelle par défaut de l'hôte (box ou routeur), d'après sa route par défaut ; None si introuvable."""
    try:
        out = subprocess.run(["ip", "-4", "route", "show", "default"], capture_output=True, text=True, timeout=5).stdout.split()
    except (OSError, subprocess.TimeoutExpired):
        return None
    return out[out.index("via") + 1] if "via" in out else None


# Maker and model a hypervisor gives its guests (QEMU « Standard PC (i440FX… », VMware, Hyper-V « Virtual Machine », VirtualBox, Xen, Parallels)
VM_HARDWARE = re.compile(r"\b(qemu|kvm|vmware|virtualbox|innotek|xen|bochs|parallels)\b|virtual machine|standard pc \(", re.I)


def is_vm_hardware(hardware: dict | None) -> bool:
    """True when the maker or model read by a Windows agent is a hypervisor's."""
    return bool(hardware and VM_HARDWARE.search(f"{hardware.get('maker') or ''} {hardware.get('model') or ''}"))


def detected_flags(ip: str, info: dict | None, conf: dict, hardware: dict | None = None) -> list[str]:
    """Réglages de machine que la détection confirme (page : un interrupteur non détecté est grisé) : passerelle (route par
    défaut de l'hôte), machine virtuelle (systemd-detect-virt, ou le modèle lu par l'agent Windows), hôte NPM (conteneur), Windows (poste souvent éteint)."""
    out = []
    if ip == default_gateway():
        out.append("gateway")
    if (info or {}).get("virt") or is_vm_hardware(hardware):
        out.append("vm")
    if (info or {}).get("npm"):
        out.append("npm")
    if conf.get("os") == "windows":
        out.append("off")
    return out


def ssh_config() -> dict[str, dict]:
    """{HostName: {alias, port, user, identity}} depuis ~/.ssh/config (1re entrée par IP)."""
    out, cur = {}, None
    try:
        lines = (SSH_DIR / "config").read_text().splitlines()
    except OSError:
        return out
    for line in lines:
        kv = line.split(None, 1)   # « Key value », value without its outer spaces
        if len(kv) < 2 or not re.fullmatch(r"\w++", kv[0]):
            continue
        k, v = kv[0].lower(), kv[1].strip()
        if k == "host":
            cur = {"alias": v.split()[0], "port": 22, "user": None, "identity": None}
        elif cur is not None:
            if k == "hostname":
                out.setdefault(v, cur)
            elif k == "port":
                cur["port"] = int(v)
            elif k == "user":
                cur["user"] = v
            elif k == "identityfile" and not cur["identity"]:   # the first one is tried first: the app's own, its ECDSA one (ESXi) comes after
                cur["identity"] = v
    return out


SSHLIST = Path(CFG["sshlist"]) if CFG["sshlist"] else None


def sshlist_entries() -> tuple[dict[str, dict], dict[str, str]]:
    """Accès SSH et notes déclarés dans le script sshlist de l'utilisateur (source de vérité).

    Retourne ({ip: accès}, {"user@ip:port": note}) : EXTRAS = accès sans entrée ~/.ssh/config
    (ex. passerelle UniFi), NOTES = libellé libre par cible.
    """
    if SSHLIST is None:
        return {}, {}
    try:
        txt = SSHLIST.read_text()
    except OSError:
        return {}, {}
    extras = {}
    for user, host, note in re.findall(r'^\s*+"ssh (?:([^\s@"|]++)@)?([\w.-]++)\|([^"]*+)"', txt, re.M):
        extras[host] = {"alias": f"ssh {user + '@' if user else ''}{host}", "port": 22, "user": user or None,
                        "identity": None, "note": note}
    notes = dict(re.findall(r'^\s*\["([^"]+)"\]="([^"]*)"', txt, re.M))
    return extras, notes


def _run(cmd: list[str], timeout: int = 10) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout
    except (subprocess.TimeoutExpired, OSError):
        return ""


def key_fingerprint(identity: str | None) -> str | None:
    """Empreinte de la clé PUBLIQUE associée (fichier .pub), jamais la clé privée."""
    if not identity:
        return None
    pub = Path(os.path.expanduser(identity) + ".pub")
    out = _run(["ssh-keygen", "-lf", str(pub)])   # « 256 SHA256:… comment (ED25519) »
    fp = next((t for t in out.split() if t.startswith("SHA256:")), None)
    kinds = re.findall(r"\((\w++)\)", out[out.find(fp) + len(fp):]) if fp else []
    return f"{kinds[-1]} {fp}" if kinds else None


def host_key(ip: str, port: int) -> str | None:
    """Empreinte de la clé d'hôte connue (known_hosts), de préférence ED25519."""
    target = ip if port == 22 else f"[{ip}]:{port}"
    found = re.findall(r"^\S+ (\w+) (SHA256:\S+)", _run(["ssh-keygen", "-l", "-F", target, "-f", str(SSH_DIR / "known_hosts")]), re.M)
    if not found:
        return None
    best = next((f for f in found if f[0] == "ED25519"), found[0])
    return f"{best[0]} {best[1]}"


def auth_methods(ip: str, port: int) -> list[str] | None:
    """Méthodes d'authentification réellement proposées par sshd (sans se connecter).

    Tentative avec l'utilisateur fictif « nobody » et aucune méthode : le serveur
    répond « Permission denied (publickey,password) », c'est-à-dire sa config EFFECTIVE.
    """
    try:
        err = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "PreferredAuthentications=none", "-o", "ConnectTimeout=4",
                              "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=/dev/null",
                              "-p", str(port), f"nobody@{ip}", "true"],
                             capture_output=True, text=True, timeout=10).stderr
    except (subprocess.TimeoutExpired, OSError):
        return None
    m = re.search(r"Permission denied \(([^)]*)\)", err)
    return m.group(1).split(",") if m else None


def parse_apache(text: str) -> tuple[list[dict], list[str], list[int], dict]:
    """(vhosts, fichiers non lisibles, ports Listen, {port: adresse Listen}) depuis la sortie de REMOTE."""
    vhosts, unreadable, listen, listen_addr, conf, cur = [], [], [], {}, None, None
    for line in text.splitlines():
        if line.startswith("##F "):
            conf, cur = line[4:].strip(), None
        elif line.startswith("##U "):
            unreadable.append(os.path.basename(line[4:].strip()))
        elif line.startswith("##LISTEN"):
            listen = [int(p.split(":")[-1]) for p in line[8:].split() if p.split(":")[-1].isdigit()]
            # « Listen 172.30.0.3:8443 » : Apache lié à une seule adresse (souvent un réseau docker)
            listen_addr = {int(p.rsplit(":", 1)[1]): p.rsplit(":", 1)[0] for p in line[8:].split()
                           if ":" in p and p.rsplit(":", 1)[1].isdigit()}
        elif line.startswith(("##NF ", "##NU ")):
            conf, cur = None, None   # nginx files are read by parse_nginx, not as Apache
        elif line.startswith("##"):
            continue
        elif conf:
            s = line.strip()
            m = re.match(r"<VirtualHost\s++[^:>]*+:(\d+)", s, re.I)
            if m:
                cur = {"port": int(m.group(1)), "names": [], "docroot": None, "conf": os.path.basename(conf)}
                vhosts.append(cur)
                continue
            if cur is None:
                continue
            k, _, v = s.partition(" ")
            v = v.strip().strip('"')
            if k.lower() in ("servername", "serveralias"):
                cur["names"] += v.split()
            elif k.lower() == "documentroot":
                cur["docroot"] = v
    return vhosts, unreadable, listen, listen_addr


_NGINX_NO_NAME = {"_", "localhost", "default_server", ""}


def _nginx_directive(cur: dict, word: str, rest: str) -> None:
    """One `listen` or `server_name` line of a server block, kept on that block."""
    if word == "listen":
        m = re.search(r"(?:^|:)(\d{1,5})(?:\s|$)", rest.strip() + " ")
        if m and int(m.group(1)) not in cur["ports"]:
            cur["ports"].append(int(m.group(1)))
    elif word == "server_name":
        cur["names"] += [n for n in rest.split() if n not in _NGINX_NO_NAME and not n.startswith(("~", "*", ".")) and "$" not in n]


def parse_nginx(text: str) -> tuple[list[dict], list[str]]:
    """(vhosts, unreadable files) from the ##NF / ##NU sections of REMOTE: one entry per (server block, port), with the
    real server_name values (wildcards, regexes, « _ » and localhost are left out)."""
    vhosts, unreadable, conf, cur = [], [], None, None
    for line in text.splitlines():
        if line.startswith("##NF "):
            conf, cur = os.path.basename(line[5:].strip()), None
        elif line.startswith("##NU "):
            unreadable.append(os.path.basename(line[5:].strip()))
            conf = None
        elif line.startswith("##"):
            conf = conf if line.startswith("##NF") else None
        elif conf:
            word, _, rest = line.strip().rstrip(";{ ").strip().partition(" ")
            if word.lower() == "server":
                cur = {"ports": [], "names": [], "conf": conf}
                vhosts.append(cur)
            elif cur is not None:
                _nginx_directive(cur, word.lower(), rest)
    out = [{"port": p, "names": v["names"], "conf": v["conf"]} for v in vhosts for p in (v["ports"] or [80])]
    return out, unreadable


def parse_nics(raw: str) -> list[dict]:
    """The « ##NIC name mac state speed duplex max » lines -> [{name, mac, up, speed (Mb/s), duplex, max (Mb/s)}]; a speed the kernel does not know
    (link down: -1) or a missing figure is None."""
    out = []
    for m in re.finditer(r"^##NIC (\S+) (\S+) (\S+) (\S+) (\S+) (\S+)$", raw, re.M):
        name, mac, state, speed, duplex, mx = m.groups()
        num = lambda v: int(v) if v.isdigit() else None   # noqa: E731
        out.append({"name": name, "mac": mac.lower() if re.fullmatch(r"([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}", mac) else None, "up": state == "up",
                    "speed": num(speed), "duplex": duplex if duplex in ("full", "half") else None, "max": num(mx)})
    return out[:8]


def host_info(alias: str) -> dict | None:
    """Infos d'une machine : 1 commande SSH (ou locale). None si injoignable."""
    script = REMOTE + UNITS_SH + ADDR_SH
    cmd = ["bash", "-c", script] if alias == "local" else \
        ["ssh", *SSH_MUX, "-o", "BatchMode=yes", "-o", "ConnectTimeout=4", alias, script]
    try:
        r = ssh_run("machine info", alias, cmd, capture_output=True, text=True, timeout=25)
    except subprocess.TimeoutExpired:
        return None
    return None if r.returncode == 255 else parse_host_info(r.stdout)


_TAG_NAME = re.compile(r"\w+")


def _host_tags(out: str) -> dict:
    """{NAME: value} of the « ##NAME value » lines of REMOTE (the last one wins), read line by line without a backtracking regex."""
    tag = {}
    for line in out.split("\n"):
        if line.startswith("##") and (m := _TAG_NAME.match(line, 2)):
            tag[m.group()] = line[m.end():].strip()
    return tag


def _host_sshd(tag: dict) -> dict:
    """Options of sshd from the ##SSHD line; OpenSSH defaults for the missing ones when the file was readable (##SSHDR yes)."""
    sshd = {}
    for kv in filter(None, tag.get("SSHD", "").split(";")):
        k, _, v = kv.strip().partition(" ")
        sshd.setdefault(k.lower(), v)  # 1re occurrence = valeur retenue par sshd
    if tag.get("SSHDR") == "yes":
        # Lisible mais option absente = valeur par défaut d'OpenSSH (Debian)
        for k, v in (("port", "22"), ("permitrootlogin", "prohibit-password"), ("passwordauthentication", "yes")):
            if k not in sshd:
                sshd[k] = v + " (défaut)"
    return sshd


def parse_units(out: str) -> list[dict]:
    """Running systemd services from the ##UNITS line of UNITS_SH: [{"name", "own"}], own when the unit file comes from no package."""
    units = {}
    for path in _host_tags(out).get("UNITS", "").split():
        units[path.rpartition("/")[2].removesuffix(".service").rstrip("@")] = not path.startswith(PACKAGED_UNITS)
    return [{"name": name, "own": own} for name, own in sorted(units.items())]


def parse_host_info(out: str) -> dict | None:
    """Infos d'une machine d'après la sortie de REMOTE (lue par SSH, en local ou envoyée par l'agent Linux) ; None si elle est illisible."""
    if "##OS" not in out:
        return None
    tag = _host_tags(out)
    svc = {k: v for k, _, v in (kv.partition("=") for kv in tag.get("SVC", "").split() if "=" in kv)}
    sshd = _host_sshd(tag)
    vhosts, unreadable, listen, listen_addr = parse_apache(out)
    nginx_vhosts, nginx_unreadable = parse_nginx(out)
    return {
        "os": tag.get("OS") or (tag.get("ESXI") if tag.get("ESXI", "").startswith("VMware ESXi") else None),
        "kernel": tag.get("KERNEL") or None,
        "uptime_s": int(tag["UP"]) if tag.get("UP", "").isdigit() else None,
        # when the machine booted (epoch s), fixed at the reading: uptime_s ages in the 2 h cache, the boot time does not (watcher.restarts)
        "boot": int(time.time()) - int(tag["UP"]) if tag.get("UP", "").isdigit() else None,
        "apache": svc.get("apache2") == "active",
        "nginx": svc.get("nginx") == "active",
        "web_units": [u for u, st in svc.items() if st == "active"],  # web servers running as a systemd service (the others are binaries)
        "units": parse_units(out),
        "docker": int(tag["DOCKER"]) if tag.get("DOCKER", "").isdigit() else 0,
        "docker_installed": tag.get("DOCKERBIN") != "no",  # False : pas de Docker sur la machine (jamais une panne d'accès)
        "virt": tag.get("VIRT") if re.fullmatch(r"[a-z0-9-]{2,20}", tag.get("VIRT", "")) and tag.get("VIRT") != "none" else None,  # kvm, vmware, lxc…
        "npm": tag.get("NPM", "").isdigit() and int(tag["NPM"]) > 0,  # conteneur Nginx Proxy Manager présent
        "proxmox": tag.get("PVE") == "yes",
        "esxi": tag.get("ESXI", "").startswith("VMware ESXi"),  # VMware ESXi host: its VMs and datastores are read by vim-cmd  # Proxmox VE host: its guests and storages are read by pvesh at each collection
        "hypervisors": [t for t in tag.get("HV", "").split() if t in ("virsh", "incus", "lxc", "VBoxManage")],  # other hypervisors read by virt_ssh.py
        "net": parse_addr(out),  # interfaces with their addresses, gateways, DNS servers asked (ADDR_SH); None: not run (old agent)
        "nics": parse_nics(out),  # wired network cards: negotiated speed / duplex, and the maximum when ethtool says it
        "gpus": parse_gpus(tag.get("GPU", "")),  # lspci: the graphics adapters (iGPU included), names only, no load
        "sshd": sshd,  # vide si /etc/ssh/sshd_config illisible pour ce compte
        "vhosts": vhosts,
        "vhosts_unreadable": unreadable,
        "nginx_vhosts": nginx_vhosts,
        "nginx_unreadable": nginx_unreadable,
        "apache_listen": listen,
        "apache_listen_addr": {str(k): v for k, v in listen_addr.items()},
    }
