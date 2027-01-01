"""BanviewR connector against a fake BanviewR (answers shaped like its zod schemas: shared/fail2ban.ts, shared/api.ts)."""
import sys
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from connectors import TYPES  # noqa: E402
from connectors.banviewr import BanviewR  # noqa: E402
from connectors.base import ConnectorError  # noqa: E402

NOW = time.time()


def iso(ago_s: float) -> str:
    return datetime.fromtimestamp(NOW - ago_s, timezone.utc).isoformat().replace("+00:00", "Z")


def ok(**fields) -> dict:
    return {"success": True, "result": {"ok": True, **fields}}


GEO = {"country": "nl", "asn": 14061, "org": "Digital<Ocean> LLC"}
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
        self.calls, self.fail = [], fail

    def http(self, url, *, headers=None, verify_tls=True, **_):
        path = url.split("3025", 1)[1]
        self.calls.append((path, headers))
        if self.fail:
            raise ConnectorError(self.fail)
        return ANSWERS[path]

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
                         {"/api/health", "/api/all/alerts", "/api/all/jails", "/api/all/history", "/api/all/threats", "/api/all/stats", "/api/hosts", "/api/hosts/1/firewall", "/api/hosts/1/firewall/sets"})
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


if __name__ == "__main__":
    unittest.main()
