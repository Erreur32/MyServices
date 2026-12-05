"""VMware ESXi host without vCenter, read by its own API (vSphere Web Services, SOAP on https://<host>/sdk), read only: for a host whose
SSH is off (the default, and what VMware advises). Same rows as the SSH reading (msv/remote/esxi_ssh.py): a host read here is not read
again by SSH.

Account: a local ESXi user with the « Read-only » role (Host → Manage → Permissions), e.g. « myservices ».
Calls, all on the managed objects a standalone host always has:
  RetrieveServiceContent (no session)            version, and « HostAgent » (a vCenter answers « VirtualCenter »: its own connector)
  SessionManager.Login                           session cookie (vmware_soap_session), kept in memory for this reading only
  PropertyCollector.RetrievePropertiesEx         ha-host, its VMs (path « vm ») and its datastores (path « datastore »)
  SessionManager.Logout
Nothing else is ever called: no task, no power operation.
"""
from __future__ import annotations

import http.cookiejar
import ssl
import time
import urllib.error
import urllib.request
from xml.sax.saxutils import escape

from connectors import reqstats
from connectors.base import Connector, ConnectorError, Field, Result
from connectors.upnp_box import parse_xml
from msv.core.plural import plural

MAX_ANSWER = 20_000_000
MAX_PAGES = 20
NS = "urn:vim25"
ENVELOPE = ('<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" '
            'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns="urn:vim25"><soapenv:Body>{}</soapenv:Body></soapenv:Envelope>')
SESSION_MANAGER = '<_this type="SessionManager">{}</_this>'

CPU_USED = "summary.quickStats.overallCpuUsage"
POWER = "runtime.powerState"
DS_NAME = "summary.name"
DS_TYPE = "summary.type"
HOST_PROPS = ("name", "runtime.connectionState", CPU_USED, "summary.quickStats.overallMemoryUsage", "summary.quickStats.uptime",
              "summary.hardware.cpuMhz", "summary.hardware.numCpuCores", "summary.hardware.numCpuThreads", "summary.hardware.memorySize",
              "summary.hardware.vendor", "summary.hardware.model")
VM_PROPS = ("name", POWER, "config.template", "summary.config.numCpu", "summary.config.memorySizeMB", CPU_USED,
            "summary.quickStats.guestMemoryUsage", "summary.quickStats.uptimeSeconds", "summary.storage.committed", "summary.storage.uncommitted",
            "guest.ipAddress", "guest.hostName", "guest.guestFullName", "guest.toolsStatus")
DS_PROPS = (DS_NAME, DS_TYPE, "summary.capacity", "summary.freeSpace", "summary.accessible")
SHARED_TYPES = ("NFS", "NFS41", "vsan", "VVOL")


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _child(el, name: str):
    return next((c for c in el if _local(c.tag) == name), None)


def _text(el, name: str) -> str | None:
    c = _child(el, name)
    return c.text if c is not None else None


def _int(v) -> int | None:
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def _pct(used, total):
    return round(100 * used / total, 1) if used is not None and total else None


def fault_of(raw: bytes) -> str:
    """The faultstring of a SOAP fault, else empty."""
    try:
        root = parse_xml(raw)
    except ConnectorError:
        return ""
    return next((el.text or "" for el in root.iter() if _local(el.tag) == "faultstring"), "").strip()


def refused(code: int, fault: str) -> ConnectorError:
    """The error to raise for a SOAP fault: a refused account or missing rights said plainly, else the code and VMware's words."""
    low = fault.lower()
    if "incorrect user name or password" in low or "invalidlogin" in low:
        return ConnectorError("compte refusé par l'hôte (nom d'utilisateur et mot de passe ?)")
    if "permission" in low or "noperm" in low:
        return ConnectorError("droits insuffisants : donner le rôle « Lecture seule » au compte, sur l'hôte")
    return ConnectorError(f"HTTP {code} : {fault[:160]}" if fault else f"HTTP {code}")


def objects(root) -> tuple[list[tuple[str, str, dict]], str | None]:
    """RetrievePropertiesEx answer -> ([(type, id, {property: text})], continuation token)."""
    ret = next((el for el in root.iter() if _local(el.tag) == "returnval"), None)
    if ret is None:
        return [], None
    out = []
    for o in ret:
        obj = _child(o, "obj") if _local(o.tag) == "objects" else None
        if obj is not None:
            out.append((obj.get("type") or "", obj.text or "", _props(o)))
    return out, _text(ret, "token")


def _props(o) -> dict:
    """{property path: text} of one object of the answer (an unset value is None)."""
    props = {}
    for p in o:
        if _local(p.tag) == "propSet":
            val = _child(p, "val")
            props[_text(p, "name") or ""] = val.text if val is not None else None
    return props


def to_rows(found: list[tuple[str, str, dict]]) -> dict:
    """Host, VMs and datastores in the shape of the virtualization rows (as esxi_ssh.parse)."""
    node = _node(next((p for t, _, p in found if t == "HostSystem"), {}))
    name, mhz = node["name"], node.pop("mhz")
    guests = [_guest(vid, p, name, mhz) for t, vid, p in found if t == "VirtualMachine" and p.get(POWER)]
    guests.sort(key=lambda g: (not isinstance(g["vmid"], int), str(g["vmid"]).zfill(8)))
    storage = [_datastore(p, name) for t, _, p in found if t == "Datastore" and p.get(DS_NAME)]
    live = [g for g in guests if not g["template"]]
    return {"nodes": [node], "guests": guests, "storage": storage, "backups": None,
            "totals": {"vm": len(live), "lxc": 0, "running": sum(1 for g in live if g["status"] == "running"),
                       "stopped": sum(1 for g in live if g["status"] != "running")}}


def _node(host: dict) -> dict:
    """The host's row; « mhz » (one core's speed) is taken out again by the caller, for the VMs' CPU share."""
    mhz, cores = _int(host.get("summary.hardware.cpuMhz")) or 0, _int(host.get("summary.hardware.numCpuCores")) or 0
    mem, used_mb = _int(host.get("summary.hardware.memorySize")), _int(host.get("summary.quickStats.overallMemoryUsage"))
    used = used_mb * 2**20 if used_mb is not None else None
    model = " ".join(x for x in (host.get("summary.hardware.vendor"), host.get("summary.hardware.model")) if x)
    return {"name": host.get("name") or "esxi", "online": host.get("runtime.connectionState", "connected") == "connected",
            "cpu_pct": _pct(_int(host.get(CPU_USED)), mhz * cores), "mem_pct": _pct(used, mem),
            "uptime": _int(host.get("summary.quickStats.uptime")), "cpus": _int(host.get("summary.hardware.numCpuThreads")) or cores or None,
            "mem": used, "maxmem": mem, "model": model or None, "mhz": mhz}


def _datastore(p: dict, node: str) -> dict:
    cap, free = _int(p.get("summary.capacity")), _int(p.get("summary.freeSpace"))
    used = cap - free if cap is not None and free is not None else None
    return {"name": p[DS_NAME], "node": node, "type": p.get(DS_TYPE), "shared": p.get(DS_TYPE) in SHARED_TYPES,
            "status": "unavailable" if p.get("summary.accessible") == "false" else "available", "used": used, "total": cap, "used_pct": _pct(used, cap)}


def _guest(vid: str, p: dict, node: str, mhz: int) -> dict:
    on = p.get(POWER) == "poweredOn"
    mem_mb, cpus, guest_mb = _int(p.get("summary.config.memorySizeMB")), _int(p.get("summary.config.numCpu")), _int(p.get("summary.quickStats.guestMemoryUsage"))
    disk = (_int(p.get("summary.storage.committed")) or 0) + (_int(p.get("summary.storage.uncommitted")) or 0)
    return {"vmid": int(vid) if vid.isdigit() else vid, "name": p.get("name"), "type": "vm", "node": node, "status": "running" if on else "stopped",
            "template": p.get("config.template") == "true",
            "cpu_pct": _pct(_int(p.get(CPU_USED)), (cpus or 0) * mhz) if on else None,
            "mem_pct": _pct(guest_mb, mem_mb) if on else None, "uptime": _int(p.get("summary.quickStats.uptimeSeconds")) if on else None,
            "cpus": cpus, "mem": (guest_mb or 0) * 2**20 if on else None, "maxmem": mem_mb * 2**20 if mem_mb else None, "maxdisk": disk or None,
            "tags": [], "os": p.get("guest.guestFullName"), "ip": p.get("guest.ipAddress"), "hostname": p.get("guest.hostName"), "tools": p.get("guest.toolsStatus")}


def _spec() -> str:
    props = "".join(f"<propSet><type>{t}</type>{''.join(f'<pathSet>{x}</pathSet>' for x in ps)}</propSet>"
                    for t, ps in (("HostSystem", HOST_PROPS), ("VirtualMachine", VM_PROPS), ("Datastore", DS_PROPS)))
    hops = "".join(f'<selectSet xsi:type="TraversalSpec"><name>{p}</name><type>HostSystem</type><path>{p}</path><skip>false</skip></selectSet>'
                   for p in ("vm", "datastore"))
    return f'<specSet>{props}<objectSet><obj type="HostSystem">ha-host</obj><skip>false</skip>{hops}</objectSet></specSet>'


class Esxi(Connector):
    type = "esxi"
    label = "VMware ESXi (sans vCenter)"
    kinds = ("virtualization",)
    images = ()
    tested = ("7", "8")
    fields = (
        Field("url", "Adresse de l'hôte ESXi", "url", required=True, help="https://<IP de l'hôte>"),
        Field("user", "Compte en lecture seule", required=True, help="un utilisateur local de l'hôte avec le rôle « Lecture seule »"),
        Field("password", "Mot de passe du compte", "password", required=True, secret=True, help="chiffré dans config.json, jamais renvoyé à la page"),
        Field("verify_tls", "Vérifier le certificat HTTPS", "bool", default=False, help="décoché : certificat auto-signé (cas courant)"),
    )
    setup_fields = ("url", "user", "password")
    guide = (
        "Dans l'interface de l'hôte ESXi : Gérer → Sécurité et utilisateurs → Utilisateurs : créez l'utilisateur « myservices ».",
        "Hôte → clic droit → Autorisations : ajoutez cet utilisateur avec le rôle « Lecture seule ». Le SSH de l'hôte peut rester coupé.",
        "MyServices ne fait que lire : l'hôte, ses VM et ses banques de données. Aucune action sur les VM. Un hôte géré par un vCenter se lit plutôt par le connecteur VMware vCenter.",
    )
    _opener = None
    _about: dict | None = None

    def _base(self) -> str:
        url = str(self.conf.get("url", "")).strip().rstrip("/")
        if not url.startswith(("https://", "http://")):
            raise ConnectorError("adresse : https://<IP de l'hôte> attendu")
        return url.removesuffix("/sdk").removesuffix("/ui")

    def _open(self):
        if self._opener is None:
            context = None if self.conf.get("verify_tls") else ssl._create_unverified_context()  # NOSONAR S5527: opt-in for the host's self-signed certificate
            self._opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()), urllib.request.HTTPSHandler(context=context))
        return self._opener

    def _call(self, body: str):
        """One SOAP call: the parsed answer; ConnectorError with the fault VMware gives, if any."""
        url = self._base() + "/sdk"
        req = urllib.request.Request(url, data=ENVELOPE.format(body).encode(), method="POST",
                                     headers={"Content-Type": "text/xml; charset=utf-8", "SOAPAction": f'"{NS}/7.0"', "User-Agent": "myservices"})
        t0 = time.monotonic()
        try:
            with self._open().open(req, timeout=getattr(self.ctx, "timeout", 15)) as r:
                raw = r.read(MAX_ANSWER + 1)
        except urllib.error.HTTPError as e:
            fault = fault_of(e.read(200_000))
            e.close()
            reqstats.record(getattr(self.ctx, "owner", ""), url, (time.monotonic() - t0) * 1000, e.code, fault or f"HTTP {e.code}")
            raise refused(e.code, fault) from None
        except (OSError, ValueError) as e:
            msg = f"injoignable ({getattr(e, 'reason', e)})"
            reqstats.record(getattr(self.ctx, "owner", ""), url, (time.monotonic() - t0) * 1000, None, msg)
            if "CERTIFICATE_VERIFY_FAILED" in msg:
                raise ConnectorError("certificat non reconnu : décocher « Vérifier le certificat » (certificat auto-signé)") from None
            raise ConnectorError(msg) from None
        reqstats.record(getattr(self.ctx, "owner", ""), url, (time.monotonic() - t0) * 1000, 200)
        if len(raw) > MAX_ANSWER:
            raise ConnectorError("réponse trop grosse")
        return parse_xml(raw)

    def about(self) -> dict:
        """ServiceContent: {apiType, version, sessionManager, propertyCollector}; no session needed."""
        if self._about is None:
            root = self._call('<RetrieveServiceContent><_this type="ServiceInstance">ServiceInstance</_this></RetrieveServiceContent>')
            ret = next((el for el in root.iter() if _local(el.tag) == "returnval"), None)
            info = _child(ret, "about") if ret is not None else None
            if info is None:
                raise ConnectorError("réponse inattendue : l'adresse ne mène pas à l'API d'un hôte VMware")
            self._about = {"apiType": _text(info, "apiType"), "version": _text(info, "version"),
                           "sessionManager": _text(ret, "sessionManager") or "ha-sessionmgr", "propertyCollector": _text(ret, "propertyCollector") or "ha-property-collector"}
            if self._about["apiType"] == "VirtualCenter":
                raise ConnectorError("c'est un vCenter : utilisez le connecteur VMware vCenter")
        return self._about

    def collect(self) -> dict:
        a = self.about()
        sm = SESSION_MANAGER.format(escape(a["sessionManager"]))
        self._call(f"<Login>{sm}<userName>{escape(str(self.conf.get('user', '')))}</userName><password>{escape(str(self.conf.get('password', '')))}</password></Login>")
        try:
            pc = f'<_this type="PropertyCollector">{escape(a["propertyCollector"])}</_this>'
            found, token = objects(self._call(f"<RetrievePropertiesEx>{pc}{_spec()}<options/></RetrievePropertiesEx>"))
            for _ in range(MAX_PAGES):
                if not token:
                    break
                more, token = objects(self._call(f"<ContinueRetrievePropertiesEx>{pc}<token>{escape(token)}</token></ContinueRetrievePropertiesEx>"))
                found += more
        finally:
            try:
                self._call(f"<Logout>{sm}</Logout>")
            except ConnectorError:
                pass   # the session expires by itself
        if not any(t == "HostSystem" for t, _, _ in found):
            raise ConnectorError("réponse sans hôte : le compte voit-il l'hôte (rôle « Lecture seule » sur l'hôte) ?")
        return to_rows(found)

    def version(self) -> str | None:
        return self.about().get("version")

    def test(self) -> Result:
        try:
            d = self.collect()
            v = self.version()
        except ConnectorError as e:
            return Result(False, str(e))
        t = d["totals"]
        return Result(True, f"{t['vm']} VM, {t['running']} en marche, {plural(len(d['storage']), 'datastore')}", v)

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        return None
