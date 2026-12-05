"""Traefik, Caddy, Apache (mod_status) and ntfy against FAKE answers built from their documentation (not the real services).

  python3 -m unittest discover -s tests
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import connectors  # noqa: E402
from connectors.base import ConnectorError  # noqa: E402
from connectors.homelab_web import prometheus, server_status  # noqa: E402
from test_homelab import SEEN, Base  # noqa: E402

CADDY_METRICS = b"""# HELP caddy_reverse_proxy_upstreams_healthy Health status of reverse proxy upstreams.
# TYPE caddy_reverse_proxy_upstreams_healthy gauge
caddy_reverse_proxy_upstreams_healthy{upstream="10.0.0.5:8080"} 1
caddy_reverse_proxy_upstreams_healthy{upstream="10.0.0.6:3000"} 0
caddy_config_last_reload_successful 1
caddy_http_requests_total{handler="reverse_proxy",server="srv0"} 1200
caddy_http_requests_total{handler="file_server",server="srv0"} 34
go_goroutines 40
"""

APACHE_AUTO = b"""localhost
ServerVersion: Apache/2.4.62 (Debian)
ServerUptimeSeconds: 93784
Total Accesses: 5120
ReqPerSec: .0546
BusyWorkers: 3
IdleWorkers: 47
Scoreboard: ___W__R___
"""


def facts(d):
    return {f["label"]: f["value"] for f in d["facts"]}


class Registry(unittest.TestCase):
    def test_registered_with_fields_and_guide(self):
        for t in ("traefik", "caddy", "apache", "ntfy"):
            cls = connectors.TYPES[t]
            self.assertIn("status", cls.kinds, t)
            self.assertTrue(cls.label and cls.fields and cls.guide, t)
            self.assertTrue(any(f.secret for f in cls.fields), t)

    def test_found_by_their_image(self):
        self.assertEqual(connectors.TYPES["traefik"].discover("traefik:v3", "10.0.0.1", [(8081, 8080)]), {"url": "http://10.0.0.1:8081"})
        self.assertEqual(connectors.TYPES["apache"].discover("httpd:2.4", "10.0.0.1", [(8000, 80)]), {"url": "http://10.0.0.1:8000/server-status"})
        self.assertIsNone(connectors.TYPES["ntfy"].discover("binwiederhier/ntfy", "10.0.0.1", [(443, 443)]))


class Parsers(unittest.TestCase):
    def test_prometheus_text(self):
        got = prometheus('# HELP x\na_total{k="v",w="a\\"b"} 3\nbroken line\nb 1.5e2\n')
        self.assertEqual(got, [("a_total", {"k": "v", "w": 'a\\"b'}, 3.0), ("b", {}, 150.0)])

    def test_mod_status_auto(self):
        st = server_status(APACHE_AUTO.decode())
        self.assertEqual(st["Total Accesses"], "5120")
        self.assertEqual(st["ServerVersion"], "Apache/2.4.62 (Debian)")


class Traefik(Base):
    def test_routers_in_error(self):
        self.route("/api/overview", {"http": {"routers": {"total": 12, "warnings": 0, "errors": 1}, "services": {"total": 10, "warnings": 1, "errors": 0}},
                                     "tcp": {"routers": {"total": 2}}})
        self.route("/api/version", {"Version": "3.1.2"})
        self.route("/api/http/routers", [{"name": "wiki@docker", "status": "disabled", "error": ["the service \"wiki\" does not exist"]},
                                         {"name": "ok@docker", "status": "enabled"}])
        self.route("/api/http/services", [{"name": "old@file", "status": "warning"}])
        d = self.conn("traefik").collect()
        self.assertEqual(d["version"], "3.1.2")
        self.assertEqual(facts(d)["En erreur"], "1")
        self.assertEqual(facts(d)["Routeurs TCP"], "2")
        self.assertEqual(d["problems"], ["routeur « wiki@docker » : the service \"wiki\" does not exist", "service « old@file » en erreur"])

    def test_all_good_reads_no_list(self):
        self.route("/api/overview", {"http": {"routers": {"total": 3}, "services": {"total": 3}}})
        d = self.conn("traefik", username="u", password="p").collect()
        self.assertEqual(d["problems"], [])
        self.assertEqual([s[1] for s in SEEN], ["/api/overview", "/api/version"])
        self.assertTrue(SEEN[0][2].get("Authorization", "").startswith("Basic "))

    def test_not_traefik(self):
        self.route("/api/overview", {"autre": 1})
        with self.assertRaises(ConnectorError):
            self.conn("traefik").collect()


class Caddy(Base):
    def conn_text(self, body, **conf):
        c = self.conn("caddy", **conf)
        self.asked = []
        c.ctx.http = lambda url, **kw: (self.asked.append((url, kw)), body)[1]
        return c

    def test_upstreams_and_reload(self):
        d = self.conn_text(CADDY_METRICS).collect()
        self.assertEqual(facts(d)["Serveurs amont"], "2")
        self.assertEqual(facts(d)["Amont en panne"], "1")
        self.assertEqual(facts(d)["Dernière config"], "appliquée")
        self.assertEqual(facts(d)["Requêtes"], "1234")
        self.assertEqual(d["problems"], ["serveur amont 10.0.0.6:3000 en panne"])
        self.assertTrue(self.asked[0][0].endswith("/metrics"))

    def test_refused_reload(self):
        d = self.conn_text(b"caddy_config_last_reload_successful 0\n").collect()
        self.assertEqual(d["problems"], ["la dernière configuration a été refusée : Caddy tourne avec la précédente"])

    def test_address_with_metrics_kept(self):
        c = self.conn_text(CADDY_METRICS, url=self.url + "/metrics")
        c.collect()
        self.assertEqual(self.asked[0][0], self.url + "/metrics")

    def test_other_metrics_are_not_caddy(self):
        with self.assertRaises(ConnectorError):
            self.conn_text(b"go_goroutines 4\n").collect()


class Apache(Base):
    def conn_text(self, body):
        c = self.conn("apache")
        self.asked = []
        c.ctx.http = lambda url, **kw: (self.asked.append(url), body)[1]
        return c

    def test_workers_and_requests(self):
        d = self.conn_text(APACHE_AUTO).collect()
        self.assertEqual(d["version"], "2.4.62")
        self.assertEqual(facts(d)["Workers occupés"], "3 / 50")
        self.assertEqual(facts(d)["En marche depuis"], "1 j 2 h")
        self.assertEqual(facts(d)["Requêtes"], "5120")
        self.assertEqual(d["problems"], [])
        self.assertEqual(self.asked, [self.url + "/server-status?auto"])

    def test_no_free_worker(self):
        d = self.conn_text(b"BusyWorkers: 150\nIdleWorkers: 0\n").collect()
        self.assertEqual(d["problems"], ["plus aucun worker libre : les requêtes attendent"])

    def test_html_page_is_not_mod_status(self):
        with self.assertRaises(ConnectorError):
            self.conn_text(b"<html><title>404 Not Found</title></html>").collect()


class Ntfy(Base):
    def test_healthy_with_stats(self):
        self.route("/v1/health", {"healthy": True})
        self.route("/v1/stats", {"messages": 4210, "messages_rate": 0.25})
        d = self.conn("ntfy", token="tk_x").collect()
        self.assertEqual(facts(d), {"État": "en bonne santé", "Messages": "4210", "Messages par seconde": "0,25"})
        self.assertEqual(SEEN[0][2].get("Authorization"), "Bearer tk_x")

    def test_unhealthy(self):
        self.route("/v1/health", {"healthy": False})
        d = self.conn("ntfy").collect()
        self.assertEqual(d["problems"], ["ntfy se dit en mauvaise santé (/v1/health)"])

    def test_not_ntfy(self):
        self.route("/v1/health", {"status": "ok"})
        with self.assertRaises(ConnectorError):
            self.conn("ntfy").collect()


if __name__ == "__main__":
    unittest.main()
