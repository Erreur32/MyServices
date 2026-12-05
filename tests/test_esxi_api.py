"""VMware ESXi read by its SOAP API (connectors/esxi.py), against a FAKE host built from the vSphere Web Services reference (not a real ESXi).

  À lancer dans l'image : python3 -m unittest discover -s tests
"""
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import connectors  # noqa: E402
from connectors.base import ConnectorError, Context  # noqa: E402

try:
    import defusedxml  # noqa: F401  (in the image only)
except ImportError:
    defusedxml = None


def envelope(body: str) -> bytes:
    return ('<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" '
            'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><soapenv:Body>' + body + '</soapenv:Body></soapenv:Envelope>').encode()


def about(api="HostAgent"):
    return envelope('<RetrieveServiceContentResponse xmlns="urn:vim25"><returnval><rootFolder type="Folder">ha-folder-root</rootFolder>'
                    '<propertyCollector type="PropertyCollector">ha-property-collector</propertyCollector>'
                    '<sessionManager type="SessionManager">ha-sessionmgr</sessionManager>'
                    f'<about><fullName>VMware ESXi 8.0.2 build-22380479</fullName><version>8.0.2</version><apiType>{api}</apiType></about>'
                    '</returnval></RetrieveServiceContentResponse>')


def prop(name, val):
    return f'<propSet><name>{name}</name><val xsi:type="xsd:string">{val}</val></propSet>'


def obj(type_, id_, props):
    return f'<objects><obj type="{type_}">{id_}</obj>{"".join(prop(k, v) for k, v in props.items())}</objects>'


HOST = obj("HostSystem", "ha-host", {"name": "esxi-hp.lan", "runtime.connectionState": "connected", "summary.quickStats.overallCpuUsage": "2400",
                                     "summary.quickStats.overallMemoryUsage": "16384", "summary.quickStats.uptime": "864000", "summary.hardware.cpuMhz": "2000",
                                     "summary.hardware.numCpuCores": "6", "summary.hardware.numCpuThreads": "12", "summary.hardware.memorySize": str(64 * 2**30),
                                     "summary.hardware.vendor": "HP", "summary.hardware.model": "ProLiant DL360"})
VM1 = obj("VirtualMachine", "1", {"name": "web", "runtime.powerState": "poweredOn", "config.template": "false", "summary.config.numCpu": "2",
                                  "summary.config.memorySizeMB": "4096", "summary.quickStats.overallCpuUsage": "400", "summary.quickStats.guestMemoryUsage": "1024",
                                  "summary.quickStats.uptimeSeconds": "3600", "summary.storage.committed": str(20 * 2**30), "guest.ipAddress": "10.0.0.21",
                                  "guest.hostName": "web", "guest.guestFullName": "Debian GNU/Linux 12 (64-bit)", "guest.toolsStatus": "toolsOk"})
VM2 = obj("VirtualMachine", "2", {"name": "old", "runtime.powerState": "poweredOff", "config.template": "false", "summary.config.numCpu": "1",
                                  "summary.config.memorySizeMB": "2048"})
TPL = obj("VirtualMachine", "3", {"name": "tpl-debian", "runtime.powerState": "poweredOff", "config.template": "true"})
DS = obj("Datastore", "datastore1", {"summary.name": "datastore1", "summary.type": "VMFS", "summary.capacity": str(1000 * 2**30),
                                     "summary.freeSpace": str(250 * 2**30), "summary.accessible": "true"})
NAS = obj("Datastore", "nfs", {"summary.name": "nas-iso", "summary.type": "NFS", "summary.capacity": "0", "summary.freeSpace": "0", "summary.accessible": "false"})


class Fake(BaseHTTPRequestHandler):
    api = "HostAgent"
    password = "bon"
    seen: list = []

    def log_message(self, *a):
        pass

    def reply(self, code, data):
        self.send_response(code)
        self.send_header("Content-Type", "text/xml")
        if code == 200 and b"LoginResponse" in data:
            self.send_header("Set-Cookie", 'vmware_soap_session="s1"; Path=/; HttpOnly')
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"])).decode()
        call = body.split("<soapenv:Body><", 1)[1].split(">", 1)[0].split(" ", 1)[0]
        Fake.seen.append((call, self.headers.get("Cookie")))
        if call == "RetrieveServiceContent":
            return self.reply(200, about(Fake.api))
        if call == "Login":
            if f"<password>{Fake.password}</password>" not in body:
                return self.reply(500, envelope('<soapenv:Fault><faultcode>ServerFaultCode</faultcode><faultstring>Cannot complete login due to an incorrect user name '
                                                'or password.</faultstring></soapenv:Fault>'))
            return self.reply(200, envelope('<LoginResponse xmlns="urn:vim25"><returnval><key>k</key></returnval></LoginResponse>'))
        if self.headers.get("Cookie") != 'vmware_soap_session="s1"':
            return self.reply(500, envelope("<soapenv:Fault><faultstring>The session is not authenticated.</faultstring></soapenv:Fault>"))
        if call == "RetrievePropertiesEx":
            return self.reply(200, envelope(f'<RetrievePropertiesExResponse xmlns="urn:vim25"><returnval><token>t2</token>{HOST}{VM1}{TPL}</returnval>'
                                            '</RetrievePropertiesExResponse>'))
        if call == "ContinueRetrievePropertiesEx":
            return self.reply(200, envelope(f'<ContinueRetrievePropertiesExResponse xmlns="urn:vim25"><returnval>{VM2}{DS}{NAS}</returnval>'
                                            '</ContinueRetrievePropertiesExResponse>'))
        return self.reply(200, envelope('<LogoutResponse xmlns="urn:vim25"/>'))


@unittest.skipIf(defusedxml is None, "defusedxml absent: run in the image")
class Esxi(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = HTTPServer(("127.0.0.1", 0), Fake)
        cls.url = f"http://127.0.0.1:{cls.srv.server_port}"
        threading.Thread(target=cls.srv.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def setUp(self):
        Fake.api, Fake.password, Fake.seen = "HostAgent", "bon", []

    def conn(self, **conf):
        return connectors.TYPES["esxi"]({"type": "esxi", "name": "hp", "url": self.url, "user": "myservices", "password": "bon", **conf}, Context(timeout=5))

    def test_host_vms_and_datastores_in_one_session(self):
        c = self.conn()
        d = c.collect()
        self.assertEqual([s[0] for s in Fake.seen], ["RetrieveServiceContent", "Login", "RetrievePropertiesEx", "ContinueRetrievePropertiesEx", "Logout"])
        node = d["nodes"][0]
        self.assertEqual((node["name"], node["online"], node["cpu_pct"], node["mem_pct"], node["cpus"], node["model"]),
                         ("esxi-hp.lan", True, 20.0, 25.0, 12, "HP ProLiant DL360"))
        web = d["guests"][0]
        self.assertEqual((web["vmid"], web["status"], web["ip"], web["os"], web["cpu_pct"], web["mem_pct"], web["maxdisk"]),
                         (1, "running", "10.0.0.21", "Debian GNU/Linux 12 (64-bit)", 10.0, 25.0, 20 * 2**30))
        self.assertEqual(d["totals"], {"vm": 2, "lxc": 0, "running": 1, "stopped": 1})   # the template is not counted
        self.assertTrue(d["guests"][-1]["template"])
        self.assertEqual([(s["name"], s["used_pct"], s["shared"], s["status"]) for s in d["storage"]],
                         [("datastore1", 75.0, False, "available"), ("nas-iso", None, True, "unavailable")])
        self.assertEqual(c.version(), "8.0.2")

    def test_wrong_password_is_said(self):
        Fake.password = "autre"
        c = self.conn()
        with self.assertRaisesRegex(ConnectorError, "compte refusé"):
            c.collect()
        self.assertNotIn("Logout", [s[0] for s in Fake.seen])

    def test_a_vcenter_goes_to_its_own_connector(self):
        Fake.api = "VirtualCenter"
        r = self.conn().test()
        self.assertFalse(r.ok)
        self.assertIn("vCenter", r.message)

    def test_summary_line(self):
        r = self.conn().test()
        self.assertTrue(r.ok, r.message)
        self.assertEqual(r.message, "2 VM, 1 en marche, 2 datastores")

    def test_address_from_the_web_ui_is_accepted(self):
        self.conn(url=self.url + "/ui/").collect()
        self.assertEqual(Fake.seen[0][0], "RetrieveServiceContent")

    def test_not_an_address(self):
        c = self.conn(url="esxi.lan")
        with self.assertRaises(ConnectorError):
            c.collect()

    def test_faults_said_plainly(self):
        from connectors.esxi import refused
        self.assertIn("droits insuffisants", str(refused(500, "Permission to perform this operation was denied.")))
        self.assertEqual(str(refused(500, "The session is not authenticated.")), "HTTP 500 : The session is not authenticated.")
        self.assertEqual(str(refused(503, "")), "HTTP 503")

    def test_registered_like_vcenter(self):
        cls = connectors.TYPES["esxi"]
        self.assertEqual(cls.kinds, ("virtualization",))
        self.assertTrue(any(f.secret for f in cls.fields) and cls.guide)


if __name__ == "__main__":
    unittest.main()
