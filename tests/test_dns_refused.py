"""DNS page: a server that refuses to answer knows nothing about the names, and an AdGuard stays read by its agent once SSH is cut.

  python3 -m unittest discover -s tests
"""
import struct
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import connectors  # noqa: E402
from connectors import adguard  # noqa: E402
from msv.core import config  # noqa: E402

with mock.patch.dict(config.CFG, {"meta": str(ROOT / "services-meta.example.json")}):
    from msv.collect import myservices  # noqa: E402

IP = "10.0.0.2"


def server(rcode):
    """A socket whose server echoes the question with this response code and no answer."""
    sock = mock.MagicMock()
    sock.__enter__.return_value = sock
    sock.recv.side_effect = lambda _n: sock.sendto.call_args[0][0][:2] + struct.pack(">H", 0x8180 | rcode) + sock.sendto.call_args[0][0][4:]
    return mock.patch.object(myservices.socket, "socket", return_value=sock)


class Refused(unittest.TestCase):
    def test_a_refusal_is_no_answer_an_unknown_name_is_one(self):
        with server(5):
            self.assertIsNone(myservices.dns_a(IP, "app.example.org"))
            self.assertTrue(myservices.dns_refuses(IP, "app.example.org"))
        with server(3):
            self.assertEqual(myservices.dns_a(IP, "app.example.org"), [])
            self.assertFalse(myservices.dns_refuses(IP, "app.example.org"))

    def test_a_server_without_answer_does_not_refuse(self):
        with mock.patch.object(myservices.socket, "socket", side_effect=OSError):
            self.assertIsNone(myservices.dns_a(IP, "app.example.org"))
            self.assertFalse(myservices.dns_refuses(IP, "app.example.org"))


class AdGuardWithoutSsh(unittest.TestCase):
    def dns(self, **machine):
        return connectors.instances({}, kind="dns", meta={"machines": {IP: {"name": "srv", "adguard": "adguardhome", **machine}}})

    def test_ssh_cut_keeps_the_adguard_read_by_the_agent(self):
        (conn,) = self.dns(ssh=False)
        self.assertEqual((conn.type, conn.name, conn.conf["ip"]), ("adguard", IP, IP))
        read = {"adguard": {"rewrites": [{"domain": "a.lan", "answer": IP, "enabled": True}], "user_rules": [], "version": "0.107"}}
        with mock.patch.object(adguard, "agent_dns", return_value=read):
            self.assertEqual(len(conn.collect()["rewrites"]), 1)
            self.assertEqual(conn.version(), "0.107")

    def test_without_a_report_it_says_so_instead_of_disappearing(self):
        (conn,) = self.dns(ssh=False)
        with mock.patch.object(adguard, "agent_dns", return_value={}):
            self.assertRaisesRegex(connectors.ConnectorError, "agent", conn.collect)
            self.assertIsNone(conn.version())

    def test_a_machine_not_followed_is_not_read(self):
        self.assertEqual(self.dns(ssh=None), [])
        self.assertEqual(self.dns(ssh=False, disabled=True), [])

    def test_ssh_is_still_used_when_there(self):
        (conn,) = self.dns(ssh="srv")
        self.assertEqual(conn.conf["ssh"], "srv")


if __name__ == "__main__":
    unittest.main()
