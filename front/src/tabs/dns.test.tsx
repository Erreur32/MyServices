import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Snapshot } from "../api";

vi.stubGlobal("location", { hash: "#dns" });
vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "myservices-lang" ? "fr" : null), setItem: () => undefined });   // the language is set: the CI machines are in English
const { Dns } = await import("./Dns");

const answers = { "app.lan": { "10.0.0.2": ["10.0.0.1"], "10.0.0.3": [] } };
const host = (o: object) => ({ type: "proxy", id: 1, domains: ["app.lan"], enabled: true, npm: "home", dns: { answers, ...o } });
const snap = (dns: { issues: unknown[] }) => ({ me: { role: "admin" }, health: null, data: {
  generated: "2026-01-01T10:00:00Z", machine_list: [{ ip: "10.0.0.1", name: "srv" }], connectors: [], services_status: [], hosts: [host(dns)],
  dns: { npm_ips: { home: "10.0.0.1" }, rewrites_diff: [], user_rules_diff: dns.issues.length ? [{ rule: "||x^", only: "10.0.0.2" }] : [], orphans: [], sync: {}, machines: [{ ip: "10.0.0.1", name: "srv", state: "ok", answer: ["10.0.0.1"] }],
    records: [{ domain: "app.lan", answer: "10.0.0.1", on: ["10.0.0.2"], state: "diff" }],
    servers: { "10.0.0.2": { name: "dns-1", readable: true, rewrites: 1, user_rules: 0, silent: 0, ms: 4, via: "agent", set: null },
               "10.0.0.3": { name: "labo", tool: "dns-agent", found: ["coredns"], readable: true, rewrites: 0, user_rules: 0, silent: 0, ms: 9, via: "agent", set: { type: "dns-agent", name: "labo" } } } } } }) as unknown as Snapshot;
const page = (dns: { issues: unknown[]; waiting?: string[] }, anchor?: string) => renderToStaticMarkup(<Dns snap={snap(dns)} initial={anchor ? { anchor: [anchor] } : undefined} />);
const gap = { issues: [["ecart", "app.lan"]] };

describe("DNS page", () => {
  it("diagnostic: what to look at with its cause, and a line per server with its tool and its settings", () => {
    const html = page(gap);
    for (const text of ["À regarder", "labo ne connaît pas ce nom", "AdGuard Home", "CoreDNS · Agent", "10.0.0.3", "4 ms", "Régler", "#dns/records/10.0.0.3"]) expect(html).toContain(text);
  });
  it("domains: only the servers that are wrong are named, the reason sits under the state, a pending change on its own", () => {
    const html = page(gap, "domains");
    for (const text of ["À vérifier", "labo ne connaît pas ce nom", "≠ <b", "dns-1\t10.0.0.1", "Noms locaux"]) expect(html).toContain(text);
    expect(html).not.toContain("✓");
    const calm = page({ issues: [] }, "domains");
    expect(calm).not.toContain("À vérifier");
    expect(page({ issues: [], waiting: ["app.lan"] }, "domains")).toContain("changement pas encore recopié par la synchro");
  });
  it("records: each one with its servers and its state, the sections of a former address included", () => {
    const html = page(gap, "orphans");
    for (const text of ["Enregistrements</h3>", "manque sur un serveur", "manque sur labo", "Règles perso", "Noms locaux"]) expect(html).toContain(text);
    expect(html).not.toContain("Sources du contrôle");
    expect(html).not.toContain("Noms des machines suivies");   // on its own tab
    expect(page(gap, "machines")).toContain("Noms des machines suivies");
  });
  it("records: what the Domains page already shows is left to the filters, unless there is nothing else", () => {
    const list = (states: string[]) => {
      const x = snap({ issues: [] });
      x.data.dns!.records = states.map((state, i) => ({ domain: `n${i}.lan`, answer: "10.0.0.1", on: ["10.0.0.2"], state })) as never;
      return renderToStaticMarkup(<Dns snap={x} initial={{ anchor: ["records"] }} />);
    };
    const html = list(["npm", "direct"]);
    expect(html).toContain("n1.lan");
    expect(html).not.toContain("n0.lan");
    expect(list(["npm"])).toContain("n0.lan");
  });
  it("records: the tab of the custom rules is there only when they differ", () => {
    expect(page(gap, "records")).toContain("Règles perso");
    expect(page({ issues: [] }, "records")).not.toContain("Règles perso");
  });
  it("head: the DNS tools only, the machine names have their own tile", () => {
    const html = page(gap);
    expect(html).toContain("AdGuard Home ×1");
    expect(html).not.toContain("domaine contrôlé");
    expect(html).toContain("Noms de machine");
    expect(html).toContain('href="#dns/domains"');
    const calm = page({ issues: [] });   // nothing to look at: neither the frame nor the detail of the sync
    for (const text of ["À regarder", "Synchronisation"]) expect(calm).not.toContain(text);
    expect(html).toContain("Synchronisation");   // a rule on one server only: the detail shows
  });
});
