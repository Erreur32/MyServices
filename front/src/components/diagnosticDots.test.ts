import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { diagnosticDots } from "./diagnosticDots";

const snap = (over: Record<string, unknown> = {}, backups: unknown = null): Snapshot =>
  ({ me: { role: "admin" }, backups, health: null, data: { generated: "2027-01-01T10:00:00Z",
    machine_list: [], hosts: [], services_status: [], containers: [], network: [], virtualization: [], security: [], dns: null, ...over } } as unknown as Snapshot);
type Net = NonNullable<Parameters<typeof diagnosticDots>[1]>;
const found = (severity: string, accepted = false) => ({ key: severity, accepted, severity, kind: "speed", code: "speed_10", args: {}, device: "switch", port: 3, text: "" });
const net = (...findings: ReturnType<typeof found>[]) => ({ findings } as unknown as Net);

describe("dots of the Diagnostic pages", () => {
  it("nothing to look at: no dot anywhere", () => {
    for (const d of Object.values(diagnosticDots(snap(), null, []))) expect(d).toEqual({ crit: [], warn: [] });
  });
  it("network: red and yellow apart, accepted findings and plain information left out", () => {
    const d = diagnosticDots(snap(), net(found("bad"), found("warn"), found("warn", true), found("info")), [])["network-diagnostic"];
    expect(d.crit).toEqual(["**switch · 3** : liaison à 10 Mb/s"]);
    expect(d.warn).toHaveLength(1);
  });
  it("backups and accounts reach the dot of their own topic", () => {
    const d = diagnosticDots(snap({}, { issues: [{ set: "nas", set_id: "a", level: "crit", text: "absente" }] }), null,
      [{ sev: "warn", area: "access", title: "bob", detail: "x".repeat(200), fix: "" }]);
    expect(d["backups-overview"].crit?.[0]).toContain("nas : absente");
    expect(d["security-overview"].warn?.[0]).toMatch(/^\*\*bob\*\* : x{89}…$/);
    expect(d["dns-servers"]).toEqual({ crit: [], warn: [] });
  });
  it("security: an ignored point has no dot", () => {
    const point = { sev: "warn" as const, area: "access" as const, title: "bob", detail: "old", fix: "" };
    expect(diagnosticDots(snap({ security_ignore: ["access|bob|old"] }), null, [point])["security-overview"].warn).toEqual([]);
  });
});
