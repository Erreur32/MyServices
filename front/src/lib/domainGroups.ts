// The lists of the DNS page by domain: one group per domain, the local names together, what is about no name last.
import { CHECK_ORDER, type CheckTone } from "./cloudflare";
import { tx } from "./i18n";

export interface DomainGroup<T> { key: string; title: string; tone: CheckTone; todo: number; rows: T[] }   // tone: its worst row; todo: how many ask for an action

const LOCAL_NAME = /(^[^.]+|\.(lan|home|local|localdomain|internal|intranet|box|arpa|test))$/i;

/** « *.photos.blog.fr » -> blog.fr; null: a row that is about no name (a server, the sync) */
function groupOf(name: string | null): [key: string, title: string] {
  if (name === null) return ["~other", tx("Autres alertes")];
  if (LOCAL_NAME.test(name)) return ["~local", tx("Noms locaux")];
  const domain = name.toLowerCase().split(".").slice(-2).join(".");
  return [domain, domain];
}

const last = (d: { key: string }): number => Number(d.key.startsWith("~"));

/** The rows by domain, each group keeping the order given: the domains with something to look at first, then from A, the local names and the other alerts last */
export function byDomain<T>(rows: T[], nameOf: (r: T) => string | null, toneOf: (r: T) => CheckTone): DomainGroup<T>[] {
  const groups = new Map<string, DomainGroup<T>>();
  for (const r of rows) {
    const [key, title] = groupOf(nameOf(r)), tone = toneOf(r), d = groups.get(key) ?? { key, title, tone, todo: 0, rows: [] };
    d.rows.push(r);
    if (tone === "bad" || tone === "warn") d.todo++;
    if (CHECK_ORDER.indexOf(tone) < CHECK_ORDER.indexOf(d.tone)) d.tone = tone;
    groups.set(key, d);
  }
  return [...groups.values()].sort((a, b) => Number(b.todo > 0) - Number(a.todo > 0) || last(a) - last(b) || a.title.localeCompare(b.title));
}
