import { describe, expect, it } from "vitest";
import type { Backups } from "../types";
import type { WatchItem } from "../lib/machineWatch";
import { viewDots } from "./MachineTabs";

describe("dots of a machine's tabs", () => {
  it("puts each notice on the tab that explains it, the worse level winning", () => {
    const watch = [{ tone: "warn", kind: "disk", text: "" }, { tone: "bad", kind: "temp", text: "" }, { tone: "warn", kind: "updates", text: "" }, { tone: "info", kind: "ssh", text: "" }, { tone: "warn", kind: "kernel", text: "" }] as WatchItem[];
    expect(viewDots("10.0.0.5", watch)).toEqual({ systeme: "crit", apercu: "warn" });
  });

  it("lights Backups for its own sets and the copies it keeps for others, not archived ones", () => {
    const backups = { hosts: [{ id: "h", ip: "10.0.0.5" }], sets: [
      { id: "a", origin: "h", level: "warn", archived: false, locations: [] },
      { id: "b", origin: "o", level: "ok", archived: false, locations: [{ host: "h", level: "down" }] },
      { id: "c", origin: "h", level: "crit", archived: true, locations: [] }] } as unknown as Backups;
    expect(viewDots("10.0.0.5", [], backups)).toEqual({ sauvegardes: "crit" });
    expect(viewDots("10.0.0.9", [], backups)).toEqual({});
  });
});
