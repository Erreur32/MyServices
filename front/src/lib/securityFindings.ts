// The security page's findings, worked out from the snapshot: one list of what needs a look, worst first, each with where it comes from and what to do.
import type { Snapshot } from "../api";
import { ALERT_TEXT, counted, ISSUE_TEXT } from "./fail2ban";
import type { Host, SecurityConnector } from "../types";
import { tx } from "./i18n";
import { risky } from "./ssh";
import { dateTime, splitHostName } from "./format";
import { certIssue } from "./status";
import { machineFail2ban } from "./machineFail2ban";
import { webMachines } from "./webTraffic";

export type Severity = "bad" | "warn";
export type Area = "fail2ban" | "traffic" | "sites" | "certs" | "ssh" | "access" | "ports";
export interface Finding { sev: Severity; area: Area; title: string; detail: string; fix: string; sub?: string; href?: string; ips?: string[]; attack?: string }   // attack: it comes from outside, nothing is set wrong; its kind, the title of several of them ; sub: a second line under the title (an address) ; href: the page that holds the thing (a machine)

/** Ports that should not be open on a home network without a reason (clear-text or remote-control protocols, databases, Docker API) */
export const SENSITIVE: Record<number, string> = {
  21: "FTP", 23: "Telnet", 445: "SMB", 139: "NetBIOS", 3389: tx("Bureau à distance (RDP)"), 5900: "VNC", 2375: tx("API Docker sans TLS"),
  3306: "MySQL", 5432: "PostgreSQL", 6379: "Redis", 27017: "MongoDB", 9200: "Elasticsearch", 11211: "Memcached", 1883: tx("MQTT sans TLS"),
};

/** What is missing on a public site (certificates are reported apart) */
export function siteIssues(r: Host): string[] {
  const out: string[] = [];
  if (r.ssl && !r.ssl_forced) out.push(tx("HTTPS non forcé"));
  if (!r.ssl) out.push(tx("pas de HTTPS"));
  if (r.webcheck?.hsts === false) out.push(tx("pas de HSTS"));
  if (!r.block_exploits) out.push(tx("« Block exploits » coupé"));
  if (r.webcheck?.headers_total && (r.webcheck.headers_ok ?? 0) < r.webcheck.headers_total / 2) out.push(tx("en-têtes de sécurité faibles"));
  return out;
}

export const exposedSites = (hosts: Host[]): Host[] => hosts.filter((r) => r.type === "proxy" && r.enabled && !r.acl && !r.acl_adv && !r.dns_lan && !r.accepted?.includes("open"));

const moreIps = (count: number): string => (count > 3 ? " +" + (count - 3) : "");

const DOMAINS_SHOWN = 4;

/** The domains a threat's addresses went after: the ones the connector looked up for the threat itself, else those the statistics know (web logs LogviewR reads) */
function threatDomains(c: SecurityConnector, t: NonNullable<SecurityConnector["threats"]>[number]): string[] {
  if (t.domains?.length) return t.domains.slice(0, DOMAINS_SHOWN);
  const hits = new Map<string, number>();
  for (const w of c.stats?.top_ips ?? []) {
    if (!t.ips.includes(w.ip)) continue;
    for (const d of w.domains ?? []) hits.set(d.domain, (hits.get(d.domain) ?? 0) + d.hits);
  }
  return [...hits].sort((a, b) => b[1] - a[1]).slice(0, DOMAINS_SHOWN).map(([domain]) => domain);
}

export function threatFindings(snap: Snapshot): Finding[] {
  return counted(snap.data.security).flatMap((c) => (c.threats ?? []).map((t): Finding => ({
    sev: "bad", area: "fail2ban", title: t.kind === "ip_escalation" ? tx("Une IP attaque plusieurs services") : tx("Campagne d'attaque {0}", t.asn ?? ""),
    detail: [`${t.ips.slice(0, 3).join(", ")}${moreIps(t.ip_count)}`, t.jails.join(", "), threatDomains(c, t).join(", ")].filter(Boolean).join(" · "),
    ips: t.ips, attack: t.kind === "ip_escalation" ? tx("Des IP attaquent plusieurs services") : tx("Campagnes d'attaque"),
    fix: tx("Vérifier ces adresses dans Fail2ban et les bloquer au pare-feu si elles reviennent."),
  })));
}

/** The problems BanviewR finds in the firewall of an instance (a set no rule uses, a banned address missing from it…), with its fix */
export function firewallFindings(snap: Snapshot): Finding[] {
  return counted(snap.data.security).flatMap((c) => (c.firewall ?? []).flatMap((h) => (h.issues ?? []).map((i): Finding => ({
    sev: i.severity === "critical" ? "bad" : "warn", area: "fail2ban", title: ISSUE_TEXT[i.kind] ?? i.kind, sub: h.host,
    detail: [i.jail, i.target, i.ip].filter(Boolean).join(" · "),
    fix: i.fix ? tx("Sur la machine : {0}", i.fix) : tx("Regarder le pare-feu de cette machine dans BanviewR."),
  }))));
}

const webUrl = (url?: string | null): string | undefined => (url && /^https?:\/\//.test(url) ? url : undefined);
/** A page of a service: its address, then the path (none: its home page) */
const pageUrl = (url?: string | null, path?: string | null): string | undefined => {
  const home = webUrl(url);
  return home && path ? home.replace(/\/$/, "") + path : home;
};

/** BanviewR's own alerts (a stopped jail, a jail that sees nothing…). The machine is in the detail, so that ignoring one leaves the other machines told;
 *  the date is not (it would bring back an ignored alert). The link opens the page that corrects it, or BanviewR when an older one does not name it */
export function alertFindings(snap: Snapshot): Finding[] {
  return counted(snap.data.security).flatMap((c) => (c.alerts ?? []).map((a): Finding => {
    const named = a.ips.length ? a.ips : a.names, more = named.length ? a.count - named.length : 0;
    return {
      sev: a.level === "danger" ? "bad" : "warn", area: "fail2ban", title: ALERT_TEXT[a.kind] ?? a.kind, href: pageUrl(c.url, a.path),
      sub: a.since ? tx("depuis le {0}", dateTime(a.since * 1000)) : undefined,
      detail: [a.host, named.join(", ") + (more > 0 ? ` +${more}` : "")].filter(Boolean).join(" · "),
      fix: a.path ? tx("Ouvrir la page de BanviewR qui corrige.") : tx("Ouvrir BanviewR : son tableau de bord mène à la page qui corrige."),
    };
  }));
}

/** One public site's finding (its gaps in the detail) */
export const siteFinding = (r: Host, issues: string[]): Finding => ({
  sev: "warn", area: "sites", title: r.domains[0] ?? tx("site sans nom"), detail: issues.join(" · "), sub: [r.machine, r.public_ok ? tx("public voulu") : ""].filter(Boolean).join(" · "),
  fix: tx("Dans Nginx Proxy Manager : forcer HTTPS, activer HSTS et « Block exploits », ou protéger par une liste d'accès."),
});

function siteFindings(snap: Snapshot): Finding[] {
  return exposedSites(snap.data.hosts).map((r) => ({ r, issues: siteIssues(r) })).filter((x) => x.issues.length).map(({ r, issues }) => siteFinding(r, issues));
}

function certFindings(snap: Snapshot): Finding[] {
  return snap.data.hosts.filter((r) => r.enabled && !r.paused).map((r) => ({ r, why: certIssue(r) })).filter((x) => x.why).map(({ r, why }): Finding => ({
    sev: r.webcheck?.cert_valid === false ? "bad" : "warn", area: "certs", title: r.domains[0] ?? tx("site sans nom"), detail: why,
    fix: tx("Renouveler le certificat (Let's Encrypt, ou celui du proxy) avant qu'il n'expire."),
  }));
}

function sshFindings(snap: Snapshot): Finding[] {
  const health = new Map((snap.health?.hosts ?? []).map((h) => [splitHostName(h.name)[1], h]));
  return snap.data.machine_list.filter((m) => !m.disabled).flatMap((m): Finding[] => {
    const d = m.info?.sshd, fails = health.get(m.ip)?.ssh_auth;
    const weak = [d && risky(d.permitrootlogin) ? tx("root autorisé") : "", d?.passwordauthentication?.startsWith("yes") ? tx("mot de passe autorisé") : ""].filter(Boolean);
    const out: Finding[] = [];
    const where = { sub: m.ip, href: `#machines/${m.ip}` };
    if (weak.length) out.push({ sev: "warn", area: "ssh", title: m.name, detail: weak.join(" · "), fix: tx("Dans sshd_config : PermitRootLogin no et PasswordAuthentication no, avec des clés SSH."), ...where });
    if (fails?.available && fails.failed_24h > 50) out.push({ sev: "bad", area: "ssh", title: m.name, detail: tx("{0} connexions refusées en 24 h", fails.failed_24h), fix: tx("Quelqu'un essaie des mots de passe : installer Fail2ban ou limiter l'accès SSH au réseau local."), ...where });
    return out;
  });
}

/** A machine whose own Fail2ban (agent or SSH) bans far more than usual */
export function machineJailFindings(snap: Snapshot): Finding[] {
  return machineFail2ban(snap.health).filter((m) => m.state === "rising").map((m): Finding => ({
    sev: "warn", area: "fail2ban", title: tx("Fail2ban monte sur {0}", m.name), attack: tx("Bannissements en hausse"), sub: m.ip, href: `#machines/${m.ip}`,
    detail: tx("{0} IP bannies, contre {1} d'habitude", m.total, Math.round(m.usual ?? 0)),
    fix: tx("Voir les jails qui bannissent ; si l'attaque dure, bloquer les adresses au pare-feu ou durcir la jail."),
  }));
}

/** A machine whose web traffic is far above its usual hour, a site scraped by many addresses under Fail2ban, a site answering 5xx. The figures
 *  go in `sub`, out of the key of an ignored finding: they move at every pass */
export function trafficFindings(snap: Snapshot): Finding[] {
  return webMachines(snap.health).flatMap((m): Finding[] => {
    const href = "#traffic/sites";
    const out: Finding[] = m.web.rising ? [{ sev: "warn", area: "traffic", title: tx("Pic de trafic web sur le NPM de {0}", m.name), attack: tx("Pics de trafic web"), href: "#traffic/overview", detail: tx("plus de 3 fois l'heure habituelle"),
      sub: tx("{0} requêtes en une heure, contre {1} d'habitude", Math.max(m.web.last ?? 0, m.web.now ?? 0), m.web.usual ?? 0),
      fix: tx("Regarder les sites et les adresses les plus actives ; bloquer au pare-feu ou dans NPM ce qui n'est pas voulu.") }] : [];
    for (const r of m.sites) {
      if (r.verdict === "diffuse") out.push({ sev: "warn", area: "traffic", title: r.site, href, attack: tx("Sites aspirés"), detail: tx("aspiration diffuse, sous les seuils de Fail2ban"),
        sub: tx("{0} · {1} % des requêtes du jour, {2} IP", m.name, r.share, r.dip),
        fix: tx("Limiter le débit du site dans NPM, demander une connexion, ou bloquer les réseaux d'où viennent ces adresses.") });
      if (r.verdict === "errors") out.push({ sev: "warn", area: "traffic", title: r.site, href, sub: m.name, detail: tx("plus de 5 % d'erreurs 5xx sur 10 min"),
        fix: tx("Le service derrière NPM répond mal : regarder ses journaux et sa machine.") });
    }
    return out;
  });
}

/** One device's finding: its sensitive ports */
export const portFinding = (d: { hostname?: string | null; vendor?: string | null; ip: string }, hit: number[]): Finding => ({
  sev: "warn", area: "ports", title: d.hostname || d.vendor || d.ip, detail: hit.map((p) => `${p} ${SENSITIVE[p]}`).join(" · "),
  fix: tx("Fermer le port s'il ne sert pas, ou le limiter à un réseau de confiance."),
});

function portFindings(snap: Snapshot): Finding[] {
  return (snap.data.network ?? []).flatMap((c) => c.devices ?? []).map((d) => ({ d, hit: d.ports.filter((p) => SENSITIVE[p]) })).filter((x) => x.hit.length).map(({ d, hit }) => portFinding(d, hit));
}

/** What an ignored finding is known by: area, title and detail (it comes back when its detail changes); « area:* » switches the whole check off */
export const findingKey = (f: Pick<Finding, "area" | "title" | "detail">): string => `${f.area}|${f.title}|${f.detail}`;
export const areaKey = (area: Area): string => `${area}:*`;
const isIgnored = (list: string[] | undefined, f: Finding): boolean => !!list?.length && (list.includes(findingKey(f)) || list.includes(areaKey(f.area)));

/** The findings of one kind that nobody asked to ignore, for the page that holds them */
export const kept = (snap: Snapshot, list: Finding[]): Finding[] => list.filter((f) => !isIgnored(snap.data.security_ignore, f));

/** The areas, worst kind first: the order of the lists */
export const AREAS: Area[] = ["fail2ban", "traffic", "certs", "sites", "ssh", "access", "ports"];

/** Everything that needs a look, red first, then by area */
export function securityFindings(snap: Snapshot, access: Finding[] = []): Finding[] {
  return [...threatFindings(snap), ...firewallFindings(snap), ...alertFindings(snap), ...machineJailFindings(snap), ...trafficFindings(snap), ...certFindings(snap), ...siteFindings(snap), ...sshFindings(snap), ...access, ...portFindings(snap)]
    .filter((f) => !isIgnored(snap.data.security_ignore, f))
    .sort((a, b) => Number(b.sev === "bad") - Number(a.sev === "bad") || AREAS.indexOf(a.area) - AREAS.indexOf(b.area));
}
