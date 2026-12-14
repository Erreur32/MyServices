// The machine picker of a machine page (components/MachineSwitch): which machines it lists, in which order, what the search keeps,
// and the previous and next ones of its arrows.
import { ipNum, norm } from "./format";
import type { Tone } from "./level";
import type { Machine } from "../types";

export type SwitchLine = { m: Machine; tone: Tone; scan?: { os?: string; apps: string[]; ssh?: boolean } };   // scan: what the network scan saw, for its icon

/** Followed machines by address, then those no longer followed (greyed, at the end) */
export function switchOrder(lines: SwitchLine[]): SwitchLine[] {
  return [...lines].sort((a, b) => Number(!!a.m.disabled) - Number(!!b.m.disabled) || ipNum(a.m.ip) - ipNum(b.m.ip));
}

/** The lines whose name or address hold every word typed, accents and case ignored */
export function switchSearch(lines: SwitchLine[], query: string): SwitchLine[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return lines;
  return lines.filter(({ m }) => { const text = norm(`${m.name} ${m.ip}`); return words.every((w) => text.includes(w)); });
}

/** The machine before (step -1) or after (step 1) the current one, going round; none when it is alone or not listed */
export function switchNext(lines: SwitchLine[], ip: string, step: 1 | -1): Machine | undefined {
  const i = lines.findIndex((l) => l.m.ip === ip);
  if (i < 0 || lines.length < 2) return undefined;
  return lines[(i + step + lines.length) % lines.length].m;
}
