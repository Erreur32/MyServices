"""Favicons of the proxied services, read on the service itself and kept in the cache for the interface.

Nothing goes out to a third party: a public icon service would learn every private domain. Only the service is ever contacted:
first the address the proxy forwards to, then (a backend the collector cannot reach, an internal Docker address, an https backend
that wants the site's name) the NPM in front of it, asked with the domain as Host and TLS name, as a browser on the LAN would. A link
or a redirect gives a path on it, and anything pointing elsewhere is dropped. A service without a domain (ip:port) is read the same way,
kept under « ip:port ». An icon set by hand (« manual ») is never read again; a read that found nothing is tried again soon (RETRY), a
found icon once a week.
"""
from __future__ import annotations

import base64
import contextlib
import fcntl
import hashlib
import http.client
import json
import os
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path

MAX_ICON = 256 * 1024   # the largest seen on a real install is 176 KB
MAX_PAGE = 65536
MAX_HOPS = 3
MAX_LINKS = 5
WORKERS = 6
WEEK = 7 * 86400
RETRY = (1800, 7200, 21600, 86400)   # s after 1, 2, 3, 4+ reads that found nothing: a service down at that time is not left a week without icon
MAX_MANIFEST = 65536
WELL_KNOWN = ("/favicon.ico", "/favicon.svg", "/apple-touch-icon.png")
INDEX = "index.json"
LOCK = ".lock"
MEDIA = {"png": "image/png", "ico": "image/x-icon", "gif": "image/gif", "jpg": "image/jpeg", "webp": "image/webp", "svg": "image/svg+xml"}
LOCAL_TLDS = {"lan", "local", "home", "internal", "localdomain", "intranet", "home.arpa"}   # a site name ending here has no public parent
SVG_START = (b"<svg", b"<?xml", b"<!--", b"<!doctype svg")


class _Links(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.icons: list[tuple[bool, str]] = []
        self.manifest: str | None = None

    def handle_starttag(self, tag, attrs):
        if tag != "link":
            return
        a = dict(attrs)
        rel = (a.get("rel") or "").lower().split()
        if a.get("href") and ("icon" in rel or "apple-touch-icon" in rel):
            self.icons.append(("icon" not in rel, a["href"].strip()))
        elif a.get("href") and "manifest" in rel and not self.manifest:
            self.manifest = a["href"].strip()


def icon_links(page: bytes) -> list[str]:
    """The icons a page declares, plain icons first: a touch icon often has an opaque background"""
    p = _Links()
    p.feed(page.decode("utf-8", "replace"))
    return [href for _, href in sorted(p.icons, key=lambda i: i[0])][:MAX_LINKS]


def manifest_link(page: bytes) -> str | None:
    """The web app manifest a page declares (<link rel="manifest">), where many apps keep their icons"""
    p = _Links()
    p.feed(page.decode("utf-8", "replace"))
    return p.manifest


def _side(icon: dict) -> int:
    """The largest side an icon of a manifest declares (« 192x192 512x512 », « any » for a drawing that scales)"""
    sizes = str(icon.get("sizes") or "").lower().split()
    if "any" in sizes:
        return 10_000
    return max((int(w) for w, _, h in (x.partition("x") for x in sizes) if w.isdigit() and h.isdigit()), default=0)


def manifest_icons(body: bytes) -> list[str]:
    """The icons of a web app manifest, largest first: a « maskable » one alone is cropped by the system, so it comes last"""
    try:
        icons = json.loads(body.decode("utf-8", "replace")).get("icons") or []
    except (ValueError, AttributeError):
        return []
    ok = [i for i in icons if isinstance(i, dict) and isinstance(i.get("src"), str)]
    ok.sort(key=lambda i: ("maskable" in str(i.get("purpose") or "").split() and "any" not in str(i.get("purpose") or "").split(), -_side(i)))
    return [i["src"].strip() for i in ok][:MAX_LINKS]


def kind_of(data: bytes) -> str | None:
    """The real type of a file, from its first bytes: what the server declares is not trusted"""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\0\0\1\0"):
        return "ico"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "gif"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    head = data[:1024].lstrip(b"\xef\xbb\xbf \t\r\n").lower()
    return "svg" if head.startswith(SVG_START) and b"<svg" in head else None


def path_of(link: str, page_url: str, host: str) -> str | None:
    """The path a link gives on this service, None when it points anywhere else"""
    try:
        u = urllib.parse.urlsplit(urllib.parse.urljoin(page_url, link))
        same = u.scheme in ("http", "https") and u.hostname in (urllib.parse.urlsplit(page_url).hostname, host.lower())
    except ValueError:
        return None
    return urllib.parse.urlunsplit(("", "", u.path or "/", u.query, "")) if same else None


def _inline(link: str) -> bytes | None:
    head, _, payload = link.partition(",")
    try:
        return base64.b64decode(payload) if head.endswith(";base64") else urllib.parse.unquote_to_bytes(payload)
    except ValueError:
        return None


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):   # a redirect is followed by hand (_page), only on the same service
        return None


class _SniConnection(http.client.HTTPSConnection):
    """An https connection to an address that gives the site's name in TLS (SNI), as a browser does: an https backend or an NPM
    serving several sites picks its certificate and its site by that name, not by the address"""
    sni: str | None = None

    def connect(self):
        http.client.HTTPConnection.connect(self)
        self.sock = self._context.wrap_socket(self.sock, server_hostname=self.sni or self.host)


class BadIcon(ValueError):
    """An icon set by hand that is not a sane image"""


def lan_context() -> ssl.SSLContext:
    """TLS for a LAN service: its certificate is often self-signed; only an icon is read, never sent anything"""
    ctx = ssl.create_default_context()  # NOSONAR S5527: a LAN service with its own certificate, read only for its icon
    ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE   # NOSONAR S4830: a LAN service with its own certificate, read only for its icon
    return ctx


def read_now(r: dict, folder: Path, npm_ips: dict[str, str], timeout: float, now: float | None = None) -> str | None:
    """« Relire l'icône » of a service page: back to automatic (an icon set by hand is dropped) and read at once; the file found, or None"""
    now = time.time() if now is None else now
    data, source = fetch_row(SniOpener(lan_context()), r, npm_ips, timeout)
    key = key_of(r)
    with locked(folder) as index:
        index.pop(key, None)
        record(index, key, data, source, folder, now)
        return (index.get(key) or {}).get("file") if data else None


def set_by_hand(key: str, data: bytes, folder: Path, now: float | None = None) -> str:
    """An icon chosen on the service page: kept, never read again until « Relire l'icône »"""
    if len(data) > MAX_ICON or not kind_of(data):
        raise BadIcon("image PNG, ICO, GIF, JPEG, WebP ou SVG de 256 Ko au plus attendue")
    with locked(folder) as index:
        name = store(folder, data)
        index[key] = {"file": name, "at": time.time() if now is None else now, "source": "manual"}
    return name


def shared(rows: list[dict], folder: Path) -> dict[str, dict]:
    """Every domain (each alias of an NPM host, not only the first) and « ip:port » with its icon, for another tool (LogviewR)"""
    index, out = _load(folder), {}
    for r in rows:
        k = key_of(r)
        e = index.get(k or "") or {}
        if not e.get("file"):
            continue
        names = [d.lower() for d in r.get("domains") or []] or [k]
        for n in names:
            out.setdefault(n, {"file": e["file"], "source": e.get("source", "site"), "at": e.get("at")})
    return dict(sorted(out.items()))


class SniOpener:
    """The opener of the collection: no redirect followed, any certificate taken (self-signed on the LAN), the Host header as TLS name"""

    def __init__(self, context: ssl.SSLContext):
        self.context = context

    def open(self, req: urllib.request.Request, timeout: float):
        host = (req.get_header("Host") or "").rpartition(":")[0] or req.get_header("Host") or None
        context = self.context

        class Conn(_SniConnection):
            sni = host if host and not host.replace(".", "").isdigit() else None   # an address is not a TLS name

        class Handler(urllib.request.HTTPSHandler):
            def https_open(self, r):
                return self.do_open(Conn, r, context=context)
        return urllib.request.build_opener(_NoRedirect, Handler()).open(req, timeout=timeout)


def _read(opener, url: str, host: str, limit: int, timeout: float):
    req = urllib.request.Request(url, headers={"User-Agent": "myservices-probe", "Accept": "*/*", "Host": host})
    try:
        with opener.open(req, timeout=timeout) as r:
            return r.status, r.headers, r.read(limit + 1)
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read(limit + 1) if e.fp else b""
    except (http.client.HTTPException, OSError, ValueError):
        return 0, {}, b""


def _sibling(host: str, other: str) -> bool:
    """Another site of the same domain, as home32 -> nextcloud under lan.example.org: a login page shared by several services"""
    host, other = host.lower(), other.lower()
    parent = host.partition(".")[2]
    if not parent or host.replace(".", "").isdigit() or ":" in host:
        return False
    if "." not in parent and parent not in LOCAL_TLDS:   # « example.com » has no parent to share with « other.com »
        return False
    return other == parent or other.endswith("." + parent)


def _follow(location: str, root: str, host: str, path: str) -> tuple[str, str, str] | None:
    """(root, host, path) a redirect leads to: the same service, or a sibling site asked at the same address with its own name"""
    if (same := path_of(location, root + path, host)) is not None:
        return root, host, same
    try:
        u = urllib.parse.urlsplit(urllib.parse.urljoin(root + path, location))
        port = u.port or (443 if u.scheme == "https" else 80)
    except ValueError:
        return None
    if u.scheme not in ("http", "https") or not u.hostname or not _sibling(host, u.hostname):
        return None
    ip = urllib.parse.urlsplit(root).hostname
    return f"{u.scheme}://{ip}:{port}", u.hostname, urllib.parse.urlunsplit(("", "", u.path or "/", u.query, ""))


def _page(opener, root: str, host: str, timeout: float) -> tuple[str, str, str, bytes]:
    """(root, host, path, body) of the home page, whose icons a login page behind a redirect usually declares too"""
    at = (root, host, "/")
    for _ in range(MAX_HOPS):
        status, headers, body = _read(opener, at[0] + at[2], at[1], MAX_PAGE, timeout)
        location = headers.get("Location") if 300 <= status < 400 else None
        if not location:
            return *at, body
        if (hop := _follow(location, *at)) is None:
            break
        at = hop
    return root, host, "/", b""


def _image(opener, root: str, link: str, page_url: str, host: str, timeout: float) -> bytes | None:
    if link.startswith("data:"):
        data = _inline(link)
    else:
        target = path_of(link, page_url, host)
        status, _, data = _read(opener, root + target, host, MAX_ICON, timeout) if target else (0, {}, b"")
        data = data if status == 200 else None
    return data if data and len(data) <= MAX_ICON and kind_of(data) else None


def _from_manifest(opener, root: str, link: str | None, page_url: str, host: str, timeout: float) -> list[tuple[str, str]]:
    """(icon link, the manifest's URL it is relative to) for each icon of the page's manifest"""
    target = path_of(link, page_url, host) if link else None
    if not target:
        return []
    status, _, body = _read(opener, root + target, host, MAX_MANIFEST, timeout)
    return [(i, root + target) for i in manifest_icons(body)] if status == 200 and len(body) <= MAX_MANIFEST else []


def fetch(opener, scheme: str, ip: str, port: int, host: str, timeout: float) -> bytes | None:
    """The first icon of the service that is really an image of a sane size: the page's icons, its manifest's, then the usual paths"""
    root, host, path, page = _page(opener, f"{scheme}://{ip}:{port}", host, timeout)
    page_url = root + path
    links = [(link, page_url) for link in icon_links(page)] + _from_manifest(opener, root, manifest_link(page), page_url, host, timeout)
    for link, base in links + [(w, page_url) for w in WELL_KNOWN]:
        if data := _image(opener, root, link, base, host, timeout):
            return data
    return None


def roots(r: dict, npm_ips: dict[str, str]) -> list[tuple[str, str, int, str]]:
    """Where to ask a row's icon, in order, with its source: its backend (when the collection saw a web page there, or could not tell),
    then the NPM in front of it with the domain, https when the host has a certificate"""
    out = []
    b = r.get("backend") or {}
    if r.get("ip") and r.get("port") and not b.get("internal") and (r.get("web") == "ui" or b.get("up") is not False):
        out.append((r.get("web_scheme") or r.get("scheme") or "http", r["ip"], int(r["port"]), "site"))
    npm = npm_ips.get(r.get("npm") or "")
    if r.get("type") == "proxy" and r.get("domains") and npm:
        out.append(("https", npm, 443, "npm") if r.get("ssl") else ("http", npm, 80, "npm"))
    return out


def key_of(r: dict) -> str | None:
    """The key of a row's icon: its first domain, else « ip:port » for a service without domain"""
    if r.get("domains"):
        return r["domains"][0].lower()
    return f'{r["ip"]}:{r["port"]}' if r.get("type") == "local" and r.get("ip") and r.get("port") else None


def wanted(r: dict) -> bool:
    """A row whose icon is worth looking for: a web interface (or one the collection could not reach), followed now"""
    if r.get("type") not in ("proxy", "local", "stream") or not r.get("enabled", True):
        return False
    if r.get("paused") or r.get("machine_off") or r.get("stopped") or r.get("web") == "api":
        return False
    return r.get("web") == "ui" or (r.get("type") == "proxy" and r.get("web") is None)


def fetch_row(opener, r: dict, npm_ips: dict[str, str], timeout: float) -> tuple[bytes | None, str]:
    """(icon, where it came from: « site » or « npm »), trying each root of the row in turn"""
    host = (r.get("domains") or [None])[0] or f'{r.get("ip")}:{r.get("port")}'
    for scheme, ip, port, source in roots(r, npm_ips):
        if data := fetch(opener, scheme, ip, port, host, timeout):
            return data, source
    return None, ""


def due(entry: dict, now: float) -> bool:
    """A read is due: never for an icon set by hand, once a week for a found one, soon again (RETRY) after a read that found nothing"""
    if entry.get("source") == "manual":
        return False
    if "at" not in entry:
        return True
    fails = entry.get("fails", 0) or (0 if entry.get("file") else 1)   # an entry of an older version: no file means a miss
    wait = RETRY[min(fails, len(RETRY)) - 1] if fails else WEEK
    return now - entry["at"] >= wait


def _write(path: Path, data: bytes) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def _load(folder: Path) -> dict:
    try:
        index = json.loads((folder / INDEX).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return index if isinstance(index, dict) else {}


@contextlib.contextmanager
def locked(folder: Path):
    """The index, read and written by one process at a time (the collection, or the page setting an icon by hand), then saved"""
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / LOCK, "a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        index = _load(folder)
        yield index
        _write(folder / INDEX, json.dumps(index).encode())


def store(folder: Path, data: bytes) -> str:
    """Writes an icon under the hash of its content (services sharing an icon share one file) and returns its name"""
    name = f"{hashlib.sha256(data).hexdigest()[:32]}.{kind_of(data)}"
    _write(folder / name, data)
    return name


def record(index: dict, key: str, data: bytes | None, source: str, folder: Path, now: float) -> None:
    """The result of one read in the index: a found icon replaces the last one, a miss keeps it and counts towards RETRY"""
    old = index.get(key) or {}
    if old.get("source") == "manual":   # set by hand while this read ran: the hand wins
        return
    if data:
        index[key] = {"file": store(folder, data), "at": now, "source": source}
    else:
        index[key] = {**({"file": old["file"], "source": old.get("source", "site")} if old.get("file") else {}), "at": now, "fails": old.get("fails", 0) + 1}


def _first_by_key(rows: list[dict]) -> dict[str, dict]:
    """Several rows can share a domain (NPM host, the container behind it): the first one is asked"""
    first: dict[str, dict] = {}
    for r in rows:
        if k := key_of(r):
            first.setdefault(k, r)
    return first


def _prune(index: dict, keep: dict, folder: Path) -> None:
    """Forgets the keys no row has any more, and the files no entry points to"""
    for k in [k for k in index if k not in keep]:
        del index[k]
    kept = {e.get("file") for e in index.values()} | {INDEX, LOCK}
    for f in folder.iterdir():
        if f.name not in kept and not f.name.endswith(".tmp"):
            f.unlink(missing_ok=True)


def _apply(rows: list[dict], index: dict) -> None:
    for r in rows:
        e = index.get(key_of(r) or "") or {}
        if e.get("file"):
            r["favicon"] = e["file"]
            if e.get("source") == "manual":
                r["favicon_manual"] = True


def refresh(rows: list[dict], folder: Path, opener, timeout: float, npm_ips: dict[str, str] | None = None, now: float | None = None) -> None:
    """Sets `favicon` on each row with a key (its domain, or « ip:port »); see due() for when a service is read again"""
    now = time.time() if now is None else now
    npm_ips = npm_ips or {}
    first = _first_by_key(rows)
    with locked(folder) as snap:
        todo = {k: r for k, r in first.items() if wanted(r) and due(snap.get(k) or {}, now)}
    with ThreadPoolExecutor(WORKERS) as ex:
        found = list(ex.map(lambda r: fetch_row(opener, r, npm_ips, timeout), todo.values()))
    with locked(folder) as index:
        for k, (data, source) in zip(todo, found):
            record(index, k, data, source, folder, now)
        _prune(index, first, folder)
        _apply(rows, index)
