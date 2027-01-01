import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { networkFigure, networkHealth } from "./networkHealth";

const box = (connected: boolean | null, ok = true) => ({ connector: "freebox", ok, box: { connected } });
const dns = (...silent: number[]) => ({ servers: Object.fromEntries(silent.map((n, i) => [`10.0.0.${i}`, { readable: true, silent: n }])) });
const figure = (o: { box?: unknown[]; gear?: string[]; dns?: unknown }) => networkFigure(networkHealth({
  data: { services_status: o.box, network: [{ unifi: { devices: (o.gear ?? []).map((state) => ({ state })) } }], dns: o.dns },
} as unknown as Snapshot));

describe("network health", () => {
  it("all well: the checks are named", () => {
    expect(figure({ box: [box(true)], gear: ["connected", "1"], dns: dns(0, 0) })).toEqual({ n: "3/3", sub: "Internet, équipements, DNS", tone: "ok" });
  });
  it("a fault says which; orange while the network still works", () => {
    expect(figure({ box: [box(true)], gear: ["connected", "disconnected"], dns: dns(0, 0) })).toEqual({ n: "2/3", sub: "1 équipement hors ligne", tone: "warn" });
    expect(figure({ dns: dns(0, 4) })).toEqual({ n: "0/1", sub: "1 DNS en défaut", tone: "warn" });
  });
  it("red when the Internet is cut or no DNS answers", () => {
    expect(figure({ box: [box(false)], dns: dns(0) })).toMatchObject({ n: "1/2", sub: "1 ligne Internet coupée", tone: "bad" });
    expect(figure({ box: [box(true)], dns: dns(3, 3) })?.tone).toBe("bad");
    expect(figure({ box: [box(true), box(false)] })?.tone).toBe("warn");   // a second line still works
  });
  it("without a source, or with a box that does not answer, nothing is made up", () => {
    expect(figure({})).toBeNull();
    expect(figure({ box: [box(false, false), box(null)] })).toBeNull();
  });
});
