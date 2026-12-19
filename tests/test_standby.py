"""standby.py: a connector whose data another source already reads is not asked; growing wait after failures; calls counted everywhere.

  python3 -m unittest discover -s tests
"""
import importlib
import io
import json
import sys
import tempfile
import time
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import connectors  # noqa: E402
import connectors.base as cbase  # noqa: E402
from connectors import reqstats, settings  # noqa: E402
from msv.collect import health, network_stats, readers, standby, unifi_cards  # noqa: E402
from msv.core import config  # noqa: E402
from tests.test_server_text import FILE, covered  # noqa: E402

with mock.patch.dict(config.CFG, {"meta": str(ROOT / "services-meta.example.json")}):
    from msv.collect import myservices  # noqa: E402

NOW = 1_000_000.0
IP = "10.0.0.2"
ROOMS = [{"type": "NAMain"}, {"type": "NACamera"}]
AGENT = {"name": f"box · {IP}", "source": "agent", "sources": ["agent"], "res": {"available": True}, "temp": {"available": True}}


class Fake(cbase.Connector):
    kinds = ("status",)

    def __init__(self, type_, data, fail=False, **conf):
        self.type = self.label = type_
        super().__init__({"name": "x", "url": f"http://{IP}:1", **conf}, cbase.Context())
        self.data, self.fail, self.calls = data, fail, 0

    def collect(self):
        self.calls += 1
        if self.fail:
            raise cbase.ConnectorError("down")
        return self.data


def entry(last, at=NOW, ok=True, **more):
    return {"ok": ok, "at": at, "tried": at, "last": last, "failures": 0, **more}


class Covered(unittest.TestCase):
    def netatmo(self, house, ha_at=NOW, mine_at=NOW, ha_ok=True, **conf):
        state = {"netatmo/x": entry({"modules": ROOMS, "rooms": []}, mine_at), "home-assistant/h": entry({"netatmo": house}, ha_at, ha_ok)}
        return standby.reader(Fake("netatmo", {}, **conf), state, now=NOW)

    def test_netatmo_behind_home_assistant(self):
        whole = {"modules": ROOMS, "rooms": []}
        self.assertEqual(self.netatmo(whole), "Home Assistant")
        self.assertEqual(self.netatmo({"modules": ROOMS[:1], "rooms": []}), "")          # a camera is missing
        self.assertEqual(self.netatmo(None), "")

    def test_the_gateway_of_the_shutters_is_not_a_device_to_cover(self):
        mine = {"modules": [*ROOMS, {"type": "NBG"}, {"type": "NBR"}], "rooms": []}   # Home Assistant shows the shutters, never their gateway
        read = lambda *types: standby.reader(Fake("netatmo", {}), {"netatmo/x": entry(mine), "home-assistant/h": entry(   # noqa: E731
            {"netatmo": {"modules": [*ROOMS, *({"type": t} for t in types)], "rooms": []}})}, now=NOW)
        self.assertEqual((read("NBR"), read()), ("Home Assistant", ""))

    def test_a_silent_sensor_is_not_a_device_to_cover(self):
        def read(reachable, values):
            mine = {"modules": [*ROOMS, {"type": "NAModule2", "reachable": reachable, "values": values}], "rooms": []}   # a wind gauge Home Assistant no longer lists
            return standby.reader(Fake("netatmo", {}), {"netatmo/x": entry(mine), "home-assistant/h": entry({"netatmo": {"modules": ROOMS, "rooms": []}})}, now=NOW)
        self.assertEqual((read(False, {}), read(True, {"wind": 12}), read(True, {}), read(False, {"wind": 12})), ("Home Assistant", "", "", ""))

    def test_netatmo_settings_keep_it_out(self):
        whole = {"modules": ROOMS, "rooms": []}
        self.assertEqual(self.netatmo(whole, ha_ok=False), "")                           # the other source fails: read again
        self.assertEqual(self.netatmo(whole, ha_at=NOW - standby.FRESH - 1), "")
        self.assertEqual(self.netatmo(whole, mine_at=NOW - standby.RECHECK - 1), "")     # once a day all the same
        self.assertEqual((self.netatmo(whole, always=True), self.netatmo(whole, every=10)), ("", ""))

    def test_unifi_behind_mynetwork_by_mac(self):
        gear = lambda *macs: {"unifi": {"devices": [{"mac": m, "upgradable": False} for m in macs]}}   # noqa: E731
        a, b = "aa:bb:cc:00:00:01", "aa:bb:cc:00:00:02"
        read = lambda mine, other: standby.reader(Fake("unifi", {}), {"unifi/x": entry(mine), "mynetwork/m": entry(other)}, now=NOW)   # noqa: E731
        self.assertEqual(read(gear(a), gear(a.upper(), b)), "MynetworK")
        self.assertEqual(read(gear(a, b), gear(a)), "")   # another controller
        self.assertEqual(read(gear(), gear(a)), "")
        self.assertEqual(read(gear(a), {"unifi": {"devices": [{"mac": a, "upgradable": None}]}}), "")   # an older MynetworK: the updates would be lost

    def test_datacenter_manager_behind_every_proxmox_together(self):
        def pve(*vms, node="pve"):
            return {"nodes": [{"name": node}], "guests": [{"type": "qemu", "vmid": v, "name": f"vm{v}", "node": node} for v in vms], "storage": [{"node": node, "name": "local"}]}
        a, b = pve(100, 101), pve(200)   # two servers with the same node name
        pdm = {**standby._pool([a, b]), "problems": []}
        read = lambda mine, *others: standby.reader(Fake("pdm", {}), {"pdm/x": entry(mine), "proxmox-backup/b": entry(pdm),   # noqa: E731
                                                                      **{f"proxmox/{i}": entry(o) for i, o in enumerate(others)}}, now=NOW)
        self.assertEqual((read(pdm, a, b), read(pdm, a), read(pdm)), ("Proxmox VE", "", ""))
        self.assertEqual(read({**pdm, "problems": ["server down"]}, a, b), "")
        self.assertEqual(read({"nodes": [], "guests": []}, a), "")

    def test_upnp_behind_the_connector_of_the_box(self):
        upnp = {"box": {"public_ip": "203.0.113.5", "down_bps": 5, "model": "X", "uptime_s": None}}
        read = lambda **box: standby.reader(Fake("upnp-box", {}), {"upnp-box/x": entry(upnp), "livebox/b": entry({"box": box})}, now=NOW)   # noqa: E731
        self.assertEqual(read(public_ip="203.0.113.5", down_bps=0), "le connecteur de la box")
        self.assertEqual((read(public_ip="203.0.113.6", down_bps=0), read(public_ip="203.0.113.5"), read()), ("", "", ""))
        self.assertEqual(standby.reader(Fake("upnp-box", {}), {"upnp-box/x": entry(upnp), "upnp-box/y": entry(upnp)}, now=NOW), "")   # not behind itself

    def test_glances_behind_the_agent(self):
        state = {"glances/x": entry({"host": {"ips": [IP]}})}
        read = lambda host, fresh=(IP,): standby.reader(Fake("glances", {}), state, [host], set(fresh), NOW)   # noqa: E731
        self.assertEqual(read(AGENT), "l'agent")
        self.assertEqual(read(AGENT, ()), "")                                       # silent agent
        vm = {**AGENT, "temp": {"available": False}}
        self.assertEqual(read(vm), "l'agent")                                       # a virtual machine: Glances gave no temperature either
        state["glances/x"]["last"]["host"]["temp"] = 41.0
        self.assertEqual((read(vm), read(AGENT)), ("", "l'agent"))                  # a temperature only Glances reads
        self.assertEqual(read({**AGENT, "sources": ["agent", "ha"]}), "")           # it still completes the agent
        self.assertEqual(read({**AGENT, "source": "ssh"}), "")

    def test_never_read_or_another_type_is_read(self):
        self.assertEqual(standby.reader(Fake("netatmo", {}), {}, now=NOW), "")
        self.assertEqual(standby.reader(Fake("frigate", {}), {"frigate/x": entry({"a": 1})}, now=NOW), "")


class Reasons(unittest.TestCase):
    """Why a connector that may stay in reserve is read all the same, in words the card can translate."""
    def why(self, conn, state, *machine):
        got = standby.direct(conn, {k: v if "ok" in v else entry(v) for k, v in state.items()}, *machine, now=NOW)
        self.assertEqual([x for x in got if FILE.is_file() and not covered(x)], [])
        return got

    def test_netatmo(self):
        net, mine = Fake("netatmo", {}), {"modules": [*ROOMS, {"type": "NBR"}], "rooms": [{}]}
        read = lambda house: self.why(net, {"netatmo/x": mine, "home-assistant/h": {"netatmo": house}})   # noqa: E731
        self.assertEqual(read({"modules": [], "rooms": []}), [f"Home Assistant : {w} 0 sur 1" for w in ("caméras", "volets", "capteurs", "pièces chauffées")])
        self.assertEqual(read({**mine, "modules": mine["modules"][1:]}), ["Home Assistant : capteurs 0 sur 1"])
        self.assertEqual(read(None), ["Home Assistant ne lit pas Netatmo"])
        self.assertEqual(read(mine), ["en réserve à la prochaine collecte, déjà lu par Home Assistant"])   # read for its daily check
        self.assertEqual(self.why(net, {"netatmo/x": mine}), [])                                            # no other source at all

    def test_the_other_source_is_down_or_switched_off(self):
        read = lambda age: self.why(Fake("netatmo", {}), {"netatmo/x": {"modules": ROOMS}, "home-assistant/h": entry({}, NOW - age, ok=False)})   # noqa: E731
        self.assertEqual((read(60), read(standby.DOWN + 1)), (["Home Assistant ne répond pas"], []))

    def test_settings_and_other_types(self):
        self.assertEqual(self.why(Fake("netatmo", {}, always=True), {}), ["« Toujours lire » est coché"])
        self.assertEqual(self.why(Fake("netatmo", {}, every=10), {}), ["période de lecture réglée à la main"])
        self.assertEqual(self.why(Fake("frigate", {}, every=10), {}), [])

    def test_unifi(self):
        gear = lambda *macs, up=False: {"unifi": {"devices": [{"mac": m, "upgradable": up} for m in macs]}}   # noqa: E731
        a, b = "aa:bb:cc:00:00:01", "aa:bb:cc:00:00:02"
        read = lambda other: self.why(Fake("unifi", {}), {"unifi/x": gear(a, b), "mynetwork/m": other})   # noqa: E731
        self.assertEqual((read(gear(a)), read(gear(a, b, up=None))), (["MynetworK : appareils UniFi 1 sur 2"], ["MynetworK ne transmet pas les mises à jour en attente"]))

    def test_datacenter_manager(self):
        mine = {"nodes": [{"name": "a"}, {"name": "b"}], "guests": [{"vmid": 1}], "storage": [{"name": "s"}]}
        read = lambda other, **more: self.why(Fake("pdm", {}), {"pdm/x": {**mine, **more}, "proxmox/p": other})   # noqa: E731
        self.assertEqual(read({"nodes": mine["nodes"][:1]}), ["Proxmox VE : nœuds 1 sur 2"])
        self.assertEqual(read({"nodes": mine["nodes"]}), ["Proxmox VE : machines virtuelles 0 sur 1"])
        self.assertEqual(read({**mine, "storage": []}), ["Proxmox VE : stockages 0 sur 1"])
        self.assertEqual(read(mine, problems=["x"]), ["Datacenter Manager signale un serveur en erreur"])
        self.assertEqual(read(entry({}, ok=False)), ["Proxmox VE ne répond pas"])

    def test_upnp(self):
        mine = {"box": {"public_ip": "203.0.113.5", "down_bps": 5, "uptime_s": 9}}
        read = lambda other: self.why(Fake("upnp-box", {}), {"upnp-box/x": mine, "livebox/b": other})   # noqa: E731
        box = lambda **f: {"box": {"public_ip": "203.0.113.5", **f}}   # noqa: E731
        self.assertEqual([read(x) for x in (box(public_ip=None), box(uptime_s=1), box(down_bps=1), box(down_bps=1, uptime_s=1), entry({}, ok=False))], [
            ["le connecteur de la box ne montre pas la même adresse Internet"], ["le connecteur de la box ne donne pas le débit"], ["le connecteur de la box donne moins d'informations"],
            ["en réserve à la prochaine collecte, déjà lu par le connecteur de la box"], ["le connecteur de la box ne répond pas"]])

    def test_the_agent(self):
        read = lambda host, fresh=(IP,): self.why(Fake("glances", {}), {"glances/x": {"host": {"ips": [IP], "temp": 41}}}, [host], set(fresh))   # noqa: E731
        self.assertEqual(read({**AGENT, "temp": {}, "res": {}}), list(standby.AGENT_WORDS.values()))
        self.assertEqual(read({**AGENT, "source": "ssh"}), ["la santé de la machine n'est pas lue par son agent"])
        self.assertEqual(read({**AGENT, "sources": ["agent", "ha"]}), ["un connecteur complète l'agent"])
        self.assertEqual(read(AGENT), ["en réserve à la prochaine collecte, déjà lu par l'agent"])
        self.assertEqual(read(AGENT, ()), [])   # no agent there: nothing to explain


class Passes(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.path = self.dir / "connectors.json"
        (self.dir / "health").mkdir()
        (self.dir / "health" / "stats.json").write_text(json.dumps({"hosts": [AGENT]}))
        conf = {"fast_every": 300, "web_dir": str(self.dir), "state_dir": str(self.dir)}
        for p in (mock.patch.object(myservices, "CONNECTORS_STATE", self.path), mock.patch.object(myservices, "CONNECTOR_STATUS", []), mock.patch.dict(myservices.CFG, conf),
                  mock.patch.object(health, "CONNECTORS_STATE", self.path), mock.patch.object(health, "STATS_JSON", self.dir / "health" / "stats.json"),
                  mock.patch.object(myservices, "agent_reports", return_value={IP: {"fresh": True}})):
            p.start()
            self.addCleanup(p.stop)

    def rows(self, *conns):
        with mock.patch.object(connectors, "instances", return_value=list(conns)):
            return {r["connector"]: r for r in myservices.connector_rows(("status",))["status"]}

    def test_the_collection_spares_the_double_then_takes_it_back(self):
        old = time.time() - 3000
        data = {"modules": ROOMS, "rooms": []}
        cbase.save_state(self.path, {"netatmo/x": entry(data, old), "glances/x": entry({"host": {}}, old)})
        ha, net, gl = Fake("home-assistant", {"netatmo": data}), Fake("netatmo", data), Fake("glances", {"host": {}})
        got = self.rows(net, ha, gl)   # Home Assistant is read first, whatever the declared order
        self.assertEqual((ha.calls, net.calls, gl.calls), (1, 0, 0))
        self.assertEqual((got["netatmo"]["standby"], got["glances"]["standby"], got["netatmo"]["ok"], "modules" in got["netatmo"]), ("Home Assistant", "l'agent", True, False))
        self.assertEqual(myservices.CONNECTOR_STATUS[0].standby, "Home Assistant")
        self.assertEqual(cbase.load_state(self.path)["netatmo/x"]["at"], old)
        state = cbase.load_state(self.path)
        state["home-assistant/x"]["at"] = old
        cbase.save_state(self.path, state)
        ha.fail = True
        self.assertEqual(self.rows(net, ha)["netatmo"]["modules"], ROOMS)
        self.assertEqual(net.calls, 1)

    def test_a_connector_read_all_the_same_says_why(self):
        data = {"modules": ROOMS, "rooms": []}
        self.rows(Fake("home-assistant", {"netatmo": {"modules": ROOMS[:1], "rooms": []}}), Fake("netatmo", data))
        self.assertEqual([(s.type, s.direct) for s in myservices.CONNECTOR_STATUS], [("home-assistant", []), ("netatmo", ["Home Assistant : caméras 0 sur 1"])])

    def test_without_a_readable_health_glances_is_read(self):
        (self.dir / "health" / "stats.json").unlink()
        cbase.save_state(self.path, {"glances/x": entry({"host": {}}, time.time() - 3000)})
        gl = Fake("glances", {"host": {}})
        self.assertNotIn("standby", self.rows(gl)["glances"])
        self.assertEqual((gl.calls, standby.last_hosts(health.STATS_JSON)), (1, []))

    def test_the_health_leaves_them_in_reserve_and_a_failed_one_alone(self):
        meta, gl = {"machines": {IP: {"name": "box"}}}, Fake("glances", {"host": {"cpu": 1}}, fail=True)
        cbase.save_state(self.path, {"glances/x": entry({"host": {"cpu": 1}}, time.time() - 3000)})
        with mock.patch.object(connectors, "instances", return_value=[gl]):
            self.assertEqual((health.api_systems(meta, fresh={IP}), gl.calls), ({}, 0))
            health.api_systems(meta)
            self.assertEqual(health.api_systems(meta), {IP: {"cpu": 1}})   # its last good data, not a second try
        self.assertEqual(gl.calls, 1)

    def test_the_network_page_reuses_the_inventory(self):
        c = Fake("mynetwork", {})
        cbase.save_state(self.path, {"mynetwork/x": entry({"devices": [{"ip": IP, "status": "online"}]}, time.time())})
        c.scan, c.scan_stats = mock.Mock(side_effect=AssertionError), lambda: None
        network_stats.reset()
        self.addCleanup(network_stats.reset)
        with mock.patch.object(connectors, "instances", return_value=[c]):
            scan, err = network_stats._read_scan(myservices.CFG)
        self.assertEqual((scan["counters"]["online"], err), (1, ""))


class Rhythm(unittest.TestCase):
    def test_only_the_live_ones_between_collections(self):
        state = {f"{t}/x": entry({}, NOW - 4000) for t in ("uptime-kuma", "beszel", "livebox")}
        due = lambda c: readers.due(c, state, NOW, 300, collected=True)   # noqa: E731
        self.assertEqual([due(Fake(t, {})) for t in ("uptime-kuma", "beszel", "livebox", "never")], [False, True, True, True])
        self.assertTrue(due(Fake("uptime-kuma", {}, every=5)))
        self.assertTrue(readers.due(Fake("uptime-kuma", {}), state, NOW, 300))   # a rare collection: the readers keep them

    def test_the_readers_leave_a_connector_in_reserve_alone(self):
        box = {"box": {"public_ip": "203.0.113.5", "down_bps": 5}}
        upnp, live, now = Fake("upnp-box", box), Fake("livebox", box), time.time()
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(readers, "instances", return_value=[upnp, live]):
            path = Path(tmp) / "connectors.json"
            cbase.save_state(path, {"upnp-box/x": entry(box, now - 900), "livebox/x": entry(box, now - 600)})
            readers.tick({}, path, now, collected=True)
            self.assertEqual((upnp.calls, live.calls), (0, 1))
            live.fail = True
            readers.tick({}, path, now + 400, collected=True)
            readers.tick({}, path, now + 410, collected=True)
            self.assertEqual(upnp.calls, 1)   # the box no longer answers: UPnP takes over

    def test_every_box_is_live(self):
        boxes = {t for t, c in connectors.TYPES.items() if hasattr(importlib.import_module(c.__module__), "box_card")}
        self.assertEqual(boxes - readers.LIVE, set())
        self.assertEqual(readers.LIVE - set(connectors.TYPES), set())

    def test_the_wait_grows_after_failures(self):
        self.assertEqual([readers.retry_wait(n) for n in (0, 1, 2, 3, 4, 500)], [0, 300, 600, 1200, 1740, 1740])
        c, state = Fake("beszel", {}), {"beszel/x": entry({"a": 1}, NOW, ok=False, failures=3, message="down")}
        self.assertEqual([readers.due(c, state, NOW + s, 300) for s in (900, 1200)], [False, True])
        with mock.patch("time.time", return_value=NOW + 900):
            data, st = readers.recent(c, state, {"fast_every": 300})
            self.assertEqual((data, st.ok, st.stale, st.failures), ({"a": 1}, False, True, 3))
        with mock.patch("time.time", return_value=NOW + 1201):
            self.assertEqual(readers.recent(c, state, {"fast_every": 300}), (None, None))

    def test_unifi_cards_for_the_rate(self):
        unifi_cards.reset()
        self.addCleanup(unifi_cards.reset)
        c = Fake("mynetwork", {})
        c.card_devices = mock.Mock(return_value=[{"mac": "aa"}])
        with mock.patch.object(connectors, "instances", return_value=[c]):
            got = [len(unifi_cards.for_rate({}, NOW + s)) for s in (0, 60, 120, 300)]
            self.assertEqual((got, c.card_devices.call_count), ([1, 0, 0, 1], 2))
            unifi_cards.viewed(NOW + 350)
            self.assertEqual([len(unifi_cards.for_rate({}, NOW + s)) for s in (360, 420)], [1, 1])
        self.assertEqual(c.card_devices.call_count, 4)

    def test_collections_often_enough(self):
        from msv.api import server
        for minutes, hours, want in (({0, 15, 30, 45}, None, True), ({7, 22, 37, 52}, None, True), ({0}, None, False), ({0, 15, 30, 45}, {1}, False), (set(), None, False)):
            with mock.patch.dict(server.TASKS["collect"], {"minutes": minutes, "hours": hours}):
                self.assertEqual(server.collect_often(), want, (minutes, hours))


class SettingsChanged(unittest.TestCase):
    def test_new_settings_are_tried_at_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            path, c = Path(tmp) / "connectors.json", Fake("netatmo", {})
            readers.settings_changed(path, "netatmo", "x")   # never read yet: nothing to change
            self.assertEqual(cbase.load_state(path), {})
            data = {"modules": ROOMS, "rooms": []}
            state = {"netatmo/x": entry(data, time.time(), ok=False, failures=4), "home-assistant/h": entry({"netatmo": data}, time.time())}
            self.assertTrue(readers.resting(c, state))
            cbase.save_state(path, state)
            readers.settings_changed(path, "netatmo", "x")
            state = cbase.load_state(path)
            self.assertEqual((readers.resting(c, state), readers.due(c, state, time.time(), 300, collected=True), standby.reader(c, state)), (False, True, ""))


class Counted(unittest.TestCase):
    def test_every_outcome_of_a_call(self):
        reqstats.reset()
        self.addCleanup(reqstats.reset)
        with reqstats.timed("a/x", "http://h/ok"):
            pass
        with self.assertRaises(urllib.error.HTTPError), reqstats.timed("a/x", "http://h/no"):
            raise urllib.error.HTTPError("http://h/no", 401, "no", {}, io.BytesIO())
        with self.assertRaises(OSError), reqstats.timed("a/x", "http://h/down"):
            raise OSError("down")
        self.assertEqual({r["route"]: r["last_code"] for r in reqstats.snapshot()["rows"]}, {"/ok": 200, "/no": 401, "/down": None})

    def test_no_connector_opens_a_url_uncounted(self):
        for f in sorted((ROOT / "connectors").glob("*.py")):
            lines = f.read_text(encoding="utf-8").split("\n")
            for n, line in enumerate(lines):
                if ("urlopen(" in line or ".open(" in line and "timeout=" in line) and f.name != "base.py":
                    near = "\n".join(lines[max(0, n - 12):n + 9])
                    self.assertTrue("reqstats." in near or "flux" in near, f"{f.name}:{n + 1}")   # a camera's live feed is not a reading

    def test_always_is_offered_where_it_means_something(self):
        names = {t["type"]: [f["name"] for f in t["fields"]] for t in settings.schema()}
        self.assertEqual({t for t, f in names.items() if "always" in f}, set(cbase.STANDBY_TYPES))


if __name__ == "__main__":
    unittest.main()
