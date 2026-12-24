"""Ports that are not web (mail, DNS, SSH, Wazuh agents) never get an HTTP request: the request filled the server's log at each pass."""
import socket
import struct
import sys
import threading
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from msv.core import config  # noqa: E402

# CI has no /config/services-meta.json and importing myservices reads it: the example stands in, for the import only
with mock.patch.dict(config.CFG, {"meta": str(ROOT / "services-meta.example.json")}):
    from msv.collect import myservices  # noqa: E402

LOCAL = "127.0.0.1"


class _Server:
    """A local server on a free port that writes `greeting` as soon as a client connects (nothing: it waits like an HTTP server)."""

    def __init__(self, greeting: bytes = b""):
        self.sock = socket.create_server((LOCAL, 0))
        self.port = self.sock.getsockname()[1]
        self.greeting = greeting
        self.done = threading.Event()
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self):
        conn, _ = self.sock.accept()
        with conn:
            if self.greeting:
                conn.sendall(self.greeting)
            self.done.wait(2)

    def close(self):
        self.done.set()
        self.sock.close()


class NotWebPorts(unittest.TestCase):
    def _row(self, port, scheme="http"):
        return {"ip": "10.0.0.5", "port": port, "scheme": scheme}

    def test_mail_dns_and_ssh_ports_are_not_probed(self):
        for port in (22, 25, 53, 110, 143, 465, 587, 993, 995, 22232):
            self.assertFalse(myservices.web_probed(self._row(port)), port)

    def test_the_agent_ports_of_wazuh_are_not_probed(self):
        for port in (1514, 1515):
            self.assertFalse(myservices.web_probed(self._row(port)), port)

    def test_the_munin_node_port_is_not_probed(self):
        self.assertFalse(myservices.web_probed(self._row(4949)))

    def test_a_web_port_is_probed(self):
        for port in (80, 443, 8080, 3000, 9200, 55000):   # 9200 and 55000: Wazuh's indexer and API, real HTTPS
            self.assertTrue(myservices.web_probed(self._row(port)), port)

    def test_a_tcp_row_is_not_probed(self):
        self.assertFalse(myservices.web_probed(self._row(8080, scheme="tcp")))


class _Denying:
    """A local server that closes every connection at once without a word (munin-node for an address it does not allow), and counts them.
    reset: closed with a TCP reset instead of a normal end."""

    def __init__(self, reset: bool = False):
        self.sock = socket.create_server((LOCAL, 0))
        self.port = self.sock.getsockname()[1]
        self.reset, self.count = reset, 0
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self):
        while True:
            try:
                conn, _ = self.sock.accept()
            except OSError:   # closed by the test
                return
            self.count += 1
            if self.reset:
                conn.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
            conn.close()


class ClosedAtOnce(unittest.TestCase):
    """A server that hangs up before any request is not web: one connection is enough, and the second pass (result None) is not needed."""

    def _probe(self, reset):
        srv = _Denying(reset)
        self.addCleanup(srv.sock.close)
        return myservices.probe_web("http", LOCAL, srv.port), srv.count

    def test_a_server_that_closes_at_once_is_asked_once(self):
        got, count = self._probe(reset=False)
        self.assertEqual((got, count), ({"web": "none", "title": None, "scheme": None}, 1))

    def test_a_server_that_resets_at_once_is_asked_once(self):
        got, count = self._probe(reset=True)
        self.assertEqual((got, count), ({"web": "none", "title": None, "scheme": None}, 1))


class BannerFirst(unittest.TestCase):
    def setUp(self):
        p = mock.patch.object(myservices, "BANNER_WAIT", 0.3)
        p.start()
        self.addCleanup(p.stop)

    def _speaks(self, greeting):
        srv = _Server(greeting)
        self.addCleanup(srv.close)
        return myservices.not_web_at_once(LOCAL, srv.port)

    def test_an_smtp_banner_is_seen(self):
        self.assertTrue(self._speaks(b"220 mail.example.test ESMTP\r\n"))

    def test_an_ssh_banner_is_seen(self):
        self.assertTrue(self._speaks(b"SSH-2.0-OpenSSH_9.2\r\n"))

    def test_an_http_server_waits_for_the_request(self):
        self.assertFalse(self._speaks(b""))

    def test_a_closed_port_says_nothing(self):
        s = socket.create_server((LOCAL, 0))
        port = s.getsockname()[1]
        s.close()
        self.assertFalse(myservices.not_web_at_once(LOCAL, port))

    def test_a_server_that_not_web_at_once_is_not_web_and_gets_no_request(self):
        with mock.patch.object(myservices, "not_web_at_once", return_value=True), \
                mock.patch.object(myservices, "_fetch") as fetch:
            self.assertEqual(myservices.probe_web("http", "10.0.0.5", 2525), {"web": "none", "title": None, "scheme": None})
        fetch.assert_not_called()

    def test_a_quiet_server_is_asked_for_its_page(self):
        with mock.patch.object(myservices, "not_web_at_once", return_value=False), \
                mock.patch.object(myservices, "_fetch", return_value=(200, {"Content-Type": "text/html"}, b"<title>App</title>")):
            self.assertEqual(myservices.probe_web("http", "10.0.0.5", 8080)["web"], "ui")


if __name__ == "__main__":
    unittest.main()
