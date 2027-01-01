// Home page: the figures it is built on, the sentence that tells them.
import type { Snapshot } from "../api";
import { CONNECTOR } from "./eventOrigin";
import { splitHostName } from "./format";
import { mState } from "./machines";
import { storyText, storyTitle } from "./homeLines";
import { hiddenNow, isHidden } from "./servicesHidden";
import { perService } from "./servicesState";
import { connectorCounts } from "./statsExtra";
import { status } from "./status";
import type { Attention } from "./summary";

export interface KeyCounts {
  machines: number; machinesUp: number; machinesOff: number;
  services: number; servicesUp: number;
  health: number; healthOk: number; unhealthy: string[];   // unhealthy: the names of the machines with a check that is not good
  backups: number; backupsOk: number;
  connectors: number; connectorsOk: number;
}

/** A machine switched off on purpose is reachable as far as alerts go: only « down » counts against the ratio */
export function keyCounts(snap: Snapshot): KeyCounts {
  const { data, health, backups } = snap;
  const ms = (data.machine_list || []).filter((m) => !m.disabled);
  const hidden = hiddenNow(), hosts = perService(data.hosts.filter((r) => r.enabled && status(r)[0] !== "off" && !isHidden(r, hidden)));
  const c = connectorCounts(snap), read = health?.hosts ?? [], sick = read.filter((h) => h.reachable === false || h.level !== "ok");
  return {
    machines: ms.length, machinesUp: ms.filter((m) => mState(m) !== "down").length, machinesOff: ms.filter((m) => m.off && !m.ping).length,
    services: hosts.length, servicesUp: hosts.filter((r) => status(r)[0] === "ok").length,
    health: read.length, healthOk: read.length - sick.length, unhealthy: sick.map((h) => splitHostName(h.name)[0]),
    backups: backups?.summary.sets ?? 0, backupsOk: backups?.summary.ok ?? 0,
    connectors: c.ok + c.failing, connectorsOk: c.ok,
  };
}

/** One tool of « Ton installation »: every connector of that type, with one line per instance for its tooltip */
export interface InstallTool { type: string; label: string; count: number; failing: number; lines: string[] }

/** Every tool once, by name: the name the connector reads for itself, else the known one, else its type */
export function installTools(snap: Snapshot): InstallTool[] {
  const read = new Map((snap.data.services_status ?? []).map((s) => [s.connector, s.label]));
  const tools = new Map<string, InstallTool>();
  for (const c of snap.data.connectors ?? []) {
    const t = tools.get(c.type) ?? { type: c.type, label: read.get(c.type) || CONNECTOR[c.type] || c.type, count: 0, failing: 0, lines: [] };
    t.count += 1;
    if (!c.ok) t.failing += 1;
    t.lines.push(c.ok ? c.name : `${c.name} : ${c.message}`);
    tools.set(c.type, t);
  }
  return [...tools.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export type Tone = "ok" | "warn" | "bad";

/** The title and the sentence of the home page: their words change every hour, not at every refresh */
export function homeStory(snap: Snapshot, items: Attention[], seed = Math.floor(Date.now() / 3_600_000)): { tone: Tone; title: string; text: string } {
  const worst = items.some((i) => i.level === "crit") ? "bad" : "warn";
  return { tone: items.length ? worst : "ok", title: storyTitle(items, seed), text: storyText(snap, items, seed) };
}
