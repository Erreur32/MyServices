// The end of the setup assistant, in figures: what answers, how each machine is read, and what is left. Pure, so that it can be tested.
import type { Advice, Machine } from "../types";
import { STATUS_RANK, describeAdvice, isActive, type AdviceStatus } from "./access";

/** The main way to read a machine, the agent first: a machine it reads may keep an SSH access for something else */
export type Way = "agent" | "ssh" | "connector" | "ping";
const WAYS: Way[] = ["agent", "ssh", "connector", "ping"];

export interface MachineToSet { ip: string; name: string; status: Exclude<AdviceStatus, "ok">; title: string }
export interface AssistantRecap { active: number; off: number; ways: { way: Way; n: number }[]; todo: MachineToSet[] }

const wayOf = (a: Advice): Way => WAYS.find((w) => a.current.includes(w as Advice["current"][number])) ?? "ping";

/** accepted: the machines the user chose to keep as they are, never left « to do » */
export function recapOf(machines: Machine[], advice: Record<string, Advice>, accepted: string[]): AssistantRecap {
  const followed = machines.filter((m) => !m.disabled), active = followed.filter((m) => isActive(m) && advice[m.ip]);
  const todo = active.flatMap((m): MachineToSet[] => {
    const v = describeAdvice(m.ip, advice[m.ip], accepted.includes(m.ip));
    return v.status === "ok" ? [] : [{ ip: m.ip, name: m.name, status: v.status, title: v.title }];
  }).sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]);
  const ways = WAYS.map((way) => ({ way, n: active.filter((m) => wayOf(advice[m.ip]) === way).length })).filter((w) => w.n > 0);
  return { active: active.length, off: followed.length - active.length, ways, todo };
}
