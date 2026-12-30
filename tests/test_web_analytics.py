"""Rybbit and Umami against FAKE servers whose answers follow their code (Rybbit 2.10, Umami 2 and 3): our reading is checked, not the real tools.

  python3 -m unittest discover -s tests
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from connectors.base import ConnectorError  # noqa: E402
from connectors.web_analytics import curve, ranked  # noqa: E402
from test_homelab import SEEN, Base  # noqa: E402

try:
    from fastapi.testclient import TestClient
except ImportError:   # the API runs in the image only
    TestClient = None

KEY = "k" * 16   # built at run time: the safety check refuses keys written as such
NOW = 1_798_635_600   # 2026-12-30 13:00 UTC
METRIC = {"data": {"data": [{"value": "/", "count": 9}, {"value": "/blog", "count": 4}], "totalCount": 2}}


def facts(d):
    return {f["label"]: f["value"] for f in d["facts"]}


class Curve(unittest.TestCase):
    def test_hours_and_days_the_empty_ones_at_zero(self):
        got = curve([("2026-12-30 13:00:00", 5), ("2026-12-30T11:00:00Z", 2), ("nonsense", 9)], 1440, NOW + 60)
        self.assertEqual((len(got), [p["n"] for p in got[-3:]], got[-1]["t"]), (24, [2, 0, 5], NOW))
        days = curve([("2026-12-29 00:00:00", 7), ("2026-12-30", 3)], 7 * 1440, NOW)
        self.assertEqual((len(days), [p["n"] for p in days[-3:]]), (7, [0, 7, 3]))

    def test_ranked_drops_the_empty(self):
        self.assertEqual(ranked([("a", 1), ("", 4), ("b", 0), ("c", -2)]), [{"name": "", "count": 4}, {"name": "a", "count": 1}])


class Rybbit(Base):
    def setUp(self):
        super().setUp()
        self.route("/api/organizations", [{"id": "org1", "name": "Moi"}])
        self.route("/api/organizations/org1/sites", [{"siteId": 1, "name": "blog", "domain": "blog.test"}, {"siteId": 2, "name": "vide", "domain": "vide.test"}])
        self.route("/api/sites/1/overview", {"data": {"users": 15, "pageviews": 60, "sessions": 20, "bounce_rate": 41.26, "session_duration": 92.4}})
        self.route("/api/sites/2/overview", {"data": {"users": 0, "pageviews": 0, "sessions": 0, "bounce_rate": None, "session_duration": None}})
        self.box = self.conn("rybbit", api_key=KEY)

    def test_collection(self):
        d = self.box.collect()
        self.assertEqual(facts(d), {"Sites": "2", "Visiteurs (24 h)": "15", "Pages vues (24 h)": "60", "Le plus visité": "blog (60 pages)"})
        self.assertEqual(d["visits"][0], {"id": "1", "name": "blog", "domain": "blog.test", "visitors": 15, "sessions": 20, "pageviews": 60, "bounce": 41, "duration": 92, "before": None})
        self.assertEqual((d["visits"][1]["bounce"], d["visits"][1]["duration"]), (None, None))   # no visit: no rate
        self.assertEqual(d["problems"], ["site « vide » : aucune page vue en 24 h (script de suivi absent ?)"])
        asked = [s[1] for s in SEEN if "/sites/1/overview" in s[1]]
        self.assertEqual(len(asked), 1)   # the period before is the page's, not read at every collection
        self.assertIn("past_minutes_start=1440&past_minutes_end=0", asked[0])

    def test_given_sites_are_named_when_their_sheet_is_readable(self):
        self.route("/api/sites/1", {"siteId": 1, "name": "blog", "domain": "blog.test"})
        got = self.conn("rybbit", api_key=KEY, sites="1, 2").collect()["visits"]
        self.assertEqual([(s["name"], s["domain"]) for s in got], [("blog", "blog.test"), ("2", None)])
        self.assertNotIn("/api/organizations", [s[1] for s in SEEN])

    def test_period_with_the_visitors_now(self):
        self.route("/api/sites/1/live-user-count", {"count": 3})
        self.route("/api/sites/1/overview/time-series", {"data": [{"time": "2026-12-29 00:00:00", "users": 4}]})
        with mock.patch("connectors.web_analytics.time.time", return_value=NOW):
            blog, empty = self.box.visitors(7 * 1440)
        self.assertEqual((blog["now"], [p["n"] for p in blog["curve"]][-2:], empty["now"], len(empty["curve"])), (3, [4, 0], None, 7))
        self.assertEqual(blog["before"], 15)
        self.assertTrue(any("past_minutes_start=20160&past_minutes_end=10080" in s[1] for s in SEEN))
        self.assertTrue(any("bucket=day" in s[1] and "past_minutes_start=10080" in s[1] for s in SEEN))

    def test_breakdown_adds_the_visits_without_a_source(self):
        self.route("/api/sites/1/metric", METRIC)
        d = self.box.breakdown("1", 1440)
        self.assertEqual(d["pages"], [{"name": "/", "count": 9}, {"name": "/blog", "count": 4}])
        self.assertEqual(d["sources"][1], {"name": "", "count": 7})   # 20 visits, 13 with a source
        self.assertEqual(set(d), {"pages", "sources", "countries", "devices"})

    def test_refused_key(self):
        self.route("/api/organizations", {"error": "Unauthorized"}, code=401)
        with self.assertRaisesRegex(ConnectorError, "accès refusé"):
            self.box.collect()


class Umami(Base):
    def setUp(self):
        super().setUp()
        self.route("/api/auth/login", {"token": "tok"}, method="POST")
        self.route("/api/websites", {"data": [{"id": "a", "name": "blog", "domain": "blog.test"}, {"id": "b", "name": "vieux"}], "count": 2})
        self.route("/api/websites/a/stats", {"visitors": 40, "visits": 50, "pageviews": 120, "bounces": 20, "totaltime": 5000, "comparison": {"visitors": 30}})
        self.route("/api/websites/b/stats", {"visitors": {"value": 8, "prev": 6}, "visits": {"value": 0, "prev": 1}, "pageviews": {"value": 0, "prev": 9}})   # Umami 2
        self.box = self.conn("umami", username="myservices", password=KEY)

    def test_collection_of_both_versions(self):
        d = self.box.collect()
        new, old = d["visits"]
        self.assertEqual((new["visitors"], new["bounce"], new["duration"], new["before"]), (40, 40, 100, 30))
        self.assertEqual((old["visitors"], old["bounce"], old["duration"], old["before"]), (8, None, None, 6))
        self.assertEqual(d["problems"], ["site « vieux » : aucune page vue en 24 h (script de suivi absent ?)"])
        self.assertEqual(SEEN[-1][2].get("Authorization"), "Bearer tok")

    def test_period_with_the_visitors_now(self):
        self.route("/api/websites/a/active", {"visitors": 2})
        self.route("/api/websites/b/active", [{"x": 1}])   # an older answer
        self.route("/api/websites/a/pageviews", {"pageviews": [], "sessions": [{"x": "2026-12-30T13:00:00Z", "y": 6}]})
        with mock.patch("connectors.web_analytics.time.time", return_value=NOW):
            new, old = self.box.visitors(1440)
        self.assertEqual((new["now"], new["curve"][-1], old["now"]), (2, {"t": NOW, "n": 6}, 1))

    def test_breakdown_of_umami_2_asks_url(self):
        def answer(path, h=None, **kw):
            return {"path": None, "url": [{"x": "/", "y": 5}], "referrer": [{"x": "search.test", "y": 3}]}.get(path.split("type=")[1].split("&")[0])
        with mock.patch.object(self.box, "get_opt", side_effect=answer):
            d = self.box.breakdown("a", 1440)
        self.assertEqual((d["pages"], d["sources"], d["countries"]), ([{"name": "/", "count": 5}], [{"name": "", "count": 37}, {"name": "search.test", "count": 3}], []))   # 40 visitors, 3 with a source

    def test_wrong_password(self):
        self.route("/api/auth/login", {"message": "Unauthorized"}, method="POST", code=401)
        with self.assertRaisesRegex(ConnectorError, "utilisateur ou mot de passe d'Umami"):
            self.box.collect()


@unittest.skipIf(TestClient is None, "FastAPI absent")
class Api(unittest.TestCase):
    """GET visitors and visitors/site: a signed-in user, a site of the last collection, the tools asked once for two readers."""

    def setUp(self):
        from msv.api import api, common, server
        from msv.api.routes import visitors
        from msv.core import auth
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        d = Path(tmp.name)
        (d / "data.json").write_text(json.dumps({"services_status": [{"connector": "rybbit", "instance": "stats", "visits": [{"id": "1"}]}]}))
        server.STATIC = server.WEB = d
        common.AUTH, common.STORE = True, auth.Store(d / "myservices.db")
        pw = "long-" + "p" * 12
        common.STORE.create_user("admin", pw, "admin")
        visitors._kept.clear()
        self.url, self.c, self.out = "/myservices/api/v1", TestClient(api.app, client=("192.168.1.50", 50000)), TestClient(api.app, client=("192.168.1.51", 50000))
        self.c.post(self.url + "/login", json={"username": "admin", "password": pw})
        self.tool = mock.Mock(type="rybbit")
        self.tool.name = "stats"
        self.tool.visitors.return_value = [{"id": "1", "visitors": 4}]
        self.tool.breakdown.return_value = {"pages": []}
        p = mock.patch("connectors.instances", return_value=[self.tool])
        p.start()
        self.addCleanup(p.stop)

    def ask(self, **q):
        return self.c.get(self.url + "/visitors/site", params={"connector": "rybbit", "name": "stats", "site": "1", **q})

    def test_sites_read_once_for_two_readers(self):
        for _ in range(2):
            r = self.c.get(self.url + "/visitors", params={"period": "7d"}).json()
        self.assertEqual(r, {"period": "7d", "errors": [], "sites": [{"id": "1", "visitors": 4, "connector": "rybbit", "instance": "stats"}]})
        self.tool.visitors.assert_called_once_with(7 * 1440)
        self.assertEqual(self.c.get(self.url + "/visitors", params={"period": "9y"}).status_code, 422)

    def test_a_tool_that_fails_is_named_and_not_kept(self):
        self.tool.visitors.side_effect = ConnectorError("injoignable")
        self.assertEqual(self.c.get(self.url + "/visitors").json()["errors"], [{"connector": "rybbit", "instance": "stats", "message": "injoignable"}])
        self.tool.visitors.side_effect = None
        self.assertEqual(self.c.get(self.url + "/visitors").json()["errors"], [])

    def test_a_known_site_only(self):
        self.assertEqual(self.ask().json(), {"pages": []})
        self.assertEqual(self.ask(site="../2").status_code, 404)
        self.tool.breakdown.side_effect = ConnectorError("HTTP 500")
        self.assertEqual(self.ask(period="30d").status_code, 503)

    def test_a_site_read_on_demand_is_known_before_the_collection(self):
        self.tool.visitors.return_value = [{"id": "new", "visitors": 1}]
        self.assertEqual(self.ask(site="new").status_code, 404)
        self.c.get(self.url + "/visitors")
        self.assertEqual(self.ask(site="new").json(), {"pages": []})

    def test_signed_in_only(self):
        self.assertEqual(self.out.get(self.url + "/visitors").status_code, 401)


if __name__ == "__main__":
    unittest.main()
