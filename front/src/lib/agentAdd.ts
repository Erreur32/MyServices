// A new option on agents already installed: which machines can take it, and the one command they share (MSV_ADD of agent/install.sh, which
// keeps the token and the options in place). Only the health of the disks is announced; the others are given where they are needed (AgentRight.tsx).
import { cleanAgentUrl, onTlsPort, type AgentTls } from "./agentCommand";
import type { AgentInfo, Machine } from "../types";

type Seen = Pick<Machine, "links" | "detected">;

const isVm = (a: AgentInfo, m?: Seen) => !!(a.vm || m?.links?.guest || m?.detected?.includes("vm"));

/** Its last report shows the full right: wear and bad sectors too, not the verdict alone */
export const hasSmart = (a: AgentInfo) => !!a.options?.smart && !a.redo;

/** The disks of this machine are there to read, and its install does not give the full right yet: a physical Linux machine that answers */
export function canAddSmart(a: AgentInfo, m?: Seen): boolean {
  return a.kind === "linux" && a.state === "actif" && !a.host_pending && !isVm(a, m) && !hasSmart(a);
}

/** The command that changes one thing on a machine that has the agent (`change`: MSV_ADD=… or MSV_DROP=…), the same for every machine that
 *  reaches MyServices through this address; no code and no token in it */
export function changeCommand(url: string, change: string, tls?: AgentTls | null): string | null {
  const base = cleanAgentUrl(url);
  if (!base) return null;
  const pin = onTlsPort(base, tls) ? tls?.pin : undefined;
  const get = pin ? `curl -fsSk --pinnedpubkey ${pin}` : "curl -fsSL", keep = pin ? ` MSV_PIN=${pin}` : "";
  return `${get} ${base}/agent/install.sh | sudo env MSV_URL=${base}${keep} ${change} bash`;
}

export const addCommand = (url: string, tls?: AgentTls | null) => changeCommand(url, "MSV_ADD=smart", tls);

/** What sets NPM on an agent: the address of its admin seen from the machine (empty: the usual one), and whether the agent updates npm-api.sh by itself */
export function npmEnv(address: string, auto: boolean): string {
  const at = address.trim(), url = at ? ` MSV_NPM_URL=${at}` : "";
  return `MSV_ADD=npm${url} MSV_NPM_AUTO=${auto ? 1 : 0}`;
}

const LATE_S = 60;   // the timer of the agent starts up to 15 s late, and its collection takes a few seconds

/** When its next report is due (ms), and whether it should already be there; null before its first report */
export function nextReport(a: AgentInfo, now: number): { last: number; next: number; late: boolean } | null {
  if (!a.last_seen) return null;
  const next = (a.last_seen + a.interval) * 1000;
  return { last: a.last_seen * 1000, next, late: now > next + LATE_S * 1000 };
}

export interface AddGroup { url: string; command: string | null; agents: AgentInfo[] }

/** One group per address: usually a single one, a machine outside the network may come through another */
export function addGroups(agents: AgentInfo[], page: string, tls?: AgentTls | null): AddGroup[] {
  const byUrl = new Map<string, AgentInfo[]>();
  for (const a of agents) {
    const url = a.url || page;
    byUrl.set(url, [...byUrl.get(url) ?? [], a]);
  }
  return [...byUrl].map(([url, list]) => ({ url, command: addCommand(url, tls), agents: list }));
}

/** The same command on each machine in turn, for who has a root SSH access to them */
export const sshLoop = (g: AddGroup) => `for m in ${g.agents.map((a) => a.ip).join(" ")}; do\n  ssh root@$m '${g.command}'\ndone`;

const HIDDEN = "msv_agent_smart_later";

/** The banner was closed for these machines: it comes back for another one */
export function hiddenFor(ips: string[]): boolean {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(HIDDEN) || "[]");
    return Array.isArray(kept) && ips.every((ip) => kept.includes(ip));
  } catch { return false; }
}
export function hideFor(ips: string[]): void {
  try { localStorage.setItem(HIDDEN, JSON.stringify(ips)); } catch { /* private browsing: the banner stays */ }
}
