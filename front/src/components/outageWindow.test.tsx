import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Outage } from "../lib/availability";
import type { Item } from "../tabs/Availability";
import { OutageWindow } from "./OutageWindow";

const out = (o: Partial<Outage>): Outage => ({ t0: 1_793_000_000, t1: 1_793_000_600, s: 600, kind: "down", open: false, machine: false, ...o });
const show = (events: Outage[], over: Partial<Item> = {}, admin = true, kuma: string | null = null) => renderToStaticMarkup(
  <OutageWindow name="srv" admin={admin} kuma={kuma} onClose={() => undefined}
    x={{ key: "machine:10.0.0.2", kind: "machine", label: "srv", machine: "srv", target: "10.0.0.2", uptime: 99, samples: 100, down: 1, ms: null, last: null, markable: true, cells: [], events, ...over }} />);

describe("outage window", () => {
  it("a short outage can be said planned or a restart, a long one only planned", () => {
    expect(show([out({})])).toContain("un redémarrage</button>");
    const long = show([out({ t1: 1_793_007_200, s: 7200 })]);
    expect(long).toContain("prévu</button>");
    expect(long).not.toContain("un redémarrage</button>");
  });
  it("a planned one can be taken back; one marked on the machine is changed there", () => {
    expect(show([out({ kind: "planned" })])).toContain("Annuler</button>");
    expect(show([out({ kind: "planned", machine: true })])).toContain("réglé sur sa machine");
  });
  it("only an admin sets anything", () => {
    const html = show([out({})], {}, false);
    expect(html).not.toContain("prévu</button>");
    expect(html).not.toContain('role="switch"');
  });
  it("a probe has no mark and leads to Uptime Kuma", () => {
    const html = show([out({})], { key: "kuma:k:Web", kind: "kuma", markable: false }, true, "https://status.example");
    expect(html).toContain('href="https://status.example"');
    expect(html).not.toContain("prévu</button>");
  });
});
