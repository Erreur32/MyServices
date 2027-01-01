// Services › System binaries in two views: one line per program with its machines, or the programs of each machine.
import type { CheckTone } from "./cloudflare";
import { versionKey, type ToolRow, type ToolState } from "./installedTools";
import { groupRows, type RowGroup } from "./rowGroups";

export interface Program { key: string; label: string; latest: string[]; version: string | null; rows: ToolRow[] }   // latest: several when agents follow servers of different versions; version: the one installed everywhere, null when they differ

const ORDER: ToolState[] = ["err", "maj", "absent", "owner", "unknown", "ok"];
/** The states in the order to look at them */
export const stateRank = (s: ToolState): number => ORDER.indexOf(s);
/** What to look at first: a program stopped, then its state */
export const urgency = (r: ToolRow): number => (r.down ? -1 : stateRank(r.shown));

function programOf(rows: ToolRow[]): Program {
  const same = rows.every((r) => r.version === rows[0].version), latest = [...new Set(rows.map((r) => r.latest).filter((v): v is string => !!v))];
  return { key: rows[0].key, label: rows[0].label, latest: latest.toSorted((a, b) => versionKey(b).localeCompare(versionKey(a))), version: same ? rows[0].version : null,
    rows: [...rows].sort((a, b) => urgency(a) - urgency(b) || a.machine.localeCompare(b.machine)) };
}

/** One entry per program, from A */
export function byProgram(rows: ToolRow[]): Program[] {
  const out = new Map<string, ToolRow[]>();
  for (const r of rows) out.set(r.key, [...(out.get(r.key) ?? []), r]);
  return [...out.values()].map(programOf).sort((a, b) => a.label.localeCompare(b.label));
}

function toneOf(r: ToolRow): CheckTone {
  if (r.hidden || r.muted) return "info";   // asked not to be told
  if (r.down || r.shown === "err") return "bad";
  return r.shown === "maj" ? "warn" : "ok";
}
export const byMachine = (rows: ToolRow[]): RowGroup<ToolRow>[] => groupRows(rows, (r) => [r.hostId, r.machine], toneOf);
