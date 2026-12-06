"""Export to Home Assistant over MQTT (msv/export): the client's packets against a fake broker, the discovery messages, the removal of what is
no longer published, the settings' checks. No network."""
import json
import struct
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.export import ha_mqtt, mqtt  # noqa: E402


class FakeBroker:
    """A socket stand-in that answers like Mosquitto: CONNACK (code `refuse`), SUBACK, and echoes a PUBLISH on a topic it was subscribed to."""

    def __init__(self, refuse=0, echo=True):
        self.refuse, self.echo, self.inbox, self.out, self.subs, self.closed = refuse, echo, b"", b"", set(), False
        self.published = []   # (topic, payload, retain)

    def __call__(self, addr, timeout=0):
        self.addr = addr
        return self

    def settimeout(self, t):
        pass

    def sendall(self, data):
        self.inbox += data
        while self.inbox:
            first, n, used = self.inbox[0], 0, 1
            mult = 1
            while True:
                b = self.inbox[used]
                used += 1
                n += (b & 0x7F) * mult
                mult *= 128
                if not b & 0x80:
                    break
            body, self.inbox = self.inbox[used:used + n], self.inbox[used + n:]
            self.handle(first, body)

    def handle(self, first, body):
        kind = first & 0xF0
        if kind == mqtt.CONNECT:
            self.connect = body
            self.out += bytes([0x20, 2, 0, self.refuse])
        elif kind == 0x80:   # SUBSCRIBE
            n = struct.unpack("!H", body[2:4])[0]
            self.subs.add(body[4:4 + n].decode())
            self.out += bytes([0x90, 3]) + body[:2] + b"\x00"
        elif kind == mqtt.PUBLISH:
            topic, payload = mqtt.parse_publish(first, body)
            self.published.append((topic, payload.decode(), bool(first & 1)))
            if self.echo and topic in self.subs:
                self.out += mqtt.publish_packet(topic, payload)

    def recv(self, n):
        if not self.out:
            raise OSError("timed out")
        got, self.out = self.out[:n], self.out[n:]
        return got

    def close(self):
        self.closed = True


class ClientTest(unittest.TestCase):
    def test_remaining_length(self):
        self.assertEqual(mqtt._length(0), b"\x00")
        self.assertEqual(mqtt._length(127), b"\x7f")
        self.assertEqual(mqtt._length(128), b"\x80\x01")
        self.assertEqual(mqtt._length(16_383), b"\xff\x7f")
        with self.assertRaises(mqtt.MqttError):
            mqtt._length(mqtt.MAX_REMAINING + 1)

    def test_connect_with_account_and_publish_retained(self):
        b = FakeBroker()
        with mqtt.Client("broker.lan", 1883, "msv", "pw", connector=b, client_id="t") as c:
            c.publish("a/b", "x", retain=True)
        self.assertEqual(b.addr, ("broker.lan", 1883))
        self.assertIn(b"MQTT\x04\xc2", b.connect)   # level 4, user + password + clean session
        self.assertTrue(b.connect.endswith(b"\x00\x03msv\x00\x02pw"))
        self.assertEqual(b.published, [("a/b", "x", True)])
        self.assertTrue(b.closed)

    def test_refused_account(self):
        client = mqtt.Client("h", connector=FakeBroker(refuse=4))
        with self.assertRaisesRegex(mqtt.MqttError, "compte ou mot de passe refusé"):
            client.open()

    def test_unreachable(self):
        def down(addr, timeout=0):
            raise OSError("connection refused")
        client = mqtt.Client("h", connector=down)
        with self.assertRaisesRegex(mqtt.MqttError, "injoignable"):
            client.open()


SRC = {
    "version": "0.40.0", "page_url": "https://msv.example", "last_pass": "2026-12-05T10:00:00+00:00", "collector_running": True, "health_level": "warn",
    "services": {"up": 120, "total": 123}, "backups": {"ok": 20, "warn": 1, "crit": 1, "sets": 22},
    "updates": {"summary": {"total": 7}, "myservices": {"version": "0.40.0", "latest": "v0.41.0", "url": "u"}, "agents": [{"machine": "pc"}]},
    "health": {"hosts": [
        {"id": "jarvis", "name": "Jarvis · 10.0.0.10", "reachable": True, "sources": ["ssh"], "read_at": "2026-12-05T09:58:00+00:00", "level": "ok", "res": {"available": True, "cpu_pct": 3.6, "mem_pct": 12.0},
         "disks": [{"used_pct": 79}, {"used_pct": 40}], "apt": {"upgradable": 4},
         "docker": {"accessible": True, "total": 14, "stopped": 5, "unhealthy": 1, "restarting": 0, "stopped_list": [{"name": "koboldcpp"}]},
         "systemd": {"failed": [{"unit": "backup.service"}]}, "ssh_auth": {"available": True, "failed_24h": 12},
         "temp": {"available": True, "celsius": 61.2}},
        {"id": "pc", "name": "PC · 10.0.0.50", "reachable": False, "level": "down", "apt": {"available": False}}]},
    "tools": [{"host_id": "jarvis", "key": "croc", "label": "croc", "version": "10.2.1", "latest": "10.2.2", "latest_url": "r"},
              {"host_id": "jarvis", "key": "uv", "label": "uv", "version": "0.9.4", "latest": "0.9.5", "ignored_version": "0.9.5"},
              {"host_id": "jarvis", "key": "patchmon-agent", "label": "PatchMon agent", "version": "2.0.2", "latest": "2.1.8", "agent_of": "PatchMon"},
              {"host_id": "jarvis", "key": "gone", "label": "gone", "version": None}],
    "agents": [{"ip": "10.0.0.50", "version": "5", "latest_version": "7"}, {"ip": "10.0.0.10", "version": "1", "revoked": 1}],
    "machines": [{"ip": "10.0.0.10", "services": 20, "down": 2}, {"ip": "10.0.0.50", "services": None}],
    "security": [{"connector": "logviewr", "ok": True, "bans_24h": 9, "threats": [{"key": "a"}], "f2b_shadow": "BanviewR"},
                 {"connector": "banviewr", "ok": True, "bans_24h": 9, "threats": [{"key": "a"}],
                  "firewall": [{"host": "web1", "issues": [{"kind": "orphan-set"}, {"kind": "ip-missing"}]}, {"host": "nas", "error": "x"}]}],
}


class BuildTest(unittest.TestCase):
    def setUp(self):
        self.out = ha_mqtt.build(SRC)

    def conf(self, component, node, obj):
        return json.loads(self.out.configs[f"homeassistant/{component}/{node}/{obj}/config"])

    def test_main_device_and_its_values(self):
        c = self.conf("sensor", "myservices", "services_down")
        self.assertEqual((c["unique_id"], c["state_topic"], c["availability_topic"], c["expire_after"]),
                         ("myservices_services_down", "myservices/global/state", "myservices/status", ha_mqtt.EXPIRE))
        self.assertEqual(c["device"]["configuration_url"], "https://msv.example")
        st = json.loads(self.out.states["myservices/global/state"])
        self.assertEqual((st["services_down"], st["backups_late"], st["machines_online"], st["updates"], st["agents_outdated"], st["collector"]),
                         (3, 2, 1, 7, 1, "ON"))
        self.assertEqual(self.conf("sensor", "myservices", "last_pass")["device_class"], "timestamp")

    def test_machine_device_with_the_values_it_has(self):
        c = self.conf("binary_sensor", "myservices_jarvis", "online")
        self.assertEqual((c["device"]["name"], c["device"]["via_device"], c["device_class"]), ("Jarvis", "myservices", "connectivity"))
        st = json.loads(self.out.states["myservices/machine/jarvis/state"])
        self.assertEqual((st["cpu"], st["mem"], st["disk"], st["containers"], st["packages"], st["temp"], st["online"]), (3.6, 12.0, 79, 9, 4, 61.2, "ON"))
        self.assertEqual((st["containers_unhealthy"], st["containers_stopped"], st["containers_restarting"], st["containers_stopped_names"]), (1, 5, 0, ["koboldcpp"]))
        self.assertEqual((st["systemd_failed"], st["systemd_units"], st["ssh_failed"], st["services_running"], st["services_down"]), (1, ["backup.service"], 12, 18, 2))
        self.assertEqual((st["ip"], st["read_at"]), ("10.0.0.10", "2026-12-05T09:58:00+00:00"))
        self.assertEqual(self.conf("sensor", "myservices_jarvis", "read_at")["device_class"], "timestamp")
        units = self.conf("sensor", "myservices_jarvis", "systemd_failed")
        self.assertEqual(units["json_attributes_topic"], "myservices/machine/jarvis/state")
        self.assertIn("value_json.systemd_units", units["json_attributes_template"])
        self.assertNotIn("json_attributes_topic", self.conf("sensor", "myservices_jarvis", "ssh_failed"))
        pc = json.loads(self.out.states["myservices/machine/pc/state"])
        self.assertEqual(pc, {"online": "OFF", "level": "down", "reboot": "OFF", "ip": "10.0.0.50"})   # nothing read: left out, never 0
        self.assertNotIn("homeassistant/sensor/myservices_pc/cpu/config", self.out.configs)

    def test_system_services_only_when_read(self):
        host = {"id": "nas", "name": "NAS · 10.0.0.9", "reachable": True, "sources": ["beszel"], "systemd": {"failed": []}}
        out = ha_mqtt.build({"health": {"hosts": [host]}})
        self.assertNotIn("systemd_failed", json.loads(out.states["myservices/machine/nas/state"]))
        host["systemd"]["failed"] = [{"unit": "smbd.service"}]
        out = ha_mqtt.build({"health": {"hosts": [host]}})
        self.assertEqual(json.loads(out.states["myservices/machine/nas/state"])["systemd_failed"], 1)

    def test_updates_never_installable(self):
        for topic, conf in self.out.configs.items():
            if "/update/" in topic:
                self.assertNotIn("command_topic", json.loads(conf), topic)
        croc = json.loads(self.out.states["myservices/machine/jarvis/update/tool_croc"])
        self.assertEqual((croc["installed_version"], croc["latest_version"], croc["release_url"]), ("10.2.1", "10.2.2", "r"))
        uv = json.loads(self.out.states["myservices/machine/jarvis/update/tool_uv"])
        self.assertEqual(uv["latest_version"], "0.9.4")   # a version ignored in MyServices: nothing to do in Home Assistant
        self.assertIn("ignorée", uv["release_summary"])
        self.assertEqual(json.loads(self.out.states["myservices/machine/jarvis/update/tool_patchmon_agent"])["release_summary"], "agent de PatchMon")
        self.assertNotIn("myservices/machine/jarvis/update/tool_gone", self.out.states)   # no version read
        self.assertEqual(json.loads(self.out.states["myservices/global/update/myservices"])["latest_version"], "0.41.0")
        self.assertEqual(json.loads(self.out.states["myservices/machine/pc/update/agent"])["latest_version"], "7")
        self.assertNotIn("myservices/machine/jarvis/update/agent", self.out.states)   # revoked agent

    def test_agent_without_version_or_older_report(self):
        rows = [{"ip": "10.0.0.50", "version": None, "last_seen": None},                      # created, never installed
                {"ip": "10.0.0.10", "version": "6", "latest_version": "7", "last_seen": 100},
                {"ip": "10.0.0.10", "version": "7", "latest_version": "7", "last_seen": 200}]   # the same machine, a newer report
        out = ha_mqtt.build({**SRC, "agents": rows})
        self.assertNotIn("myservices/machine/pc/update/agent", out.states)
        self.assertEqual(json.loads(out.states["myservices/machine/jarvis/update/agent"])["installed_version"], "7")

    def test_image_version_with_its_commit(self):
        out = ha_mqtt.build({**SRC, "updates": {**SRC["updates"], "myservices": {"version": "v0.40.0-430881b2760a5a96", "latest": "v0.40.0"}}})
        st = json.loads(out.states["myservices/global/update/myservices"])
        self.assertEqual((st["installed_version"], st["latest_version"]), ("0.40.0", "0.40.0"))
        self.assertEqual(ha_mqtt.release_version("0.41.0-rc1"), "0.41.0-rc1")

    def test_dev_build_has_no_update_entity(self):
        out = ha_mqtt.build({**SRC, "updates": {**SRC["updates"], "myservices": {"version": "dev", "latest": "v0.41.0"}}})
        self.assertNotIn("myservices/global/update/myservices", out.states)

    def test_security_counts_each_fail2ban_once(self):
        st = json.loads(self.out.states["myservices/global/state"])
        self.assertEqual((st["bans_24h"], st["threats"], st["firewall_issues"]), (9, 1, 2))   # LogviewR, counted by BanviewR, left out
        self.assertEqual(self.conf("sensor", "myservices", "firewall_issues")["state_class"], "measurement")
        out = ha_mqtt.build({**SRC, "security": []})
        self.assertNotIn("homeassistant/sensor/myservices/bans_24h/config", out.configs)
        self.assertNotIn("bans_24h", ha_mqtt.build(SRC, groups=["collector"]).states["myservices/global/state"])

    def test_groups_left_out(self):
        out = ha_mqtt.build(SRC, groups=["machines"])
        self.assertFalse([t for t in out.configs if "/update/" in t])
        self.assertNotIn("homeassistant/sensor/myservices/services_down/config", out.configs)
        self.assertIn("homeassistant/sensor/myservices/machines_online/config", out.configs)

    def test_other_prefix_and_base(self):
        out = ha_mqtt.build(SRC, "ha", "msv/lan")
        self.assertIn("ha/sensor/myservices/services_down/config", out.configs)
        self.assertIn("msv/lan/global/state", out.states)

    def test_slug(self):
        self.assertEqual(ha_mqtt.slug("www.example.org"), "www_example_org")
        self.assertEqual(ha_mqtt.slug("../"), "x")


class PublishTest(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.cfg = {"mqtt_enabled": True, "mqtt_host": "broker.lan", "mqtt_user": "msv", "mqtt_password": "pw"}

    def run_with(self, broker, src, cfg=None):
        with mock.patch.object(mqtt.socket, "create_connection", broker):
            return ha_mqtt.publish(cfg or self.cfg, self.dir, src, "test")

    def test_publish_then_remove_what_is_gone(self):
        b = FakeBroker()
        first = self.run_with(b, SRC)
        self.assertTrue(first["ok"])
        self.assertIn(("myservices/status", "online", True), b.published)
        self.assertTrue(all(retain for _, _, retain in b.published))
        b2 = FakeBroker()
        second = self.run_with(b2, {**SRC, "health": {"hosts": SRC["health"]["hosts"][:1]}})
        self.assertGreater(second["removed"], 0)
        emptied = {t for t, p, _ in b2.published if p == ""}
        self.assertIn("homeassistant/binary_sensor/myservices_pc/online/config", emptied)
        runs = ha_mqtt.read_state(self.dir)["runs"]
        self.assertEqual(len(runs), 2)
        self.assertTrue(runs[0]["ok"])

    def test_broker_down_is_noted(self):
        def down(addr, timeout=0):
            raise OSError("refused")
        out = self.run_with(down, SRC)
        self.assertFalse(out["ok"])
        self.assertFalse(ha_mqtt.read_state(self.dir)["runs"][0]["ok"])

    def test_remove_all(self):
        self.run_with(FakeBroker(), SRC)
        b = FakeBroker()
        with mock.patch.object(mqtt.socket, "create_connection", b):
            ha_mqtt.remove_all(self.cfg, self.dir)
        self.assertEqual(b.published[-1], ("myservices/status", "offline", True))
        self.assertTrue(all(p == "" for _, p, _ in b.published[:-1]))
        self.assertEqual(ha_mqtt.read_state(self.dir)["topics"], {})

    def test_write_check(self):
        with mock.patch.object(mqtt.socket, "create_connection", FakeBroker()):
            self.assertTrue(ha_mqtt.test(self.cfg)["ok"])
        with mock.patch.object(mqtt.socket, "create_connection", FakeBroker(echo=False)), mock.patch.object(mqtt.time, "monotonic", side_effect=[0, 0, 10]):
            out = ha_mqtt.test(self.cfg)
        self.assertFalse(out["ok"])
        self.assertIn("ACL", out["message"])


class SettingsTest(unittest.TestCase):
    def test_defaults_and_checks(self):
        s = ha_mqtt.settings({})
        self.assertEqual((s["prefix"], s["base"], s["port"], s["groups"], s["password_set"]), ("homeassistant", "myservices", 1883, list(ha_mqtt.GROUPS), False))
        ha_mqtt.check("192.168.1.2", 1883, "homeassistant", "myservices", ["machines"])
        for bad in (("h;rm", 1883, "homeassistant", "myservices", []), ("h", 0, "homeassistant", "myservices", []),
                    ("h", 1883, "home/", "myservices", []), ("h", 1883, "a", "a", []), ("h", 1883, "homeassistant", "myservices", ["x"]),
                    ("h", 1883, "homeassistant", "my#", [])):
            with self.assertRaises(ValueError, msg=str(bad)):
                ha_mqtt.check(*bad)


if __name__ == "__main__":
    unittest.main()
