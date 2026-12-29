import { describe, expect, it } from "vitest";
import type { Advice, Machine } from "../types";
import { describeAdvice } from "./access";
import { recapOf } from "./assistantRecap";

const adv = (o: Partial<Advice>): Advice => ({ kind: "linux", method: "agent", why: "agent_linux", current: [], alternatives: [], agent_possible: true, agent_kind: "linux", agent_state: null, ...o });
const machine = (ip: string, o: Partial<Machine> = {}) => ({ ip, name: `m${ip}`, ping: true, ...o }) as Machine;

describe("end of the setup assistant", () => {
  const machines = [machine("1"), machine("2"), machine("3"), machine("4", { ping: false }), machine("5", { disabled: true }), machine("6")];
  const advice = { 1: adv({ current: ["ssh", "agent"] }), 2: adv({ current: ["ssh"] }), 3: adv({ current: ["connector"] }), 4: adv({}), 5: adv({}), 6: adv({}) };

  it("counts each machine once, the agent first, and tells the ones that are off", () => {
    const r = recapOf(machines, advice, []);
    expect([r.active, r.off]).toEqual([4, 1]);
    expect(r.ways).toEqual([{ way: "agent", n: 1 }, { way: "ssh", n: 1 }, { way: "connector", n: 1 }, { way: "ping", n: 1 }]);
  });
  it("lists what is left, never read first; a machine kept as it is no longer counts", () => {
    expect(recapOf(machines, advice, []).todo.map((m) => [m.ip, m.status])).toEqual([["6", "todo"], ["3", "optimize"]]);
    expect(recapOf(machines, advice, ["3"]).todo.map((m) => m.ip)).toEqual(["6"]);
  });
  it("a box without connector is not nagged about, but one can be linked", () => {
    expect(describeAdvice("1", adv({ method: "ping", why: "appliance" }))).toMatchObject({ status: "ok", action: { setup: "connector" } });
    expect(describeAdvice("1", adv({ method: "ping", why: "unknown_system" })).action).toBeNull();
  });
  it("read over SSH where the agent is advised: enough, but not said to be the agent", () => {
    expect(describeAdvice("1", adv({ current: ["ssh"] }))).toMatchObject({ status: "ok", read: true, exact: false, now: "SSH" });
  });
});
