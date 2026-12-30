import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { findingKey, portFinding } from "../lib/securityFindings";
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

describe("lists of Security", () => {
  it("exposed sites: the one with the most gaps first, sorted by a column", () => {
    const html = show("#security/sites");
    before(html, "weak.example.test", "good.example.test");
    for (const t of ['aria-sort="descending"', "Manques", "Contrôles", "Ne plus vérifier"]) expect(html, t).toContain(t);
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
