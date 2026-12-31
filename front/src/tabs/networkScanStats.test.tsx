import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LatencyPanel, OfflinePanel, TrafficPanel } from "./NetworkScanStats";

const row = (ip: string, name: string | null, ping_ms: number | null = null) => ({ ip, name, ping_ms, last: null });
const client = (name: string, total: number) => ({ name, ip: "10.0.0.9", mac: name, vendor: null, rx: 1, tx: 1, total, unit: "volume" as const });
const order = (html: string, words: string[]) => [...words].sort((a, b) => html.indexOf(a) - html.indexOf(b));
const sortable = (html: string) => html.match(/title="Trier"/g)?.length;

describe("Network scan: every column sorts", () => {
  it("the addresses offline, in the order of the addresses and not of their text", () => {
    const html = renderToStaticMarkup(<OfflinePanel rows={[row("10.0.0.10", "nas"), row("10.0.0.9", "tv")]} />);
    expect(sortable(html)).toBe(3);
    expect(order(html, ["10.0.0.10", "10.0.0.9<"])).toEqual(["10.0.0.9<", "10.0.0.10"]);
  });
  it("the latencies, the worst first", () => {
    const html = renderToStaticMarkup(<LatencyPanel rows={[row("10.0.0.2", "tv", 5), row("10.0.0.3", "nas", 120)]} doc={{ at: 1 }} />);
    expect(sortable(html)).toBe(4);
    expect(html).toContain('aria-sort="descending"');
    expect(order(html, ["5.0 ms", "120 ms"])).toEqual(["120 ms", "5.0 ms"]);
  });
  it("the volume by client, the biggest first", () => {
    const html = renderToStaticMarkup(<TrafficPanel items={[client("phone", 10), client("desktop", 5000)]} empty="" />);
    expect(sortable(html)).toBe(4);
    expect(order(html, ["phone", "desktop"])).toEqual(["desktop", "phone"]);
  });
});
