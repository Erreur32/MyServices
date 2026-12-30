// The visitors of each site as Rybbit and Umami count them, beside the requests the Nginx Proxy Manager received for it. The 24 hours come with
// the collection (services_status, « visits »); another period, the visitors now and the curve are read when the page opens (GET /visitors).
import type { Snapshot } from "../api";
import type { SiteVisits } from "../types";
import type { WebMachine } from "./webTraffic";

export type VisitPeriod = "24h" | "7d" | "30d";
export const VISIT_PERIODS: VisitPeriod[] = ["24h", "7d", "30d"];
export interface VisitPoint { t: number; n: number }
export interface VisitorSite extends SiteVisits { connector: string; instance: string; now?: number | null; curve?: VisitPoint[] }
export interface VisitorsAnswer { period: VisitPeriod; sites: VisitorSite[]; errors: { connector: string; instance: string; message: string }[] }
export type Breakdown = Record<"pages" | "sources" | "countries" | "devices", { name: string; count: number }[]>;

const TOOLS: Record<string, string> = { rybbit: "Rybbit", umami: "Umami" };
export const toolName = (connector: string): string => TOOLS[connector] ?? connector;
/** The tools connected, by name */
export const linkedTools = (s: Snapshot): string[] => [...new Set((s.data.services_status ?? []).filter((c) => c.connector in TOOLS).map((c) => toolName(c.connector)))];
/** sites: null = the last reading is older than this version, its sites come with the next one */
export interface Follower { key: string; name: string; ok: boolean; message: string; sites: number | null; visitors: number | null; href: string }
/** What follows the web besides the NPM logs: the analytics tools, and Cloudflare for the domains it relays (it counts no person here) */
export const webFollowers = (s: Snapshot): Follower[] => (s.data.services_status ?? []).flatMap((c): Follower[] => {
  const base = { key: `${c.connector}/${c.instance ?? c.name}`, ok: c.ok && !c.stale, message: c.message };
  if (c.connector in TOOLS) return [{ ...base, name: toolName(c.connector), sites: c.visits?.length ?? null, visitors: c.visits ? c.visits.reduce((n, v) => n + v.visitors, 0) : null, href: "#traffic/visitors" }];
  return c.connector === "cloudflare" ? [{ ...base, name: "Cloudflare", sites: c.cloudflare?.zones.length ?? 0, visitors: null, href: "#cloudflare/traffic" }] : [];
});
export const hasVisitors = (s: Snapshot): boolean => linkedTools(s).length > 0;

/** « https://www.Blog.test/ » -> « blog.test »: the same site written by the tool and by the NPM */
export const bareDomain = (d: string): string => d.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/:]/)[0];

/** What the last collection read, over 24 hours */
export const collectedSites = (s: Snapshot): VisitorSite[] =>
  (s.data.services_status ?? []).flatMap((c) => (c.visits ?? []).map((v) => ({ ...v, connector: c.connector, instance: c.instance ?? c.name })));

export const siteId = (s: VisitorSite): string => `${s.connector}/${s.instance}/${s.id}`;

/** One entry per domain: a site followed by both tools counts once in the totals, with the tool that saw the most people */
export function distinctSites(sites: VisitorSite[]): VisitorSite[] {
  const by = new Map<string, VisitorSite>();
  for (const s of sites) {
    const key = s.domain ? bareDomain(s.domain) : siteId(s), other = by.get(key);
    if (!other || s.visitors > other.visitors) by.set(key, s);
  }
  return [...by.values()];
}

/** Requests of the last 24 hours for a site, every NPM together; null = no NPM read serves it */
export function requestsBySite(machines: WebMachine[]): (s: VisitorSite) => number | null {
  const by = new Map<string, number>();
  for (const r of machines.flatMap((m) => m.sites)) by.set(bareDomain(r.site), (by.get(bareDomain(r.site)) ?? 0) + r.total);
  return (s) => by.get(bareDomain(s.domain ?? s.name)) ?? null;
}

/** Change against the period before, in %; null when there is nothing to compare with */
export const trend = (now: number, before: number | null): number | null => (before ? Math.round((100 * (now - before)) / before) : null);

export const sumOf = (sites: VisitorSite[], key: "visitors" | "pageviews" | "now"): number => sites.reduce((n, s) => n + (s[key] ?? 0), 0);

/** The period before of all the sites; null when a tool does not tell it */
export const sumBefore = (sites: VisitorSite[]): number | null => (sites.every((s) => s.before != null) ? sites.reduce((n, s) => n + (s.before ?? 0), 0) : null);

/** The curves of the sites added point by point */
export function totalCurve(sites: VisitorSite[]): VisitPoint[] {
  const by = new Map<number, number>();
  for (const p of sites.flatMap((s) => s.curve ?? [])) by.set(p.t, (by.get(p.t) ?? 0) + p.n);
  return [...by].map(([t, n]) => ({ t, n })).sort((a, b) => a.t - b.t);
}

export const MIN_REQUESTS = 100;   // over 24 h: under it, a site without a visitor is only a quiet one
/** Sites that receive requests while the tool sees nobody over 24 h: their tracking script may be missing */
export const untracked = (sites: VisitorSite[], requests: (s: VisitorSite) => number | null): VisitorSite[] =>
  sites.filter((s) => s.pageviews === 0 && (requests(s) ?? 0) >= MIN_REQUESTS);
