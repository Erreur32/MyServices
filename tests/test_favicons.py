"""Favicons of the proxied services: only the service itself is contacted, and only real images are kept.

  python3 -m unittest discover -s tests
"""
import socket
import sys
import tempfile
import time
import unittest
import urllib.error
from unittest import mock
from email.message import Message
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from msv.collect import favicons  # noqa: E402

try:
    from fastapi.testclient import TestClient

    from msv.api import api, common, server
    from msv.core import auth, tokens
except ImportError:
    api = None

PNG = b"\x89PNG\r\n\x1a\n" + b"x" * 20
ICO = b"\0\0\1\0" + b"x" * 20
HOST = "app.example.test"
ROOT_URL = "http://10.0.0.5:8080"


class Answer:
    def __init__(self, body):
        self.status, self.headers, self.body = 200, {}, body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self, n):
        return self.body[:n]


class Site:
    """An opener answering from a table of url -> body, or -> Location for a redirect; records what was asked"""
    def __init__(self, pages):
        self.pages, self.asked, self.hosts = pages, [], []

    def open(self, req, timeout):
        self.asked.append(req.full_url)
        self.hosts.append(req.get_header("Host"))
        hit = self.pages.get(req.full_url)
        if isinstance(hit, str):
            headers = Message()
            headers["Location"] = hit
            raise urllib.error.HTTPError(req.full_url, 302, "Found", headers, None)
        if hit is None:
            raise urllib.error.HTTPError(req.full_url, 404, "Not Found", Message(), None)
        return Answer(hit)


def grab(pages):
    site = Site(pages)
    return favicons.fetch(site, "http", "10.0.0.5", 8080, HOST, 1), site


class Links(unittest.TestCase):
    def test_plain_icon_before_touch_icon(self):
        page = b'<link rel="apple-touch-icon" href="/big.png"><link href="/a.ico" rel="shortcut icon"/><link rel="stylesheet" href="/s.css">'
        self.assertEqual(favicons.icon_links(page), ["/a.ico", "/big.png"])

    def test_mask_icon_is_not_an_icon(self):
        self.assertEqual(favicons.icon_links(b'<link rel="mask-icon" href="/m.svg">'), [])


class Kind(unittest.TestCase):
    def test_real_types(self):
        for data, kind in ((PNG, "png"), (ICO, "ico"), (b"GIF89a..", "gif"), (b"\xff\xd8\xff\xe0", "jpg"), (b"RIFF0000WEBPVP8 ", "webp"),
                           (b'\n<?xml version="1.0"?><svg xmlns="x"/>', "svg")):
            self.assertEqual(favicons.kind_of(data), kind)

    def test_a_page_is_not_an_image(self):
        self.assertIsNone(favicons.kind_of(b"<!doctype html><html></html>"))
        self.assertIsNone(favicons.kind_of(b'<?xml version="1.0"?><html/>'))
        self.assertIsNone(favicons.kind_of(b""))


class Paths(unittest.TestCase):
    def test_same_service(self):
        self.assertEqual(favicons.path_of("img/a.png?v=2", f"{ROOT_URL}/app/", HOST), "/app/img/a.png?v=2")
        self.assertEqual(favicons.path_of(f"https://{HOST}/a.png", f"{ROOT_URL}/", HOST), "/a.png")

    def test_anywhere_else_is_dropped(self):
        for link in ("https://other.test/a.png", "//other.test/a.png", "ftp://10.0.0.5/a", "http://[bad/a"):
            self.assertIsNone(favicons.path_of(link, f"{ROOT_URL}/", HOST), link)


class Fetch(unittest.TestCase):
    def test_declared_icon(self):
        data, _ = grab({f"{ROOT_URL}/": b'<link rel="icon" href="/i.png">', f"{ROOT_URL}/i.png": PNG})
        self.assertEqual(data, PNG)

    def test_falls_back_to_favicon_ico(self):
        data, _ = grab({f"{ROOT_URL}/": b"<html></html>", f"{ROOT_URL}/favicon.ico": ICO})
        self.assertEqual(data, ICO)

    def test_inline_icon(self):
        data, _ = grab({f"{ROOT_URL}/": b'<link rel="icon" href="data:image/png;base64,iVBORw0KGgo=">'})
        self.assertEqual(data[:4], b"\x89PNG")

    def test_follows_a_redirect_on_the_same_service(self):
        data, _ = grab({f"{ROOT_URL}/": "/login", f"{ROOT_URL}/login": b'<link rel="icon" href="l.png">', f"{ROOT_URL}/l.png": PNG})
        self.assertEqual(data, PNG)

    def test_never_leaves_the_service(self):
        data, site = grab({f"{ROOT_URL}/": "https://evil.test/", f"{ROOT_URL}/favicon.ico": ICO})
        self.assertEqual(data, ICO)
        data, site = grab({f"{ROOT_URL}/": b'<link rel="icon" href="https://evil.test/i.png">'})
        self.assertIsNone(data)
        self.assertTrue(all(u.startswith(ROOT_URL) for u in site.asked), site.asked)

    def test_follows_a_sibling_site_of_the_same_domain(self):
        # home32 sends to the shared login of nextcloud: asked at the same address (NPM), with the sibling's name
        data, site = grab({f"{ROOT_URL}/": "https://cloud.example.test/login", "https://10.0.0.5:443/login": b'<link rel="icon" href="/c.png">',
                           "https://10.0.0.5:443/c.png": PNG})
        self.assertEqual(data, PNG)
        self.assertEqual(site.hosts[-1], "cloud.example.test")
        self.assertTrue(all(u.startswith(("http://10.0.0.5", "https://10.0.0.5")) for u in site.asked), site.asked)

    def test_sibling_rule(self):
        self.assertTrue(favicons._sibling("home32.lan.example.org", "nextcloud.lan.example.org"))
        self.assertTrue(favicons._sibling("home32.lan.example.org", "lan.example.org"))
        self.assertTrue(favicons._sibling("home32.lan", "nextcloud.lan"))
        self.assertFalse(favicons._sibling("example.com", "other.com"))          # a public suffix is no shared parent
        self.assertFalse(favicons._sibling("app.example.org", "example.org.evil.test"))
        self.assertFalse(favicons._sibling("app.example.org", "evilexample.org"))
        self.assertFalse(favicons._sibling("10.0.0.5:8080", "10.0.0.6"))

    def test_oversized_or_fake_is_refused(self):
        big = PNG + b"x" * favicons.MAX_ICON
        self.assertIsNone(grab({f"{ROOT_URL}/favicon.ico": big})[0])
        self.assertIsNone(grab({f"{ROOT_URL}/favicon.ico": b"<html>not found</html>"})[0])


def row(domain=HOST):
    return {"type": "proxy", "domains": [domain], "web": "ui", "web_scheme": "http", "ip": "10.0.0.5", "port": 8080}


class Refresh(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name) / "favicons"
        self.site = Site({f"{ROOT_URL}/favicon.ico": ICO})

    def run_on(self, rows):
        favicons.refresh(rows, self.folder, self.site, 1)
        return rows

    def test_stores_once_then_waits_a_week(self):
        r = self.run_on([row()])[0]
        self.assertTrue((self.folder / r["favicon"]).is_file())
        asked = len(self.site.asked)
        self.assertEqual(self.run_on([row()])[0]["favicon"], r["favicon"])
        self.assertEqual(len(self.site.asked), asked)

    def test_a_failed_read_keeps_the_icon(self):
        name = self.run_on([row()])[0]["favicon"]
        index = favicons._load(self.folder)
        index[HOST]["at"] = time.time() - favicons.WEEK - 1
        favicons._write(self.folder / favicons.INDEX, favicons.json.dumps(index).encode())
        self.site.pages = {}
        self.assertEqual(self.run_on([row()])[0]["favicon"], name)

    def test_a_service_down_is_not_contacted(self):
        self.assertNotIn("favicon", self.run_on([{**row(), "web": None, "backend": {"up": False}}])[0])
        self.assertEqual(self.site.asked, [])

    def test_a_removed_domain_loses_its_file(self):
        name = self.run_on([row()])[0]["favicon"]
        self.run_on([])
        self.assertFalse((self.folder / name).exists())


SVG = b'<svg xmlns="http://www.w3.org/2000/svg"/>'
NPM_URL = "https://10.0.0.1:443"


class MoreSources(unittest.TestCase):
    def test_manifest_icons_largest_first(self):
        body = b'{"icons": [{"src": "/s.png", "sizes": "48x48"}, {"src": "/m.png", "sizes": "512x512", "purpose": "maskable"}, {"src": "/b.png", "sizes": "192x192 512x512"}]}'
        self.assertEqual(favicons.manifest_icons(body), ["/b.png", "/s.png", "/m.png"])   # a maskable one alone is cropped: last
        self.assertEqual(favicons.manifest_icons(b"not json"), [])

    def test_icon_of_the_manifest(self):
        page = b'<link rel="manifest" href="/app.webmanifest">'
        data, site = grab({f"{ROOT_URL}/": page, f"{ROOT_URL}/app.webmanifest": b'{"icons": [{"src": "icons/i.png", "sizes": "192x192"}]}',
                           f"{ROOT_URL}/icons/i.png": PNG})
        self.assertEqual(data, PNG)   # relative to the manifest

    def test_favicon_svg_when_no_ico(self):
        self.assertEqual(grab({f"{ROOT_URL}/favicon.svg": SVG})[0], SVG)

    def test_through_npm_with_the_domain(self):
        r = {**row(), "web": None, "backend": {"internal": True}, "npm": "NPM", "ssl": True}
        site = Site({f"{NPM_URL}/favicon.ico": ICO})
        self.assertEqual(favicons.fetch_row(site, r, {"NPM": "10.0.0.1"}, 1), (ICO, "npm"))
        self.assertTrue(all(u.startswith(NPM_URL) for u in site.asked))   # an internal address is never asked directly

    def test_backend_first_then_npm(self):
        r = {**row(), "npm": "NPM", "ssl": False}
        site = Site({"http://10.0.0.1:80/favicon.ico": ICO})
        self.assertEqual(favicons.fetch_row(site, r, {"NPM": "10.0.0.1"}, 1), (ICO, "npm"))
        self.assertTrue(site.asked[0].startswith(ROOT_URL))

    def test_service_without_domain(self):
        r = {"type": "local", "domains": [], "web": "ui", "web_scheme": "http", "ip": "10.0.0.5", "port": 8080}
        self.assertEqual(favicons.key_of(r), "10.0.0.5:8080")
        self.assertEqual(favicons.fetch_row(Site({f"{ROOT_URL}/favicon.ico": ICO}), r, {}, 1), (ICO, "site"))

    def test_what_is_not_looked_for(self):
        for r in ({**row(), "web": "api"}, {**row(), "paused": "x"}, {**row(), "machine_off": True}, {**row(), "type": "redirect"}, {**row(), "enabled": False}):
            self.assertFalse(favicons.wanted(r), r)

    def test_retry_soon_after_a_miss(self):
        self.assertTrue(favicons.due({}, 0))
        self.assertFalse(favicons.due({"file": "a.ico", "at": 0}, favicons.WEEK - 1))
        self.assertTrue(favicons.due({"file": "a.ico", "at": 0}, favicons.WEEK))
        self.assertTrue(favicons.due({"at": 0, "fails": 1}, favicons.RETRY[0]))
        self.assertFalse(favicons.due({"at": 0, "fails": 9}, favicons.RETRY[-1] - 1))
        self.assertTrue(favicons.due({"file": None, "at": 0}, favicons.RETRY[0]))   # an entry of an older version without file
        self.assertFalse(favicons.due({"file": "a.ico", "at": 0, "source": "manual"}, 10 * favicons.WEEK))

    def test_tls_name_from_the_host(self):
        seen = []

        class Ctx:
            def wrap_socket(self, sock, server_hostname):
                seen.append(server_hostname)
                raise OSError("stop")
        opener = favicons.SniOpener(Ctx())
        with socket.create_server(("127.0.0.1", 0)) as srv:   # a port that accepts: the TLS step is reached
            url = f"https://127.0.0.1:{srv.getsockname()[1]}/"
            for host in ("app.example.test", "10.0.0.5:8080"):
                with self.assertRaises(OSError):
                    opener.open(favicons.urllib.request.Request(url, headers={"Host": host}), 0.5)
        self.assertEqual(seen, ["app.example.test", "127.0.0.1"])   # an address is not a TLS name: the connection's own


class Manual(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name) / "favicons"

    def test_set_by_hand_is_kept_and_never_read(self):
        with favicons.locked(self.folder) as index:
            index[HOST] = {"file": favicons.store(self.folder, PNG), "at": 0, "source": "manual"}
        site = Site({f"{ROOT_URL}/favicon.ico": ICO})
        rows = [row()]
        favicons.refresh(rows, self.folder, site, 1)
        self.assertEqual(site.asked, [])
        self.assertTrue(rows[0]["favicon_manual"])
        self.assertEqual((self.folder / rows[0]["favicon"]).read_bytes(), PNG)

    def test_a_miss_counts_and_keeps_the_icon(self):
        site = Site({f"{ROOT_URL}/favicon.ico": ICO})
        favicons.refresh([row()], self.folder, site, 1, now=0)
        site.pages = {}
        rows = [row()]
        favicons.refresh(rows, self.folder, site, 1, now=favicons.WEEK)
        self.assertIn("favicon", rows[0])
        self.assertEqual(favicons._load(self.folder)[HOST]["fails"], 1)


@unittest.skipIf(api is None, "FastAPI absent: run in the image")
class Route(unittest.TestCase):
    NAME = "0123456789abcdef0123456789abcdef.svg"

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        d = self.dir = Path(tmp.name)
        old = server.CFG.get("cache_dir"), common.AUTH, common.STORE, common.TOKENS
        self.addCleanup(self.restore, old)
        server.CFG["cache_dir"] = str(d)
        common.AUTH, common.STORE, common.TOKENS = True, auth.Store(d / "m.db"), tokens.Tokens(d / "m.db")
        common.STORE.create_user("admin", "un mot de passe long", "admin")
        (d / "favicons").mkdir()
        (d / "favicons" / self.NAME).write_bytes(b"<svg/>")
        (d / "secret.svg").write_bytes(b"<svg/>")
        self.url = "/myservices/api/v1/favicon/"
        self.anon = TestClient(api.app, client=("192.168.1.51", 50000))
        self.c = TestClient(api.app, client=("192.168.1.50", 50000))
        self.c.post("/myservices/api/v1/login", json={"username": "admin", "password": "un mot de passe long"})

    @staticmethod
    def restore(old):
        server.CFG["cache_dir"], common.AUTH, common.STORE, common.TOKENS = old

    def test_svg_served_sandboxed(self):
        r = self.c.get(self.url + self.NAME)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers["content-type"], "image/svg+xml")
        self.assertIn("sandbox", r.headers["content-security-policy"])
        self.assertEqual(r.headers["x-content-type-options"], "nosniff")

    def test_needs_a_session(self):
        self.assertEqual(self.anon.get(self.url + self.NAME).status_code, 401)

    def test_shared_list_with_every_alias_and_etag(self):
        index = {"app.example.test": {"file": self.NAME, "at": 1, "source": "npm"}, "10.0.0.5:8080": {"file": self.NAME, "at": 1}}
        (self.dir / "favicons" / "index.json").write_text(favicons.json.dumps(index))
        hosts = [{"type": "proxy", "domains": ["App.example.test", "alias.example.test"]}, {"type": "local", "domains": [], "ip": "10.0.0.5", "port": 8080},
                 {"type": "proxy", "domains": ["none.example.test"]}]
        with mock.patch.object(server, "last_collection", return_value={"generated": "g", "hosts": hosts}):
            r = self.c.get("/myservices/api/v1/favicons")
            self.assertEqual(r.status_code, 200)
            self.assertEqual(sorted(r.json()["icons"]), ["10.0.0.5:8080", "alias.example.test", "app.example.test"])
            self.assertEqual(r.json()["icons"]["alias.example.test"]["source"], "npm")
            self.assertEqual(self.c.get("/myservices/api/v1/favicons", headers={"If-None-Match": r.headers["etag"]}).status_code, 304)
        self.assertEqual(tokens.api_route_level("GET", "favicons"), "read")   # LogviewR reads it with a read-only API token
        self.assertEqual(tokens.api_route_level("GET", "favicon/" + self.NAME), "read")
        self.assertIsNone(tokens.api_route_level("PUT", "services/favicon"))

    def h(self):
        return {"X-CSRF-Token": self.c.cookies["ms_csrf"]}

    def test_icon_by_hand(self):
        hosts = [{"type": "proxy", "domains": ["app.example.test"]}]
        url = "/myservices/api/v1/services/favicon"
        with mock.patch.object(server, "last_collection", return_value={"hosts": hosts}):
            r = self.c.put(url, headers=self.h(), json={"key": "app.example.test", "data": "data:image/png;base64," + favicons.base64.b64encode(PNG).decode()})
            self.assertEqual(r.status_code, 200, r.text)
            self.assertEqual(favicons._load(self.dir / "favicons")["app.example.test"]["source"], "manual")
            self.assertEqual(self.c.put(url, headers=self.h(), json={"key": "app.example.test", "data": favicons.base64.b64encode(b"<html>nope</html>").decode()}).status_code, 400)
            self.assertEqual(self.c.put(url, headers=self.h(), json={"key": "app.example.test", "data": "%%%% pas du base64"}).status_code, 400)
            self.assertEqual(self.c.put(url, headers=self.h(), json={"key": "other.example.test", "data": "data:,xxxxxxxx"}).status_code, 404)
            self.assertEqual(self.anon.put(url, json={"key": "app.example.test", "data": "xxxxxxxx"}).status_code, 401)

    def test_reread_of_an_unknown_service(self):
        with mock.patch.object(server, "last_collection", return_value={"hosts": []}):
            self.assertEqual(self.c.post("/myservices/api/v1/services/favicon/reread", headers=self.h(), json={"key": "x.example.test"}).status_code, 404)

    def test_only_a_stored_hash_is_served(self):
        for name in ("index.json", "secret.svg", "0" * 32 + ".svg", "0" * 32 + ".html", "..%2Fsecret.svg"):
            self.assertEqual(self.c.get(self.url + name).status_code, 404, name)


if __name__ == "__main__":
    unittest.main()
