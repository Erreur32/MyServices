// The rows of Availability as people name them: a service reached by its domain is a domain; machines, services, domains and Uptime Kuma probes.
import { dur } from "./format";
import { tx } from "./i18n";

export type RowKind = "machine" | "service" | "domain" | "kuma";
interface Row { kind: "service" | "machine" | "kuma"; label: string | null; target: string | null }

const DOMAIN = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i;

export const rowKind = (x: Row): RowKind => (x.kind === "service" && DOMAIN.test(x.label ?? "") ? "domain" : x.kind);

/** The domain a row belongs to, « » when it has none; shortcut: the last two labels, so a « .co.uk » name groups under « co.uk », use a suffix list if a user needs it */
export function rootDomain(x: Row): string {
  const name = [x.label, x.target].find((v) => DOMAIN.test(v ?? ""));
  return name ? lastTwo(name) : "";
}
/** « photos.blog.test » -> « blog.test »; a name without a dot or an address, unchanged */
export const lastTwo = (name: string): string => (DOMAIN.test(name) ? name.toLowerCase().split(".").slice(-2).join(".") : name);

/** The key of a row's events (History › Events): a machine keeps its own, a service loses « svc: »; Uptime Kuma probes have none */
export function eventKeyOf(key: string): string | null {
  if (key.startsWith("machine:")) return key;
  return key.startsWith("svc:") ? key.slice(4) : null;
}

/** One time it did not answer: a real outage, a restart (counted as up) or a stop said planned (not counted). `machine`: its machine's mark says so */
export interface Outage { t0: number; t1: number; s: number; kind: "down" | "restart" | "planned"; open: boolean; machine: boolean }

/** Longer without an answer is no mere restart (RESTART_MAX of msv/collect/outages.py) */
export const RESTART_MAX = 1800;

export const lasted = (s: number): string => (s < 60 ? tx("moins d'1 min") : dur(s));

/** « 2 · 22 min »; only the length when the number is not known */
export const outageText = (n: number | null | undefined, s: number): string => (n == null ? lasted(s) : `${n} · ${lasted(s)}`);

/** The address of a row's events (History › Events), at the moment of its latest outage; null for an Uptime Kuma probe, which has none */
export function eventsHref(x: { key: string; last_down?: number | null; last_restart?: number | null }): string | null {
  const k = eventKeyOf(x.key), at = x.last_down ?? x.last_restart;
  if (!k) return null;
  return `#history/events/${encodeURIComponent(k)}${at ? "/" + String(Math.floor(at)) : ""}`;
}

/** The events page pinned on one thing (#history/events/<key>[/<ts>]): its event key and the moment to show; null otherwise */
export function eventsPin(route: string): { key: string; at: number | null } | null {
  const [tab, view, key, at] = route.replace(/^#/, "").split("/");
  if (tab !== "history" || view !== "events" || !key) return null;
  let k: string;
  try { k = decodeURIComponent(key); } catch { return null; }
  const t = Number(at);
  return { key: k, at: Number.isFinite(t) && t > 0 ? t : null };
}

/** The shortest period (in days, among `periods`) that still holds the moment `at` (s) */
export function periodHolding(at: number, now: number, periods: number[]): number {
  const age = (now - at) / 86400;
  return periods.find((d) => d >= age) ?? periods.at(-1)!;
}
