// The rows of a list by group (DNS names by domain, programs by machine): the groups with something to look at first.
import { CHECK_ORDER, type CheckTone } from "./cloudflare";
import { tx } from "./i18n";

export interface RowGroup<T> { key: string; title: string; tone: CheckTone; todo: number; rows: T[] }   // tone: its worst row; todo: how many ask for an action

const LOCAL_NAME = /(^[^.]+|\.(lan|home|local|localdomain|internal|intranet|box|arpa|test))$/i;

/** « *.photos.blog.fr » -> blog.fr; null: a row that is about no name (a server, the sync) */
function domainOf(name: string | null): [key: string, title: string] {
  if (name === null) return ["~other", tx("Autres alertes")];
  if (LOCAL_NAME.test(name)) return ["~local", tx("Noms locaux")];
  const domain = name.toLowerCase().split(".").slice(-2).join(".");
  return [domain, domain];
}

const last = (d: { key: string }): number => Number(d.key.startsWith("~"));

/** The rows by group, each one keeping the order given: the groups with something to look at first, then from A; a key that starts with « ~ » goes last */
export function groupRows<T>(rows: T[], groupOf: (r: T) => [key: string, title: string], toneOf: (r: T) => CheckTone): RowGroup<T>[] {
  const groups = new Map<string, RowGroup<T>>();
  for (const r of rows) {
    const [key, title] = groupOf(r), tone = toneOf(r), d = groups.get(key) ?? { key, title, tone, todo: 0, rows: [] };
    d.rows.push(r);
    if (tone === "bad" || tone === "warn") d.todo++;
    if (CHECK_ORDER.indexOf(tone) < CHECK_ORDER.indexOf(d.tone)) d.tone = tone;
    groups.set(key, d);
  }
  return [...groups.values()].sort((a, b) => Number(b.todo > 0) - Number(a.todo > 0) || last(a) - last(b) || a.title.localeCompare(b.title));
}

/** The names by domain: the local names together, then what is about no name, both last */
export const byDomain = <T>(rows: T[], nameOf: (r: T) => string | null, toneOf: (r: T) => CheckTone): RowGroup<T>[] => groupRows(rows, (r) => domainOf(nameOf(r)), toneOf);
