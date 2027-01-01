// The pages of one machine (#machines/<ip> its information, #machines/<ip>/settings its settings, /ssh, /agent and /connecteurs its window on that
// access tab, the former /access on SSH): what the address names, and the redirects of the old settings links.
import type { Item } from "../tabs/Availability";
import { WATCH_SECTION, type WatchKind } from "./machineWatch";
import type { MachineTab } from "./editors";

/** The tabs of a machine's page, by their address (#machines/<ip>/systeme…); « apercu » is the bare address */
export const MACHINE_VIEWS = ["apercu", "systeme", "reseau", "services", "journaux", "sauvegardes", "acces"] as const;
export type MachineView = (typeof MACHINE_VIEWS)[number];

/** The tab that explains a notice: where its section stands */
const VIEW_OF_SECTION: Record<(typeof WATCH_SECTION)[WatchKind], MachineView> = { health: "apercu", system: "systeme", updates: "systeme", services: "services", access: "acces", logviewr: "journaux" };
export const viewOfWatch = (kind: string): MachineView => VIEW_OF_SECTION[WATCH_SECTION[kind as WatchKind]] ?? "apercu";

export interface MachineTarget { ip: string; tab?: "settings" | MachineTab; watch?: string; view?: MachineView }   // watch: the notice whose frame the page opens on; view: its tab

const IP = /^\d{1,3}(\.\d{1,3}){3}$/;

/** The access tabs of a machine's window by their address; « access », the former tab that held them all, opens on SSH */
const ACCESS_PART: Record<string, MachineTab> = { ssh: "ssh", access: "ssh", agent: "agent", connecteurs: "connectors" };

/** `#machines/<ip>[/settings|/ssh|/agent|/connecteurs|/watch/<notice>|/<tab>]` -> the machine and the page to open; null for the list (`#machines`) or another tab */
export function machineFromHash(hash: string): MachineTarget | null {
  const [tab, ip, part, notice] = hash.replace(/^#/, "").split("/");
  if (tab !== "machines" || !ip || !IP.test(ip)) return null;
  if (part === "watch" && /^[a-z0-9_]+$/.test(notice ?? "")) return { ip, watch: notice, view: viewOfWatch(notice) };   // the notice ends up in a CSS selector
  if ((MACHINE_VIEWS as readonly string[]).includes(part)) return { ip, view: part as MachineView };
  if (Object.hasOwn(ACCESS_PART, part ?? "")) return { ip, tab: ACCESS_PART[part] };   // /agent: AgentBlock opens the agent's frame too
  return part === "settings" ? { ip, tab: part } : { ip };
}

/** Old settings links: `#settings/machines/devices` -> the devices found, on Discovery; of one machine: `#settings/machines/<ip>` -> `machines/<ip>`, `#settings/agents/<ip>` -> `machines/<ip>/agent`; else null */
export function machineSettingsRedirect(hash: string): string | null {
  const [tab, section, ip] = hash.replace(/^#/, "").split("/");
  if (tab === "settings" && section === "machines" && ip === "devices") return "settings/discovery";
  if (tab !== "settings" || !ip || !IP.test(ip)) return null;
  if (section === "machines") return `machines/${ip}`;
  if (section === "agents") return `machines/${ip}/agent`;
  return null;
}

/** The availability line of a machine in the report (its ping), found by its address, else by its name */
export function availabilityOf(items: Item[], m: { ip: string; name: string }): Item | undefined {
  const machines = items.filter((it) => it.kind === "machine" && it.samples !== 0);   // listed without a reading when it is often off: no rate to show
  return machines.find((it) => it.target === m.ip) ?? machines.find((it) => it.machine === m.name || it.label === m.name);
}
