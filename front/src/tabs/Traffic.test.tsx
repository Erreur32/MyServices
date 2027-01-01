import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { Traffic } from "./Traffic";

// Web traffic rendered without a browser, from two machines whose NPM logs are read
const AT = 1_793_000_000, CUR = Math.floor(AT / 3600) * 3600;
const site = (o: object = {}) => ({ h: [[CUR - 3600, 300, 0], [CUR, 50, 0]], ips: 40, dip: 0, dreq: 0, bots: 0, m10: [0, 0], ...o });
const host = (id: string, sites: object, top: unknown[] = []) => ({ id, name: `${id} · 203.0.113.${id.length}`, source: "agent", reachable: true, level: "ok", web: { at: AT, ips: 50, last: 300, usual: 200, top, sites } });
const snap = { me: { role: "admin" }, health: { hosts: [
  host("front", { "calm.test": site(), "scraped.test": site({ diffuse: true, dreq: 620, total: 1000, dip: 184 }) }, [["198.51.100.38", "calm.test", 1210]]),
  host("second", { "broken.test": site({ errors: true, total: 500 }) }),
] }, data: { generated: "2026-12-30T10:00:00", hosts: [] } } as unknown as Snapshot;
const show = (view: string) => renderToStaticMarkup(<Traffic snap={snap} route={`#traffic/${view}`} />);

const visit = (id: string, domain: string, o: object = {}) => ({ id, name: id, domain, visitors: 37, sessions: 40, pageviews: 90, bounce: 41, duration: 65, before: 25, ...o });
const analytics = { data: { ...snap.data, services_status: [{ connector: "rybbit", name: "stats", visits: [
  visit("1", "www.calm.test"), visit("2", "scraped.test", { visitors: 0, sessions: 0, pageviews: 0, bounce: null, duration: null, before: 0 }),
] }] } } as unknown as Partial<Snapshot>;
const page = (view: string, more: object) => renderToStaticMarkup(<Traffic snap={{ ...snap, ...more } as Snapshot} route={`#traffic/${view}`} />);

describe("web traffic pages", () => {
  it("Diagnostic: what to look at with the way to the sites, the figures, one panel per machine, no list of sites", () => {
    const html = show("overview");
    for (const t of ["À regarder", 'href="#traffic/sites"', "Requêtes, dernière heure", "Nginx Proxy Manager de front", "Nginx Proxy Manager de second", "Seuils des alertes"]) expect(html, t).toContain(t);
    expect(html.indexOf("À regarder")).toBeLessThan(html.indexOf("Requêtes, dernière heure"));
    expect(html).not.toContain("calm.test");
  });
  it("Diagnostic: the tools that follow the web, with their state", () => {
    expect(show("overview")).toContain("ajoute Rybbit ou Umami");
    const tools = [...(analytics.data?.services_status ?? []).map((c) => ({ ...c, ok: true })), { connector: "umami", name: "u", ok: false, stale: false, message: "injoignable" }, { connector: "cloudflare", name: "cf", ok: true, cloudflare: { zones: [{}] } }];
    const unread = page("overview", { data: { ...snap.data, services_status: [{ connector: "umami", name: "u", ok: true }] } });
    expect(unread).toContain("Sites connus à la prochaine lecture");
    expect(unread).not.toContain("0 site");
    const html = page("overview", { data: { ...snap.data, services_status: tools } });
    for (const t of ["Suivi web", "Rybbit", "Umami", "Cloudflare", "Ne répond pas", 'title="injoignable"', "2 sites · 37 visiteurs", 'href="#traffic/sites"', 'href="#traffic/visitors"', 'href="#cloudflare/traffic"']) expect(html, t).toContain(t);
  });
  it("Sites: every machine in one table, the ones to look at first, no link to itself", () => {
    const html = show("sites"), at = ["Aspiration diffuse", "Erreurs 5xx", "Habituel</span>"].map((t) => html.lastIndexOf(t));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    for (const t of ["calm.test", "broken.test", 'aria-label="Rechercher"', "aria-sort"]) expect(html, t).toContain(t);
    expect(html).not.toContain('href="#traffic/sites"');
  });
  it("Diagnostic: Apache in a frame of its own, never added to NPM", () => {
    const apache = [{ machine: "web9", partial: false, requests: 777_000, ips: 9, s4xx: 3, s5xx: 2 }];
    const security = [{ connector: "logviewr", name: "lv", ok: true, stale: false, log_watch: { apache } }];
    const html = page("overview", { data: { ...snap.data, security } }), figures = (h: string) => h.slice(h.indexOf("Requêtes, dernière heure") - 300, h.indexOf("IP distinctes, 24 h"));
    for (const t of ["Apache, aujourd", "web9"]) expect(html, t).toContain(t);
    expect(figures(html)).toBe(figures(show("overview")));
    expect(show("overview")).not.toContain("Apache, aujourd");
    expect(page("overview", { health: { hosts: [] }, data: { ...snap.data, security } })).toContain("web9");
  });
  it("Active addresses: the busiest ones", () => expect(show("ips")).toContain("198.51.100.38"));
  it("Sites: the visitors of a site beside its requests, only with an analytics tool", () => {
    expect(show("sites")).not.toContain("Visiteurs");
    const html = page("sites", analytics);
    for (const t of ["Visiteurs", ">37</b>", "site non suivi"]) expect(html, t).toContain(t);
  });
  it("Sites: the domain in its own column, to sort", () => {
    const html = page("sites", { health: { hosts: [host("front", { "photos.blog.test": site(), "blog.test": site() })] } });
    expect(html).toContain("Domaine");
    expect(html.split('title="blog.test"').length - 1).toBe(3);   // the domain of both sites, and the name of the second
  });
  it("Visitors: the 24 h of the collection at once, the site without a visitor on top, a site never followed left out", () => {
    const html = page("visitors", analytics);
    for (const t of ["À regarder", "script de suivi absent", "calm.test", "Rybbit", "+48 %", "1 min 05", "Requêtes reçues, 24 h", "30 j"]) expect(html, t).toContain(t);
    expect(html).not.toContain("broken.test");
  });
  it("Visitors: without any NPM log, no column of requests; without a tool, how to add one", () => {
    const html = page("visitors", { ...analytics, health: { hosts: [] } });
    expect(html).toContain("calm.test");
    expect(html).not.toContain("Requêtes reçues");
    expect(show("visitors")).toContain("ajoute Rybbit ou Umami");
  });
});
