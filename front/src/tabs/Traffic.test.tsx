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

describe("web traffic pages", () => {
  it("Diagnostic: what to look at with the way to the sites, the figures, one panel per machine, no list of sites", () => {
    const html = show("overview");
    for (const t of ["À regarder", 'href="#traffic/sites"', "Requêtes, dernière heure", "Nginx Proxy Manager de front", "Nginx Proxy Manager de second", "Seuils des alertes"]) expect(html, t).toContain(t);
    expect(html.indexOf("À regarder")).toBeLessThan(html.indexOf("Requêtes, dernière heure"));
    expect(html).not.toContain("calm.test");
  });
  it("Sites: every machine in one table, the ones to look at first, no link to itself", () => {
    const html = show("sites"), at = ["Aspiration diffuse", "Erreurs 5xx", "Habituel</span>"].map((t) => html.lastIndexOf(t));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    for (const t of ["calm.test", "broken.test", 'aria-label="Rechercher"', "aria-sort"]) expect(html, t).toContain(t);
    expect(html).not.toContain('href="#traffic/sites"');
  });
  it("Active addresses: the busiest ones", () => expect(show("ips")).toContain("198.51.100.38"));
});
