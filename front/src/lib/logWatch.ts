// What LogviewR's dashboard tools give (log_watch): the agents that went silent, told on the machine LogviewR runs on.
import type { LogMachine, Machine, SecurityConnector } from "../types";
import { dateTime } from "./format";
import { plural, tx } from "./i18n";
import type { WatchItem } from "./machineWatch";

/** The silent agents of one LogviewR, without the machines MyServices is told not to follow or that are off on purpose */
export function silentAgents(c: SecurityConnector, machines: readonly Machine[]): LogMachine[] {
  const apart = new Set(machines.filter((m) => m.disabled || m.off).map((m) => m.name.toLowerCase()));
  return (c.log_watch?.machines ?? []).filter((m) => m.mute && !apart.has(m.name.toLowerCase()));
}

/** « 2 agents LogviewR muets », with the last logs of each in the detail; a stale reading says nothing */
export function silentItems(sources: readonly SecurityConnector[], machines: readonly Machine[]): WatchItem[] {
  const mute = sources.filter((c) => c.ok && !c.stale).flatMap((c) => silentAgents(c, machines));
  if (!mute.length) return [];
  return [{ tone: "warn", kind: "log_agent", text: plural(mute.length, "agent LogviewR muet", "agents LogviewR muets"),
    detail: mute.map((m) => tx("{0} : derniers journaux reçus le {1}", m.name, dateTime((m.last_seen ?? 0) * 1000))) }];
}
