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
                         {"/api/all/jails", "/api/all/history", "/api/all/threats", "/api/all/stats", "/api/hosts", "/api/hosts/1/firewall", "/api/hosts/1/firewall/sets"})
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
        self.assertEqual(got["problems"], ["instance « nas » injoignable : ses prisons manquent"])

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
        self.assertIn("2 prisons", r.message)

    def test_refused_token(self):
        r = conn(FakeCtx(fail="HTTP 401 Unauthorized")).test()
        self.assertFalse(r.ok)
        self.assertIn("jeton refusé", r.message)
        self.assertIn("portée « read »", conn(FakeCtx(fail="HTTP 403")).test().message)

    def test_discover(self):
        self.assertEqual(BanviewR.discover("ghcr.io/erreur32/banviewr", "10.0.0.5", [(3025, 3025)]), {"url": "http://10.0.0.5:3025"})
        self.assertIsNone(BanviewR.discover("ghcr.io/erreur32/banviewr", "10.0.0.5", [(80, 80)]))


if __name__ == "__main__":
    unittest.main()
