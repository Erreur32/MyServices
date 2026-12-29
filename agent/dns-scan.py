#!/usr/bin/env python3
# Root read of the local DNS records of this machine, set by the agent's installer (MSV_DNS=1). It takes no input: the tools are found here, and
# only their own records and rules are printed, never an account or a key. The parsers of AdGuardHome.yaml are added by the server when it serves
# this file (connectors/adguard.py).
import glob
import io
import json
import os
import re
import subprocess
import tarfile

ADGUARD_FILES = ("/opt/AdGuardHome/AdGuardHome.yaml", "/var/snap/adguard-home/current/AdGuardHome.yaml")
ADGUARD_IN_DOCKER = "/opt/adguardhome/conf/AdGuardHome.yaml"
IMAGES = {"adguard": "adguard/adguardhome", "pihole": "pihole/pihole", "bind": "bind9", "unbound": "unbound", "coredns": "coredns"}
UNBOUND_IN_DOCKER = ("/opt/unbound/etc/unbound", "/etc/unbound", "/usr/local/unbound")   # one folder per known image, the mvance one first
COREFILE = "/etc/coredns/Corefile"
FILE_MAX = 1024 * 1024   # bytes: a bigger file is a block list, not local records
BIND_CONF = ("/etc/bind/named.conf", "/etc/named.conf")
REVERSE = ("in-addr.arpa", "ip6.arpa")   # home.arpa is a real home domain
ZONE_TYPES = ("master", "primary", "secondary", "slave")


def rec(name, answer):
    return {"domain": name.strip().rstrip(".").lower(), "answer": answer.strip(), "enabled": True}


def read(path):
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            return f.read()
    except OSError:
        return None


def docker_raw(*args):
    try:
        r = subprocess.run(["docker", *args], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=15)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout if r.returncode == 0 else None


def docker(*args):
    out = docker_raw(*args)
    return None if out is None else out.decode("utf-8", "replace")


def docker_files(box, path):
    """[(name, text)] of a file, or of the files of a folder, of a container. « docker cp » and not « docker exec cat »: the images of CoreDNS and some of
    Unbound hold no cat and no shell. Nothing is written on the disk."""
    raw = docker_raw("cp", "-L", box + ":" + path, "-")
    if not raw:
        return []
    try:
        with tarfile.open(fileobj=io.BytesIO(raw)) as tar:
            files = sorted((m for m in tar.getmembers() if m.isfile() and m.size <= FILE_MAX), key=lambda m: m.name)
            return [(m.name, tar.extractfile(m).read().decode("utf-8", "replace")) for m in files]
    except (tarfile.TarError, OSError):
        return []


def containers():
    """{tool: first running container of its image}."""
    found = {}
    for line in (docker("ps", "--format", "{{.Names}} {{.Image}}") or "").splitlines():
        name, _, image = line.partition(" ")
        for tool, wanted in IMAGES.items():
            if wanted in image and "exporter" not in image:
                found.setdefault(tool, name)
    return found


def pihole_records(toml, custom):
    """v6: the hosts list of pihole.toml, « IP name » each; v5: custom.list, same lines."""
    out = []
    m = re.search(r"^\s*hosts\s*=\s*\[(.*?)\]", toml or "", re.M | re.S)
    lines = re.findall(r'"([^"]+)"', m.group(1)) if m else []
    for line in lines + (custom or "").splitlines():
        p = line.split("#")[0].split()
        out += [rec(n, p[0]) for n in p[1:]]
    return out


def dnsmasq_records(text):
    out = []
    for m in re.finditer(r"^\s*address=/([^/\s]+)/([^\s#]+)", text, re.M):
        out.append(rec(m.group(1), m.group(2)))
    for m in re.finditer(r"^\s*host-record=([^\s#]+)", text, re.M):
        parts = m.group(1).split(",")
        ips = [p for p in parts if re.fullmatch(r"[0-9a-fA-F.:]+", p) and ("." in p or ":" in p) and not re.search(r"[g-zG-Z]", p)]
        names = [p for p in parts if p not in ips and not p.isdigit()]
        out += [rec(n, ips[0]) for n in names if ips]
    return out


def unbound_records(text):
    return [rec(m.group(1), m.group(2)) for m in re.finditer(r"""^\s*local-data:\s*["']([^\s"']+)(?:\s+\d+)?\s+(?:IN\s+)?(?:A|AAAA)\s+([^\s"']+)""", text, re.M)]


def bind_zones(cat):
    """([(zone, file)] of the zones this server holds, the folder of relative files), from named.conf and what it includes."""
    todo, seen, zones, base = list(BIND_CONF), set(), [], "/var/cache/bind"
    while todo:
        path = todo.pop()
        if path in seen:
            continue
        seen.add(path)
        text = re.sub(r"(//|#).*", "", cat(path) or "")
        todo += re.findall(r'^\s*include\s+"([^"]+)"', text, re.M)
        folder = re.search(r'\bdirectory\s+"([^"]+)"', text)
        base = folder.group(1) if folder else base
        for chunk in re.split(r'\bzone\s+"', text)[1:]:
            name = chunk.split('"', 1)[0].rstrip(".")
            kind, file = re.search(r"\btype\s+(\w+)", chunk), re.search(r'\bfile\s+"([^"]+)"', chunk)
            if kind and file and kind.group(1) in ZONE_TYPES and name and name != "localhost" and not name.endswith(REVERSE):
                zones.append((name, file.group(1)))
    return zones, base


def zone_name(owner, origin):
    if owner == "@":
        return origin
    return owner if owner.endswith(".") else owner + "." + origin


def zone_records(zone, text):
    """A and AAAA records of a zone file: a line without a name keeps the previous one, a relative name gets the $ORIGIN."""
    origin, owner, out = zone.rstrip(".") + ".", "@", []
    for raw in text.splitlines():
        line = raw.split(";", 1)[0].rstrip()
        if line.upper().startswith("$ORIGIN"):
            origin = line.split()[1]
        if not line or line.startswith("$"):
            continue
        fields = line.split()
        if not line[0].isspace():
            owner = fields.pop(0)
        while fields and (re.fullmatch(r"\d+[smhdwSMHDW]?", fields[0]) or fields[0].upper() == "IN"):
            fields.pop(0)
        if len(fields) >= 2 and fields[0].upper() in ("A", "AAAA"):
            out.append(rec(zone_name(owner, origin), fields[1]))
    return out


def bind(boxes):
    if any(os.path.exists(p) for p in BIND_CONF):
        cat = read
    elif "bind" in boxes:
        cat = lambda path: docker("exec", boxes["bind"], "cat", path)
    else:
        return None
    zones, base = bind_zones(cat)
    found = [x for zone, file in zones for x in zone_records(zone, cat(os.path.join(base, file)) or "")]
    return {"rewrites": found, "user_rules": []} if zones else None


def zones_of(words, default):
    """The zones of a Corefile, as plain names: « dns://home.lan:53 » is home.lan, « . » is an empty name (everything)."""
    names = [re.sub(r":\d+$", "", w.strip(",").split("://")[-1]).rstrip(".").lower() for w in words if w.strip(",")]
    return names or default


def corefile_lines(text, cat, folder, depth=0):
    """The words of each line of a Corefile, comments removed, its « import » replaced by the file or the snippet it names."""
    lines = [re.sub(r"(^|\s)#.*", "", raw).split() for raw in text.splitlines()]
    snippets, out, current, level = {}, [], None, 0
    for words in lines:
        if current is None and len(words) == 2 and words[1] == "{" and re.fullmatch(r"\(.+\)", words[0]):
            current, level = snippets.setdefault(words[0][1:-1], []), 1
        elif current is not None:
            level += words.count("{") - words.count("}")
            if level > 0:
                current.append(words)
            else:
                current = None
        elif words:
            out.append(words)
    return [w for words in out for w in imported(words, snippets, cat, folder, depth)]


def imported(words, snippets, cat, folder, depth):
    if words[0] != "import" or len(words) < 2 or depth > 5:
        return [words]
    if words[1] in snippets:
        return [w for inner in snippets[words[1]] if inner for w in imported(inner, snippets, cat, folder, depth + 1)]
    path = os.path.normpath(os.path.join(folder, words[1]))
    return corefile_lines(cat(path) or "", cat, os.path.dirname(path), depth + 1)


def corefile_blocks(lines):
    """[(zones, [(plugin words, [the lines of its own block])])] of the server blocks."""
    blocks, zones, plugins, level = [], [], [], 0
    for words in lines:
        opens, closes = words[-1] == "{", words == ["}"]
        body = words[:-1] if opens else words
        if closes:
            level -= 1
            if level == 0:
                blocks.append((zones_of(zones, [""]), plugins))
                zones, plugins = [], []
        elif level == 0:
            zones += body
        elif level == 1:
            plugins.append((body, []))
        elif plugins:
            plugins[-1][1].append(body)
        level += opens
    return blocks


def in_zones(name, zones):
    return any(not z or name == z or name.endswith("." + z) for z in zones)


def hosts_records(lines, zones):
    """« IP name… » lines, only the names of the zones the server answers for."""
    found = []
    for p in lines:
        if len(p) > 1 and re.fullmatch(r"[0-9a-fA-F.:]+", p[0]) and re.search(r"[.:]", p[0]):
            found += [rec(n, p[0]) for n in p[1:]]
    return [x for x in found if in_zones(x["domain"], zones)]


def plugin_records(words, inner, zones, cat, root):
    """Records of one « hosts » or « file » plugin: its words, the lines of its own block, the zones of its server block."""
    body = (cat(os.path.join(root, words[1])) or "") if len(words) > 1 else ""
    own = zones_of(words[2:], zones)
    if words[0] == "hosts":
        return hosts_records([raw.split("#")[0].split() for raw in body.splitlines()] + inner, own)
    return [x for z in own if z and not z.endswith(REVERSE) for x in zone_records(z, body)]


def corefile_records(text, cat, folder, start):
    """Records of the « hosts » and « file » plugins. A relative path starts from the « root » plugin, else from `start`, the folder CoreDNS runs in."""
    out = []
    for zones, plugins in corefile_blocks(corefile_lines(text, cat, folder)):
        root = next((os.path.join(start, words[1]) for words, _ in plugins if words[0] == "root" and len(words) > 1), start)
        for words, inner in plugins:
            if words[0] in ("hosts", "file"):
                out += plugin_records(words, inner, zones, cat, root)
    return out


def corefile_of(args, start):
    """The path given to « -conf » in the arguments of CoreDNS, else the Corefile of the folder it runs in."""
    text = next((b if a in ("-conf", "--conf") else a.split("=", 1)[1] for a, b in zip(args, args[1:] + [""])
                 if a in ("-conf", "--conf") or re.match(r"--?conf=", a)), "Corefile")
    return os.path.join(start, text)


def coredns(boxes):
    cat, path, start = read, COREFILE, os.path.dirname(COREFILE)
    text = read(path)
    if text is None and "coredns" in boxes:
        box = boxes["coredns"]
        try:
            args, start = json.loads(docker("inspect", "-f", "[{{json .Args}}, {{json .Config.WorkingDir}}]", box) or "[]")
        except ValueError:
            return None
        start = start or "/"
        cat = lambda p: next((t for _, t in docker_files(box, p)), None)
        path = corefile_of(args or [], start)
        text = cat(path)
    if not text:
        return None
    return {"rewrites": corefile_records(text, cat, os.path.dirname(path), start), "user_rules": []}


def unbound(boxes):
    text = conf_files("/etc/unbound/unbound.conf", "/etc/unbound/unbound.conf.d/*.conf", "/etc/unbound/conf.d/*.conf")
    if not text and "unbound" in boxes:
        found = next((f for f in (docker_files(boxes["unbound"], d) for d in UNBOUND_IN_DOCKER) if any(n.endswith(".conf") for n, _ in f)), [])
        text = "\n".join(t for n, t in found if n.endswith(".conf"))
    return {"rewrites": unbound_records(text), "user_rules": []} if text else None


def conf_files(*patterns):
    return "\n".join(read(f) or "" for p in patterns for f in sorted(glob.glob(p)))


def adguard(boxes):
    text = next((t for t in map(read, ADGUARD_FILES) if t), None)
    version = None
    if text is None and "adguard" in boxes:
        text = docker("exec", boxes["adguard"], "cat", ADGUARD_IN_DOCKER)
        label = docker("inspect", "-f", '{{index .Config.Labels "org.opencontainers.image.version"}}', boxes["adguard"])
        version = (label or "").strip().lstrip("v") or None
        version = None if version == "<no value>" else version
    return dict(parse_yaml(text), version=version) if text else None   # noqa: F821, added by the server


def pihole(boxes):
    if os.path.isdir("/etc/pihole"):
        toml, custom = read("/etc/pihole/pihole.toml"), read("/etc/pihole/custom.list")
    elif "pihole" in boxes:
        toml, custom = docker("exec", boxes["pihole"], "cat", "/etc/pihole/pihole.toml"), docker("exec", boxes["pihole"], "cat", "/etc/pihole/custom.list")
    else:
        return None
    return {"rewrites": pihole_records(toml, custom), "user_rules": []}


def main():
    boxes = containers()
    tools = {"adguard": adguard(boxes), "pihole": pihole(boxes), "bind": bind(boxes), "unbound": unbound(boxes), "coredns": coredns(boxes)}
    masq = conf_files("/etc/dnsmasq.conf", "/etc/dnsmasq.d/*.conf")
    if masq:
        tools["dnsmasq"] = {"rewrites": dnsmasq_records(masq), "user_rules": []}
    print(json.dumps({k: v for k, v in tools.items() if v}))


if __name__ == "__main__":
    main()
