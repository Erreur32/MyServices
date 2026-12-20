"""A second port, in HTTPS, for the agents of an installation without a domain (Settings → Agents, or MYSERVICES_AGENT_PORT).

MyServices makes its own certificate once; the install command carries its fingerprint and the agent then trusts that certificate only
(pinning): nobody on the way can read the reports or pose as the server. Off by default. This port answers the agents' addresses and
nothing else: neither the page nor the API.
"""
from __future__ import annotations

import base64
import datetime
import hashlib
import os
import socket
import threading
from pathlib import Path

from msv.api import common
from msv.api import server as core
from msv.core.config_transfer import TLS_FILE

ENV = "MYSERVICES_AGENT_PORT"
CERT_PATH = "/agent/cert.pem"     # the installer of the Linux agent takes the certificate there, once its key is checked
PORT_MIN, PORT_MAX = 1024, 65535  # the app does not run as root: no port under 1024
VALID_FROM, VALID_TO = datetime.datetime(2020, 1, 1), datetime.datetime(2060, 1, 1)   # wide: a machine with a wrong clock must not be cut off, nor any agent in ten years
STOP_WAIT = 10                    # s: the requests under way end, then the port is free again


def pem_file() -> Path:
    return Path(os.environ.get("MYSERVICES_CONFIG") or "config.json").parent / TLS_FILE


def make_pem() -> bytes:
    """A key and its self-signed certificate (ECDSA P-256), in one file: never one without the other."""
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "MyServices agents")])
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(VALID_FROM).not_valid_after(VALID_TO)
            .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True).sign(key, hashes.SHA256()))
    return (key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
            + cert.public_bytes(serialization.Encoding.PEM))


def ensure_pem() -> Path:
    """The file of the key and the certificate, made the first time only: a new one would cut off every agent that trusts the old one."""
    f = pem_file()
    if not f.exists():
        tmp = f.with_name(f.name + ".new")
        with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as out:
            out.write(make_pem())
        tmp.replace(f)
    return f


def identity(pem: bytes) -> dict:
    """What a client checks: `cert` (PEM, public), `sha256` of the certificate (Windows agent), `pin` of its key (curl --pinnedpubkey)."""
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    cert = x509.load_pem_x509_certificate(pem)
    spki = cert.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    return {"cert": cert.public_bytes(serialization.Encoding.PEM).decode(), "sha256": cert.fingerprint(hashes.SHA256()).hex(),
            "pin": "sha256//" + base64.b64encode(hashlib.sha256(spki).digest()).decode()}


class AgentsOnly:
    """The app, seen from the agents' port: their addresses only, and no X-Forwarded-*, nothing stands in front of this port."""

    def __init__(self, app, cert: str):
        self.app, self.cert = app, cert.encode()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return None
        path = scope["path"].removeprefix(common.LEGACY)
        if path == CERT_PATH and scope["method"] == "GET":
            return await self._answer(send, 200, self.cert)
        if path not in common.AGENT_PATHS:
            return await self._answer(send, 404, b"")
        headers = [(k, v) for k, v in scope["headers"] if not k.startswith(b"x-forwarded-") and k != b"forwarded"]
        return await self.app(dict(scope, headers=headers), receive, send)

    @staticmethod
    async def _answer(send, status: int, body: bytes) -> None:
        await send({"type": "http.response.start", "status": status,
                    "headers": [(b"content-type", b"text/plain"), (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})


class AgentPort:
    """The listener: opened, moved and closed without restarting MyServices."""

    def __init__(self) -> None:
        self._lock, self._server, self._thread = threading.Lock(), None, None
        self.port, self.error, self.who = 0, "", {}

    def open(self, port: int) -> None:
        """Listens on `port` (0: closes). OSError when the port is taken: what was open stays open."""
        with self._lock:
            if port == self.port:
                return
            if port:
                pem = ensure_pem()
                who = identity(pem.read_bytes())
                server, sock = self._prepare(pem, who), self._bind(port)   # ready before the old one is closed
                self._close()
                self._server, self.who = server, who
                self._thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True, name="agents-https")
                self._thread.start()
            else:
                self._close()
            self.port, self.error = port, ""

    @staticmethod
    def _bind(port: int) -> socket.socket:
        sock = socket.socket()
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind(("0.0.0.0", port))   # NOSONAR S8392: like the page, MYSERVICES_ALLOW limits who may connect
            sock.listen(128)
        except OSError:
            sock.close()
            raise
        return sock

    @staticmethod
    def _prepare(pem: Path, who: dict):
        """The web server of this port, its certificate already read (ssl.SSLError, an OSError, when the file is damaged)."""
        import uvicorn

        from msv.api import api
        config = uvicorn.Config(AgentsOnly(api.app, who["cert"]), ssl_certfile=str(pem), lifespan="off", log_level="warning", access_log=False,
                                server_header=False, proxy_headers=False, timeout_graceful_shutdown=STOP_WAIT // 2)
        config.load()
        return uvicorn.Server(config)

    def _close(self) -> None:
        if self._server:
            self._server.should_exit = True
            self._thread.join(STOP_WAIT)
        self._server = self._thread = None
        self.port, self.who = 0, {}


PORT = AgentPort()


def wanted() -> int:
    try:
        return int(core.CFG.get("agent_port") or 0)
    except (TypeError, ValueError):
        return 0


def check(port: int) -> None:
    """ValueError, with a reason for the page, when this port cannot be used."""
    if port and not PORT_MIN <= port <= PORT_MAX:
        raise ValueError(f"port des agents : entre {PORT_MIN} et {PORT_MAX}")
    if port == core.PORT:
        raise ValueError(f"le port {port} est celui de la page : en choisir un autre")


def apply() -> None:
    """The port of the settings, at start and after an import; a port that cannot be opened is told in the page and the logs, never fatal."""
    port = wanted()
    try:
        check(port)
        PORT.open(port)
    except (OSError, ValueError) as e:
        PORT.error = getattr(e, "strerror", None) or str(e)
        core.log(f"⚠ port https des agents ({port}) : {PORT.error}")


def offer() -> dict | None:
    """For an install command: the open port and what proves the server; None while it is closed."""
    from msv.machines import agents
    if not PORT.port:
        return None
    return {"port": PORT.port, "pin": PORT.who["pin"], "sha256": PORT.who["sha256"], "check": agents.PIN_CLASS}
