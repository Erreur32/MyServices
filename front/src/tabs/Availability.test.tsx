import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AvailabilityPage, availabilityIssues, stateOf, type Item } from "./Availability";

const NOW = 1_793_000_000;
const item = (key: string, o: Partial<Item> = {}): Item => ({ key, kind: "machine", label: key, machine: null, target: "10.0.0.2", uptime: 100, samples: 100, down: 0, ms: 3, last: { ts: NOW, up: true }, cells: [{ t: NOW, pct: 100 }], ...o });
const ITEMS = [
  item("off", { uptime: 40, down: 60, outages: 3, down_s: 54_000, last: { ts: NOW - 60, up: false }, last_down: NOW }), item("shaky", { uptime: 91, down: 9 }), item("fine"),
  item("removed", { last: { ts: NOW - 5 * 86400, up: false }, uptime: 99.95 }),
];
const show = (over: Partial<Parameters<typeof AvailabilityPage>[0]> = {}) =>
  renderToStaticMarkup(<AvailabilityPage rep={{ days: 7, step: "day", items: ITEMS }} at="2026-12-30T10:00:00" tabs={<i>TABS</i>} {...over} />);

describe("availability page", () => {
  it("a thing no longer read is not « down now », whatever its last answer", () => {
    expect(ITEMS.map((x) => stateOf(x, NOW))).toEqual(["bad", "low", "ok", "ok"]);
  });
  it("what to look at: down now, then low over the period, each with the way to its rows; nothing when all is well", () => {
    const picked: string[] = [], got = availabilityIssues(ITEMS, (s) => picked.push(s));
    expect(got.map((i) => [i.key, i.sev, i.detail])).toEqual([["down", "bad", "off"], ["low", "warn", "shaky (91,0 %)"]]);
    got.forEach((i) => i.open!());
    expect(picked).toEqual(["bad", "low"]);
    expect(availabilityIssues([item("fine")], () => undefined)).toEqual([]);
  });
  it("the frame in order: to look at, figures, tabs, filters, then the rows to sort, the lowest first", () => {
    const html = show(), at = ['aria-label="À regarder"', "moyenne sur la période", "TABS", 'aria-label="Rechercher"', "aria-sort"].map((t) => html.indexOf(t));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    const table = html.slice(html.indexOf("<tbody")), rows = [">off<", ">shaky<", ">removed<", ">fine<"].map((t) => table.indexOf(t));
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
    expect(table).toContain("3 · 15 h");
  });
  it("a machine often off is neither down, nor low, nor in the average; an outage said planned is not « down now »", () => {
    const laptop = item("laptop", { off: true, uptime: 30, down: 70, last: { ts: NOW, up: false } });
    expect(stateOf(laptop, NOW)).toBe("off");
    expect(stateOf(item("nas", { planned_now: true, last: { ts: NOW, up: false } }), NOW)).toBe("ok");
    const html = show({ rep: { days: 7, step: "day", items: [laptop, item("fine")] } });
    expect(html).toContain("souvent éteinte");
    expect(html.slice(0, html.indexOf("moyenne sur la période"))).toContain("100 %");
  });
  it("restarts show apart, without an outage", () => {
    const html = show({ rep: { days: 7, step: "day", items: [item("srv", { restarts: 2 })] } });
    expect(html).toContain('title="2 redémarrages"');
  });
  it("the second tab keeps the figures and the tabs, its content in place of the list; its content shows before the report", () => {
    const html = show({ instead: <p>FLEET</p> });
    for (const t of ["FLEET", "TABS", "moyenne sur la période"]) expect(html, t).toContain(t);
    expect(html).not.toContain('aria-label="Rechercher"');
    expect(show({ rep: null, instead: <p>FLEET</p> })).toContain("FLEET");
  });
  it("before the report: loading, or why it cannot be read", () => {
    expect(show({ rep: null })).toContain("Chargement");
    expect(show({ rep: null, error: "boom" })).toContain("boom");
    expect(show({ rep: { days: 7, step: "day", items: [] } })).toContain("Pas encore de relevé");
  });
});
