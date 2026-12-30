"""Tapo (TP-Link): the plugs, lights, hubs and cameras of a home, found and read over the local network with the `tapo` library (MIT, async).
Read-only: only `get_*` calls are made, nothing is switched. The devices are found by a UDP discovery at the address given (a broadcast address
reaches them all: the container runs in host network mode), then each is read with the Tapo account. A camera gives its state; its picture needs the
camera account set in the Tapo app, given per camera, and is read on demand. The library has no driver for some models (C310): the C225 one opens them.

The library is imported when a read starts, so the rest of MyServices runs without it.
"""
from __future__ import annotations

import asyncio
import re
import shutil
import subprocess
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from connectors import reqstats
from connectors.base import Connector, ConnectorError, Field, Result
from connectors.homelab_stream import camera
from connectors.status_kit import MAX_FACTS, MAX_PROBLEMS, fact, num
from msv.core.plural import agree, plural

DEVICE = "appareil"   # word agreed with a count (msv.core.plural)

PICTURE_S = 15         # seconds for one picture of a stream (ffmpeg takes 1 to 2 s on a Tapo)
DISCOVERY_S = 6        # seconds a discovery waits for the devices to answer
SERIES_TTL = 600       # the power curve of a plug is read again after this long
AUTH_WORDS = ("credential", "auth", "password", "login", "forbidden")
CAMERAS_TTL = 7 * 86400   # names and addresses kept for the pictures; every collection writes them again
_series: dict[str, tuple[float, list]] = {}   # shortcut: kept in memory per process, a restart reads the curves again


def _lib():
    # Not in every image, and only needed when a read starts.
    import tapo   # noqa: PLC0415
    return tapo


def _reason(error: str) -> str:
    """The address of the device, then the end of the error of the library: its cause comes last, after a long head."""
    text = error.split("conn: ")[0].replace("\\n", " ").strip()   # an RTSP error ends with its connection context, the cause is before it
    ip = re.search(r'ip: "([^"]+)"|url: "https?://([^/":]+)', text)
    tail = text.rstrip(" })]")[-120:]   # the closing braces of the nested errors would push the cause out
    return f"{ip.group(1) or ip.group(2)} : {tail}" if ip else tail


def _accounts_of(conf: dict) -> dict[str, tuple[str, str]]:
    """{ip: (user, password)} of the cameras; an entry that is not « ip user password » is left out."""
    bits = [part.split(None, 2) for part in str(conf.get("camera_accounts") or "").split(";")]
    return {b[0]: (b[1], b[2]) for b in bits if len(b) == 3}


_TAPO_LOGIN = "compte caméra de {} : c'est le compte Tapo (e-mail), la caméra le refuse ; créer le compte caméra dans l'appli Tapo (Réglages avancés › Compte de la caméra)"


def _given_tapo_login(conf: dict) -> list[str]:
    """The cameras given the Tapo login itself (e-mail and password): a camera refuses it, only its own camera account opens its stream."""
    email, password = str(conf.get("username") or "").strip().lower(), conf.get("password") or ""
    return [ip for ip, (user, pw) in _accounts_of(conf).items() if email and user.strip().lower() == email and pw == password]


def _refusal(why: str) -> str:
    hint = " : compte caméra refusé, identifiant et mot de passe tiennent compte des majuscules" if "401" in why else ""
    return f"image refusée ({why}){hint}"


def _stream_picture(ip: str, user: str, password: str) -> bytes:
    """One picture of the camera's main stream (stream1) by ffmpeg, as Home Assistant and Frigate read a Tapo: no HTTPS login, so an old TLS or a model the library cannot read still gives its picture."""
    url = f"rtsp://{quote(user, safe='')}:{quote(password, safe='')}@{ip}:554/stream1"
    cmd = ["ffmpeg", "-nostdin", "-loglevel", "error", "-rtsp_transport", "tcp", "-i", url, "-frames:v", "1", "-f", "image2", "-c:v", "mjpeg", "pipe:1"]
    try:
        r = subprocess.run(cmd, capture_output=True, timeout=PICTURE_S)   # NOSONAR S4721: argument list, no shell; ip from the camera accounts
    except subprocess.TimeoutExpired:
        raise ConnectorError(f"image refusée (pas d'image du flux en {PICTURE_S} s)") from None
    if r.returncode == 0 and r.stdout:
        return r.stdout
    lines = [x for x in r.stderr.decode("utf-8", "replace").splitlines() if x.strip()]
    why = re.sub(r"rtsp://\S+", "rtsp://…", lines[-1] if lines else f"ffmpeg code {r.returncode}")[:160]   # the url holds the password
    raise ConnectorError(_refusal(f"{ip} : {why}"))


def _ip(d) -> str:
    """The address of a discovered device: the library gives (ip, port), a plain text is taken as it is."""
    addr = getattr(d, "address", None)
    return str(addr[0] if isinstance(addr, (tuple, list)) and addr else addr or "")


def _dict(obj) -> dict:
    """A library result as a plain dict (each has to_dict), tolerant of a missing field."""
    if isinstance(obj, dict):
        return obj
    if obj is None:
        return {}
    to = getattr(obj, "to_dict", None)
    return to() if callable(to) else {k: v for k, v in vars(obj).items() if not k.startswith("_")}


def kind_of(model: str) -> str:
    """plug, light, hub (hubs and power strips: they hold children), camera or other, from the model name (P110M, L530, H100, C325WB, TC70…)."""
    m = model.upper()
    if m.startswith(("TC", "C")):
        return "camera"
    for prefixes, kind in ((("P3", "H"), "hub"), (("P", "TP"), "plug"), (("L",), "light")):
        if m.startswith(prefixes):
            return kind
    return "other"


def _power_series(entries: list) -> list[list]:
    out = []
    for e in entries:
        e = _dict(e)
        w, t = e.get("power"), e.get("start_date_time")
        if isinstance(t, str):   # to_dict() of the library writes the dates as text (« 2026-12-30T08:00:00Z »)
            t = datetime.fromisoformat(t)
        if w is not None and isinstance(t, datetime):
            out.append([int(t.timestamp()), w])
    return out


def _online(status) -> bool:
    return "online" in str(status).lower()


class Tapo(Connector):
    type = "tapo"
    label = "Tapo"
    kinds = ("status",)
    every = 120
    fields = (
        Field("username", "Compte Tapo (e-mail)", required=True, help="Celui de l'application Tapo"),
        Field("password", "Mot de passe Tapo", "password", required=True, secret=True),
        Field("targets", "Adresse de recherche", default="255.255.255.255",
              help="Adresse de diffusion de ton réseau (par exemple 192.168.1.255) ou IP d'un appareil. Plusieurs : séparées par des virgules. Les appareils répondent sur le réseau local."),
        Field("camera_accounts", "Comptes caméra", "accounts", secret=True,
              help="Pour l'image des caméras sans enregistreur : une ligne par caméra. C'est le compte caméra créé dans l'appli Tapo (Réglages avancés), pas le compte Tapo."),
    )
    setup_fields = ("username", "password", "targets")
    guide = ("Ouvre l'application Tapo et note l'e-mail et le mot de passe du compte qui possède tes appareils.",
             "Colle-les dans les champs ci-dessus. MyServices lit seulement : il n'allume ni n'éteint rien.",
             "Adresse de recherche : laisse 255.255.255.255, ou mets l'adresse de diffusion de ton réseau (la dernière adresse, par exemple 192.168.1.255). Pour un seul appareil, mets son IP.",
             "Les appareils sont lus sur ton réseau local, pas par le cloud. Une caméra donne son état ; son image vient de son enregistreur, sinon du compte caméra indiqué ci-dessus.",
             "Clique sur Tester : un appareil qui ne répond pas à la recherche n'est pas listé.")

    def _targets(self) -> list[str]:
        raw = str(self.conf.get("targets") or "255.255.255.255")
        return [t.strip() for t in raw.split(",") if t.strip()] or ["255.255.255.255"]

    def _timed(self, what: str):
        """Counts one request of the library, which opens its connections itself: a route per kind of reading, every device together."""
        return reqstats.timed(getattr(self.ctx, "owner", ""), f"tapo://lan/{what}")

    def _accounts(self) -> dict[str, tuple[str, str]]:
        return _accounts_of(self.conf)

    @classmethod
    def refuse(cls, conf: dict) -> str:
        """Why these settings cannot be saved: a camera given the Tapo login (e-mail) instead of its camera account, which it always refuses."""
        ips = _given_tapo_login(conf)
        return _TAPO_LOGIN.format(", ".join(ips)) if ips else ""

    async def _unread(self, lib, known: set[str]) -> list[dict]:
        """The devices that answer the discovery but refuse the reading: it needs no account, so a camera refused by the account is still listed."""
        client, rows = lib.ApiClient("", "", 10), []
        for target in self._targets():
            with self._timed("discovery"):
                answers = [m async for m in await client.discover_devices_raw(target, DISCOVERY_S)]
            for maybe in answers:
                try:
                    got = _dict(maybe.get())
                except Exception:   # noqa: BLE001 : the reason is already in the errors of the reading
                    continue
                ip, info = str(got.get("ip") or ""), (_dict(got.get("message")).get("result") or {})
                model = str(info.get("device_model") or "")
                if ip and ip not in known:
                    known.add(ip)
                    rows.append({"id": str(info.get("device_id") or ip), "name": info.get("device_name") or model or ip, "model": model, "kind": kind_of(model), "ip": ip,
                                 "fw": info.get("firmware_version"), "online": True})
        return rows

    async def _discover(self, lib) -> tuple[list, list[str]]:
        client = lib.ApiClient(self.conf.get("username", ""), self.conf.get("password", ""), 10)
        found, errors, seen = [], [], set()
        for target in self._targets():
            with self._timed("discovery"):
                answers = [m async for m in await client.discover_devices(target, DISCOVERY_S)]
            for maybe in answers:
                try:
                    d = maybe.get()
                except Exception as e:   # noqa: BLE001
                    errors.append(str(e))
                    continue
                key = _dict(getattr(d, "device_info", None)).get("device_id") or _ip(d) or id(d)
                if key not in seen:
                    seen.add(key)
                    found.append(d)
        return found, errors

    async def _plug(self, lib, h, row: dict) -> None:
        """Power now, today's and this month's energy (Wh), and the 24 hours of the plug's own history."""
        with self._timed("power"):
            row["power_w"] = num(_dict(await h.get_current_power()).get("current_power"))
        with self._timed("energy"):
            use = _dict(await h.get_energy_usage())
        row["today_wh"], row["month_wh"] = num(use.get("today_energy")), num(use.get("month_energy"))
        kept = _series.get(row["id"])
        if not kept or time.time() - kept[0] > SERIES_TTL:
            end = datetime.now(timezone.utc)
            with self._timed("power-history"):
                data = _dict(await h.get_power_data(lib.requests.PowerDataInterval.Hourly, end - timedelta(hours=24), end))
            kept = (time.time(), _power_series(data.get("entries") or []))
            _series[row["id"]] = kept
        row["series"] = kept[1]
        row["peak_w"] = max([w for _, w in kept[1]] + ([row["power_w"]] if row["power_w"] is not None else []), default=None)

    async def _children(self, h, parent: str) -> list[dict]:
        out = []
        with self._timed("sensors"):
            children = await h.get_child_device_list()
        for c in children:
            c = _dict(c)
            row = {"id": c.get("device_id") or c.get("mac"), "name": c.get("nickname") or c.get("model"), "model": c.get("model"), "kind": "sensor", "parent": parent,
                   "mac": c.get("mac"), "fw": c.get("fw_ver"), "rssi": c.get("rssi"), "online": _online(c.get("status")), "battery_low": bool(c.get("at_low_battery"))}
            for key, src in (("temperature", "current_temperature"), ("humidity", "current_humidity")):
                if c.get(src) is not None:
                    row[key] = c[src]
            out.append(row)
        return out

    async def _read(self, lib, d) -> list[dict]:
        info = _dict(getattr(d, "device_info", None))
        ip = str(info.get("ip") or _ip(d))
        model = str(info.get("model") or getattr(d, "model", "") or "")
        name = info.get("nickname") or info.get("device_name") or model
        row = {"id": str(info.get("device_id") or info.get("mac") or ip), "name": name, "model": model, "kind": kind_of(model), "ip": ip, "mac": info.get("mac"),
               "fw": info.get("fw_ver"), "rssi": info.get("rssi"), "online": True, "on": info.get("device_on"), "brightness": info.get("brightness")}
        h, rows = getattr(d, "handler", None), []   # a device of a kind the lib does not drive ("Other") has no handler
        try:
            if hasattr(h, "get_energy_usage"):
                await self._plug(lib, h, row)
            if hasattr(h, "get_child_device_list"):
                rows = await self._children(h, name)
        except Exception as e:   # noqa: BLE001
            row["error"] = str(e)[:160]
        return [row, *rows]

    def collect(self) -> dict:
        try:
            lib = _lib()
        except ImportError:
            raise ConnectorError("bibliothèque « tapo » absente de cette image") from None

        async def run():
            found, errors = await self._discover(lib)
            groups = [await self._read(lib, d) for d in found]
            read = [r for g in groups for r in g]
            return errors, read, await self._unread(lib, {r.get("ip") for r in read}) if errors and read else []

        try:
            errors, devices, unread = asyncio.run(run())
        except OSError as e:
            raise ConnectorError(f"recherche impossible ({e.strerror or e.__class__.__name__})") from None
        if not devices:
            if any(w in e.lower() for e in errors for w in AUTH_WORDS):
                raise ConnectorError("Tapo refuse ce compte : e-mail ou mot de passe à vérifier")
            raise ConnectorError(f"aucun appareil lisible ({errors[0]})" if errors else "aucun appareil Tapo trouvé : l'adresse de recherche est-elle la bonne ?")
        accounts = self._accounts()
        for d in unread:   # the discovery may not name a camera (seen on C310): one given a camera account is a camera
            if d["kind"] == "other" and d["ip"] in accounts:
                d["kind"] = "camera"
        out = self._summary(devices + unread, errors)
        cams = [d for d in out["devices"] if d["kind"] == "camera" and d.get("ip") in accounts]
        if cams:
            out["stream"] = {"role": "nvr", "engine": "Tapo", "cameras": [{**camera(d["name"], up=d["online"]), "ip": d["ip"]} for d in cams], "snapshot": True}
            self.ctx.cached(self._cameras_key(), 0, lambda: {d["name"]: d["ip"] for d in cams})
        return out

    def _cameras_key(self) -> str:
        return f"tapo-cameras-{self.name}"

    def snapshot(self, cam: str) -> bytes:
        """The picture of a camera, with its camera account. Any camera model is opened by the C225 driver: only the login and the picture are used."""
        return self._picture(self.ctx.cached(self._cameras_key(), CAMERAS_TTL, dict).get(cam))

    def _picture(self, ip: str | None) -> bytes:
        account = self._accounts().get(ip)
        if not account:
            raise ConnectorError("caméra sans compte caméra")
        if ip in _given_tapo_login(self.conf):   # not even tried: failed logins lock the camera
            raise ConnectorError(_TAPO_LOGIN.format(ip))
        if shutil.which("ffmpeg"):
            with self._timed("picture"):
                return _stream_picture(ip, *account)
        lib = _lib()   # an install without ffmpeg: the library's own RTSP snapshot (it fails on some models, C520WS)

        async def run():
            handler = await lib.ApiClient(self.conf.get("username", ""), self.conf.get("password", ""), 10).c225(ip)
            return await handler.get_snapshot(*account)

        try:
            with self._timed("picture"):
                shot = asyncio.run(run())
            return bytes(getattr(shot, "data", shot))   # tapo 0.12 gives a Snapshot (data, content_type), older ones the bytes
        except Exception as e:   # noqa: BLE001 : the library has no public error type
            raise ConnectorError(_refusal(_reason(str(e)))) from None

    @staticmethod
    def _summary(devices: list[dict], errors: list[str]) -> dict:
        plugs = [d for d in devices if d.get("power_w") is not None]
        cams = [d for d in devices if d["kind"] == "camera"]
        facts = [fact("Appareils", len(devices))]
        if plugs:
            facts.append(fact("Puissance", f"{sum(d['power_w'] for d in plugs):.0f} W"))
        if cams:
            up = sum(1 for d in cams if d["online"])
            facts.append(fact("Caméras en ligne", f"{up}/{len(cams)}", "ok" if up == len(cams) else "warn"))
        problems = [f"{d['name']} : lecture impossible ({d['error']})" for d in devices if d.get("error")]
        problems += [f"{d['name']} ne répond plus" for d in devices if not d["online"]]
        problems += [f"{d['name']} : pile faible" for d in devices if d.get("battery_low")]
        if errors:
            reasons = " ; ".join(dict.fromkeys(_reason(e) for e in errors if e.strip()))[:320] or "raison inconnue"
            found = f"{plural(len(errors), DEVICE)} {agree(len(errors), 'trouvé')}"
            if any(w in e.lower() for e in errors for w in AUTH_WORDS):
                problems.append(f"{found} mais {agree(len(errors), 'refusé')} ({reasons}) : compte Tapo à vérifier ; une caméra demande son compte caméra, réglé dans l'appli Tapo")
            else:
                problems.append(f"{found} mais {agree(len(errors), 'illisible')} ({reasons}) : ils répondent à la recherche, pas à la lecture")
        return {"version": None, "facts": facts[:MAX_FACTS], "problems": problems[:MAX_PROBLEMS], "devices": devices}

    def test(self) -> Result:
        """The reading, then one picture per camera given a camera account: each camera says if its account opens it."""
        try:
            d = self.collect()
        except ConnectorError as e:
            return Result(False, str(e))
        said = [plural(len(d["devices"]), "appareil lu", "appareils lus")]
        for ip in self._accounts():   # a refused camera does not fail the test: the plugs are still read
            try:
                self._picture(ip)
                said.append(f"caméra {ip} : image OK")
            except ConnectorError as e:
                said.append(f"caméra {ip} : {e}")
        return Result(True, " ; ".join(said))
