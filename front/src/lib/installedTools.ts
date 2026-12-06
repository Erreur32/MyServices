// Programs installed by hand on the machines (health stats.json, msv/collect/installed.py): one row per program and machine, with the admin's
// choices kept on the server (a version ignored, notifications muted, a row hidden). One copy of the choices for the whole page, so the
// Services page, the menu and the home page agree as soon as a button is clicked (the same pattern as servicesHidden.ts).
import { useCallback, useEffect, useState } from "react";
import { read, send } from "../api";
import type { GithubStatus, Health, ServiceStatus, ToolItem } from "../types";
import { hm, splitHostName } from "./format";
import { tx } from "./i18n";

export interface ToolPrefs { ignored: Record<string, string>; muted: string[]; hidden: string[] }
export type ToolState = "maj" | "ok" | "err" | "absent" | "owner" | "unknown";
export type RunState = "active" | "failed" | "stopped" | "disabled" | "absent" | null;
export interface ToolRow extends ToolItem {
  id: string;          // « machine id|path »: the key of the admin's choices
  machine: string; ip: string; hostId: string; readAt: string;   // readAt: when its programs were read (ISO 8601), else when its machine was
  shown: ToolState;    // the state once a version ignored applies
  ignored: boolean; muted: boolean; hidden: boolean;
  down: boolean;       // a program that should run and does not (enabled but stopped, or failed)
}

const EMPTY: ToolPrefs = { ignored: {}, muted: [], hidden: [] };
export const rowId = (hostId: string, path: string): string => `${hostId}|${path}`;

/** The words a search looks into: name, key, path, repository, machine and its address, systemd unit, versions, the server of an agent */
export const toolText = (r: ToolRow): string => [r.label, r.key, r.path, r.repo, r.machine, r.ip, r.unit, r.version, r.latest, r.hub_label].filter(Boolean).join(" ");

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
        ...i, id, machine, ip, hostId: h.id, readAt: readAt(h.tools?.read_at, h.read_at), shown: shownState(i, ign), ignored: Boolean(ign && ign === i.latest),
        muted: prefs.muted.includes(i.key), hidden: prefs.hidden.includes(id), down: i.unit_state === "stopped" || i.unit_state === "failed",
      };
    });
  });
}

/** A version as a key that sorts by its numbers (1.10 after 1.9, 0.46.1 after 0.9); none: "" (first in ascending order) */
export function versionKey(v: string | null | undefined): string {
  const nums = (v ?? "").match(/\d+/g);
  return nums ? nums.slice(0, 5).map((n) => n.slice(-9).padStart(9, "0")).join(".") : "";
}

const SHELL_SAFE = /^[\w./+@:-]+$/;
const QUOTE_IN_QUOTES = String.raw`'\''`;   // closes the quoted text, adds a quote, opens it again
const quoted = (path: string) => (SHELL_SAFE.test(path) ? path : `'${path.replaceAll("'", QUOTE_IN_QUOTES)}'`);

/** Why a program was not run, and the command that lets it be read: a file others can write loses that right; a file of another account outside
 *  a home folder (an archive extracted as root keeps the uid of whoever built it) goes to root. A file in a home folder stays its owner's: the agent
 *  (root) reads it under that account. */
export function ownerFix(r: Pick<ToolItem, "read" | "owner_uid" | "others_write" | "path">): { text: string; cmd: string | null } | null {
  if (r.read !== "owner" || r.owner_uid == null) return null;
  if (r.others_write) return { text: tx("Ce fichier est modifiable par d'autres comptes que son propriétaire : il n'est jamais lancé."), cmd: `chmod go-w ${quoted(r.path)}` };
  const home = /^\/(home|root)\//.test(r.path);
  return home
    ? { text: tx("Ce fichier appartient à l'uid {0} : l'agent (root) le lit sous ce compte, une lecture par SSH sans root ne peut pas le lancer.", r.owner_uid), cmd: null }
    : { text: tx("Ce fichier appartient à l'uid {0}, pas à root (une archive extraite en root garde le propriétaire de celui qui l'a construite) : ce compte peut le remplacer.", r.owner_uid), cmd: `chown root:root ${quoted(r.path)}` };
}

/** When the programs were read (the « D » line of their reading, Linux agent 15 and SSH); an older agent gives only when its machine was read */
export function readAt(toolsAt: number | null | undefined, machineAt: string | undefined): string {
  return toolsAt ? new Date(toolsAt * 1000).toISOString() : machineAt ?? "";
}

/** Rows with a newer stable release, hidden rows left out: the menu, the page header and the home page count them */
export const updatesCount = (rows: ToolRow[]): number => rows.filter((r) => !r.hidden && r.shown === "maj").length;
/** One line on what GitHub answered at the last pass (token read or refused, quota left), warn when the latest releases cannot be read */
export function githubNote(g: GithubStatus | null | undefined): { text: string; tone?: "warn" } | null {
  if (!g) return null;
  const left = g.remaining != null && g.limit != null ? tx("{0} sur {1} requêtes restantes cette heure", g.remaining, g.limit) : tx("quota inconnu");
  if (g.refused > 0) return { tone: "warn", text: tx("GitHub refuse le jeton MYSERVICES_GITHUB_TOKEN (expiré ou révoqué) : recréez-le avec « Public repositories (read-only) ».") };
  if (g.unreachable) return { tone: "warn", text: tx("GitHub injoignable au dernier passage : les dernières versions connues sont gardées.") };
  if (g.unreadable) return { tone: "warn", text: tx("{0} réponse(s) GitHub illisible(s) au dernier passage : ces programmes sont redemandés au passage suivant ({1}).", g.unreadable, left) };
  if (g.quota) {
    return { tone: "warn", text: g.token ? tx("Quota GitHub atteint malgré le jeton ({0}) : la suite attend le prochain passage.", left)
      : tx("Quota GitHub anonyme atteint (60 par heure pour toute votre adresse IP) : un jeton MYSERVICES_GITHUB_TOKEN lève cette limite.") };
  }
  return { text: g.token ? tx("GitHub : jeton lu, {0}.", left) : tx("GitHub : sans jeton (requêtes anonymes), {0}.", left) };
}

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

/** Same comparison as installed.newer: numbers compared one by one, a missing one counts as 0, a leading « v » ignored */
export function newer(latest: string | null | undefined, current: string | null | undefined): boolean {
  const nums = (v: string) => v.replace(/^v/i, "").split(/[.+-]/).map((x) => Number.parseInt(x, 10));
  if (!latest || !current) return false;
  const a = nums(latest), b = nums(current);
  if (a.some(Number.isNaN) || b.some(Number.isNaN)) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

/** Services read by a connector that gives their version, and their GitHub repository (CONNECTOR_REPOS of installed.py) */
const CONNECTOR_REPOS: Record<string, string> = { hermes: "NousResearch/hermes-agent", ollama: "ollama/ollama" };
export interface ServiceUpdate { version: string; latest: string; url: string | null }

/** A newer stable release of a service its connector reads (Hermes, Ollama), for the cards of « All services » */
export function serviceUpdate(cards: ServiceStatus[], health: Health | null): ServiceUpdate | null {
  for (const c of cards) {
    const rel = health?.tools_latest?.[CONNECTOR_REPOS[c.connector] ?? ""];
    if (c.version && rel?.version && newer(rel.version, c.version)) return { version: c.version, latest: rel.version, url: rel.url };
  }
  return null;
}

/** The line to add on the machine for a program outside the catalog (the agent never takes an order from the server) */
export function addLine(f: { name: string; path: string; repo: string; arg: string; unit: string }): string {
  const clean = (s: string) => s.trim().replace(/\s+/g, "");
  const words = [clean(f.name) || "outil", clean(f.path) || "/usr/local/bin/outil"];
  if (clean(f.repo)) words.push(`repo=${clean(f.repo)}`);
  if (clean(f.arg) && clean(f.arg) !== "--version") words.push(`arg=${clean(f.arg)}`);
  if (clean(f.unit)) words.push(`unit=${clean(f.unit)}`);
  return `echo '${words.join(" ").replaceAll("'", "")}' | sudo tee -a /etc/myservices-agent/tools`;
}

/** « Read again now » (installed.refresh_view): how each machine's programs are read, when, and a request still waiting (epoch s) */
export interface ToolReading {
  id: string; machine: string; ip: string; via: "ssh" | "agent"; read_at: number | null;
  asked_at: number | null; pending: boolean; old_agent: boolean; expected_at: number | null;
}
export interface ToolRefreshState { readings: ToolReading[]; wait: number; gap: number }

const POLL_MS = 30000;   // while a reading is awaited, the page asks again that often (the health pass that brings it reloads the page data too)

/** The readings, read at once and again every POLL_MS while one is awaited; `ask` sends a request and returns the line to show */
export function useToolRefresh(): { state: ToolRefreshState | null; ask: (machine: string | null) => Promise<{ ok: boolean; text: string }> } {
  const [state, setState] = useState<ToolRefreshState | null>(null);
  const load = useCallback(() => read<ToolRefreshState>("tools/refresh").then(setState).catch(() => undefined), []);
  useEffect(() => { void load(); }, [load]);
  const waiting = state?.readings.some((r) => r.pending) ?? false;
  useEffect(() => {
    if (!waiting) return undefined;
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [waiting, load]);
  const ask = useCallback(async (machine: string | null) => {
    const got = await send<ToolRefreshState>("POST", "tools/refresh", { machine });
    setState(got);
    return { ok: true, text: askedText(got.readings.filter((r) => r.pending)) };
  }, []);
  return { state, ask };
}

/** One line on the readings still awaited: the machines over SSH in a minute, each agent at its time, the older agents at the end of their 6 h */
export function askedText(pending: ToolReading[]): string {
  if (!pending.length) return tx("Relecture demandée.");
  const parts = pending.map((r) => {
    const at = r.expected_at ? hm(r.expected_at * 1000) : "?";
    if (r.via !== "agent") return tx("{0} vers {1} (SSH)", r.machine, at);
    return r.old_agent ? tx("{0} vers {1} (agent ancien : le mettre à jour pour relire à la demande)", r.machine, at) : tx("{0} vers {1} (agent)", r.machine, at);
  });
  return tx("Relecture demandée : {0}.", parts.join(", "));
}
