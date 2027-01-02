import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { alertFindings, firewallFindings, findingKey, portFinding, trafficFindings } from "../lib/securityFindings";
import { Traffic, trafficIssues } from "./Traffic";
import { Security } from "./Security";

// The lists of Security rendered without a browser: sortable tables, the weakest first
const site = (o: object) => ({ type: "proxy", enabled: true, npm: "n", ssl: true, ssl_forced: true, block_exploits: true, ...o });
const tv = { ip: "10.0.0.9", hostname: "tv", ports: [445, 80] }, nas = { ip: "10.0.0.8", hostname: "nas", ports: [445, 3389] };
const snapOf = (role: string, ignore: string[] = []) => ({ me: { role }, health: { hosts: [{ name: "calm · 10.0.0.3", ssh_auth: { available: true, failed_24h: 7 } }] }, data: {
  generated: "2026-12-30T10:00:00", security: [], services_status: [], security_ignore: ignore, network: [{ devices: [tv, nas] }],
  hosts: [site({ id: 1, domains: ["good.example.test"], machine: "Web" }), site({ id: 2, domains: ["weak.example.test"], ssl_forced: false, block_exploits: false })],
  machine_list: [{ name: "calm", ip: "10.0.0.3", info: { sshd: { permitrootlogin: "no", passwordauthentication: "no" } } }, { name: "open", ip: "10.0.0.2", info: { sshd: { permitrootlogin: "yes", passwordauthentication: "yes" } } }],
} }) as unknown as Snapshot;
const show = (route: string, snap = snapOf("admin")) => renderToStaticMarkup(<Security snap={snap} route={route} />);
const before = (html: string, a: string, b: string) => { expect(html).toContain(a); expect(html).toContain(b); expect(html.indexOf(a)).toBeLessThan(html.indexOf(b)); };

/** The snapshot with every tool of the sub-pages: BanviewR, web logs, Wazuh, certificates */
const full = (ignore: string[] = []): Snapshot => {
  const s = snapOf("admin", ignore) as unknown as { data: Record<string, unknown>; health: unknown };
  const now = Math.floor(Date.now() / 1000);
  s.data.hosts = [site({ id: 1, domains: ["late.example.test"], webcheck: { cert_days: 5 } }), site({ id: 2, domains: ["fine.example.test"], webcheck: { cert_days: 80 } }), site({ id: 3, domains: ["broken.example.test"], webcheck: { cert_days: 60, cert_valid: false } })];
  s.data.security = [{ connector: "banviewr", name: "bv", label: "BanviewR", ok: true, jails: ["sshd"], bans: Array.from({ length: 20 }, (_, i) => ({ ip: `203.0.113.${i}`, jail: "sshd", time: now - i * 60 })),
    threats: [{ key: "t", kind: "ip_escalation", ips: ["203.0.113.5"], ip_count: 1, jails: ["sshd", "npm"], bans: 4 }], firewall: [{ host: "web1", issues: [{ severity: "warning", kind: "orphan-set", target: "old" }] }],
    stats: { hours: Array(24).fill(1), days: Array(7).fill(2), by_jail: [], top_ips: [{ ip: "198.51.100.7", bans: 3, jails: ["sshd"], failures: 9, last: now }], unique_1d: 1, unique_7d: 1, repeat: 0, failures_1d: 0 } }];
  s.data.services_status = [{ connector: "wazuh", name: "w", label: "Wazuh", ok: true, stale: false, message: "OK", agents: { active: 1, total: 2, disconnected: 1 },
    machines: { "10.0.0.2": { agent: "open", status: "active", vulns: { critical: 2, high: 1, medium: 0, low: 0 } }, "10.0.0.7": { agent: "gone", status: "disconnected" } } }];
  return s as unknown as Snapshot;
};

describe("sub-pages of Security", () => {
  it("certificates: the first to expire on top, an invalid one told", () => {
    const html = show("#security/certs", full());
    before(html, "late.example.test", "broken.example.test");
    before(html, "broken.example.test", "fine.example.test");
    for (const t of ["certificat invalide", 'aria-label="Rechercher"', 'aria-sort="ascending"']) expect(html, t).toContain(t);
  });
  it("Wazuh: what to look at first, then the figures, then the machines", () => {
    const html = show("#security/wazuh", full());
    before(html, "À regarder", "Agents actifs");
    before(html, "Agents actifs", "Machines vues par Wazuh");
    for (const t of ["agent déconnecté", "gone", "Vulnérabilités critiques sur", "open (2)", "indexeur de Wazuh"]) expect(html, t).toContain(t);
  });
  it("Fail2ban: the same troubles and figures on every tab, no link of a tab to itself", () => {
    const first = show("#security/fail2ban", full()), bans = show("#security/fail2ban/bannissements", full());
    for (const html of [first, bans]) for (const t of ["1 problème du pare-feu", 'href="#security/fail2ban/pare-feu"', "bannissements en 24 h"]) expect(html, t).toContain(t);
    expect(first).toContain("Menaces actives");
    expect(first).not.toContain("1 menace active");   // its table says it
    expect(bans).toContain("1 menace active");
    expect(first).not.toContain('href="#security/fail2ban/apercu"');
    expect(bans).toContain('href="#security/fail2ban/apercu"');
    for (const t of ["198.51.100.7", "Voir les 5 suivants"]) expect(bans, t).toContain(t);
  });
  it("Fail2ban: threats of a kind share one row, folded, their bans added up", () => {
    const s = full(), threat = (n: number) => ({ key: `t${n}`, kind: "ip_escalation", ips: [`203.0.113.${n}`], ip_count: 1, jails: ["sshd"], bans: 100 });
    Object.assign(s.data.security![0], { threats: [1, 2, 3, 4, 5, 6, 7].map(threat) });
    const html = show("#security/fail2ban", s);
    for (const t of ["IP sur plusieurs jails · 7", 'aria-expanded="false"', ">+2<", ">700<"]) expect(html, t).toContain(t);
    expect(html).not.toContain(">100<");
  });
  it("Fail2ban: a source that does not answer is told, with the way to its connector", () => {
    const s = full();
    Object.assign(s.data.security![0], { ok: false, stale: true, message: "injoignable", stats: null, threats: [], firewall: [] });
    const html = show("#security/fail2ban", s);
    for (const t of ["BanviewR ne répond pas", "injoignable", 'href="#settings/connectors"']) expect(html, t).toContain(t);
  });
  it("Fail2ban: without BanviewR, the page tells which tabs need it", () => {
    const s = full();
    Object.assign(s.data, { security: [] });
    Object.assign(s, { health: { hosts: [{ id: "calm", name: "calm · 10.0.0.3", source: "agent", system: { fail2ban: { available: true, access: true, total: 0, jails: [{ name: "sshd", banned: 0 }] } } }] } });
    const html = show("#security/fail2ban", s);
    for (const t of ["Fail2ban des machines", "demandent le connecteur BanviewR"]) expect(html, t).toContain(t);
    expect(show("#security/fail2ban", full())).not.toContain("demandent le connecteur BanviewR");
  });
  it("Fail2ban: an ignored point is not told again", () => {
    const [fw] = firewallFindings(full());
    expect(show("#security/fail2ban", full([findingKey(fw)]))).not.toContain("problème du pare-feu");
  });
  it("Fail2ban: BanviewR's alerts, one line per kind, with the way to BanviewR", () => {
    const alert = (host: string, names: string[], count = names.length) => ({ kind: "jailsStopped", level: "warn" as const, host, count, names, ips: [] });
    const withAlerts = (ignored?: string[]) => {
      const s = full(ignored);
      Object.assign(s.data.security![0], { url: "https://banviewr.example.test", alerts: [alert("web1", ["sshd"], 3), alert("nas", ["npm"])] });
      return s;
    };
    const html = show("#security/fail2ban", withAlerts());
    expect(html.split("Jail activée mais arrêtée")).toHaveLength(2);
    for (const t of ["web1 · sshd +2, nas · npm", 'href="https://banviewr.example.test"', 'target="_blank"']) expect(html, t).toContain(t);
    const [first] = alertFindings(withAlerts());
    const left = show("#security/fail2ban", withAlerts([findingKey(first)]));
    expect(left).toContain("nas · npm");
    expect(left).not.toContain("web1 · sshd");
    expect(show("#security/overview", withAlerts())).toContain("Jail activée mais arrêtée");
  });
  it("Fail2ban: an alert with its date opens its own page of BanviewR, and its date never changes what is ignored", () => {
    const s = full(), alert = { kind: "jailsStopped", level: "warn" as const, host: "web1", count: 1, names: ["sshd"], ips: [] };
    Object.assign(s.data.security![0], { url: "https://banviewr.example.test/", alerts_reserved: 2, alerts: [{ ...alert, since: 1_800_000_000, path: "/jails/jails" }, { ...alert, host: "nas", since: null, path: "/instances?check=2" }] });
    const html = show("#security/fail2ban", s);
    for (const t of ['href="https://banviewr.example.test/jails/jails"', 'href="https://banviewr.example.test/instances?check=2"', "web1 · sshd (depuis le ", "2 alertes réservées à ses admins"]) expect(html, t).toContain(t);
    expect(alertFindings(s)[0].detail).toBe("web1 · sshd");
  });
  it("web traffic: sites with the same trouble share one line", () => {
    const f = (title: string) => ({ sev: "warn" as const, area: "traffic" as const, title, detail: "plus de 5 %", fix: "" });
    expect(trafficIssues([f("a.test"), f("b.test")])).toMatchObject([{ title: "Plus de 5 %", detail: "a.test, b.test" }]);
    expect(trafficFindings(full())).toEqual([]);
    expect(renderToStaticMarkup(<Traffic snap={full()} route="#traffic/overview" />)).toContain("Aucun journal de Nginx Proxy Manager lu");
  });
  it("Diagnostic: every sub-page that is read has its figure", () => {
    const html = show("#security/overview", full());
    for (const t of ["Wazuh", "agents actifs", "Sites exposés", "Certificats", "Quoi faire"]) expect(html, t).toContain(t);
  });
  it("Diagnostic: what is set wrong, the attacks and the ignored points each in their tab", () => {
    const ATTACK = "Une IP attaque plusieurs services", fix = show("#security/overview", full()), attacks = show("#security/overview/attacks", full());
    expect(fix).not.toContain(ATTACK);
    expect(attacks).toContain(ATTACK);
    expect(attacks).not.toContain("broken.example.test</b>");
    for (const html of [fix, attacks]) expect(html).toContain("agents actifs");   // the figures stay on every tab
    expect(show("#security/overview/ignored", full(["certs:*"]))).toContain("Vérification coupée");
  });
  it("Diagnostic: nothing to fix is said; a reader has no « Ignored » tab", () => {
    const calm = snapOf("viewer") as unknown as { data: Record<string, unknown> };
    Object.assign(calm.data, { hosts: [], network: [], machine_list: [] });
    const html = show("#security/overview/ignored", calm as unknown as Snapshot);
    expect(html).toContain("Rien à corriger.");
    expect(html).not.toContain("Ignorés");
  });
});

describe("lists of Security", () => {
  it("exposed sites: the one with the most gaps first, sorted by a column", () => {
    const html = show("#security/sites");
    before(html, "weak.example.test", "good.example.test");
    for (const t of ['aria-sort="descending"', "Ce qui manque", "HTTPS non forcé", "Tout est bon", "contrôles non lus", 'aria-label="Rechercher"', "Ne plus vérifier"]) expect(html, t).toContain(t);
  });
  it("SSH access: the weak settings first, the failures read", () => {
    const html = show("#security/access");
    before(html, "10.0.0.2", "10.0.0.3");
    expect(html).toContain(">7<");
  });
  it("network ports: the most ports first, an ignored device greyed", () => {
    before(show("#security/network"), "10.0.0.8", "10.0.0.9");
    const html = show("#security/network", snapOf("admin", [findingKey(portFinding(tv as never, [445]))]));
    for (const t of ["ignoré", "opacity-50", "Remettre"]) expect(html, t).toContain(t);
  });
  it("a reader has no switch", () => expect(show("#security/sites", snapOf("viewer"))).not.toContain("Ne plus vérifier"));
});
