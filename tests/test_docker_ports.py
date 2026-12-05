"""Published ports read from `docker ps` piece by piece (no regular expression): every single TCP port, and the IPv4 address of one.

  python3 -m unittest discover -s tests
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from connectors import docker_ssh  # noqa: E402


class DockerPorts(unittest.TestCase):
    def test_port_pairs(self):
        self.assertEqual(docker_ssh.port_pairs("0.0.0.0:8080->80/tcp, [::]:8080->80/tcp"), [(8080, 80), (8080, 80)])
        self.assertEqual(docker_ssh.port_pairs("127.0.0.1:3011->3000/tcp, 53/udp, 0.0.0.0:53->53/udp"), [(3011, 3000)])
        self.assertEqual(docker_ssh.port_pairs("0.0.0.0:1514-1515->1514-1515/tcp, 80/tcp"), [])   # a range, a port not published
        self.assertEqual(docker_ssh.port_pairs(""), [])

    def test_ipv4_port(self):
        self.assertEqual(docker_ssh.ipv4_port("[::]:8181->81/tcp, 192.168.1.5:8181->81/tcp", 81), ("192.168.1.5", 8181))
        self.assertIsNone(docker_ssh.ipv4_port("0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp", 81))
        self.assertIsNone(docker_ssh.ipv4_port("0.0.0.0:80-81->80-81/tcp", 81))


if __name__ == "__main__":
    unittest.main()
