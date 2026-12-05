// Agents of a service's server: PatchMon, Pulse, Beszel, Dockhand… each have an agent on many machines. They come from the programs installed by
// hand (installed.py: hub, hub_label, hub_connector) and from the services found in Docker or the processes (known_apps.py: app.hub).
import type { Host } from "../types";
import type { RunState, ToolRow, ToolState } from "./installedTools";
import { serviceKey } from "./servicesHidden";
import type { ServiceGroup } from "./serviceGroups";

export interface HubAgent {
  id: string;                  // the tool row's id (« machine id|path »), or the found service's key
  machine: string; ip: string; label: string;
  hand: boolean;               // installed by hand (version read), or only seen as a service (container, process)
  version: string | null; latest: string | null; state: ToolState | null; run: RunState | null;
  server: boolean;             // compared with its server's version, not with GitHub
}

const RANK: Record<ToolState, number> = { err: 0, maj: 1, absent: 2, owner: 3, unknown: 4, ok: 5 };

/** The servers a group of services is: the apps it runs (agents left out) and the connectors that read it */
export function groupHubs(g: ServiceGroup, tools: ToolRow[]): Set<string> {
  const keys = new Set(g.hosts.filter((r) => r.app && !r.app.hub).map((r) => r.app?.key ?? ""));
  const connectors = new Set([...g.cards.map((c) => c.connector), ...g.hosts.map((r) => r.app?.connector ?? "")]);
  for (const t of tools) if (t.hub && t.hub_connector && connectors.has(t.hub_connector)) keys.add(t.hub);
  keys.delete("");
  return keys;
}

/** Every agent of these servers, one per machine: the program installed by hand first (it has a version), else the service found */
export function hubAgents(hubs: Set<string>, tools: ToolRow[], hosts: Host[]): HubAgent[] {
  if (!hubs.size) return [];
  const hand = tools.filter((t) => t.hub && hubs.has(t.hub) && !t.hidden).map((t): HubAgent => ({
    id: t.id, machine: t.machine, ip: t.ip, label: t.label, hand: true, version: t.version, latest: t.latest ?? null, state: t.shown,
    run: t.unit_state, server: t.latest_from === "hub",
  }));
  const seen = new Set(hand.map((a) => a.ip));
  const found = hosts.filter((r) => r.app?.hub && hubs.has(r.app.hub) && r.ip && !seen.has(r.ip)).map((r): HubAgent => ({
    id: serviceKey(r), machine: r.machine ?? r.ip ?? "", ip: r.ip ?? "", label: r.app?.label ?? r.name ?? "", hand: false,
    version: null, latest: null, state: null, run: null, server: false,
  }));
  const rank = (a: HubAgent) => (a.state ? RANK[a.state] : 9);
  return [...hand, ...found].sort((a, b) => rank(a) - rank(b) || a.machine.localeCompare(b.machine));
}

/** « 7 agents, 2 to update »: what the card of the server shows */
export const hubCounts = (agents: HubAgent[]): { agents: number; updates: number } =>
  ({ agents: agents.length, updates: agents.filter((a) => a.state === "maj").length });

/** The page of the server an agent reports to: the first service running it (agents left out), or nothing when it is not followed */
export function hubPage(hub: string | null | undefined, connector: string | null | undefined, hosts: Host[]): string | null {
  if (!hub) return null;
  const r = hosts.find((h) => h.app && !h.app.hub && (h.app.key === hub || (connector && h.app.connector === connector)));
  return r ? `#services/all/${encodeURIComponent(serviceKey(r))}` : null;
}
