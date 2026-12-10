"""Pulse, Arcane, Glances, GpuViewR, Speedtest Tracker, NetAlertX, Wazuh, Umami, Rybbit, Tautulli and Webmin connectors against FAKE servers
built from their documentation or OpenAPI file (GpuViewR: our own repo): they check our reading, not the real services.

  python3 -m unittest discover -s tests
"""
import sys
import threading
import unittest
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import connectors  # noqa: E402
from msv.machines import known_apps  # noqa: E402
from connectors.base import ConnectorError, Context  # noqa: E402
from test_homelab import SEEN, Base  # noqa: E402

KEY = "k" * 16   # built at run time: the safety check refuses keys written as such
NEW = ("pulse", "arcane", "glances", "gpuviewr", "speedtest-tracker", "netalertx", "wazuh", "umami", "rybbit", "tautulli", "webmin")


def facts(d):
    return {f["label"]: f for f in d["facts"]}


class Registry(unittest.TestCase):
    def test_registered_with_fields_guide_and_app(self):
        apps = {a.connector for a in known_apps.APPS}
        for t in NEW:
            cls = connectors.TYPES[t]
            self.assertEqual(cls.kinds, {"arcane": ("containers",), "pulse": ("virtualization",)}.get(t, ("status",)), t)
            self.assertTrue(cls.label and cls.fields and cls.guide, t)
            self.assertIn(t, apps, f"{t}: no known app proposes it")

    def test_proposal_uses_the_api_address(self):
        """NetAlertX and Wazuh: the page found by the scan is not where the API answers."""
        rows = [{"ip": "10.0.0.9", "port": 20211, "id": 1, "app": {"key": "netalertx", "label": "NetAlertX", "confidence": "probable", "connector": "netalertx"}},
                {"ip": "10.0.0.9", "port": 443, "id": 2, "app": {"key": "wazuh", "label": "Wazuh", "confidence": "probable", "connector": "wazuh"}}]
        got = {p["connector"]: (p["url"], p["port"]) for p in known_apps.propose(rows, [])}
        self.assertEqual(got, {"netalertx": ("http://10.0.0.9:20212", 20212), "wazuh": ("https://10.0.0.9:55000", 55000)})


class Pulse(Base):
    RES = "/api/resources?type=agent,vm,system-container&source=proxmox&limit=100&page="

    def test_nodes_guests_and_attention(self):
        gb = 1024 ** 3
        self.route("/api/version", {"version": "6.5.0", "updateAvailable": True, "latestVersion": "6.6.0"})
        self.route(self.RES + "1", {"data": [
            {"id": "n1", "type": "agent", "name": "pve", "status": "online", "sources": ["proxmox"], "uptime": 3600,
             "metrics": {"cpu": {"value": 12.5, "percent": 12.5}, "memory": {"used": 8 * gb, "total": 32 * gb, "percent": 25}},
             "proxmox": {"nodeName": "pve", "cpus": 16}},
            {"id": "h1", "type": "agent", "name": "laptop", "status": "online", "sources": ["agent"]}], "meta": {"page": 1, "totalPages": 2}})
        self.route(self.RES + "2", {"data": [
            {"id": "v1", "type": "vm", "name": "web", "status": "online", "tags": ["prod"],
             "metrics": {"cpu": {"percent": 50}, "memory": {"used": 2 * gb, "total": 4 * gb}},
             "proxmox": {"nodeName": "pve", "vmid": 101, "cpus": 2, "runtimeStatus": "running"}},
            {"id": "c1", "type": "system-container", "name": "dns", "status": "offline", "proxmox": {"nodeName": "pve", "vmid": 200}},
            {"id": "t1", "type": "vm", "name": "tpl", "status": "offline", "proxmox": {"nodeName": "pve", "vmid": 900, "template": True}}],
            "meta": {"page": 2, "totalPages": 2}})
        self.route("/api/state/summary", {"attention": [{"name": "vm-db", "type": "vm", "verdict": "critical", "topReason": {"code": "disk_full"}},
                                                        {"name": "ok-vm", "type": "vm", "verdict": "ok"}]})
        d = self.conn("pulse", token=KEY).collect()
        (node,) = d["nodes"]
        self.assertEqual((node["name"], node["online"], node["cpu_pct"], node["mem_pct"], node["cpus"]), ("pve", True, 12.5, 25.0, 16))
        web, dns, tpl = d["guests"]
        self.assertEqual((web["type"], web["vmid"], web["status"], web["cpu_pct"], web["mem_pct"], web["tags"]), ("qemu", 101, "running", 50.0, 50.0, ["prod"]))
        self.assertEqual((dns["type"], dns["status"], dns["cpu_pct"], dns["mem_pct"]), ("lxc", "stopped", None, None))   # no reading: not 0
        self.assertTrue(tpl["template"])
        self.assertEqual(d["totals"], {"vm": 1, "lxc": 1, "running": 1, "stopped": 1})
        self.assertEqual(d["problems"], ["« vm-db » (vm) : disk_full", "mise à jour de Pulse disponible : 6.6.0"])
        self.assertEqual({k.lower(): v for k, v in SEEN[-1][2].items()}.get("x-api-token"), KEY)
        r = self.conn("pulse", token=KEY).test()
        self.assertTrue(r.ok, r.message)
        self.assertEqual((r.message, r.version), ("1 nœud, 1 VM, 1 conteneur LXC, 1 en marche", "6.5.0"))

    def test_not_pulse(self):
        self.route("/api/version", {"autre": 1})
        with self.assertRaises(ConnectorError):
            self.conn("pulse", token=KEY).collect()


class Arcane(Base):
    def test_agents_containers_updates(self):
        """Arcane 3 renamed the environment routes to /api/agents."""
        self.route("/api/version", {"currentVersion": "v3.0.1", "newestVersion": "v3.1.0", "updateAvailable": True})
        self.route("/api/agents", {"success": True, "data": [{"id": "0", "name": "local", "status": "online", "apiUrl": "http://localhost:3552"},
                                                            {"id": "2", "name": "nas", "status": "online", "apiUrl": "http://10.0.0.7:3553"},
                                                            {"id": "3", "name": "off", "status": "offline", "apiUrl": "http://10.0.0.8:3553"}],
                                  "pagination": {"totalItems": 3}})
        self.route("/api/agents/0/containers?start=0&limit=200&includeInternal=true", {"success": True, "data": [
            {"id": "a", "names": ["/web"], "image": "nginx:latest", "state": "running", "status": "Up 2 days (healthy)",
             "updateInfo": {"hasUpdate": True, "latestVersion": "1.29"}},
            {"id": "b", "names": ["/db"], "image": "postgres:16", "state": "running", "status": "Up 1 hour (unhealthy)"},
            {"id": "c", "names": ["/old"], "image": "x", "state": "exited", "status": "Exited (0)"}], "pagination": {"totalItems": 3}})
        self.route("/api/agents/2/containers/counts", {"success": True, "data": {"runningContainers": 5, "stoppedContainers": 1, "totalContainers": 6}})
        d = self.conn("arcane", api_key=KEY).collect()
        local, nas, off = d["environments"]
        self.assertEqual(local["containers"], {"total": 3, "running": 2, "stopped": 1, "paused": 0, "unhealthy": 1})
        self.assertEqual((local["host"], local["updates"]), (None, [{"container": "web", "image": "nginx:latest", "newer": "1.29"}]))
        self.assertEqual((nas["host"], nas["containers"]["total"], nas["containers"]["running"]), ("http://10.0.0.7:3553", 6, 5))
        self.assertFalse(off["available"])
        self.assertEqual((d["updates"], d["app_update"]), (1, "v3.1.0"))
        self.assertEqual({k.lower(): v for k, v in SEEN[-1][2].items()}.get("x-api-key"), KEY)
        self.assertFalse([x for x in SEEN if "/api/environments" in x[1]])
        r = self.conn("arcane", api_key=KEY).test()
        self.assertTrue(r.ok, r.message)
        self.assertEqual(r.version, "3.0.1")
        self.assertIn("3 environnements, 9 conteneurs, 1 mise à jour d'image ; mise à jour d'Arcane disponible", r.message)

    def test_arcane_2_environments_still_read(self):
        """An Arcane 2 has no /api/agents: the connector keeps its /api/environments routes."""
        self.route("/api/version", {"currentVersion": "v2.17.3", "newestVersion": "v2.17.3", "updateAvailable": False})
        self.route("/api/environments", {"success": True, "data": [{"id": "0", "name": "local", "status": "online", "apiUrl": "http://localhost:3552"}]})
        self.route("/api/environments/0/containers?start=0&limit=200&includeInternal=true", {"success": True, "data": [
            {"id": "a", "names": ["/web"], "image": "nginx:latest", "state": "running", "status": "Up 2 days (healthy)"}],
            "pagination": {"totalItems": 1}})
        d = self.conn("arcane", api_key=KEY).collect()
        self.assertEqual(d["environments"][0]["containers"]["total"], 1)
        self.assertTrue([x for x in SEEN if "/api/agents" in x[1]])

    def test_not_arcane(self):
        self.route("/api/version", {"autre": 1})
        self.assertFalse(self.conn("arcane", api_key=KEY).test().ok)

class Glances(Base):
    def setUp(self):
        super().setUp()
        from connectors import homelab_more
        homelab_more._glances_off.clear()
        homelab_more._glances_plugins.clear()
        homelab_more._glances_api.clear()

    def test_glances_5_not_asked_api_4_at_every_pass(self):
        """The API that answered is asked first next time: a Glances 5 gets one 404 on /api/4/status, at the first pass only"""
        self.route("/api/5/version", {"version": "5.0.0"})
        self.route("/api/5/quicklook", {"cpu": 6.2, "mem": 31.5})
        for _ in range(3):
            self.assertEqual(self.conn("glances").collect()["version"], "5.0.0")
        self.assertEqual(sum(1 for x in SEEN if "/api/4/status" in x[1]), 1)

    def test_a_plugin_this_glances_lacks_is_never_called(self):
        self.route("/api/4/status", {"version": "4.5.8"})
        self.route("/api/4/quicklook", {"cpu": 5, "mem": 20})
        self.route("/api/4/pluginslist", ["load", "fs", "system", "alert"])
        self.route("/api/4/sensors", {"error": "Unknown plugin sensors"}, code=400)
        self.conn("glances").collect()
        self.conn("glances").collect()
        self.assertFalse([x for x in SEEN if "/api/4/sensors" in x[1]])
        self.assertEqual(sum(1 for x in SEEN if "/api/4/pluginslist" in x[1]), 1)

    def test_plugin_off_not_asked_again_for_an_hour(self):
        """A plugin switched off in Glances (400 « Unknown plugin ») is not asked at every pass, only again after an hour."""
        from connectors import homelab_more
        self.route("/api/4/status", {"version": "4.5.8"})
        self.route("/api/4/quicklook", {"cpu": 5, "mem": 20})
        self.route("/api/4/sensors", {"error": "Unknown plugin sensors"}, code=400)
        def sensors():
            return sum(1 for x in SEEN if "/api/4/sensors" in x[1])
        self.conn("glances").collect()
        self.conn("glances").collect()
        self.assertEqual(sensors(), 1)
        homelab_more._glances_off[(self.url, "sensors")] = 0   # the hour is over
        self.conn("glances").collect()
        self.assertEqual(sensors(), 2)

    def test_v4(self):
        self.route("/api/4/status", {"version": "4.5.8"})
        self.route("/api/4/quicklook", {"cpu": 12.5, "mem": 85.0})
        self.route("/api/4/load", {"min1": 0.5, "min5": 0.71, "min15": 0.7, "cpucore": 16})
        self.route("/api/4/system", {"hr_name": "Debian GNU/Linux 13 64bit"})
        self.route("/api/4/fs", [{"mnt_point": "/", "percent": 9.2, "free": 5 * 2**30}, {"mnt_point": "/data", "percent": 93.0, "free": 2**30}])
        self.route("/api/4/alert", [{"begin": 1, "end": -1, "state": "CRITICAL", "type": "MEM"}, {"begin": 1, "end": 5, "state": "WARNING", "type": "CPU"}])
        d = self.conn("glances").collect()
        f = facts(d)
        self.assertEqual(d["version"], "4.5.8")
        self.assertEqual((f["Mémoire"]["tone"], f["Charge (5 min)"]["value"], f["Disque le plus plein"]["tone"]), ("warn", "0.71 / 16 cœurs", "warn"))
        self.assertEqual(d["problems"], ["disque /data plein à 93 %", "alerte Glances MEM : critical"])

    def test_host_for_health(self):
        """The machine itself, for the Health tab: real disks only (bind mounts, snaps and the same device twice left out), hottest core."""
        gb = 1024 ** 3
        self.route("/api/4/status", {"version": "4.5.8"})
        self.route("/api/4/quicklook", {"cpu": 12.5, "mem": 41.0})
        self.route("/api/4/load", {"min1": 0.4, "min5": 0.5, "min15": 0.6, "cpucore": 8})
        self.route("/api/4/fs", [{"mnt_point": "/", "device_name": "/dev/sda1", "size": 100 * gb, "used": 40 * gb, "percent": 40.0},
                                 {"mnt_point": "/etc/hosts", "device_name": "/dev/sda1", "size": 100 * gb, "used": 40 * gb, "percent": 40.0},
                                 {"mnt_point": "/glances/conf", "device_name": "/dev/sdc1", "size": 50 * gb, "used": 5 * gb, "percent": 10.0},
                                 {"mnt_point": "/data", "device_name": "/dev/sdb1", "size": 1000 * gb, "used": 900 * gb, "percent": 90.0},
                                 {"mnt_point": "/mnt/again", "device_name": "/dev/sdb1", "size": 1000 * gb, "used": 900 * gb, "percent": 90.0}])
        self.route("/api/4/sensors", [{"label": "Core 0", "type": "temperature_core", "value": 48},
                                      {"label": "Package id 0", "type": "temperature_core", "value": 55}, {"label": "fan", "type": "fan_speed", "value": 900}])
        h = self.conn("glances").collect()["host"]
        self.assertEqual((h["via"], h["cpu"], h["mem_pct"], h["cores"], h["load"], h["temp"]), ("Glances", 12.5, 41.0, 8, [0.4, 0.5, 0.6], 55))
        self.assertEqual(h["disks"], [{"mount": "/", "size_gb": 100.0, "used_gb": 40.0, "used_pct": 40},
                                      {"mount": "/dev/sdc1", "size_gb": 50.0, "used_gb": 5.0, "used_pct": 10},
                                      {"mount": "/data", "size_gb": 1000.0, "used_gb": 900.0, "used_pct": 90}])

    def test_v5(self):
        """Glances 5: /api/5, no /status route any more (the version comes from /version), fs under « data »."""
        self.route("/api/5/version", {"version": "5.0.0", "time_since_update": 2.0, "_levels": {}})
        self.route("/api/5/quicklook", {"cpu": 6.2, "mem": 31.5, "_levels": {}})
        self.route("/api/5/load", {"min1": 0.84, "min5": 0.82, "min15": 0.79, "cpucore": 16, "_levels": {}})
        self.route("/api/5/system", {"hr_name": "Debian GNU/Linux 13 64bit"})
        self.route("/api/5/fs", {"data": [{"mnt_point": "/rootfs", "percent": 25.0, "free": 400 * 2**30}, {"mnt_point": "/data", "percent": 92.0, "free": 2**30}],
                                 "free_space": 0, "_levels": {}})
        self.route("/api/5/alert", [{"begin": 1, "end": -1, "state": "WARNING", "type": "LOAD"}])
        d = self.conn("glances").collect()
        f = facts(d)
        self.assertEqual(d["version"], "5.0.0")
        self.assertEqual((f["Processeur"]["value"], f["Charge (5 min)"]["value"], f["Disque le plus plein"]["tone"]), ("6 %", "0.82 / 16 cœurs", "warn"))
        self.assertEqual(d["problems"], ["disque /data plein à 92 %", "alerte Glances LOAD : warning"])


    def test_v5_in_a_container_one_row_per_disk(self):
        """Glances 5 in a container (Tower) lists every file mounted into it: the fullest disk and the full ones are counted per device."""
        nv = [{"mnt_point": m, "device_name": "/dev/sda1", "size": 2e12, "percent": 74.8, "free": 4e11}
              for m in ("/usr/bin/nvidia-smi", "/etc/hosts", "/rootfs/var/lib/docker/rootfs/overlayfs/1/usr/bin/nvidia-smi")]
        fs = nv + [{"mnt_point": "/rootfs", "device_name": "/dev/sda1", "size": 2e12, "percent": 74.8, "free": 4e11},
                   {"mnt_point": "/rootfs/mnt/media", "device_name": "/dev/sdb2", "size": 2e12, "percent": 91.0, "free": 1e11},
                   {"mnt_point": "/rootfs/home/media", "device_name": "/dev/sdb2", "size": 2e12, "percent": 91.0, "free": 1e11},
                   {"mnt_point": "/glances/conf/glances.conf", "device_name": "/dev/sdc1", "size": 1e11, "percent": 10.0, "free": 9e10}]
        from connectors import homelab_more
        disks = homelab_more._real_disks(fs)
        self.assertEqual(sorted(n for n, _ in disks), ["/", "/dev/sdc1", "/mnt/media"])
        self.assertEqual(max(disks, key=lambda d: d[1]["percent"])[0], "/mnt/media")
    def test_v3_fallback(self):
        self.route("/api/3/quicklook", {"cpu": 5, "mem": 20})
        self.route("/api/3/alert", [[1, -1, "WARNING", "LOAD", 3.0]])
        d = self.conn("glances").collect()
        self.assertIsNone(d["version"])
        self.assertEqual(d["problems"], ["alerte Glances LOAD : warning"])


class GpuViewR(Base):
    def test_hosts_and_gpus(self):
        self.route("/api/v1/health", {"status": "ok", "version": "0.12.0", "gpu_count": 2, "hosts_total": 2, "hosts_online": 1, "hosts_offline": 1})
        self.route("/api/v1/hosts", {"hosts": [{"id": "local", "label": "Jarvis", "hostname": "0ec0f7233a3a", "status": "online"}, {"id": "a1", "label": "Tower", "status": "offline"}]})
        self.route("/api/v1/gpus", {"gpus": [{"host_id": "local", "name": "RTX 3090", "temperature": 88, "utilization": 97}]})
        d = self.conn("gpuviewr", token=KEY).collect()
        f = facts(d)
        self.assertEqual(d["version"], "0.12.0")
        self.assertEqual((f["Machines"]["value"], f["GPU le plus chaud"]["tone"], f["GPU le plus occupé"]["value"]), ("1/2 en ligne", "bad", "97 %"))
        self.assertEqual(d["problems"], ["machine « Tower » hors ligne", "GPU RTX 3090 (Jarvis) à 88 °C"])
        self.assertEqual(SEEN[-1][2].get("Authorization"), f"Bearer {KEY}")
        jarvis, tower = d["machines"]
        self.assertEqual((jarvis["name"], jarvis["hostname"], jarvis["online"], tower["online"], tower["gpus"]), ("Jarvis", "0ec0f7233a3a", True, False, []))
        self.assertEqual(jarvis["gpus"], [{"name": "RTX 3090", "temp": 88.0, "util": 97.0, "mem_used": None, "mem_total": None, "power": None}])
        self.assertEqual(jarvis["models"], [])   # GpuViewR without /llm: no model, no failure

    def test_models_and_day_stats(self):
        self.route("/api/v1/health", {"version": "0.12.1", "gpu_count": 1, "hosts_total": 1, "hosts_online": 1})
        self.route("/api/v1/hosts", {"hosts": [{"id": "local", "label": "Jarvis", "status": "online"}]})
        self.route("/api/v1/gpus", {"gpus": [{"host_id": "local", "gpu_index": 0, "name": "Radeon", "temperature": 31, "utilization": 0}]})
        self.route("/api/v1/gpus/stats?host=local&gpu=0&range=24h", {"stats": {"temp_max": 58, "util_avg": 0.16, "util_max": 97, "mem_max": 23864, "pow_avg": 7.46, "fan_max": None}})
        self.route("/api/v1/llm", {"processes": [{"host_id": "local", "gpu_index": 0, "llm_model": "Qwen3-Coder-30B", "llm_runtime": "llamacpp",
                                                  "llm_state": "idle", "used_memory": 1, "gtt_memory": 2}, {"host_id": "other", "llm_model": "x"}]})
        m = self.conn("gpuviewr", token=KEY).collect()["machines"][0]   # older GpuViewR: no fleet route, one call per GPU
        self.assertEqual(m["gpus"][0]["day"], {"temp_max": 58.0, "util_avg": 0.2, "util_max": 97.0, "mem_max": 23864.0, "pow_avg": 7.5})
        self.assertEqual(m["models"], [{"model": "Qwen3-Coder-30B", "alias": None, "port": None, "runtime": "llamacpp", "state": "idle", "gpu": 0, "mem_mb": 3.0}])
        self.assertEqual(m["ips"], [])

    def test_v013_ips_fleet_stats_port_update(self):
        self.route("/api/v1/health", {"version": "0.13.0", "gpu_count": 1, "hosts_total": 1, "hosts_online": 1, "update_available": True, "latest_version": "0.14.0"})
        self.route("/api/v1/hosts", {"hosts": [{"id": "a1", "label": "Deb13", "hostname": "deb13tower", "status": "online", "ips": ["10.0.0.9"], "remote_addr": "10.0.0.9"}]})
        self.route("/api/v1/gpus", {"gpus": [{"host_id": "a1", "gpu_index": 0, "name": "RTX", "temperature": 41}]})
        self.route("/api/v1/gpus/stats/all?range=24h", {"stats": [{"host_id": "a1", "gpu_index": 0, "temp_max": 43, "util_avg": 6.44}]})
        self.route("/api/v1/llm", {"processes": [{"host_id": "a1", "llm_model": "qwen", "llm_alias": "q", "llm_port": 8080}]})
        d = self.conn("gpuviewr", token=KEY).collect()
        m = d["machines"][0]
        self.assertEqual((m["ips"], m["hostname"], m["gpus"][0]["day"]), (["10.0.0.9", "10.0.0.9"], "deb13tower", {"temp_max": 43.0, "util_avg": 6.4}))
        self.assertEqual((m["models"][0]["alias"], m["models"][0]["port"]), ("q", 8080))
        self.assertNotIn("/api/v1/gpus/stats?", " ".join(x[1] for x in SEEN))   # the fleet call only
        self.assertEqual(d["app_update"], "0.14.0")
        self.assertIn("mise à jour de GpuViewR disponible : 0.14.0", d["problems"])

    def test_gpu_details_and_processes(self):
        self.route("/api/v1/health", {"version": "0.13.3", "gpu_count": 1, "hosts_total": 2, "hosts_online": 1})
        self.route("/api/v1/hosts", {"hosts": [{"id": "a1", "label": "Jarvis", "status": "online"}, {"id": "b2", "label": "Tower", "status": "offline"}]})
        self.route("/api/v1/gpus", {"gpus": [{"host_id": "a1", "gpu_index": 0, "name": "Radeon 8060S", "temperature": 30, "driver_version": "6.4",
                                              "fan_speed": None, "power_limit": 120, "temp_limit": 100, "memory_shared": True}]})
        self.route("/api/v1/processes?host=a1", {"processes": [{"process_name": "Xorg", "gpu_index": 0, "used_memory": 90},
                                                               {"process_name": "llama-server", "gpu_index": 0, "used_memory": 2, "gtt_memory": 20000,
                                                                "llm_runtime": "llamacpp", "llm_model": "Qwen3-Coder"}]})
        jarvis, tower = self.conn("gpuviewr", token=KEY).collect()["machines"]
        g = jarvis["gpus"][0]
        self.assertEqual((g["index"], g["driver"], g["power_limit"], g["temp_limit"], g["shared"]), (0, "6.4", 120.0, 100.0, True))
        self.assertNotIn("fan", g)
        self.assertEqual(jarvis["processes"], [{"name": "llama-server", "gpu": 0, "mem_mb": 20002.0, "runtime": "llamacpp", "model": "Qwen3-Coder"},
                                               {"name": "Xorg", "gpu": 0, "mem_mb": 90.0}])
        self.assertEqual(tower["processes"], [])   # offline: not asked
        self.assertNotIn("/api/v1/processes?host=b2", [x[1] for x in SEEN])

    def test_api_off(self):
        self.route("/api/v1/health", {"error": "API access is disabled (Settings > API)"}, code=403)
        with self.assertRaises(ConnectorError) as e:
            self.conn("gpuviewr", token=KEY).collect()
        self.assertIn("API désactivée", str(e.exception))


class SpeedtestTracker(Base):
    def test_latest(self):
        at = (datetime.now(timezone.utc) - timedelta(hours=3)).strftime("%Y-%m-%dT%H:%M:%S.000000Z")
        self.route("/api/healthcheck", {"message": "Speedtest Tracker is running!"})
        self.route("/api/v1/results/latest", {"data": {"id": 9, "ping": 7.4, "download": 117_500_000, "upload": 87_500_000, "download_bits": 940_000_000,
                                                       "upload_bits": 700_000_000, "healthy": False, "status": "completed", "created_at": at,
                                                       "data": {"isp": "Free SAS"}}, "message": "ok"})
        d = self.conn("speedtest-tracker", token=KEY).collect()
        f = facts(d)
        self.assertEqual((f["Descendant"]["value"], f["Descendant"]["tone"], f["Montant"]["value"], f["Ping"]["value"]), ("940 Mbit/s", "warn", "700 Mbit/s", "7 ms"))
        self.assertEqual((f["Dernier test"]["value"], f["Fournisseur"]["value"]), ("il y a 3 h 00", "Free SAS"))
        self.assertEqual(d["problems"], ["dernier test sous les seuils réglés dans Speedtest Tracker"])

    def test_old_or_failed(self):
        at = (datetime.now(timezone.utc) - timedelta(days=3)).isoformat()
        self.route("/api/healthcheck", {"message": "ok"})
        self.route("/api/v1/results/latest", {"status": "failed", "created_at": at})
        d = self.conn("speedtest-tracker", token=KEY).collect()
        self.assertEqual(d["problems"], ["dernier test en échec", "aucun test depuis 3 j 0 h"])


class NetAlertX(Base):
    def test_totals_and_down(self):
        self.route("/devices/totals", [120, 85, 5, 2, 1, 12])
        self.route("/devices/by-status", [{"devName": "Imprimante", "devLastIP": "10.0.0.7"}])
        d = self.conn("netalertx", token=KEY).collect()
        f = facts(d)
        self.assertEqual((f["Appareils"]["value"], f["Nouveaux"]["tone"], f["Absents (alerte)"]["tone"]), ("120", "warn", "bad"))
        self.assertEqual(d["problems"], ["« Imprimante » absent", "2 nouveaux appareils à valider dans NetAlertX"])

    def test_refused(self):
        self.route("/devices/totals", {"success": False, "message": "ERROR: Not authorized", "error": "Forbidden"}, code=403)
        with self.assertRaises(ConnectorError) as e:
            self.conn("netalertx", token="faux").collect()
        self.assertIn("accès refusé", str(e.exception))


class Wazuh(Base):
    def test_agents(self):
        self.route("/security/user/authenticate", {"data": {"token": "jwt"}, "error": 0}, method="POST")
        self.route("/", {"data": {"api_version": "4.14.1", "title": "Wazuh API REST"}})
        self.route("/agents/summary/status", {"data": {"connection": {"active": 4, "disconnected": 1, "never_connected": 1, "pending": 0, "total": 6}}})
        self.route("/agents", {"data": {"affected_items": [{"name": "pc-salon"}], "total_affected_items": 1}})
        d = self.conn("wazuh", username="myservices", password=KEY).collect()
        f = facts(d)
        self.assertEqual(d["version"], "4.14.1")
        self.assertEqual((f["Agents"]["value"], f["Agents"]["tone"]), ("4/6 actifs", "bad"))
        self.assertEqual(d["problems"], ["agent « pc-salon » déconnecté", "1 agent jamais connecté"])
        self.assertEqual(SEEN[0][0], "POST")
        self.assertTrue(SEEN[0][2].get("Authorization", "").startswith("Basic "))
        self.assertEqual(SEEN[-1][2].get("Authorization"), "Bearer jwt")

    def test_alerts_of_the_indexer(self):
        self.route("/security/user/authenticate", {"data": {"token": "jwt"}}, method="POST")
        self.route("/", {"data": {"api_version": "4.14.1"}})
        self.route("/agents/summary/status", {"data": {"connection": {"active": 2, "total": 2}}})
        self.route("/wazuh-alerts-*/_search", {"hits": {"total": {"value": 41}}, "aggregations": {"serious": {"doc_count": 3, "rules": {"buckets": [
            {"key": "Multiple authentication failures", "doc_count": 3, "level": {"value": 13.0}}]}},
            "hours": {"buckets": [{"key": 1792764000000, "doc_count": 40, "serious": {"doc_count": 3}}, {"key": 1792767600000, "doc_count": 1, "serious": {"doc_count": 0}}]}}}, method="POST")
        c = self.conn("wazuh", username="myservices", password=KEY, indexer_url=self.url, indexer_username="r", indexer_password=KEY)
        d = c.collect()
        f = facts(d)
        self.assertEqual((f["Alertes 24 h"]["value"], f["Graves (24 h)"]["value"], f["Graves (24 h)"]["tone"]), ("41", "3", "bad"))
        self.assertEqual(d["problems"], ["alerte « Multiple authentication failures » : 3 fois en 24 h (niveau 13)"])
        self.assertEqual(d["alerts"], {"total": 41, "serious": 3, "level": 13, "rules": [{"name": "Multiple authentication failures", "count": 3, "level": 13}],
                                       "hours": [{"t": 1792764000, "n": 40, "serious": 3}, {"t": 1792767600, "n": 1, "serious": 0}]})
        self.assertEqual(d["agents"], {"active": 2, "disconnected": 0, "never": 0, "total": 2})
        self.assertEqual(SEEN[-1][0], "POST")
        self.assertTrue(SEEN[-1][2].get("Authorization", "").startswith("Basic "))
        self.route("/wazuh-alerts-*/_search", {"error": "denied"}, method="POST", code=403)
        d = c.collect()
        self.assertEqual(facts(d)["Alertes 24 h"]["value"], "illisibles")
        self.assertEqual(d["problems"], ["alertes Wazuh illisibles : accès refusé (utilisateur de l'indexeur)"])
        self.assertNotIn("alerts", d)
        # without the indexer: the agents only, no call to it
        self.assertNotIn("Alertes 24 h", facts(self.conn("wazuh", username="myservices", password=KEY).collect()))

    def test_per_machine(self):
        """SCA, syscollector and vulnerabilities by the IP of the agent; a disconnected agent and the manager are not read."""
        self.route("/security/user/authenticate", {"data": {"token": "jwt"}}, method="POST")
        self.route("/", {"data": {"api_version": "4.14.1"}})
        self.route("/agents/summary/status", {"data": {"connection": {"active": 1, "disconnected": 1, "total": 2}}})
        self.route("/agents", {"data": {"affected_items": [{"id": "000", "name": "manager", "ip": "127.0.0.1", "status": "active"},
                                                           {"id": "001", "name": "srv", "ip": "10.0.0.5", "status": "active"},
                                                           {"id": "002", "name": "pc", "ip": "10.0.0.6", "status": "disconnected"},
                                                           {"id": "003", "name": "any", "ip": "any", "status": "active"}]}})
        self.route("/sca/001", {"data": {"affected_items": [{"policy_id": "cis_debian12", "name": "CIS Debian 12", "score": 62, "pass": 120, "fail": 73}]}})
        self.route("/syscollector/001/hardware", {"data": {"affected_items": [{"cpu": {"name": "Intel N100", "cores": 4}, "ram": {"total": 16 * 1024 ** 2}}]}})
        self.route("/syscollector/001/packages", {"data": {"affected_items": [{}], "total_affected_items": 812}})
        self.route("/syscollector/001/ports", {"data": {"affected_items": [{"local": {"port": 22}, "protocol": "tcp", "process": "sshd"},
                                                                         {"local": {"port": 22}, "protocol": "tcp", "process": "sshd"},
                                                                         {"local": {"port": 443}, "protocol": "tcp"},
                                                                         {"local": {"ip": "127.0.0.1", "port": 6379}, "protocol": "tcp", "process": "redis-server"}]}})
        self.route("/wazuh-alerts-*/_search", {"hits": {"total": {"value": 0}}}, method="POST")
        self.route("/wazuh-states-vulnerabilities-*/_search", {"aggregations": {"agents": {"buckets": [
            {"key": "001", "sev": {"buckets": [{"key": "Critical", "doc_count": 2}, {"key": "Medium", "doc_count": 9}]},
             "worst": {"cve": {"buckets": [{"key": "CVE-2025-1", "sev": {"buckets": [{"key": "High"}]}, "pkg": {"buckets": [{"key": "curl"}]}},
                                           {"key": "CVE-2025-2", "sev": {"buckets": [{"key": "Critical"}]}, "pkg": {"buckets": [{"key": "openssl"}]}}]}}},
            {"key": "999", "sev": {"buckets": [{"key": "Critical", "doc_count": 5}]}}]}}}, method="POST")
        d = self.conn("wazuh", username="myservices", password=KEY, indexer_url=self.url, indexer_username="r", indexer_password=KEY).collect()
        self.assertEqual(set(d["machines"]), {"10.0.0.5", "10.0.0.6"})
        srv = d["machines"]["10.0.0.5"]
        self.assertEqual(srv["sca"], [{"name": "CIS Debian 12", "score": 62, "pass": 120, "fail": 73}])
        self.assertEqual(srv["hardware"], {"cpu": "Intel N100", "cores": 4, "ram_gb": 16.0})
        self.assertEqual(srv["packages"], 812)
        self.assertEqual(srv["ports"], [{"port": 22, "proto": "tcp", "process": "sshd"}, {"port": 443, "proto": "tcp", "process": None},
                                        {"port": 6379, "proto": "tcp", "process": "redis-server", "local": True}])
        self.assertEqual(srv["vulns"], {"critical": 2, "high": 0, "medium": 9, "low": 0, "worst": [
            {"id": "CVE-2025-2", "severity": "Critical", "package": "openssl"}, {"id": "CVE-2025-1", "severity": "High", "package": "curl"}]})
        self.assertEqual(d["machines"]["10.0.0.6"], {"agent": "pc", "status": "disconnected"})
        self.assertEqual((facts(d)["Vulnérabilités critiques"]["value"], facts(d)["Vulnérabilités critiques"]["tone"]), ("2", "bad"))
        self.assertNotIn("/sca/002", [x[1] for x in SEEN])

    def test_dashboard_or_http_address(self):
        with self.assertRaisesRegex(ConnectorError, "le tableau de bord"):   # no API route here: the dashboard's address
            self.conn("wazuh", username="myservices", password=KEY).collect()
        c = self.conn("wazuh", username="myservices", password=KEY)
        with patch.object(c.ctx, "http", side_effect=ConnectorError("injoignable (Remote end closed connection without response)")), \
                self.assertRaisesRegex(ConnectorError, "qu'en https"):
            c.collect()


class Analytics(Base):
    def test_umami(self):
        self.route("/api/auth/login", {"token": "tok", "user": {"username": "myservices"}}, method="POST")
        self.route("/api/websites", {"data": [{"id": "a", "name": "blog"}, {"id": "b", "name": "vieux"}], "count": 2})
        self.route("/api/websites/a/stats", {"pageviews": {"value": 120, "prev": 100}, "visitors": {"value": 40, "prev": 30}})
        self.route("/api/websites/b/stats", {"pageviews": 0, "visitors": 0})   # Umami 3: bare numbers
        d = self.conn("umami", username="myservices", password=KEY).collect()
        f = facts(d)
        self.assertEqual((f["Sites"]["value"], f["Visiteurs (24 h)"]["value"], f["Pages vues (24 h)"]["value"]), ("2", "40", "120"))
        self.assertEqual(d["problems"], ["site « vieux » : aucune page vue en 24 h (script de suivi absent ?)"])
        self.assertEqual(SEEN[-1][2].get("Authorization"), "Bearer tok")

    def test_rybbit(self):
        self.route("/api/organizations", [{"id": "org1", "name": "Moi"}])
        self.route("/api/organizations/org1/sites", [{"siteId": 1, "name": "echosystem"}])
        self.route("/api/sites/1/overview", {"data": {"users": 15, "pageviews": 60, "sessions": 20}})
        d = self.conn("rybbit", api_key=KEY).collect()
        self.assertEqual(facts(d)["Le plus visité"]["value"], "echosystem (60 pages)")
        self.assertIn("past_minutes_start=1440", SEEN[-1][1])

    def test_rybbit_given_sites(self):
        self.route("/api/sites/7/overview", {"data": {"users": 0, "pageviews": 0}})
        d = self.conn("rybbit", api_key=KEY, sites="7").collect()
        self.assertEqual(len(d["problems"]), 1)
        self.assertNotIn("/api/organizations", [s[1] for s in SEEN])


class Tautulli(Base):
    def r(self, cmd, data, result="success"):
        self.route(f"/api/v2?apikey={KEY}&cmd={cmd}", {"response": {"result": result, "message": None, "data": data}})

    def test_plex_and_streams(self):
        self.r("get_tautulli_info", {"tautulli_version": "v2.15.2"})
        self.r("server_status", {"connected": False})
        self.r("get_activity", {"stream_count": "2", "stream_count_transcode": 1})
        self.r("update_check", {"update": True})
        d = self.conn("tautulli", api_key=KEY).collect()
        f = facts(d)
        self.assertEqual(d["version"], "2.15.2")
        self.assertEqual((f["Plex"]["tone"], f["Lectures en cours"]["value"]), ("bad", "2"))
        self.assertEqual(d["problems"], ["Tautulli ne joint plus Plex", "mise à jour de Tautulli disponible"])


class MiniServ(BaseHTTPRequestHandler):
    server_version, sys_version = "MiniServ/2.302", ""   # the Server header sent by send_response()

    def log_message(self, *a):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()


class Webmin(unittest.TestCase):
    def test_version_from_header(self):
        srv = HTTPServer(("127.0.0.1", 0), MiniServ)
        threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        try:
            c = connectors.TYPES["webmin"]({"type": "webmin", "name": "w", "url": f"http://127.0.0.1:{srv.server_port}"}, Context(timeout=5))
            d = c.collect()
        finally:
            srv.shutdown()
        self.assertEqual(d["version"], "2.302")
        self.assertEqual(d["problems"], [])

    def test_not_webmin(self):
        srv = HTTPServer(("127.0.0.1", 0), type("Quiet", (BaseHTTPRequestHandler,), {"log_message": lambda *a: None}))
        threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        try:
            box = connectors.TYPES["webmin"]({"type": "webmin", "name": "w", "url": f"http://127.0.0.1:{srv.server_port}"}, Context(timeout=5))
            with self.assertRaises(ConnectorError):
                box.collect()
        finally:
            srv.shutdown()
