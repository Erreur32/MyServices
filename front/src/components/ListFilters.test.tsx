import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useFilter, type Facet, type Selected } from "../lib/filter";
import { FilterPanel, HeadTools } from "./ListFilters";

interface Row { name: string; state: string; machine: string }
const ROWS: Row[] = [{ name: "grafana", state: "ok", machine: "srv" }, { name: "wiki", state: "bad", machine: "nas" }, { name: "croc", state: "ok", machine: "nas" }];
const FACETS: Facet<Row>[] = [
  { key: "state", label: "State", get: (r) => r.state, name: (v) => ({ ok: "Online", bad: "Down" })[v] ?? v, tone: (v) => (v === "bad" ? "bad" : "ok") },
  { key: "machine", label: "Machine", get: (r) => r.machine }, { key: "name", label: "Name", get: (r) => r.name },
];
const nothing = () => undefined;
function Tools({ sel, open }: Readonly<{ sel: Selected; open: boolean }>) {
  return <HeadTools f={useFilter(ROWS, FACETS, (r) => r.name, sel)} placeholder="Name…" open={open} setOpen={nothing} />;
}
function Panel({ sel }: Readonly<{ sel: Selected }>) {
  return <FilterPanel f={useFilter(ROWS, FACETS, (r) => r.name, sel)} menus={["machine", "name"]} optionsLabel="Also" options={[{ id: "x", label: "Noise", on: false, toggle: nothing, count: 4 }]} />;
}
const tools = (sel: Selected = {}, open = false) => renderToStaticMarkup(<Tools sel={sel} open={open} />);
const panel = (sel: Selected = {}) => renderToStaticMarkup(<Panel sel={sel} />);

describe("the search and filters of a list, in its header", () => {
  it("at rest: the magnifier and the button, no field and nothing to clear", () => {
    const html = tools();
    expect(html).toContain('aria-label="Rechercher"');
    expect(html).toContain('aria-expanded="false"');
    for (const t of ["<input", "Tout effacer", "sur"]) expect(html, t).not.toContain(t);
  });
  it("closed, what filters stays named with its cross and the total is told; open, the labels say it", () => {
    const sel = { state: ["bad"] }, shut = tools(sel);
    for (const t of ["State : Down", "sur", "Tout effacer"]) expect(shut, t).toContain(t);
    expect(tools(sel, true)).not.toContain("State : Down");
  });
  it("past four, the filters are counted", () => {
    const html = tools({ state: ["ok", "bad"], machine: ["srv", "nas"], name: ["grafana", "wiki"] });
    expect(html).toContain("+2</button>");
  });
  it("the panel: labels with their number, pressed once picked, the long questions as menus that name their choice", () => {
    const html = panel({ machine: ["nas"] });
    expect(html).toMatch(/aria-pressed="false"[^>]*>.*?Down/);
    expect(html).toContain("Machine : nas");
    expect(html.match(/aria-haspopup="menu"/g)).toHaveLength(2);
    expect(html).toContain("Noise");
    expect(panel({ state: ["bad"] })).toMatch(/aria-pressed="true"[^>]*><span[^>]*><\/span>Down/);
  });
});
