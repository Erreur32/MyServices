import { describe, expect, it } from "vitest";
import type { ToolRow } from "./installedTools";
import { byMachine, byProgram } from "./toolGroups";

const row = (key: string, machine: string, o: object = {}) => ({ id: `${machine}|${key}`, key, label: key, machine, hostId: machine, version: "1.0", latest: "1.0", shown: "ok", down: false, hidden: false, muted: false, ...o }) as unknown as ToolRow;

describe("programs by program and by machine", () => {
  it("one entry per program, its machines with the ones to look at first", () => {
    const [croc, pulse] = byProgram([row("pulse", "b"), row("croc", "a"), row("croc", "b", { version: "0.9", shown: "maj" }), row("croc", "c", { down: true })]);
    expect(croc.rows.map((r) => r.machine)).toEqual(["c", "b", "a"]);
    expect([croc.version, pulse.version]).toEqual([null, "1.0"]);
  });
  it("agents that follow servers of different versions: both are told, the newest first", () => {
    expect(byProgram([row("pulse", "a", { latest: "1.9" }), row("pulse", "b", { latest: "1.10" })])[0].latest).toEqual(["1.10", "1.9"]);
  });
  it("a machine whose only trouble is hidden or muted does not come first", () => {
    const got = byMachine([row("croc", "a", { shown: "maj", muted: true }), row("croc", "b"), row("croc", "c", { shown: "maj" })]);
    expect(got.map((d) => [d.key, d.tone, d.todo])).toEqual([["c", "warn", 1], ["a", "info", 0], ["b", "ok", 0]]);
  });
});
