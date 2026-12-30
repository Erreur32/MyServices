// DNS › Records › Sources of the check: everything the DNS check asks or reads, one row each: the DNS servers, the NPM whose hosts are checked, Cloudflare.
import type { Snapshot } from "../api";
import type { CloudflareZone, Dns, DnsServer } from "../types";
import { npmPlace, serverUp } from "./dnsState";
import { plural, tx } from "./i18n";

export type SourceRole = "dns" | "npm" | "cloud";
export interface DnsSource { key: string; role: SourceRole; name: string; ip: string; up: boolean | null; ms: number | null; reads: string; server?: DnsServer }   // up: null when nothing says it

const serverReads = (s: Dns["servers"][string]): string => {
  if (s.resolver) return tx("ses réponses seulement");
  if (!s.readable) return tx("configuration illisible");
  const records = plural(s.rewrites ?? 0, "enregistrement", "enregistrements");
  return s.user_rules ? `${records}, ${plural(s.user_rules, "règle perso", "règles perso")}` : records;
};

export function dnsSources(g: Dns, data: Pick<Snapshot["data"], "hosts" | "machine_list" | "connectors">, zones: CloudflareZone[]): DnsSource[] {
  const servers = Object.entries(g.servers).map(([ip, s]): DnsSource => ({ key: `dns/${ip}`, role: "dns", name: s.name, ip, up: serverUp(s), ms: s.ms ?? null, reads: serverReads(s), server: s }));
  const npm = Object.keys(g.npm_ips ?? {}).map((name): DnsSource => {
    const place = npmPlace(g, data.machine_list, name);
    const asked = new Set(data.hosts.filter((h) => h.npm === name && h.enabled && h.dns).flatMap((h) => h.domains ?? []));
    return { key: `npm/${name}`, role: "npm", name: place.name || name, ip: place.ip, up: data.connectors?.find((c) => c.type === "npm" && c.name === name)?.ok ?? null, ms: null, reads: plural(asked.size, "domaine à vérifier", "domaines à vérifier") };
  });
  const cloud: DnsSource[] = zones.length ? [{ key: "cloud", role: "cloud", name: "Cloudflare", ip: "", up: true, ms: null, reads: plural(zones.length, "zone") }] : [];
  return [...servers, ...npm, ...cloud];
}
