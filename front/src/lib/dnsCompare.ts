// The comparison of the DNS page: for each name, what NPM, the DNS host, Cloudflare and the local DNS servers say about it, with one verdict.
// The alerts of the page are its rows, so everything that asks for an action sits in one table. Cloudflare's own check of each name is reused.
import type { Snapshot } from "../api";
import type { CloudflareZone, Dns, Host } from "../types";
import { lastTwo } from "./availability";
import { CHECK_ORDER, cloudflareChecks, cloudflareZones, recordOf, zoneOf, type Check, type CheckTone } from "./cloudflare";
import { dnsWatch, ISSUE, npmPlace, npmWhere, type DnsRow } from "./dnsState";
import { tx } from "./i18n";
import { hostName } from "./status";

export type CloudState = "proxied" | "dns" | "wildcard" | "none" | "outside";
export interface CompareRow { key: string; name: string; note: string; npm: string; npmIp: string; manager: string; cloud: CloudState | null; answer: string; tone: CheckTone; verdict: string; waiting?: boolean; lan?: boolean; servers?: Record<string, string[] | null> }

type Machines = { ip: string; name: string }[];

export const isAlert = (r: CompareRow) => r.tone === "bad" || r.tone === "warn";

function cloudOf(name: string, zones: CloudflareZone[]): CloudState | null {
  if (!zones.length) return null;
  const z = zoneOf(name, zones);
  if (!z) return "outside";
  const r = recordOf(z, name);
  if (!r) return "none";
  if (r.name.startsWith("*.")) return "wildcard";
  return r.proxied ? "proxied" : "dns";
}

/** What the NS of a name's domain tell, nothing for an internal name */
const hostOf = (name: string, g: Dns): string | undefined => g.zones?.[name.split(".").slice(-2).join(".")];

/** Who runs the DNS of a name: a domain read by the connector is at Cloudflare, else its NS tell, and a name without NS is local */
function managerOf(name: string, g: Dns, zones: CloudflareZone[]): string {
  return zoneOf(name, zones) ? "Cloudflare" : hostOf(name, g) ?? tx("DNS local");
}

function answerText(answers?: Record<string, string[] | null>): string {
  if (!answers) return "-";
  const ips = [...new Set(Object.values(answers).flatMap((v) => v ?? []))];
  return ips.length ? ips.join(", ") : tx("aucune réponse");
}

/** Two servers that disagree: the ones that do not know a name the others answer are named, it is what to look at */
function gapText(g: Dns, answers?: Record<string, string[] | null>): string {
  const lost = Object.entries(answers ?? {}).filter(([, v]) => v?.length === 0).map(([ip]) => g.servers[ip]?.name ?? ip);
  return lost.length ? tx("{0} ne connaît pas ce nom", lost.join(", ")) : ISSUE.ecart;
}

function nameRow(g: Dns, r: Host, name: string, machines: Machines, zones: CloudflareZone[], cloudCheck?: Check): CompareRow {
  const kinds = (r.dns?.issues ?? []).filter((i) => i[1] === name).map((i) => String(i[0]));
  const where = npmWhere(g, machines, r.npm), place = npmPlace(g, machines, r.npm), manager = managerOf(name, g, zones), cloud = cloudOf(name, zones);
  const check = cloud === "wildcard" ? undefined : cloudCheck;   // a name of a wildcard is not a record of its own: what the check finds there is about the site, not the DNS
  const servers = r.dns?.answers?.[name], waiting = !!r.dns?.waiting?.includes(name);
  const said = kinds.map((k) => (k === "ecart" ? gapText(g, servers) : ISSUE[k] ?? k));
  if (waiting) said.push(tx("changement pas encore recopié par la synchro"));
  if (kinds.includes("absent")) said.push(tx("Retirer le nom du NPM {0}, ou créer l'enregistrement chez {1}", where, manager));
  let tone: CheckTone = check?.tone ?? (cloud === "outside" ? "info" : "ok");
  if (kinds.length) tone = kinds.includes("absent") ? "bad" : "warn";
  if (!said.length && cloud === "outside" && hostOf(name, g)) said.push(tx("Se change chez {0}", manager));
  const first = hostName(r);
  return { key: `${r.type}${r.id}/${name}`, name, note: first === name ? "" : tx("autre nom du host {0}", first), npm: place.name, npmIp: place.ip, manager, cloud, answer: answerText(servers), tone, verdict: [...said, ...(check?.notes ?? [])].join(" · "), waiting, lan: r.lan_only ?? undefined, servers };
}

/** A Cloudflare name no active NPM host holds */
function cloudRow(g: Dns, c: Check, machines: Machines, zones: CloudflareZone[]): CompareRow {
  const place = npmPlace(g, machines, c.via ?? undefined);
  return { key: `cf/${c.name}`, name: c.name, note: c.via ? "" : tx("enregistrement sans host NPM actif"), npm: place.name, npmIp: place.ip, manager: "Cloudflare", cloud: cloudOf(c.name, zones), answer: "-", tone: c.tone, verdict: c.notes.join(" · ") };
}

/** The alerts that are about no name of a host: an instance, the sync, a machine name, the rewrites */
const watchRow = (w: DnsRow): CompareRow => ({ key: w.key, name: w.title, note: w.area, npm: "-", npmIp: "", manager: "-", cloud: null, answer: "-", tone: w.sev, verdict: w.detail });

export function dnsCompare(g: Dns, hosts: Host[], machines: Machines, zones: CloudflareZone[], watch: DnsRow[]): CompareRow[] {
  const checks = new Map(cloudflareChecks(zones, hosts).map((c) => [c.name, c]));
  const out = watch.filter((w) => w.anchor !== "domains").map(watchRow), seen = new Set<string>();
  for (const r of hosts) {
    if (!r.enabled || !r.dns) continue;
    for (const name of (r.domains ?? []).map((d) => d.toLowerCase())) {
      seen.add(name);
      out.push(nameRow(g, r, name, machines, zones, checks.get(name)));
    }
  }
  for (const c of checks.values()) if (!seen.has(c.name) && c.record !== "none") out.push(cloudRow(g, c, machines, zones));   // a host switched off without a record is simply cut
  return out.sort((a, b) => CHECK_ORDER.indexOf(a.tone) - CHECK_ORDER.indexOf(b.tone) || a.name.localeCompare(b.name));
}

/** What each column of the table sorts on */
export function compareKey(r: CompareRow, key: string): string | number {
  switch (key) {
    case "npm": return r.npm;
    case "manager": return `${r.manager} ${r.cloud ?? ""}`;   // by host, then by what Cloudflare does with the name
    case "answer": return r.answer;
    case "tone": return CHECK_ORDER.indexOf(r.tone);
    default: return r.name;
  }
}

export interface DomainGroup { key: string; title: string; manager: string; tone: CheckTone; todo: number; rows: CompareRow[] }

const LOCAL_NAME = /(^[^.]+|\.(lan|home|local|localdomain|internal|intranet|box|arpa|test))$/i;
/** The group of a row: its domain, one group for the local names, one for the alerts that are about no name (a server, the sync) */
function groupOf(r: CompareRow): [key: string, title: string] {
  if (r.manager === "-") return ["~other", tx("Autres alertes")];
  return LOCAL_NAME.test(r.name) ? ["~local", tx("Noms locaux")] : [lastTwo(r.name), lastTwo(r.name)];
}

/** The rows by domain, each keeping the order given: the domains with something to look at first, then from A, the local names and the other alerts last */
export function byDomain(rows: CompareRow[]): DomainGroup[] {
  const groups = new Map<string, DomainGroup>();
  for (const r of rows) {
    const [key, title] = groupOf(r), d = groups.get(key) ?? { key, title, manager: key.startsWith("~") ? "" : r.manager, tone: r.tone, todo: 0, rows: [] };
    d.rows.push(r);
    if (isAlert(r)) d.todo++;
    if (CHECK_ORDER.indexOf(r.tone) < CHECK_ORDER.indexOf(d.tone)) d.tone = r.tone;
    groups.set(key, d);
  }
  return [...groups.values()].sort((a, b) => Number(b.todo > 0) - Number(a.todo > 0) || Number(a.key.startsWith("~")) - Number(b.key.startsWith("~")) || a.title.localeCompare(b.title));
}

/** The place of each machine among those of the table, for its colour: by position, so two machines never share one until the colours run out */
export function machineRanks(rows: CompareRow[]): Map<string, number> {
  const names = [...new Set(rows.filter((r) => r.npmIp).map((r) => r.npm))].sort((a, b) => a.localeCompare(b));
  return new Map(names.map((name, i) => [name, i]));
}

export type DnsView = "todo" | "waiting" | "info" | "ok" | "all";

/** The filter a row belongs to: what asks for an action first, whatever the sync still has to copy */
export function viewOfRow(r: CompareRow): Exclude<DnsView, "all"> {
  if (isAlert(r)) return "todo";
  if (r.waiting) return "waiting";
  return r.tone === "info" ? "info" : "ok";
}

/** Does this server give the name the address of its NPM, or at least an answer nobody complains about? null: it did not answer */
export function answerFits(r: CompareRow, ip: string): boolean | null {
  const got = r.servers?.[ip];
  if (!got) return null;
  if (r.npmIp && got.includes(r.npmIp)) return true;
  return got.length > 0 && viewOfRow(r) !== "todo" && !r.waiting;
}

export interface TodoGroup { key: string; tone: CheckTone; verdict: string; rows: CompareRow[] }

/** What asks for an action, one line per cause: a hundred names that fail for the same reason are one thing to look at */
export function todoGroups(rows: CompareRow[]): TodoGroup[] {
  const out = new Map<string, TodoGroup>();
  for (const r of rows.filter(isAlert)) {
    const key = `${r.tone}/${r.verdict || r.key}`, group = out.get(key);
    if (group) group.rows.push(r);
    else out.set(key, { key, tone: r.tone, verdict: r.verdict, rows: [r] });
  }
  return [...out.values()].sort((a, b) => CHECK_ORDER.indexOf(a.tone) - CHECK_ORDER.indexOf(b.tone) || b.rows.length - a.rows.length);
}

/** The rows of the page, from the snapshot */
export const dnsRows = (s: Snapshot, g: Dns): CompareRow[] => dnsCompare(g, s.data.hosts, s.data.machine_list, cloudflareZones(s), dnsWatch(g, s.data.hosts, Date.parse(s.data.generated)));

/** The dot of the side menu: how many names ask for an action */
export const dnsCounts = (s: Snapshot): Record<string, number> => (s.data.dns ? { "dns-domains": dnsRows(s, s.data.dns).filter(isAlert).length } : {});
