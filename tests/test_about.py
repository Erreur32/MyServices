"""about.py : comparaison de versions, dernière version GitHub (réponse simulée, cache 6 h), journal des changements."""
import io
import json
import os
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.core import about  # noqa: E402

RELEASE = {"tag_name": "v0.9.4", "name": "0.9.4", "html_url": "https://github.com/Erreur32/MyServices/releases/tag/v0.9.4", "published_at": "2026-10-12T08:00:00Z", "body": "Notes", "prerelease": False}


class Answer(io.BytesIO):
    """A web answer: a body and headers (ghcr.io gives the digest of an image there)."""
    def __init__(self, body: bytes = b"", digest: str | None = None):
        super().__init__(body)
        self.headers = {"docker-content-digest": digest} if digest else {}


class Fake:
    def __init__(self, body=RELEASE, fail=False):
        self.body, self.fail, self.calls = body, fail, 0

    def __call__(self, req, timeout=0):
        self.calls += 1
        if self.fail:
            raise OSError("hors ligne")
        return Answer(json.dumps(self.body).encode())


class Registry(Fake):
    """GitHub, plus a ghcr.io holding these image tags: {tag: digest}. A tag it does not hold answers 404."""
    def __init__(self, digests: dict[str, str]):
        super().__init__()
        self.digests = digests

    def __call__(self, req, timeout=0):
        parts = urlsplit(req.full_url)
        if parts.hostname != "ghcr.io":
            return super().__call__(req, timeout)
        if parts.path == "/token":
            return Answer(b'{"token": "anonymous"}')
        tag = parts.path.rsplit("/", 1)[1]
        if tag not in self.digests:
            raise urllib.error.HTTPError(req.full_url, 404, "not found", {}, None)
        return Answer(digest=self.digests[tag])


class Versions(unittest.TestCase):
    def test_version_de_l_image(self):
        self.assertEqual(about.core_version("v0.9.3-0123456789abcdef0123456789abcdef01234567"), "0.9.3")
        self.assertEqual(about.core_version("v2.0.0-rc.1-abcdef1"), "2.0.0-rc.1")
        self.assertEqual(about.core_version("0.9.3"), "0.9.3")
        self.assertIsNone(about.core_version("dev"))
        self.assertIsNone(about.core_version("main-0123456789abcdef"))
        self.assertTrue(about.newer("v0.9.4", "v0.9.3-0123456789abcdef0123456789abcdef01234567"))
        self.assertFalse(about.newer("v0.9.3", "v0.9.3-0123456789abcdef0123456789abcdef01234567"))

    def test_version_prevue(self):
        self.assertEqual(about.planned("## Unreleased (next)\n- x\n\n## v0.9.3 (2026-10-11)\n"), "0.9.4")
        self.assertEqual(about.planned("## Unreleased\n\n## v0.9.9 (d)\n## v0.9.8 (d)\n"), "0.9.10")
        self.assertIsNone(about.planned("## v0.9.3 (2026-10-11)\n"))          # rien en cours : pas de version prévue
        self.assertIsNone(about.planned("## Unreleased\n"))                     # pas de version publiée de référence

    def test_prod_version_is_read_from_the_container_of_the_published_image(self):
        svc = lambda image, v: {"service": {"kind": "docker", "image": image, "version": v}}
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "data.json"
            f.write_text(json.dumps({"hosts": [svc("ghcr.io/erreur32/myservices:latest", "0.29.0"), svc("adguard/adguardhome:latest", "9.9.9"),
                                               svc("ghcr.io/erreur32/myservices:latest", "0.28.1"), {"service": None}]}))
            self.assertEqual(about.prod_version(f), "0.29.0")                    # only the project's image, the highest version
            f.write_text(json.dumps({"hosts": [svc("nginx:latest", "1.0.0")]}))
            os.utime(f, (1, 1))                                                  # another modification time: read again
            self.assertIsNone(about.prod_version(f))
            self.assertIsNone(about.prod_version(Path(d) / "absent.json"))

    def test_released_is_the_last_published_version_of_the_changelog(self):
        self.assertEqual(about.released("## Unreleased\n\n## v0.10.1 (2026-10-11)\n## v0.10.0 (d)\n"), "0.10.1")
        self.assertEqual(about.released("## v0.9.3 (2026-10-11)\n"), "0.9.3")
        self.assertIsNone(about.released("## Unreleased\n"))
        self.assertIsNone(about.released(""))

    def test_comparaison(self):
        self.assertTrue(about.newer("v0.9.4", "0.9.3"))
        self.assertFalse(about.newer("v0.9.3", "0.9.3"))
        self.assertFalse(about.newer("v0.9.3", "0.9.4"))        # version locale en avance : pas « plus ancienne que la dernière »
        self.assertTrue(about.newer("0.10.0", "0.9.9"))         # 10 > 9, pas une comparaison de texte
        self.assertTrue(about.newer("1.0.0", "1.0.0-rc.1"))      # la finale suit sa préversion
        self.assertFalse(about.newer("v1.0.0", "dev"))           # image locale : rien à comparer
        self.assertFalse(about.newer(None, "0.9.3"))


class Latest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.d = Path(self.tmp.name)

    def test_lit_puis_garde_six_heures(self):
        f = Fake()
        r = about.latest(self.d, opener=f, now=1000.0)
        self.assertEqual((r["release"]["tag"], r["error"], r["cached"]), ("v0.9.4", None, False))
        about.latest(self.d, opener=f, now=1000.0 + 3600)
        self.assertEqual(f.calls, 1)                              # dans les 6 h : pas de nouvelle requête
        about.latest(self.d, opener=f, now=1000.0 + 7 * 3600)
        self.assertEqual(f.calls, 2)
        about.latest(self.d, force=True, opener=f, now=1000.0 + 7 * 3600 + 1)
        self.assertEqual(f.calls, 3)                              # « Vérifier maintenant »

    def test_hors_ligne_garde_la_derniere_reponse(self):
        about.latest(self.d, opener=Fake(), now=1000.0)
        r = about.latest(self.d, force=True, opener=Fake(fail=True), now=2000.0)
        self.assertEqual((r["release"]["tag"], r["cached"]), ("v0.9.4", True))
        self.assertIn("injoignable", r["error"])
        first = about.latest(Path(self.tmp.name) / "autre", opener=Fake(fail=True))
        self.assertIsNone(first["release"])                       # jamais joint : rien à montrer, pas d'exception

    def test_verification_coupee(self):
        f = Fake()
        r = about.latest(self.d, enabled=False, opener=f)
        self.assertEqual((f.calls, r["enabled"]), (0, False))

    def test_kept_answer_older_than_installed_is_checked_again(self):
        f = Fake()
        about.latest(self.d, opener=f, now=1000.0, current="v0.9.4")
        self.assertEqual(f.calls, 1)
        about.latest(self.d, opener=f, now=1000.0 + 60, current="v0.9.4")
        self.assertEqual(f.calls, 1)                              # same version: the 6 h cache holds
        about.latest(self.d, opener=f, now=1000.0 + 120, current="v0.9.5")
        self.assertEqual(f.calls, 3)                              # installed newer than the kept v0.9.4: asked again at once (release, then the tags)

    def test_release_older_than_installed_falls_back_to_the_tags(self):
        class Gh(Fake):
            def __call__(self, req, timeout=0):
                self.calls += 1
                url = req.full_url
                return io.BytesIO(json.dumps([{"name": "v0.9.5"}, {"name": "v0.9.5-rc.1"}, {"name": "v0.9.4"}, {"name": "x"}] if url.endswith("per_page=30") else RELEASE).encode())
        r = about.latest(self.d, opener=Gh(), now=1000.0, current="v0.9.5")
        self.assertEqual((r["release"]["tag"], r["release"]["published"], r["release"].get("from_tag")), ("v0.9.5", None, True))
        self.assertFalse(about.newer(r["release"]["tag"], "v0.9.5"))   # installed = latest: no update announced
        tagless = about.latest(Path(self.tmp.name) / "b", opener=Fake(), now=1000.0, current="v0.9.3")
        self.assertEqual(tagless["release"]["tag"], "v0.9.4")           # a release newer than the installed version is used as it is

    def test_tags_unreachable_keeps_the_release(self):
        class Half(Fake):
            def __call__(self, req, timeout=0):
                if req.full_url.endswith("per_page=30"):
                    raise OSError("limite")
                return super().__call__(req, timeout)
        r = about.latest(self.d, opener=Half(), now=1000.0, current="v0.9.5")
        self.assertEqual(r["release"]["tag"], "v0.9.4")

    def test_release_without_its_image_is_not_announced_yet(self):
        g = Registry({"latest": "sha256:old"})                            # tag pushed, image still building
        r = about.latest(self.d, opener=g, now=1000.0, current="v0.9.3")
        self.assertTrue(r["release"]["image_pending"])
        self.assertIsNone(about.offered(r["release"]))
        self.assertFalse(about.cached(self.d, "v0.9.3")["available"])
        about.latest(self.d, opener=g, now=1000.0 + 300, current="v0.9.3")
        self.assertEqual(g.calls, 1)                                      # within 10 min: kept
        g.digests = {"0.9.4": "sha256:new", "latest": "sha256:new"}      # the image tag has no « v »
        r = about.latest(self.d, opener=g, now=1000.0 + 601, current="v0.9.3")
        self.assertNotIn("image_pending", r["release"])
        self.assertTrue(about.cached(self.d, "v0.9.3")["available"])     # asked again after 10 min, not 6 h: the image is there

    def test_release_is_announced_only_once_latest_points_to_it(self):
        g = Registry({"0.9.4": "sha256:new", "latest": "sha256:old"})     # the release is out, the last CI job has not moved `latest` yet
        about.latest(self.d, opener=g, now=1000.0, current="v0.9.3")
        self.assertFalse(about.cached(self.d, "v0.9.3")["available"])    # docker compose pull would bring the old version back
        g.digests["latest"] = "sha256:new"
        about.latest(self.d, opener=g, now=1000.0 + 601, current="v0.9.3")
        self.assertTrue(about.cached(self.d, "v0.9.3")["available"])     # asked again after 10 min

    def test_ghcr_unreachable_never_hides_a_release(self):
        class Down(Fake):
            def __call__(self, req, timeout=0):
                if urlsplit(req.full_url).hostname == "ghcr.io":
                    raise OSError("ghcr.io hors ligne")
                return super().__call__(req, timeout)
        r = about.latest(self.d, opener=Down(), now=1000.0, current="v0.9.3")
        self.assertEqual(about.offered(r["release"]), "v0.9.4")

    def test_cached_reads_without_asking(self):
        self.assertFalse(about.cached(self.d, "v0.9.3")["available"])   # never checked: nothing to announce
        about.latest(self.d, opener=Fake(), now=1000.0)
        self.assertEqual(about.cached(self.d, "v0.9.3"), {"available": True, "tag": "v0.9.4", "url": RELEASE["html_url"]})
        self.assertFalse(about.cached(self.d, "v0.9.4")["available"])
        self.assertFalse(about.cached(self.d, "dev")["available"])                # a dev image is never « behind »

    def test_journal(self):
        p = self.d / "CHANGELOG.md"
        p.write_text("# Changelog\n\n## v0.9.3\n- x\n", encoding="utf-8")
        self.assertIn("v0.9.3", about.changelog(p))
        self.assertEqual(about.changelog(self.d / "absent.md"), "")


if __name__ == "__main__":
    unittest.main()
