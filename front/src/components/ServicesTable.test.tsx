import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ServicesTable, lineValue, type ServiceLine } from "./ServicesTable";

const line = (o: Partial<ServiceLine>): ServiceLine => ({ key: "a", name: "Alpha", page: "#services/all/a", logo: null, tone: "ok", state: "En ligne", address: "", mark: null, domains: [], where: "nas", machines: ["nas"], ports: [], access: [], notes: null, ...o });
const sort = { key: "", asc: true, by: () => undefined };
const by = (key: string, lines: ServiceLine[]) => lines.toSorted((a, b) => Number(lineValue(a, key)) - Number(lineValue(b, key))).map((l) => l.key);

describe("services as a table", () => {
  it("no column chosen: the trouble first; a click on a column of numbers starts with the highest, so the state starts with the worst", () => {
    const lines = [line({ key: "off", tone: "off" }), line({ key: "ok" }), line({ key: "bad", tone: "bad" }), line({ key: "warn", tone: "warn" })];
    expect(by("", lines)).toEqual(["bad", "warn", "ok", "off"]);
    expect(by("state", lines).reverse()).toEqual(["bad", "warn", "ok", "off"]);
  });
  it("sorts the access from the closed to the open one, a service without any at the end", () => {
    const access = (id: string) => [{ id, tone: "ok" as const, label: id, tip: "" }];
    const lines = [line({ key: "none" }), line({ key: "lan", access: access("lan") }), line({ key: "open", access: access("ouvert") })];
    expect(by("access", lines).reverse()).toEqual(["open", "lan", "none"]);
  });
  it("one line per service: its page behind its name, its address, the machines and ports left out in the tooltips", () => {
    const html = renderToStaticMarkup(<ServicesTable sort={sort} lines={[line({ address: "a.example.org", url: "https://a.example.org", domains: ["a.example.org", "b.example.org", "c.example.org"], machines: ["nas", "pve"], ports: [80, 443, 8080, 8443] })]} />);
    expect(html).toContain('href="#services/all/a"');
    expect(html).toContain('href="https://a.example.org"');
    expect(html).toContain(">+2<");
    expect(html).toContain("2 machines");
    expect(html).toContain('title="nas\npve"');
    expect(html).toContain("80, 443, 8080");
    expect(html).toContain("80, 443, 8080, 8443");
    expect(html.match(/<th /g)).toHaveLength(7);
  });
});
