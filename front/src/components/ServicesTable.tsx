// The services as a table (#services/all, « Tableau »): one line per service, the same columns and widths in every section; the sort is shared by the sections.
import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { nameLink } from "../lib/forms";
import { tx } from "../lib/i18n";
import type { GroupTone } from "../lib/serviceGroups";
import { Badge, SortTh, type ColumnSort, type Tone } from "./ui";

export interface ServiceAccess { id: string; tone: Tone; label: string; tip: string }
/** One line: what the card of the service shows, column by column */
export interface ServiceLine {
  key: string; name: string; page: string; logo: ReactNode; tone: GroupTone; state: ReactNode;
  address: string; mark: ReactNode; url?: string; domains: string[]; where: string; machines: string[]; ports: number[]; access: ServiceAccess[]; notes: ReactNode;
}

const TONES: GroupTone[] = ["bad", "warn", "ok", "off"];
const ACCESS = ["lan", "prive", "public", "ouvert"];   // from the most closed to the one to confirm

/** What a column sorts on; no column chosen (""): the trouble first. The numbers start with the highest: the worst state, the most open access */
export function lineValue(l: ServiceLine, key: string): string | number {
  switch (key) {
    case "name": return l.name.toLowerCase();
    case "state": return TONES.length - TONES.indexOf(l.tone);
    case "address": return l.address.toLowerCase();
    case "machine": return l.where.toLowerCase();
    case "ports": return l.ports[0] ?? -1;
    case "access": return Math.max(-1, ...l.access.map((a) => ACCESS.indexOf(a.id)));
    default: return TONES.indexOf(l.tone);
  }
}

const PORTS = 3;   // ports written in the cell, the others in its tooltip
const None = () => <span className="text-dim">-</span>;

function Address({ l }: Readonly<{ l: ServiceLine }>) {
  if (!l.address) return <None />;
  const tip = l.domains.length > 1 ? l.domains.join("\n") : l.address;
  const inner = <>{l.mark}<span className="truncate">{l.address}</span></>;
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={tip}>
      {l.url ? <a href={l.url} target="_blank" rel="noopener" className={`${nameLink} inline-flex min-w-0 items-center gap-1.5`}>{inner}<ExternalLink size={12} className="shrink-0" aria-hidden /></a> : inner}
      {l.domains.length > 1 && <span className="shrink-0 text-xs text-dim">+{l.domains.length - 1}</span>}
    </span>
  );
}

function Ports({ ports }: Readonly<{ ports: number[] }>) {
  if (!ports.length) return <None />;
  return (
    <span className="block truncate font-mono text-xs text-muted" title={tx("Ports : {0}", ports.join(", "))}>
      {ports.slice(0, PORTS).join(", ")}{ports.length > PORTS && <span className="text-dim"> +{ports.length - PORTS}</span>}
    </span>
  );
}

const CELL = "px-3 py-1.5";

function Line({ l }: Readonly<{ l: ServiceLine }>) {
  return (
    <tr className="border-t border-line/60 even:bg-bg/50 hover:!bg-link/10">
      <td className={CELL}><a href={l.page} title={l.name} className={`${nameLink} flex min-w-0 items-center gap-2.5 font-semibold`}>{l.logo}<span className="truncate">{l.name}</span></a></td>
      <td className={`${CELL} whitespace-nowrap`}>{l.state}</td>
      <td className={CELL}><Address l={l} /></td>
      <td className={CELL}><span className="block truncate" title={l.machines.join("\n") || l.where}>{l.machines.length > 1 ? tx("{0} machines", l.machines.length) : l.where}</span></td>
      <td className={CELL}><Ports ports={l.ports} /></td>
      <td className={CELL}>{l.access.length ? <span className="flex gap-1 whitespace-nowrap">{l.access.map((a) => <Badge key={a.id} tone={a.tone} outline title={a.tip}>{a.label}</Badge>)}</span> : <None />}</td>
      <td className={CELL}><span className="flex gap-1 whitespace-nowrap">{l.notes}</span></td>
    </tr>
  );
}

const TH = "whitespace-nowrap px-3 py-2";

export function ServicesTable({ lines, sort }: Readonly<{ lines: ServiceLine[]; sort: ColumnSort }>) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-card">
      <table className="w-full min-w-[1080px] table-fixed border-collapse text-sm">
        <thead>
          <tr className="bg-bg2 text-left text-[11px] font-bold uppercase tracking-wider text-dim">
            <SortTh k="name" sort={sort} className={`${TH} w-[22%]`}>{tx("Service")}</SortTh>
            <SortTh k="state" sort={sort} className={`${TH} w-[11%]`}>{tx("État")}</SortTh>
            <SortTh k="address" sort={sort} className={`${TH} w-[23%]`}>{tx("Adresse")}</SortTh>
            <SortTh k="machine" sort={sort} className={`${TH} w-[12%]`}>{tx("Machine")}</SortTh>
            <SortTh k="ports" sort={sort} className={`${TH} w-[11%]`}>{tx("Ports")}</SortTh>
            <SortTh k="access" sort={sort} className={`${TH} w-[9%]`}>{tx("Accès")}</SortTh>
            <th className={`${TH} w-[12%]`}>{tx("À savoir")}</th>
          </tr>
        </thead>
        <tbody>{lines.map((l) => <Line key={l.key} l={l} />)}</tbody>
      </table>
    </div>
  );
}
