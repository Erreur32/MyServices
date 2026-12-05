"""A small MQTT 3.1.1 client, standard library only: connect (account, TLS), publish (retained or not), subscribe to one topic, disconnect.

Enough for MyServices to publish its state to a broker (Mosquitto…) once per pass: no persistent session, no QoS 2, no reconnection loop.
"""
from __future__ import annotations

import socket
import ssl
import struct
import time

CONNECT, CONNACK, PUBLISH, PUBACK, SUBSCRIBE, SUBACK, PINGREQ, DISCONNECT = 0x10, 0x20, 0x30, 0x40, 0x82, 0x90, 0xC0, 0xE0
REFUSED = {1: "version du protocole refusée", 2: "identifiant de client refusé", 3: "broker indisponible",
           4: "compte ou mot de passe refusé", 5: "compte ou mot de passe refusé (non autorisé par le broker)"}
MAX_REMAINING = 268_435_455


class MqttError(Exception):
    pass


def _str(s: str | bytes) -> bytes:
    b = s.encode("utf-8") if isinstance(s, str) else s
    if len(b) > 0xFFFF:
        raise MqttError("texte trop long pour MQTT")
    return struct.pack("!H", len(b)) + b


def _length(n: int) -> bytes:
    """MQTT « remaining length »: 7 bits a byte, the high bit says another byte follows."""
    if n > MAX_REMAINING:
        raise MqttError("message trop long pour MQTT")
    out = bytearray()
    while True:
        n, digit = divmod(n, 128)
        out.append(digit | (0x80 if n else 0))
        if not n:
            return bytes(out)


def packet(kind: int, body: bytes) -> bytes:
    return bytes([kind]) + _length(len(body)) + body


def connect_packet(client_id: str, user: str = "", password: str = "", keepalive: int = 60,
                   will: tuple[str, str] | None = None) -> bytes:
    """CONNECT, clean session; `will`: (topic, payload) the broker publishes, retained, if the connection drops."""
    flags, payload = 0x02, _str(client_id)
    if will:
        flags |= 0x04 | 0x20 | 0x08   # will, retained, QoS 1
        payload += _str(will[0]) + _str(will[1])
    if user:
        flags |= 0x80
        payload += _str(user)
        if password:
            flags |= 0x40
            payload += _str(password)
    return packet(CONNECT, _str("MQTT") + bytes([4, flags]) + struct.pack("!H", keepalive) + payload)


def publish_packet(topic: str, payload: str | bytes, retain: bool = False) -> bytes:
    """PUBLISH at QoS 0 (TCP keeps the order; the broker has them all before DISCONNECT)."""
    data = payload.encode("utf-8") if isinstance(payload, str) else payload
    return packet(PUBLISH | (0x01 if retain else 0), _str(topic) + data)


def subscribe_packet(topic: str, packet_id: int = 1) -> bytes:
    return packet(SUBSCRIBE, struct.pack("!H", packet_id) + _str(topic) + b"\x00")


def parse_publish(first: int, body: bytes) -> tuple[str, bytes]:
    """(topic, payload) of an incoming PUBLISH."""
    n = struct.unpack("!H", body[:2])[0]
    topic, rest = body[2:2 + n].decode("utf-8", "replace"), body[2 + n:]
    if (first >> 1) & 0x03:   # QoS 1 or 2: a packet id comes first
        rest = rest[2:]
    return topic, rest


class Client:
    """One connection to the broker. Use as a context manager: with Client(...) as c: c.publish(...)."""

    def __init__(self, host: str, port: int = 1883, user: str = "", password: str = "", tls: bool = False,
                 client_id: str = "myservices", timeout: float = 10, will: tuple[str, str] | None = None, connector=None):
        self.host, self.port, self.user, self.password, self.tls = host, int(port), user, password, tls
        self.client_id, self.timeout, self.will, self._connector = client_id, timeout, will, connector
        self.sock = None
        self.sent = 0

    def __enter__(self) -> "Client":
        self.open()
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def open(self) -> None:
        try:
            raw = (self._connector or socket.create_connection)((self.host, self.port), timeout=self.timeout)
        except OSError as e:
            raise MqttError(f"broker injoignable ({self.host}:{self.port}) : {e}") from e
        if self.tls:   # the system's trusted certificates, the host name checked: never turned off
            ctx = ssl.create_default_context()
            ctx.minimum_version = ssl.TLSVersion.TLSv1_2   # TLS 1.0 and 1.1 refused
            try:
                raw = ctx.wrap_socket(raw, server_hostname=self.host)
            except OSError as e:   # ssl.SSLError included
                raw.close()
                raise MqttError(f"TLS refusé : {e}") from e
        self.sock = raw
        self.sock.settimeout(self.timeout)
        self._send(connect_packet(self.client_id, self.user, self.password, will=self.will))
        kind, body = self.read()
        if kind & 0xF0 != CONNACK or len(body) < 2:
            raise MqttError("réponse inattendue : est-ce bien un broker MQTT ?")
        if body[1]:
            raise MqttError(REFUSED.get(body[1], f"connexion refusée (code {body[1]})"))

    def _send(self, data: bytes) -> None:
        try:
            self.sock.sendall(data)
        except OSError as e:
            raise MqttError(f"envoi interrompu : {e}") from e

    def _exact(self, n: int) -> bytes:
        buf = b""
        while len(buf) < n:
            try:
                part = self.sock.recv(n - len(buf))
            except OSError as e:
                raise MqttError(f"lecture interrompue : {e}") from e
            if not part:
                raise MqttError("connexion fermée par le broker")
            buf += part
        return buf

    def read(self) -> tuple[int, bytes]:
        """One packet: (first byte, body)."""
        first = self._exact(1)[0]
        n, mult = 0, 1
        for _ in range(4):
            b = self._exact(1)[0]
            n += (b & 0x7F) * mult
            if not b & 0x80:
                break
            mult *= 128
        return first, self._exact(n) if n else b""

    def publish(self, topic: str, payload: str | bytes, retain: bool = False) -> None:
        self._send(publish_packet(topic, payload, retain))
        self.sent += 1

    def subscribe(self, topic: str) -> None:
        self._send(subscribe_packet(topic))
        while True:
            kind, body = self.read()
            if kind & 0xF0 == SUBACK & 0xF0:
                if body[2:3] == b"\x80":
                    raise MqttError(f"abonnement refusé à {topic}")
                return

    def wait_for(self, topic: str, seconds: float) -> bytes | None:
        """The payload of the next message on `topic` within `seconds`, else None (other messages are skipped)."""
        end = time.monotonic() + seconds
        while (left := end - time.monotonic()) > 0:
            self.sock.settimeout(left)
            try:
                kind, body = self.read()
            except MqttError:
                return None
            if kind & 0xF0 == PUBLISH:
                got, payload = parse_publish(kind, body)
                if got == topic:
                    return payload
        return None

    def close(self) -> None:
        if self.sock is None:
            return
        try:
            self.sock.sendall(packet(DISCONNECT, b""))
        except OSError:
            pass
        try:
            self.sock.close()
        finally:
            self.sock = None
