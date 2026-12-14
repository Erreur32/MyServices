import { describe, expect, it } from "vitest";
import { switchNext, switchOrder, switchSearch, type SwitchLine } from "./machineSwitch";
import type { Machine } from "../types";

const line = (name: string, ip: string, disabled = false): SwitchLine => ({ m: { name, ip, disabled } as Machine, tone: "ok" });
const lines = switchOrder([line("Tower", "10.0.0.30"), line("Vieux NAS", "10.0.0.5", true), line("Dev", "10.0.0.20"), line("Box", "10.0.0.1")]);

describe("machine picker of a machine page", () => {
  it("lists followed machines by address, then those no longer followed", () => {
    expect(lines.map((l) => l.m.name)).toEqual(["Box", "Dev", "Tower", "Vieux NAS"]);
  });

  it("keeps the machines whose name or address hold every word, accents and case ignored", () => {
    expect(switchSearch(lines, "tow").map((l) => l.m.name)).toEqual(["Tower"]);
    expect(switchSearch(lines, ".20").map((l) => l.m.name)).toEqual(["Dev"]);
    expect(switchSearch(lines, "VIEUX nas").map((l) => l.m.name)).toEqual(["Vieux NAS"]);
    expect(switchSearch(lines, "  ")).toHaveLength(4);
    expect(switchSearch(lines, "zzz")).toEqual([]);
  });

  it("goes to the previous and next machine, round the list", () => {
    expect(switchNext(lines, "10.0.0.20", 1)?.name).toBe("Tower");
    expect(switchNext(lines, "10.0.0.20", -1)?.name).toBe("Box");
    expect(switchNext(lines, "10.0.0.1", -1)?.name).toBe("Vieux NAS");
    expect(switchNext(lines, "10.0.0.5", 1)?.name).toBe("Box");
  });

  it("has nowhere to go when the machine is alone or not listed", () => {
    expect(switchNext([line("Dev", "10.0.0.1")], "10.0.0.1", 1)).toBeUndefined();
    expect(switchNext(lines, "10.0.0.99", 1)).toBeUndefined();
  });
});
