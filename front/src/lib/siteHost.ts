// The service behind a site name, for its icon: a name as LogviewR or BanviewR saw it in the logs (an alias, a sub-domain) is matched on
// every domain of every NPM host, then on its parent (a.b.example.test -> b.example.test -> example.test, never a bare top-level domain).
import type { Host } from "../types";

const DOMAIN = /^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/i;

/** Whether a text is a domain name (so a row can show the site's icon) */
export const isDomain = (text?: string | null): boolean => !!text && DOMAIN.test(text.trim());

/** name (lower case) -> the first host that carries it, the ones with an icon first */
export function siteIndex(hosts: readonly Host[]): Map<string, Host> {
  const out = new Map<string, Host>();
  for (const r of [...hosts].sort((a, b) => Number(!!b.favicon) - Number(!!a.favicon)))
    for (const d of r.domains) if (!out.has(d.toLowerCase())) out.set(d.toLowerCase(), r);
  return out;
}

/** The host of a site name: the name itself, else its nearest parent that a host carries */
export function hostOfSite(index: ReadonlyMap<string, Host>, name: string): Host | undefined {
  const parts = name.trim().toLowerCase().split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const hit = index.get(parts.slice(i).join("."));
    if (hit) return hit;
  }
  return undefined;
}
