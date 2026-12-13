"""A machine's Network tab: interfaces, addresses, gateways and DNS servers read by hostinfo.ADDR_SH (SSH or Linux agent 17), reverse DNS
(collect/ptr.py), the UniFi WAN address and the AdGuard rewrites pointing to a machine.

  python3 -m unittest discover -s tests
"""
import subprocess
import sys
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from msv.core import config  # noqa: E402
from msv.collect import bandwidth, hostinfo, ptr  # noqa: E402
from msv.machines import agents  # noqa: E402

with mock.patch.dict(config.CFG, {"meta": str(ROOT / "services-meta.example.json")}):
    from msv.collect import myservices  # noqa: E402

OUT = """##NETV 1
##IF eno1 up 0c:c4:7a:AA:bb:01 hw
##IF eno2 down 0c:c4:7a:aa:bb:02 hw
##IF wlan0 dormant 00:00:00:00:00:00 wifi
##IF docker0 up 02:42:ac:11:00:01 sw
##IF veth12ab up 02:42:ac:11:00:02 sw
##IF wg0 unknown - sw
##IP eno1 inet 192.168.1.20/24 global
##IP eno1 inet6 2001:db8::20/64 global
##IP eno1 inet6 fe80::1/64 link
##IP docker0 inet 172.17.0.1/16 global
##IP wg0 inet 10.8.0.1/24 global
##IP vmbr0@if3 inet 192.168.1.21/24 global
##GW4 default via 192.168.1.1 dev eno1 proto dhcp metric 100
##RDNS Global:
##RDNS Link 2 (eno1): 192.168.1.53 192.168.1.54#dns.lan fe80::1%eno1
##RDNS Link 3 (wg0): 192.168.1.53
##NS 127.0.0.53
"""


class ParseAddr(unittest.TestCase):
    def test_interfaces_addresses_and_kinds(self):
        net = hostinfo.parse_addr(OUT)
        by = {it["name"]: it for it in net["ifaces"]}
        self.assertEqual(by["eno1"]["v4"], ["192.168.1.20/24"])
        self.assertEqual(by["eno1"]["v6"], ["2001:db8::20/64"])   # link-local left out
        self.assertEqual(by["eno1"]["mac"], "0c:c4:7a:aa:bb:01")
        self.assertFalse(by["eno2"]["up"])
        self.assertEqual(by["wlan0"]["kind"], "wifi")
        self.assertIsNone(by["wlan0"]["mac"])
        self.assertTrue(by["wg0"]["up"])   # « unknown »: a tunnel has no carrier, it is up
        self.assertTrue(by["docker0"]["virtual"] and by["veth12ab"]["virtual"])
        self.assertFalse(by["wg0"]["virtual"] or by["eno1"]["virtual"])
        self.assertEqual(by["vmbr0"]["v4"], ["192.168.1.21/24"])   # missed by the sysfs loop: created from its address, « @if3 » dropped

    def test_gateway_and_resolved_servers(self):
        net = hostinfo.parse_addr(OUT)
        self.assertEqual(net["gw4"], {"ip": "192.168.1.1", "dev": "eno1"})
        self.assertIsNone(net["gw6"])
        self.assertEqual(net["resolver_source"], "resolved")
        self.assertEqual([(r["ip"], r["link"]) for r in net["resolvers"]], [("192.168.1.53", "eno1"), ("192.168.1.54", "eno1"), ("fe80::1", "eno1")])

    def test_resolv_conf_when_no_resolved(self):
        net = hostinfo.parse_addr("##NETV 1\n##NS 192.168.1.53\n##NS 192.168.1.53\n##NS 127.0.0.53\n")
        self.assertEqual(net["resolver_source"], "resolv.conf")
        self.assertEqual([(r["ip"], r["stub"]) for r in net["resolvers"]], [("192.168.1.53", False), ("127.0.0.53", True)])
        self.assertIsNone(hostinfo.parse_addr("##NETV 1\n")["resolver_source"])

    def test_old_agent_without_the_command(self):
        self.assertIsNone(hostinfo.parse_addr("##OS Debian\n"))

    def test_the_script_runs_and_reads(self):
        out = subprocess.run(["bash", "-c", hostinfo.ADDR_SH], capture_output=True, text=True, timeout=20).stdout
        self.assertIsNotNone(hostinfo.parse_addr(out))

    def test_ssh_reads_it_with_the_rest(self):
        self.assertIsNotNone(hostinfo.parse_host_info("##OS Debian\n" + OUT)["net"])
        self.assertIsNone(hostinfo.parse_host_info("##OS Debian\n")["net"])


class Agent(unittest.TestCase):
    def test_agent_17_sends_it(self):
        self.assertIn(hostinfo.ADDR_SH, agents.inventory_commands())
        self.assertGreaterEqual(int(agents.LINUX_VERSION), 17)
        remote = "##OS Debian\n##UP 1\n"
        inv = agents.linux_inventory({"data": {"kind": "linux", "cmds": {hostinfo.REMOTE: [0, remote], hostinfo.ADDR_SH: [0, OUT]}}})
        self.assertEqual(inv["info"]["net"]["gw4"]["ip"], "192.168.1.1")

    def test_older_agent_still_serves_the_inventory(self):
        report = {"data": {"kind": "linux", "cmds": {hostinfo.REMOTE: [0, "##OS Debian\n##UP 1\n"]}}}
        self.assertIsNone(agents.linux_inventory(report)["info"]["net"])
        self.assertNotIn("info", agents.inventory_gaps(report))   # never a reason to fall back to SSH


class Ptr(unittest.TestCase):
    def setUp(self):
        ptr.reset()

    def test_wanted_main_and_global_addresses(self):
        self.assertEqual(ptr.wanted("192.168.1.20", ["192.168.1.20/24", "2001:4860::1/64", "10.8.0.1/24", "8.8.4.4/32", "bad"]), ["192.168.1.20", "2001:4860::1", "8.8.4.4"])

    def test_kept_a_day(self):
        calls = []
        ask = lambda ip: calls.append(ip) or "host.example."  # noqa: E731
        self.assertEqual(ptr.lookup(["10.0.0.1"], now=1000, ask=ask), {"10.0.0.1": "host.example."})
        ptr.lookup(["10.0.0.1"], now=1000 + ptr.TTL_S - 1, ask=ask)
        self.assertEqual(calls, ["10.0.0.1"])
        ptr.lookup(["10.0.0.1"], now=1000 + ptr.TTL_S + 1, ask=ask)
        self.assertEqual(len(calls), 2)

    def test_slow_resolver_does_not_hold_the_collection(self):
        with mock.patch.object(ptr, "WAIT_S", 0.2):
            t0 = time.monotonic()
            got = ptr.lookup(["10.0.0.2"], now=1000, ask=lambda ip: time.sleep(1) or "late")
            self.assertLess(time.monotonic() - t0, 0.8)
        self.assertEqual(got, {"10.0.0.2": None})
        self.assertFalse(ptr._cache["10.0.0.2"][2])   # asked again after TTL_FAILED_S, not a day


class Wan(unittest.TestCase):
    def test_unifi_gateway_wan_address(self):
        self.assertEqual(bandwidth.unifi_wan_ip([{"type": "usw"}, {"type": "udm", "wan1": {"ip": "8.8.8.8"}}]), "8.8.8.8")
        self.assertIsNone(bandwidth.unifi_wan_ip([{"type": "udm", "wan1": {"ip": "100.64.1.2"}}]))   # CGNAT: not the public address
        self.assertIsNone(bandwidth.unifi_wan_ip([{"type": "udm", "wan1": {}}]))
        self.assertIsNone(bandwidth.unifi_wan_ip([]))


class FreeboxWan(unittest.TestCase):
    STATE = {"mynetwork/home": {"at": 1000, "last": {"freebox": {"connection": {"state": "up", "ipv4": "8.8.8.8"}}}}}

    def test_freebox_address_from_mynetwork(self):
        self.assertEqual(bandwidth.freebox_wan_ip(self.STATE), "8.8.8.8")
        self.assertIsNone(bandwidth.freebox_wan_ip({"mynetwork/home": {"at": 1000, "last": {"freebox": {"connection": {"state": "up"}}}}}))   # MynetworK 0.13.13
        self.assertIsNone(bandwidth.freebox_wan_ip({"adguard/x": {"at": 1, "last": {}}}))

    def test_freebox_first_then_unifi(self):
        unifi = [{"type": "udm", "wan1": {"ip": "9.9.9.9"}}]
        self.assertEqual(myservices.wan_address(self.STATE, unifi), {"ip": "8.8.8.8", "source": "freebox"})
        self.assertEqual(myservices.wan_address({}, unifi), {"ip": "9.9.9.9", "source": "unifi"})
        self.assertIsNone(myservices.wan_address({}, []))


class Collection(unittest.TestCase):
    def test_machine_addresses(self):
        info = {"net": {"ifaces": [{"v4": ["192.168.1.2/24"], "v6": ["2001:db8::2/64"]}, {"v4": [], "v6": []}]}}
        self.assertEqual(myservices.machine_addresses(info), ["192.168.1.2/24", "2001:db8::2/64"])
        self.assertEqual(myservices.machine_addresses(None), [])
        self.assertEqual(myservices.machine_addresses({"net": None}), [])

    def test_rewrites_to_machines(self):
        rw = [{"domain": "a.lan", "answer": "192.168.1.2", "on": ["dns1"]}, {"domain": "b.lan", "answer": "192.168.1.9", "on": ["dns1"]},
              {"domain": "*.c.lan", "answer": "192.168.1.2", "on": ["dns1", "dns2"]}]
        self.assertEqual(myservices.rewrites_to_machines(rw, {"192.168.1.2"}),
                         {"192.168.1.2": [{"domain": "a.lan", "on": ["dns1"]}, {"domain": "*.c.lan", "on": ["dns1", "dns2"]}]})


if __name__ == "__main__":
    unittest.main()
