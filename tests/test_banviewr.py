"""BanviewR connector against a fake BanviewR (answers shaped like its zod schemas: shared/fail2ban.ts, shared/api.ts)."""
import re
import sys
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from connectors import TYPES  # noqa: E402
from connectors.banviewr import BanviewR  # noqa: E402
from connectors.base import ConnectorError  # noqa: E402

NOW = time.time()


def iso(ago_s: float) -> str:
    return datetime.fromtimestamp(NOW - ago_s, timezone.utc).isoformat().replace("+00:00", "Z")


def refused(code: str) -> dict:
    """An error of BanviewR: HTTP 200 all the same"""
    return {"success": True, "result": {"ok": False, "code": code, "error": "x"}}


def ok(**fields) -> dict:
    return {"success": True, "result": {"ok": True, **fields}}


GEO = {"country": "nl", "asn": 14061, "org": "Digital<Ocean> LLC"}
SSHD, WEB, IP = "web1/sshd", "web1/nginx-botsearch", "203.0.113.7"


def slot(ago_s: float, jail: str, bans: int) -> dict:
    return {"at": int(NOW - ago_s) // 3600 * 3600, "jail": jail, "bans": bans}


ANSWERS = {
    "/api/health": {"success": True, "result": {"ok": True, "version": "0.33.0", "uptime": 5, "readOnly": True}},
    "/api/all/jails": ok(jails=[{"name": "web1/sshd", "currentlyBanned": 3, "totalBanned": 40, "running": True},
                                {"name": "web1/nginx-botsearch", "currentlyBanned": 1, "running": True}],
                         unreachable=[{"hostId": 2, "name": "nas"}]),
    "/api/all/history?limit=1000": ok(bans=[
        {"ip": "203.0.113.7", "jail": "web1/sshd", "bannedAt": iso(600), "bantime": 600, "failures": 5, "geo": GEO},
        {"ip": "203.0.113.7", "jail": "web1/nginx-botsearch", "bannedAt": iso(3 * 3600), "bantime": 600, "failures": 3, "geo": GEO},
        {"ip": "198.51.100.4", "jail": "web1/sshd", "bannedAt": iso(3 * 86400), "bantime": 600, "failures": 2, "geo": {"country": None, "asn": None, "org": None}},
        {"ip": "<script>", "jail": "web1/sshd", "bannedAt": iso(60), "bantime": 600, "failures": 1, "geo": GEO},
        {"ip": "192.0.2.1", "jail": "web1/sshd", "bannedAt": iso(9 * 86400), "bantime": 600, "failures": 1, "geo": GEO}]),
    "/api/all/threats?hours=24": ok(threats=[
        {"ip": "203.0.113.7", "bans": 2, "jails": ["web1/sshd", "web1/nginx-botsearch"], "firstBanAt": iso(3 * 3600), "lastBanAt": iso(600), "geo": GEO},
        {"ip": "198.51.100.9", "bans": 6, "jails": ["web1/sshd"], "firstBanAt": iso(7200), "lastBanAt": iso(60), "geo": GEO}]),
    "/api/all/threats?hours=168": ok(threats=[{"ip": IP, "bans": 2, "jails": [SSHD, WEB], "firstBanAt": iso(3 * 3600), "lastBanAt": iso(600), "geo": GEO}]),
    "/api/all/stats?days=1": ok(stats={"totalBans": 2, "uniqueIps": 1, "topIps": [], "countries": [], "orgs": [], "slots": [slot(600, SSHD, 1), slot(3 * 3600, WEB, 1)],
                                       "topJails": [{"jail": SSHD, "bans": 1, "failures": 5}, {"jail": WEB, "bans": 1, "failures": 3}]}),
    "/api/all/stats?days=7": ok(stats={"totalBans": 3, "uniqueIps": 2, "topIps": [{"ip": IP, "count": 2, "geo": GEO}, {"ip": "198.51.100.4", "count": 1, "geo": {}}],
                                       "countries": [{"country": "nl", "bans": 2, "ips": 1}], "orgs": [], "topJails": [],
                                       "slots": [slot(600, SSHD, 1), slot(3 * 3600, WEB, 1), slot(3 * 86400, SSHD, 1)]}),
    "/api/all/stats?days=30&slots=false": ok(stats={
        "totalBans": 812, "uniqueIps": 403, "topIps": [], "slots": [], "firstBanAt": 1760000000,
        "countries": [{"country": "cn", "bans": 300, "ips": 120}, {"country": "<b>", "bans": 1, "ips": 1}],
        "places": [{"lat": 1.1, "lon": 2.2, "city": "Shanghai", "country": "CN", "bans": 90, "ips": 40}],
        "orgs": [{"org": "Chinanet<script>", "bans": 200, "ips": 80}],
        "topJails": [{"jail": "web1/sshd", "bans": 700, "failures": 3500}]}),
    "/api/all/alerts": ok(unchecked=[2], alerts=[
        {"kind": "jailsBlind", "level": "danger", "hostId": 1, "count": 7, "names": ["sshd", "npm<b>"], "ips": []},
        {"kind": "cloudflareBanned", "level": "danger", "hostId": 1, "count": 1, "names": ["sshd"], "ips": ["203.0.113.9", "<script>"]},
        {"kind": "firewall", "level": "danger", "hostId": 1, "count": 1, "names": ["sshd"], "ips": []},
        {"kind": "jailsStopped", "level": "warn", "hostId": 9, "count": 1, "names": ["recidive"], "ips": []},
        {"kind": "agentOutdated", "level": "info", "hostId": 1, "count": 1, "names": ["0.50.0"], "ips": []},
        {"kind": "<img>", "level": "warn", "hostId": 1, "count": 1, "names": [], "ips": []}]),
    "/api/hosts": ok(hosts=[{"id": 1, "name": "web1", "status": {"reachable": True}}, {"id": 2, "name": "nas", "status": {"reachable": False}}]),
    "/api/hosts/1/firewall": ok(audit={
        "readable": {"iptables": True, "ipset": True, "nftables": False},
        "jails": [{"jail": "sshd", "banned": 3, "actions": [{"action": "iptables-ipset", "kind": "ipset", "target": "f2b-sshd"}]}],
        "issues": [{"severity": "warning", "kind": "orphan-set", "jail": None, "target": "old-list", "ip": None, "fix": "ipset destroy old-list"},
                   {"severity": "critical", "kind": "ip-missing", "jail": "sshd", "target": "f2b-sshd", "ip": "203.0.113.7", "fix": None}]}),
    "/api/hosts/1/firewall/sets": ok(readable={"ipset": True, "nftables": False, "iptables": True}, sets=[
        {"id": "ipset:f2b-sshd", "source": "ipset", "name": "f2b-sshd", "table": None, "type": "hash:ip", "family": "ipv4", "entries": 3, "chains": ["INPUT"],
         "hooked": True, "allows": False, "owner": {"kind": "fail2ban", "label": "sshd", "blocklistId": None}},
        {"id": "ipset:old-list", "source": "ipset", "name": "old-list", "table": None, "type": "hash:net", "family": "ipv4", "entries": 1200, "chains": [],
         "hooked": False, "allows": False, "owner": {"kind": "other", "label": None, "blocklistId": None}}]),
}


class FakeCtx:
    timeout = 5

    def __init__(self, fail: str | None = None):
        self.calls, self.urls, self.fail = [], [], fail

    def http(self, url, *, headers=None, verify_tls=True, **_):
        path = re.sub(r"&since=[^&]*", "", url.split("3025", 1)[1])   # an older BanviewR ignores it
        self.urls.append(url)
        self.calls.append((path, headers))
        if self.fail:
            raise ConnectorError(self.fail)
        return ANSWERS.get(path) or refused("NOT_FOUND")   # a route this BanviewR does not have: HTTP 200 too

    def cached(self, key, ttl, fn):
        self.calls.append((f"cache:{key}:{ttl}", None))
        return fn()


def conn(ctx: FakeCtx) -> BanviewR:
    return BanviewR({"url": "http://10.0.0.5:3025/", "token": "bvr_test"}, ctx)


class Read(unittest.TestCase):
    def test_registered_and_get_only(self):
        self.assertIs(TYPES["banviewr"], BanviewR)
        ctx = FakeCtx()
        conn(ctx).collect()
        self.assertTrue(all(h == {"Authorization": "Bearer bvr_test"} for p, h in ctx.calls if not p.startswith("cache:")))
        self.assertEqual({p.split("?")[0] for p, _ in ctx.calls if not p.startswith("cache:")},
                         {"/api/health", "/api/all/alerts", "/api/all/jails", "/api/all/history", "/api/all/threats", "/api/all/stats", "/api/hosts", "/api/hosts/1/firewall", "/api/hosts/1/firewall/sets",
                          "/api/all/summary", "/api/all/firewall"})   # asked once to know whether this BanviewR has them; not /all/attempts then
        self.assertIn(("cache:banviewr-banviewr-version:3600", None), ctx.calls)   # the version (bans by domain from 0.54.0) once an hour
        self.assertIn(("cache:banviewr-banviewr-firewall:900", None), ctx.calls)   # the firewall at most every 15 minutes

    def test_same_fields_as_logviewr(self):
        got = conn(FakeCtx()).collect()
        self.assertEqual(got["jails"], ["web1/sshd", "web1/nginx-botsearch"])
        self.assertEqual(got["banned_now"], 4)
        self.assertEqual(got["bans_24h"], 2)   # the bad address and the one older than a day are left out
        self.assertEqual({b["ip"] for b in got["bans"]}, {"203.0.113.7"})
        self.assertEqual(got["stats"]["unique_7d"], 2)   # nine days ago is out of the week
        top = got["stats"]["top_ips"][0]
        self.assertEqual((top["ip"], top["country"], top["asn"], top["org"]), ("203.0.113.7", "NL", "AS14061", "DigitalOcean LLC"))
        self.assertEqual(got["problems"], ["instance « nas » injoignable : ses jails manquent"])

    def test_stats_over_30_days(self):
        w = conn(FakeCtx()).collect()["stats"]["wide"]
        self.assertEqual((w["days"], w["bans"], w["ips"], w["first_ban"]), (30, 812, 403, 1760000000))
        self.assertEqual(w["countries"], [{"country": "CN", "bans": 300, "ips": 120}])   # a bad code is left out
        self.assertEqual(w["orgs"], [{"org": "Chinanetscript", "bans": 200, "ips": 80}])
        self.assertEqual(w["places"], [{"city": "Shanghai", "country": "CN", "bans": 90, "ips": 40}])   # never the coordinates
        self.assertEqual(w["jails"], [{"jail": "web1/sshd", "bans": 700, "failures": 3500}])

    def test_firewall_and_sets(self):
        fw = conn(FakeCtx()).collect()["firewall"]
        self.assertEqual(fw[1], {"host": "nas", "error": "instance injoignable"})
        web = fw[0]
        self.assertEqual(web["readable"], {"iptables": True, "ipset": True, "nftables": False})
        self.assertEqual(web["jails"], [{"jail": "sshd", "banned": 3, "kinds": ["ipset"]}])
        self.assertEqual([(i["severity"], i["kind"], i["ip"]) for i in web["issues"]], [("warning", "orphan-set", None), ("critical", "ip-missing", "203.0.113.7")])
        self.assertEqual([(x["name"], x["entries"], x["hooked"], x["owner"]) for x in web["sets"]], [("f2b-sshd", 3, True, "fail2ban"), ("old-list", 1200, False, "other")])

    def test_alerts(self):
        got = conn(FakeCtx()).collect()
        self.assertNotIn("alerts_error", got)
        self.assertEqual([(a["kind"], a["level"], a["host"], a["count"]) for a in got["alerts"]],   # never `firewall` (already read), an info or an unknown kind
                         [("jailsBlind", "danger", "web1", 7), ("cloudflareBanned", "danger", "web1", 1), ("jailsStopped", "warn", "instance 9", 1)])
        self.assertNotIn("<", "".join(got["alerts"][0]["names"]))
        self.assertEqual(got["alerts"][1]["ips"], ["203.0.113.9"])

    def test_alerts_refused_or_unknown_leave_the_rest(self):
        for error, told in (("HTTP 404", False), ("HTTP 500", True)):
            class Broken(FakeCtx):
                def http(self, url, _error=error, **kw):
                    if "/all/alerts" in url:
                        raise ConnectorError(_error)
                    return super().http(url, **kw)
            with self.subTest(error):
                got = conn(Broken()).collect()
                self.assertNotIn("alerts", got)
                self.assertEqual("alerts_error" in got, told)   # an older BanviewR has no alerts: nothing to say
                self.assertEqual(got["banned_now"], 4)

    def test_firewall_refused_leaves_the_rest(self):
        class Limited(FakeCtx):
            def http(self, url, **kw):
                if "/api/hosts" in url:
                    raise ConnectorError("HTTP 403")
                return super().http(url, **kw)
        got = conn(Limited()).collect()
        self.assertNotIn("firewall", got)
        self.assertIn("portée", got["firewall_error"])
        self.assertEqual(got["banned_now"], 4)

    def test_threat_only_across_jails(self):
        got = conn(FakeCtx()).collect()
        self.assertEqual(got["threat_count"], 1)   # six bans in one jail is fail2ban doing its work, not a new threat
        t = got["threats"][0]
        self.assertEqual((t["key"], t["kind"], t["ips"], t["asn"]), ("ip:203.0.113.7", "ip_escalation", ["203.0.113.7"], "AS14061"))

    def test_version_and_test(self):
        c = conn(FakeCtx())
        self.assertEqual(c.version(), "0.33.0")
        r = c.test()
        self.assertTrue(r.ok, r.message)
        self.assertIn("2 jails", r.message)

    def test_refused_token(self):
        r = conn(FakeCtx(fail="HTTP 401 Unauthorized")).test()
        self.assertFalse(r.ok)
        self.assertIn("jeton refusé", r.message)
        self.assertIn("portée « read »", conn(FakeCtx(fail="HTTP 403")).test().message)

    def test_discover(self):
        self.assertEqual(BanviewR.discover("ghcr.io/erreur32/banviewr", "10.0.0.5", [(3025, 3025)]), {"url": "http://10.0.0.5:3025"})
        self.assertIsNone(BanviewR.discover("ghcr.io/erreur32/banviewr", "10.0.0.5", [(80, 80)]))


def domains(*rows):
    return ok(stats={"domains": list(rows), "withDomain": 10, "unread": 0})


DOM_A = {"domain": "Shop.Example.test", "bans": 9, "ips": 4, "jails": ["web1/npm-4xx", "web1/npm-auth"], "paths": [{"path": "/wp-login.php", "bans": 6}, {"path": "<script>", "bans": 1}],
         "lastBanAt": iso(600), "topIps": [{"ip": "203.0.113.7", "count": 5, "geo": GEO}, {"ip": "bad ip", "count": 1, "geo": GEO}]}


class Domains(unittest.TestCase):
    """BanviewR 0.54.0+: the domain read with each ban (history `domain`) and the aggregate /all/domains over 1, 7 and 30 days"""

    def setUp(self):
        self.old = dict(ANSWERS)
        self.addCleanup(lambda: (ANSWERS.clear(), ANSWERS.update(self.old)))
        ANSWERS["/api/health"] = {"success": True, "result": {"ok": True, "version": "0.54.0"}}
        ANSWERS["/api/all/domains?days=1"] = domains({**DOM_A, "bans": 2, "ips": 1})
        ANSWERS["/api/all/domains?days=7"] = domains(DOM_A, {"domain": "10.0.0.1", "bans": 3, "ips": 3})
        ANSWERS["/api/all/domains?days=30"] = domains({**DOM_A, "bans": 30, "ips": 12}, {"domain": "old.example.test", "bans": 4, "ips": 2, "jails": [], "lastBanAt": iso(20 * 86400)})
        bans = ANSWERS["/api/all/history?limit=1000"]["result"]["bans"]
        ANSWERS["/api/all/history?limit=1000"] = ok(bans=[{**b, "domain": "shop.example.test" if b["jail"].endswith("botsearch") else ""} for b in bans])

    def test_bans_by_domain(self):
        st = conn(FakeCtx()).collect()["stats"]
        self.assertEqual(st["domains_by"], "banviewr")
        shop, old = st["by_domain"]
        self.assertEqual((shop["domain"], shop["hits"], shop["ips"], shop["bans_1d"], shop["bans_7d"], shop["bans_30d"]), ("shop.example.test", 9, 4, 2, 9, 30))
        self.assertEqual(shop["paths"], [{"path": "/wp-login.php", "bans": 6}, {"path": "script", "bans": 1}])   # third-party text cleaned
        self.assertEqual(shop["top_ips"], [{"ip": "203.0.113.7", "count": 5, "country": "NL"}])   # an address that is not one is dropped
        self.assertEqual((old["domain"], old["hits"], old.get("bans_7d")), ("old.example.test", 0, None))   # only in the 30-day window
        self.assertNotIn("10.0.0.1", [d["domain"] for d in st["by_domain"]])   # an address is never a domain

    def test_domains_of_the_most_banned_addresses(self):
        st = conn(FakeCtx()).collect()["stats"]
        w = next(w for w in st["top_ips"] if w["ip"] == "203.0.113.7")
        self.assertEqual(w["domains"], [{"domain": "shop.example.test", "hits": 1}])

    def test_older_banviewr_leaves_them_to_logviewr(self):
        ANSWERS["/api/health"] = {"success": True, "result": {"ok": True, "version": "0.53.9"}}
        ctx = FakeCtx()
        st = conn(ctx).collect()["stats"]
        self.assertNotIn("domains_by", st)
        self.assertFalse(any(p.startswith("/api/all/domains") for p, _ in ctx.calls))

    def test_logviewr_does_not_overwrite(self):
        from connectors import logviewr
        rows = [{"connector": "banviewr", "ok": True, "stats": {"top_ips": [{"ip": "203.0.113.7"}], "by_domain": [{"domain": "a.test"}], "domains_by": "banviewr"}}]

        class Lv:
            type = "logviewr"

            def search_ip(self, ip):
                raise AssertionError("LogviewR must not be asked")
        logviewr.add_log_domains(rows, [Lv()])
        self.assertEqual(rows[0]["stats"]["by_domain"], [{"domain": "a.test"}])


class Answers(unittest.TestCase):
    """Tests that change the answers of the fake BanviewR, put back after each"""

    def setUp(self):
        old = dict(ANSWERS)
        self.addCleanup(lambda: (ANSWERS.clear(), ANSWERS.update(old)))


class Totals(Answers):
    """The history stops at 1000 rows: every total comes from /all/stats"""

    def setUp(self):
        super().setUp()
        # 1339 bans in the week, one every 450 s; the history gives the latest 1000 only (5.2 days)
        bans = [{"ip": f"10.1.{i % 400 // 250}.{i % 400 % 250 + 1}", "jail": SSHD, "bannedAt": iso(i * 450 + 5), "failures": 5, "geo": GEO} for i in range(1339)]
        for i in (10, 20):
            bans[i]["ip"] = "10.9.9.9"   # all its bans are in the history
        day = [b for i, b in enumerate(bans) if i * 450 + 5 < 86400]
        slots = [slot(i * 450 + 5, SSHD, 1) for i in range(1339)]
        ANSWERS["/api/all/history?limit=1000"] = ok(bans=bans[:1000])
        ANSWERS["/api/all/stats?days=7"] = ok(stats={"totalBans": 1339, "uniqueIps": 401, "topIps": [{"ip": "10.1.0.1", "count": 4, "geo": GEO}, {"ip": "10.9.9.9", "count": 2, "geo": GEO}],
                                                     "countries": [{"country": "nl", "bans": 1339, "ips": 401}], "orgs": [{"org": "Ocean<b>", "bans": 1339, "ips": 401}],
                                                     "topJails": [{"jail": SSHD, "bans": 1339, "failures": 6695}], "slots": slots})
        ANSWERS["/api/all/stats?days=1"] = ok(stats={"totalBans": len(day), "uniqueIps": len(day), "topIps": [], "countries": [], "orgs": [], "slots": slots[:len(day)],
                                                     "topJails": [{"jail": SSHD, "bans": len(day), "failures": 5 * len(day)}]})
        ANSWERS["/api/all/threats?hours=168"] = ok(threats=[{"ip": f"10.1.0.{i + 1}", "bans": 4, "jails": [SSHD], "firstBanAt": iso(6 * 86400), "lastBanAt": iso(i * 450 + 5), "geo": GEO} for i in range(100)])
        self.day = len(day)

    def test_more_than_1000_bans_in_the_week(self):
        got = conn(FakeCtx()).collect()
        st = got["stats"]
        self.assertEqual((sum(st["days"]), st["unique_7d"]), (1339, 401))   # the page adds the bars up: they hold the whole week
        self.assertTrue(all(150 < n < 230 for n in st["days"]), st["days"])   # the oldest days too
        self.assertEqual((got["bans_24h"], sum(st["hours"]), st["unique_1d"], st["failures_1d"]), (self.day, self.day, self.day, 5 * self.day))
        self.assertEqual(st["by_jail"], [{"jail": SSHD, "d1": self.day, "d7": 1339}])
        self.assertEqual((st["week"]["days"], st["week"]["bans"], st["week"]["countries"][0]["bans"], st["week"]["orgs"][0]["org"]), (7, 1339, 1339, "Oceanb"))
        self.assertEqual((st["repeat"], st["repeat_min"]), (100, True))   # BanviewR names a hundred at most

    def test_failures_only_when_every_ban_was_read(self):
        top = {w["ip"]: w for w in conn(FakeCtx()).collect()["stats"]["top_ips"]}
        self.assertEqual((top["10.1.0.1"]["bans"], top["10.1.0.1"]["failures"]), (4, 0))   # three of its four bans are in the history
        self.assertEqual((top["10.9.9.9"]["bans"], top["10.9.9.9"]["failures"]), (2, 10))

    def test_history_asked_for_the_week_only(self):
        ctx = FakeCtx()
        conn(ctx).collect()
        asked = next(u for u in ctx.urls if "/all/history" in u).split("since=")[1]
        self.assertNotIn("+", asked)   # a + in an address is a space
        self.assertAlmostEqual(datetime.fromisoformat(unquote(asked)).timestamp(), time.time() - 7 * 86400, delta=10)


class Refused(Answers):
    def test_errors_come_in_http_200(self):
        for code, told in (("UNAUTHORIZED", "jeton refusé"), ("FORBIDDEN", "portée « read »"), ("RATE_LIMITED", "RATE_LIMITED")):
            with self.subTest(code):
                ANSWERS["/api/all/jails"] = refused(code)
                r = conn(FakeCtx()).test()
                self.assertFalse(r.ok)   # never « 0 ban »
                self.assertIn(told, r.message)

    def test_older_banviewr_says_nothing(self):
        del ANSWERS["/api/all/alerts"]
        got = conn(FakeCtx()).collect()
        self.assertFalse({"alerts", "alerts_error", "summary", "summary_error", "attempts"} & set(got))
        self.assertEqual(got["firewall"][0]["jails"][0]["jail"], "sshd")   # read on the instance, as before


class NewRoutes(Answers):
    """The routes that come after BanviewR 0.74.1"""

    def setUp(self):
        super().setUp()
        ANSWERS["/api/all/summary"] = ok(summary={
            "at": iso(0), "day": {"bans": 12, "uniqueIps": 9, "previousBans": 6, "change": 100}, "week": {"bans": 70, "uniqueIps": 40, "previousBans": None, "change": None},
            "levels": {"info": 7, "low": 2, "medium": 0, "high": 0, "critical": 0}, "verdict": "rising", "lastBan": None, "bannedNow": 4, "jails": {"running": 2, "total": 3},
            "hosts": [{"hostId": 1, "name": "web1", "answers": True, "bannedNow": 4, "jails": {"running": 2, "total": 3}, "dayBans": 12, "weekBans": 70, "lastBanAt": iso(600), "agent": None},
                      {"hostId": 2, "name": "nas", "answers": False, "bannedNow": None, "jails": None, "dayBans": 0, "weekBans": 0, "lastBanAt": None, "agent": {"online": False, "version": None}}],
            "unreachable": [{"hostId": 2, "name": "nas"}]})
        ANSWERS["/api/all/attempts"] = ok(attempts=[{"hostId": 1, "jail": SSHD, "ip": IP, "count": 4, "maxretry": 5, "findtime": 600, "last": int(NOW * 1000)},
                                                    {"hostId": 1, "jail": SSHD, "ip": "<script>", "count": 4, "maxretry": 5, "findtime": 600, "last": 0}],
                                          geo={IP: GEO}, unreadable=[{"hostId": 3, "name": "vps"}], unreachable=[{"hostId": 2, "name": "nas"}])

    def test_summary(self):
        s = conn(FakeCtx()).collect()["summary"]
        self.assertEqual((s["verdict"], s["day"]["change"], s["week"]["previous"], s["week"]["change"]), ("rising", 100, None, None))
        web, nas = s["hosts"]
        self.assertEqual((web["name"], web["answers"], web["banned_now"], web["bans_7d"], web["agent"]), ("web1", True, 4, 70, None))
        self.assertEqual((nas["answers"], nas["banned_now"], nas["jails"], nas["last_ban"], nas["agent"]), (False, None, None, None, {"online": False, "version": None}))

    def test_unknown_verdict_is_left_out(self):
        ANSWERS["/api/all/summary"] = ok(summary={"verdict": "<b>", "hosts": "no", "levels": None})
        s = conn(FakeCtx()).collect()["summary"]
        self.assertEqual((s["verdict"], s["hosts"], s["levels"]["high"]), (None, [], 0))

    def test_attempts(self):
        got = conn(FakeCtx()).collect()
        self.assertEqual(len(got["attempts"]), 1)   # what is not an address is dropped
        a = got["attempts"][0]
        self.assertEqual((a["ip"], a["jail"], a["count"], a["max"], a["org"]), (IP, SSHD, 4, 5, "DigitalOcean LLC"))
        self.assertAlmostEqual(a["last"], NOW, delta=1)   # seconds, as everywhere here
        self.assertEqual(got["attempts_unread"], ["vps", "nas"])

    def test_failed_attempts_leave_the_rest(self):
        ANSWERS["/api/all/attempts"] = refused("RATE_LIMITED")
        got = conn(FakeCtx()).collect()
        self.assertIn("RATE_LIMITED", got["summary_error"])
        self.assertEqual((got["summary"]["verdict"], got["banned_now"]), ("rising", 4))

    def test_kept_audit_in_one_call(self):
        audit = {**ANSWERS["/api/hosts/1/firewall"]["result"]["audit"], "issues": []}
        ANSWERS["/api/all/firewall"] = ok(firewalls=[{"hostId": 1, "name": "web1", "checkedAt": iso(900), "audit": audit}])
        ctx = FakeCtx()
        web = conn(ctx).collect()["firewall"][0]
        self.assertEqual((web["issues"], len(web["sets"])), ([], 2))
        self.assertAlmostEqual(web["checked_at"], NOW - 900, delta=1)
        asked = [p for p, _ in ctx.calls]
        self.assertNotIn("/api/hosts/1/firewall", asked)
        self.assertIn("/api/hosts/1/firewall/sets", asked)   # the sets have no route of their own for all

    def test_no_audit_kept_yet_asks_the_instance(self):
        ANSWERS["/api/all/firewall"] = ok(firewalls=[{"hostId": 1, "name": "web1", "checkedAt": None, "audit": None}])
        web = conn(FakeCtx()).collect()["firewall"][0]
        self.assertEqual((len(web["issues"]), web["checked_at"]), (2, None))

    def test_alert_date_and_link(self):
        paths = ("/instances?check=1", "//evil.example", "/\\evil.example", "https://evil.example", "/a\nb", "javascript:x", None)
        ANSWERS["/api/all/alerts"] = ok(reserved=3, unchecked=[], alerts=[
            {"kind": "jailsBlind", "level": "danger", "hostId": 1, "count": 1, "names": ["sshd"], "ips": [], "since": iso(3600), "path": p} for p in paths])
        got = conn(FakeCtx()).collect()
        self.assertEqual([a["path"] for a in got["alerts"]], ["/instances?check=1"] + [None] * 6)
        self.assertAlmostEqual(got["alerts"][0]["since"], NOW - 3600, delta=1)
        self.assertEqual(got["alerts_reserved"], 3)


if __name__ == "__main__":
    unittest.main()
