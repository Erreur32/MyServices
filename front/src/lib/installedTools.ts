// Programs installed by hand on the machines (health stats.json, msv/collect/installed.py): one row per program and machine, with the admin's
// choices kept on the server (a version ignored, notifications muted, a row hidden). One copy of the choices for the whole page, so the
// Services page, the menu and the home page agree as soon as a button is clicked (the same pattern as servicesHidden.ts).
import { useEffect, useState } from "react";
import { read, send } from "../api";
import type { Health, ToolItem } from "../types";
import { splitHostName } from "./format";

export interface ToolPrefs { ignored: Record<string, string>; muted: string[]; hidden: string[] }
export type ToolState = "maj" | "ok" | "err" | "absent" | "owner" | "unknown";
export type RunState = "active" | "failed" | "stopped" | "disabled" | "absent" | null;
export interface ToolRow extends ToolItem {
  id: string;          // « machine id|path »: the key of the admin's choices
  machine: string; ip: string; hostId: string; readAt: string;   // readAt: when its machine was last read (ISO 8601)
  shown: ToolState;    // the state once a version ignored applies
  ignored: boolean; muted: boolean; hidden: boolean;
  down: boolean;       // a program that should run and does not (enabled but stopped, or failed)
}

const EMPTY: ToolPrefs = { ignored: {}, muted: [], hidden: [] };
export const rowId = (hostId: string, path: string): string => `${hostId}|${path}`;

/** The row's state: a version ignored makes it « ok » until a newer one comes out */
export function shownState(item: ToolItem, ignoredVersion: string | undefined): ToolState {
  const st = (item.state ?? "unknown") as ToolState;
  return st === "maj" && ignoredVersion && ignoredVersion === item.latest ? "ok" : st;
}

/** Every program of every machine read, the hidden ones marked (the page shows them on demand) */
export function toolRows(health: Health | null, prefs: ToolPrefs): ToolRow[] {
  return (health?.hosts ?? []).flatMap((h) => {
    if (!h.reachable || !h.tools?.available) return [];
    const [machine, ip] = splitHostName(h.name);
    return h.tools.items.map((i): ToolRow => {
      const id = rowId(h.id, i.path), ign = prefs.ignored[id];
      return {
        ...i, id, machine, ip, hostId: h.id, readAt: h.read_at ?? "", shown: shownState(i, ign), ignored: Boolean(ign && ign === i.latest),
        muted: prefs.muted.includes(i.key), hidden: prefs.hidden.includes(id), down: i.unit_state === "stopped" || i.unit_state === "failed",
      };
    });
  });
}

/** Rows with a newer stable release, hidden rows left out: the menu, the page header and the home page count them */
export const updatesCount = (rows: ToolRow[]): number => rows.filter((r) => !r.hidden && r.shown === "maj").length;
/** Machines whose agent does not read the programs yet (an agent older than version 12) */
export function unreadMachines(health: Health | null): string[] {
  return (health?.hosts ?? []).filter((h) => h.reachable && h.tools && !h.tools.available).map((h) => splitHostName(h.name)[0]);
}

let current: ToolPrefs = EMPTY;
let loaded = false;
const listeners = new Set<(p: ToolPrefs) => void>();
const publish = (p: ToolPrefs) => { current = p; for (const l of listeners) l(p); };
const load = () => read<ToolPrefs>("tools/prefs").then(publish).catch(() => undefined);   // unreadable: no choice applies, everything shows

/** The choices as last read, for counters worked out outside a component */
export const toolPrefsNow = (): ToolPrefs => current;

/** The admin's choices, read once and kept in step with every change */
export function useToolPrefs(): ToolPrefs {
  const [prefs, setPrefs] = useState<ToolPrefs>(current);
  useEffect(() => {
    listeners.add(setPrefs);
    if (!loaded) { loaded = true; void load(); }
    return () => { listeners.delete(setPrefs); };
  }, []);
  return prefs;
}

export type PrefKind = "ignored" | "muted" | "hidden";

/** The next choices once one is changed (the page follows at once, the server keeps it) */
export function withPref(p: ToolPrefs, kind: PrefKind, key: string, on: boolean, value = ""): ToolPrefs {
  if (kind === "ignored") {
    const ignored = { ...p.ignored };
    if (on) ignored[key] = value;
    else delete ignored[key];
    return { ...p, ignored };
  }
  const list = p[kind].filter((k) => k !== key);
  return { ...p, [kind]: on ? [...list, key] : list };
}

export async function setToolPref(kind: PrefKind, key: string, on: boolean, value = "", label = ""): Promise<void> {
  publish(withPref(current, kind, key, on, value));
  try { publish(await send<ToolPrefs>("POST", "tools/prefs", { kind, key, on, value, label })); } catch { void load(); }   // refused: back to what the server keeps
}

/** The line to add on the machine for a program outside the catalog (the agent never takes an order from the server) */
export function addLine(f: { name: string; path: string; repo: string; arg: string; unit: string }): string {
  const clean = (s: string) => s.trim().replace(/\s+/g, "");
  const words = [clean(f.name) || "outil", clean(f.path) || "/usr/local/bin/outil"];
  if (clean(f.repo)) words.push(`repo=${clean(f.repo)}`);
  if (clean(f.arg) && clean(f.arg) !== "--version") words.push(`arg=${clean(f.arg)}`);
  if (clean(f.unit)) words.push(`unit=${clean(f.unit)}`);
  return `echo '${words.join(" ").replace(/'/g, "")}' | sudo tee -a /etc/myservices-agent/tools`;
}
