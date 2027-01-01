// DNS › Records: what the DNS servers hold. It opens on what DNS › Domains does not show (names that lead straight to a device, switched off or faulty
// records); the ones of an NPM host are one click away, in the filters. Grouped by domain like the Domains page.
import { useMemo, type ReactNode } from "react";
import { GroupBlocks, useByDomain } from "../components/GroupBlocks";
import { ListCard, useListFilters } from "../components/ListFilters";
import { Badge, type Tone } from "../components/ui";
import type { CheckTone } from "../lib/cloudflare";
import { byDomain, type RowGroup } from "../lib/rowGroups";
import { useFilter, useSort, type Facet, type Selected } from "../lib/filter";
import { plural, tx } from "../lib/i18n";
import type { Dns, DnsRecord } from "../types";

type State = DnsRecord["state"];
const STATE: Record<State, [Tone, string]> = {
  npm: ["ok", tx("vers NPM")], direct: ["off", tx("direct, sans NPM")], waiting: ["info", tx("attend la synchro")],
  diff: ["warn", tx("manque sur un serveur")], orphan: ["warn", tx("sans hôte NPM actif")], invalid: ["warn", tx("nom invalide")], off: ["off", tx("désactivé")],
};
const FAULTY = new Set<State>(["diff", "orphan", "invalid"]);

function toneOf(r: DnsRecord): CheckTone {
  if (FAULTY.has(r.state)) return "warn";
  return r.state === "waiting" ? "info" : "ok";
}

const recordKey = (r: DnsRecord, key: string): string => {
  if (key === "answer") return r.answer;
  if (key === "on") return r.on.join();
  return key === "state" ? STATE[r.state][1] : r.domain;
};
const recordText = (r: DnsRecord) => [r.domain, r.answer].join(" ");

const isOwn = (r: DnsRecord): boolean => r.state !== "npm";   // a record of an active NPM host is checked on the Domains page
const SCOPE: Facet<DnsRecord> = { key: "scope", label: tx("Liste"), get: (r) => (isOwn(r) ? "own" : "domains"), name: (v) => (v === "own" ? tx("Propres à cette page") : tx("Déjà dans Domaines")), order: ["own", "domains"], tone: (v) => (v === "own" ? "info" : "ok") };
const STATES: Facet<DnsRecord> = { key: "state", label: tx("État"), get: (r) => r.state, name: (v) => STATE[v as State][1], tone: (v) => STATE[v as State][0] };
const facetsOf = (g: Dns): Facet<DnsRecord>[] => [SCOPE, STATES, { key: "server", label: tx("Serveur"), get: (r) => r.on, name: (ip) => g.servers[ip]?.name ?? ip }];

/** A server asked for: all its records. Else what is found here only, when there is some */
function startWith(all: DnsRecord[], server: string): Selected {
  if (server) return { server: [server] };
  return all.some(isOwn) ? { scope: ["own"] } : {};
}

/** The servers that hold it; for a record missing somewhere, where */
function Holders({ r, g }: Readonly<{ r: DnsRecord; g: Dns }>) {
  const readable = Object.keys(g.servers).filter((ip) => g.servers[ip].readable), name = (ip: string) => g.servers[ip]?.name ?? ip, names = r.on.map(name).join(", ");
  const missing = r.state === "diff" ? readable.filter((ip) => !r.on.includes(ip)) : [];
  if (readable.length > 1 && readable.every((ip) => r.on.includes(ip))) return <span className="text-xs text-muted" title={names}>{tx("tous les serveurs")}</span>;
  return <span className="text-xs text-muted">{names}{missing.length > 0 && <span className="block text-warn">{tx("manque sur {0}", missing.map(name).join(", "))}</span>}</span>;
}

/** Next to the name of a domain: how many records */
const aboutRecords = (d: RowGroup<DnsRecord>): ReactNode => <Badge tone="off">{plural(d.rows.length, "enregistrement DNS", "enregistrements DNS")}</Badge>;

/** start: the server whose records are asked for (its address, « » for none). lit: the page was opened on this list, outlined for a moment */
export function Records({ g, start, lit }: Readonly<{ g: Dns; start: string; lit: boolean }>) {
  const all = g.records ?? [], { grouped, button } = useByDomain();
  const facets = useMemo(() => facetsOf(g), [g]);
  const f = useFilter(all, facets, recordText, startWith(all, start)), filters = useListFilters(f, { placeholder: tx("Chercher un nom ou une adresse"), aside: button });
  const { sorted, ...sort } = useSort(f.shown, recordKey, "domain");
  const cells = (r: DnsRecord): ReactNode[] => [
    <b key="d" className="font-semibold">{r.domain}</b>, <span key="a" className="font-mono text-xs text-link">{r.answer}</span>,
    <Badge key="s" tone={STATE[r.state][0]} outline>{STATE[r.state][1]}</Badge>, <Holders key="o" r={r} g={g} />,
  ];
  let none = tx("Aucun enregistrement.");
  if (!g.records) none = tx("Les enregistrements arrivent à la prochaine collecte.");
  else if (f.active) none = tx("Rien pour ce filtre.");
  return (
    <div id="dns-records" className={`scroll-mt-24 rounded-2xl transition-shadow duration-500 ${lit ? "ring-2 ring-link" : ""}`}>
      <ListCard title={tx("Enregistrements")} n={f.shown.length} tools={filters.tools} panel={filters.panel}>
        {sorted.length ? (
          <GroupBlocks rows={sorted} groups={grouped ? byDomain(sorted, (r) => r.domain, toneOf) : null} keyOf={(r) => `${r.domain}/${r.answer}`} cells={cells} sort={sort} minWidth="min-w-[720px]"
            cols={[{ k: "domain", label: tx("Nom"), width: "w-[36%]" }, { k: "answer", label: tx("Réponse"), width: "w-[20%]" }, { k: "state", label: tx("État"), width: "w-[22%]" }, { k: "on", label: tx("Présent sur") }]}
            about={aboutRecords} />
        ) : <p className="px-4 py-3 text-sm text-dim">{none}</p>}
      </ListCard>
    </div>
  );
}
