import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { groupServices } from "../lib/serviceGroups";
import { ALWAYS, serviceKey, type HiddenMap } from "../lib/servicesHidden";
import type { ToolRow } from "../lib/installedTools";
import type { Host } from "../types";
import { Services, serviceIssues } from "./Services";
import { ServicesInstalled, toolIssues } from "./ServicesInstalled";

// Services and System binaries on the common page frame, rendered without a browser
const host = (name: string, port: number, up: boolean): Host => ({ type: "local", id: port, name, ip: "10.0.0.2", port, enabled: true, backend: { up }, public: {}, domains: [], service: { name, kind: "docker" } } as unknown as Host);
const HOSTS = [host("grafana", 3000, true), host("paperless", 8000, false)];
const snap = (role = "admin") => ({ me: { role }, health: { timestamp: "2026-12-30T10:00:00", hosts: [
  { id: "srv", name: "srv · 10.0.0.2", reachable: true, tools: { available: true, items: [{ key: "croc", label: "croc", path: "/usr/local/bin/croc", kind: "outil", state: "ok", version: "10.0.0", latest: "10.1.0" }] } },
] }, data: { generated: "2026-12-30T10:00:00", hosts: HOSTS, machine_list: [{ ip: "10.0.0.2", name: "srv" }], services_status: [] } } as unknown as Snapshot);
const show = (route: string, role?: string) => renderToStaticMarkup(<Services snap={snap(role)} route={route} />);
const inOrder = (html: string, texts: string[]) => {
  const at = texts.map((t) => html.indexOf(t));
  expect(at.every((i) => i >= 0), texts.filter((_, i) => at[i] < 0).join()).toBe(true);
  expect(at).toEqual([...at].sort((a, b) => a - b));
};

describe("Services on the page frame", () => {
  it("what to look at, the figures, the filters, then the cards", () => {
    inOrder(show("#services/all"), ['aria-label="À regarder"', "Santé des services", 'aria-label="Rechercher"', "Ouvrir la page du service"]);
  });
  it("the figure that filters the list is shown pressed", () => {
    const html = renderToStaticMarkup(<Services snap={snap()} route="#services/all" initial={{ status: ["ok"] }} />);
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*><div[^>]*>En ligne</);
  });
  it("a service down is told once, with the way to it; one hidden from the alerts is not", () => {
    const groups = groupServices(HOSTS, [], () => false), picked: unknown[] = [];
    const got = serviceIssues(groups, {}, (sel) => picked.push(sel));
    expect(got.map((i) => [i.key, i.detail.toLowerCase()])).toEqual([["bad", "paperless"]]);
    got[0].open!();
    expect(picked).toEqual([{ alert: ["on"], status: ["bad"] }]);
    expect(serviceIssues(groups, { [serviceKey(HOSTS[1])]: { sig: ALWAYS } } as unknown as HiddenMap, () => undefined)).toEqual([]);
  });
  it("New services: a page with its own head, for the admins", () => {
    const html = show("#services/fresh");
    expect(html).toContain("Nouveaux services</h1>");
    expect(html).not.toContain("Santé des services");
    expect(show("#services/fresh", "viewer")).not.toContain("Nouveaux services</h1>");
  });
});

describe("System binaries on the page frame", () => {
  it("the head, the filters, then one table to sort, whose names open the sheet", () => {
    inOrder(show("#services/installed"), ["Binaires système", 'aria-label="Rechercher"', "aria-sort", "Ouvrir la fiche de croc"]);
  });
  it("the service an agent works for has its own column, apart from the type", () => {
    const item = (key: string, o: object) => ({ key, label: key, path: `/usr/local/bin/${key}`, version: "1.0", latest: "1.0", state: "ok", unit_state: null, ...o });
    const health = { hosts: [{ id: "srv", name: "srv · 10.0.0.5", reachable: true, tools: { available: true, items: [item("hawser", { kind: "continu", hub: "dockhand", hub_label: "Dockhand" }), item("croc", { kind: "outil" })] } }] };
    const html = renderToStaticMarkup(<ServicesInstalled snap={{ me: { role: "admin" }, data: { hosts: [] }, health } as unknown as Snapshot} />);
    inOrder(html, [">Type<", ">Agent de<", ">Installé<"]);
    inOrder(html, ["Ouvrir la fiche de hawser", ">en continu<", ">Dockhand<"]);
    expect(html).not.toContain("agent de Dockhand");
  });
  it("the GitHub quota is a figure, not a line above the page", () => {
    const html = renderToStaticMarkup(<ServicesInstalled snap={{ me: { role: "admin" }, data: { hosts: [] }, health: { hosts: [], tools_github: { at: 1, asked: 3, ok: 3, none: 0, refused: 0, quota: false, unreachable: false, remaining: 43, limit: 60, token: false } } } as unknown as Snapshot} />);
    inOrder(html, ["43/60", "sans jeton, par heure"]);
    expect(html).not.toContain(">GitHub : sans jeton");
  });
  it("one line per kind of trouble, the hidden and muted ones left out", () => {
    const row = (id: string, o: object) => ({ id, label: id, machine: "srv", shown: "ok", down: false, hidden: false, muted: false, ...o }) as unknown as ToolRow;
    const got = toolIssues([row("a", { down: true }), row("b", { shown: "maj" }), row("c", { shown: "err" }), row("d", { shown: "maj", hidden: true }), row("e", { shown: "maj", muted: true })], () => undefined);
    expect(got.map((i) => [i.key, i.sev, i.detail])).toEqual([["down", "bad", "a sur srv"], ["err", "warn", "c sur srv"], ["maj", "warn", "b sur srv"]]);
  });
});
