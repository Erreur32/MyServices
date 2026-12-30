// The rows of Availability as people name them: a service reached by its domain is a domain; machines, services, domains and Uptime Kuma probes.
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

/** The address of a row's outages in History › Events: its events, over a period that holds its last outage; null when it has none */
export function outagesHref(x: { key: string; down: number; last_down?: number | null }): string | null {
  const k = x.down > 0 ? eventKeyOf(x.key) : null;
  if (!k) return null;
  const at = x.last_down ? "/" + String(Math.floor(x.last_down)) : "";
  return `#history/events/${encodeURIComponent(k)}${at}`;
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
