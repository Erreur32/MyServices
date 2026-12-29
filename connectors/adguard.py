"""AdGuard Home : réécritures DNS et règles perso, en lecture seule, pour le contrôle DNS des hosts NPM.

Trois accès :
  Agent {"agent": IP}  : l'agent de la machine envoie les deux listes (case DNS), ni SSH ni compte ici
  SSH  {"ssh": alias, "target": conteneur | chemin de AdGuardHome.yaml}  (machine de services-meta)
       AdGuardHome.yaml (root 600) lu par docker exec, ou cat / sudo -n cat pour une installation
       native ; le YAML contient aussi les comptes : seules les deux listes en sont extraites.
  API  {"url", "user", "password"}  : AdGuard d'une box ou de Home Assistant, sans SSH. API REST
       officielle (/control, authentification basique) : /status (version), /rewrite/list,
       /filtering/status (user_rules). Vérifié sur openapi.yaml d'AdGuard Home v0.107.79.
"""
from __future__ import annotations

import base64
import json
import shlex
import urllib.parse
import re

from connectors.base import Connector, ConnectorError, Field
from msv.core import nosudo

CONF_IN_CONTAINER = "/opt/adguardhome/conf/AdGuardHome.yaml"
NO_REPORT = "pas de relevé DNS récent de l'agent (installation avec la case DNS à faire)"


def _scalar(v: str) -> str:
    v = v.strip()
    return v[1:-1].replace("''", "'") if len(v) > 1 and v[0] == v[-1] and v[0] in "'\"" else v


def parse_yaml(text: str) -> dict:
    """{rewrites, user_rules} d'un AdGuardHome.yaml, sans bibliothèque YAML (sections lues à la main)."""
    rewrites, rules, section, base = [], [], None, 0
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        indent = len(line) - len(line.lstrip())
        if section and (indent < base or indent == base and not s.startswith("- ")):
            section = None
        m = re.match(r"(rewrites|user_rules):\s*(\[\])?$", s)
        if m:
            section, base = (None if m.group(2) else m.group(1)), indent
            continue
        if section == "user_rules" and s.startswith("- "):
            rules.append(_scalar(s[2:]))
        elif section == "rewrites":
            if s.startswith("- "):
                rewrites.append({})
                s = s[2:]
            k, _, v = s.partition(":")
            if rewrites:
                rewrites[-1][k.strip()] = _scalar(v)
    return normalize(rewrites, rules)


def normalize(rewrites: list, rules: list) -> dict:
    """Même forme quel que soit l'accès : domaines en minuscules, enabled booléen, commentaires retirés."""
    def on(v) -> bool:
        return v not in (False, "false")
    return {"rewrites": [{"domain": str(x.get("domain", "")).lower(), "answer": str(x.get("answer", "")),
                          "enabled": on(x.get("enabled", True))} for x in rewrites],
            "user_rules": [x for x in rules if x and not x.startswith("!")]}


def agent_dns(ip: object) -> dict:
    """{tool: {rewrites, user_rules, version}} a fresh report of the agent of this address carries (MSV_DNS), empty without one."""
    from msv.machines.agent_reports import fresh_output
    try:
        found = json.loads(fresh_output(ip, "dns") or "{}")
    except ValueError:
        return {}
    return found if isinstance(found, dict) else {}


def no_report(ip: object) -> ConnectorError:
    from msv.machines.agent_reports import AGENT_ASKED, waiting
    return ConnectorError(AGENT_ASKED if waiting(ip, "dns") else NO_REPORT)


class LocalDns(Connector):
    """Local records of the DNS tools of a machine (AdGuard Home, Pi-hole, dnsmasq, Unbound, BIND, CoreDNS), read by its agent: no SSH, no account here."""
    type = "dns-agent"
    label = "DNS local (par l'agent)"
    kinds = ("dns",)
    fields = (Field("ip", "IP de la machine et du serveur DNS", required=True, help="agent installé avec la case DNS (MSV_DNS=1)"),)
    setup_fields = ("ip",)

    def version(self) -> str | None:
        return None

    def collect(self) -> dict:
        tools = agent_dns(self.conf["ip"])
        if not tools:
            raise no_report(self.conf["ip"])
        return {"tools": sorted(tools), "rewrites": [x for t in tools.values() for x in t.get("rewrites", [])],
                "user_rules": [x for t in tools.values() for x in t.get("user_rules", [])]}


class AdGuard(Connector):
    type = "adguard"
    label = "AdGuard Home"
    kinds = ("dns",)
    images = ("adguard/adguardhome",)
    tested = ("v0.107",)
    fields = (
        Field("url", "Adresse de l'interface d'AdGuard Home", "url", help="ex. http://192.168.1.1:3000"),
        Field("user", "Compte AdGuard Home"),
        Field("password", "Mot de passe", "password", secret=True),
        Field("ssh", "Machine d'AdGuard Home (accès SSH)", help="MyServices s'y connecte avec sa clé"),
        Field("target", "Conteneur, ou chemin de AdGuardHome.yaml", help="ex. adguardhome, ou /opt/AdGuardHome/AdGuardHome.yaml"),
        Field("agent", "Machine d'AdGuard Home (celle de son agent)", help="agent installé avec la lecture DNS (MSV_DNS=1)"),
        Field("ip", "IP du serveur DNS", help="interrogée pour le contrôle DNS ; déduite de l'adresse si vide"),
        Field("verify_tls", "Vérifier le certificat HTTPS", "bool", default=True, help="à décocher pour un certificat auto-signé"),
    )
    # Three ways to read it: the page shows only the fields of the one chosen (same rule as mode_of)
    modes = (
        {"id": "agent", "label": "Agent Machine", "fields": ["agent", "ip"], "required": ["agent"],
         "help": "L'agent de la machine lit AdGuardHome.yaml et n'envoie que les réécritures DNS et les règles perso : ni compte AdGuard, ni SSH."},
        {"id": "direct", "label": "API d'AdGuard Home", "fields": ["url", "user", "password", "ip", "verify_tls"], "required": ["url", "user", "password"],
         "help": "MyServices lit l'API d'AdGuard Home (compte de l'interface web), en lecture seule : réécritures DNS et règles perso. Sans SSH."},
        {"id": "ssh", "label": "Par SSH", "fields": ["ssh", "target", "ip"], "required": ["ssh", "target", "ip"],
         "help": "MyServices lit AdGuardHome.yaml sur la machine (docker exec, ou le fichier d'une installation native), sans compte AdGuard. "
                 "À garder pour une machine sans agent."},
    )
    setup_fields = ("url", "user", "password")

    def __init__(self, conf: dict, ctx):
        if not conf.get("ip") and conf.get("url"):   # the DNS server is usually the interface's own address
            host = urllib.parse.urlsplit(str(conf["url"])).hostname
            conf = {**conf, "ip": host} if host else conf
        elif not conf.get("ip") and isinstance(conf.get("agent"), str):
            conf = {**conf, "ip": conf["agent"]}
        super().__init__(conf, ctx)

    @classmethod
    def validate(cls, conf: dict) -> list[str]:
        missing = super().validate(conf)
        if not (conf.get("agent") or (conf.get("ssh") and conf.get("target")) or (conf.get("url") and conf.get("user") and conf.get("password"))):
            missing.append("« agent », « ssh » + « target », ou « url » + « user » + « password » requis")
        if not conf.get("ip") and not conf.get("agent") and not (conf.get("url") and urllib.parse.urlsplit(str(conf["url"])).hostname):
            missing.append("« IP du serveur DNS » requise")
        return missing

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        port = next((host for inside in (80, 3000) for host, box in ports if box == inside), None)   # the page once set up, then the first setup
        return {"url": f"http://{ip}:{port}", "ip": ip} if port else {"ip": ip}

    def _api(self, path: str) -> object:
        auth = base64.b64encode(f"{self.conf['user']}:{self.conf['password']}".encode()).decode()
        return self.ctx.http(self.conf["url"].rstrip("/") + "/control/" + path, headers={"Authorization": f"Basic {auth}"},
                             verify_tls=self.conf.get("verify_tls", True) is not False)

    def version(self) -> str | None:
        if not self.conf.get("url"):
            if read := agent_dns(self.conf.get("ip")).get("adguard"):
                return read.get("version")
            # SSH: not in AdGuardHome.yaml; a container says it in its image label (docker inspect, read only), an install on the host does not
            t = str(self.conf.get("target") or "")
            if t.startswith("/") or not t or not self.conf.get("ssh"):
                return None
            try:
                v = self.ctx.ssh(self.conf["ssh"], f"docker inspect -f '{{{{index .Config.Labels \"org.opencontainers.image.version\"}}}}' {shlex.quote(t)}", timeout=15).strip()
            except ConnectorError:
                return None
            return v.lstrip("v") if v and v != "<no value>" else None
        return (self._api("status") or {}).get("version")

    def collect(self) -> dict:
        if self.conf.get("url"):
            rewrites = self._api("rewrite/list")
            rules = (self._api("filtering/status") or {}).get("user_rules") or []
            if not isinstance(rewrites, list):
                raise ConnectorError("réponse inattendue de /control/rewrite/list")
            return normalize(rewrites, rules)
        if read := agent_dns(self.conf.get("ip")).get("adguard"):   # its agent sends it: no SSH connection
            return {"rewrites": read.get("rewrites", []), "user_rules": read.get("user_rules", [])}
        if self.conf.get("agent"):
            raise no_report(self.conf["ip"])
        t, alias = self.conf["target"], self.conf["ssh"]
        if not t.startswith("/"):
            return parse_yaml(self.ctx.ssh(alias, f"docker exec {t} cat {CONF_IN_CONTAINER}", timeout=20))
        if nosudo.skipped(alias, "adguard"):   # refused lately: sudo mails every refusal
            return parse_yaml(self.ctx.ssh(alias, f"cat {t}", timeout=20))
        # cat as is, else through sudo; a failure ends with « @@FAIL » so that a refused sudo is told apart and remembered
        out = self.ctx.ssh(alias, f"cat {t} 2>/dev/null || {{ echo @@SUDO; sudo -n cat {t} 2>&1 || echo @@FAIL; }}", timeout=20)
        body = out.removeprefix("@@SUDO\n")
        if body == out:   # read without sudo
            return parse_yaml(out)
        err = body.rstrip().removesuffix("@@FAIL")
        failed = err != body.rstrip()
        nosudo.record(alias, "adguard", failed and "sudo" in err)
        if failed:
            raise ConnectorError(f"SSH {alias} : {err.strip()[-200:]}")
        return parse_yaml(body)

    @classmethod
    def discover(cls, image: str, ip: str, ports: list) -> dict | None:
        web = next((h for h, c in ports if c in (3000, 80)), None)
        return {"url": f"http://{ip}:{web}", "ip": ip} if web else {"ip": ip}
