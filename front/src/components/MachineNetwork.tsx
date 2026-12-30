// The two cards of a machine's Network tab: « Réseau » (local address and DNS servers first, then public address, gateways and a sortable table of
// its interfaces, the Docker and container ones hidden behind a chip) and « DNS » (every name that leads to the machine, filtered by source).
import { Globe, Network } from "lucide-react";
import { useCallback, useState } from "react";
import type { Snapshot } from "../api";
import type { Machine } from "../types";
import { useSort } from "../lib/filter";
import { tx } from "../lib/i18n";
import { DNS_SOURCE, dnsKey, dnsRows, ifaceKey, ifaceRows, localIp, publicIp, resolverAlert, resolverRows, worstTone, type DnsRow, type PublicSource, type DnsSource, type IfaceRow, type NetTone } from "../lib/machineNetwork";
import { DetailRow, DetailSection } from "./DetailSection";
import { Dot } from "./marks";
import { COLOR } from "./StatTile";
import { Count, SortTh } from "./ui";
import { FilterTag } from "./ListFilters";
import { linkBtn } from "../lib/forms";

const PUBLIC_SOURCE: Record<PublicSource, string> = { machine: tx("adresse de la machine"), freebox: tx("lien Internet, lu sur la Freebox"), unifi: tx("lien Internet, lu par UniFi") };
const TH = "whitespace-nowrap py-1.5 pr-3 text-left text-[11px] font-bold text-dim";
const TD = "py-1 pr-3 align-top";
const MONO = "font-mono text-xs";

const speedText = (mb: number | null) => {
  if (mb == null) return "-";
  return mb >= 1000 ? `${mb / 1000} Gb/s` : `${mb} Mb/s`;
};

function Addresses({ list }: Readonly<{ list: string[] }>) {
  if (!list.length) return <span className="text-dim">-</span>;
  return <span className={`flex flex-col ${MONO}`}>{list.map((a) => <span key={a} className="whitespace-nowrap">{a}</span>)}</span>;
}

function stateOf(r: IfaceRow): [NetTone | "off", string] {
  if (r.up == null) return ["off", tx("inconnu")];
  return r.up ? ["ok", tx("active")] : ["off", tx("coupée")];
}

/** The interfaces, sortable; the Docker and container ones only on demand */
function IfaceTable({ rows }: Readonly<{ rows: IfaceRow[] }>) {
  const [virtual, setVirtual] = useState(false);
  const hidden = rows.filter((r) => r.virtual).length;
  const keyOf = useCallback(ifaceKey, []);
  const sort = useSort(rows.filter((r) => virtual || !r.virtual), keyOf, "name");
  if (!rows.length) return null;
  return (
    <div className="flex flex-col gap-2 pt-2">
      {hidden > 0 && (
        <div className="flex flex-wrap gap-1.5">
          <FilterTag on={virtual} count={hidden} label={tx("Interfaces virtuelles")} title={tx("Ponts Docker, veth des conteneurs, tap des VM")} onClick={() => setVirtual(!virtual)} />
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <SortTh k="name" sort={sort} className={TH}>{tx("Interface")}</SortTh>
              <SortTh k="up" sort={sort} className={TH}>{tx("État")}</SortTh>
              <SortTh k="v4" sort={sort} className={TH}>IPv4</SortTh>
              <SortTh k="v6" sort={sort} className={TH}>IPv6</SortTh>
              <SortTh k="mac" sort={sort} className={TH}>MAC</SortTh>
              <SortTh k="speed" sort={sort} className={TH}>{tx("Débit")}</SortTh>
            </tr>
          </thead>
          <tbody>
            {sort.sorted.map((r) => {
              const [tone, label] = stateOf(r);
              return (
                <tr key={r.name} className="border-t border-line/60">
                  <td className={`${TD} whitespace-nowrap ${MONO}`}>{r.name}{r.kind === "wifi" && <span className="ml-1 text-dim">Wi-Fi</span>}</td>
                  <td className={`${TD} whitespace-nowrap`}><span className="inline-flex items-center gap-1.5"><Dot tone={tone} />{label}</span></td>
                  <td className={TD}><Addresses list={r.v4} /></td>
                  <td className={TD}><Addresses list={r.v6} /></td>
                  <td className={`${TD} whitespace-nowrap ${MONO} text-muted`}>{r.mac ?? "-"}</td>
                  <td className={`${TD} whitespace-nowrap text-muted`}>{speedText(r.speed)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The DNS servers the machine asks, each with its name; a dot when a LAN machine skips every DNS server MyServices reads */
function ResolverLine({ snap, m }: Readonly<{ snap: Snapshot; m: Machine }>) {
  const net = m.info?.net, rows = resolverRows(net, snap.data.dns, snap.data.machine_list);
  if (!net) return null;
  if (!rows.length) return <DetailRow k={tx("Résolveurs DNS")}><span className="text-dim">{tx("aucun lu")}</span></DetailRow>;
  const alert = resolverAlert(m, rows, snap.data.dns);
  const how = net.resolver_source === "resolved" ? tx("lus par resolvectl") : tx("lus dans /etc/resolv.conf");
  return (
    <DetailRow k={tx("Résolveurs DNS")} title={how}>
      <span className="flex flex-col gap-0.5">
        {rows.map((r) => (
          <span key={r.ip} className="flex flex-wrap items-center gap-x-1.5">
            <Dot tone={r.tool ? "ok" : "info"} />
            <span className={MONO}>{r.ip}</span>
            {r.name && <span className="font-semibold">{r.name}</span>}
            {r.stub && <span className="text-dim">{tx("relais local de systemd-resolved")}</span>}
            {r.link && <span className="text-dim">· {r.link}</span>}
          </span>
        ))}
        {alert && <span className={`inline-flex items-center gap-1.5 ${COLOR.warn}`}><Dot tone="warn" />{tx("Aucun de vos serveurs DNS : les réécritures AdGuard ne s'appliquent pas ici")}</span>}
      </span>
    </DetailRow>
  );
}

/** Why the addresses are missing: an agent to update, or a machine not read again since */
function missingNet(m: Machine): string | null {
  if (m.info?.net) return null;
  return m.info?.via === "agent" ? tx("Mets à jour l'agent pour voir les adresses et les résolveurs DNS") : tx("Adresses lues à la prochaine lecture de la machine");
}

export function NetworkCard({ snap, m }: Readonly<{ snap: Snapshot; m: Machine }>) {
  const net = m.info?.net, rows = ifaceRows(m);
  if (!net && !rows.length) return null;
  const local = localIp(m), pub = publicIp(m, snap.data.wan), missing = missingNet(m);
  const gws = [net?.gw4, net?.gw6].filter((g): g is NonNullable<typeof g> => !!g);
  return (
    <DetailSection sec="network" icon={Network} title={tx("Réseau")} tone="link" right={<span className="text-dim">{m.info?.via === "agent" ? tx("lu par l'agent") : tx("lu par SSH")}</span>}>
      {local && (
        <DetailRow k={tx("IP locale")}>
          <span className={`${MONO} font-semibold`}>{local.ip}</span>{local.dev && <span className="text-dim">{local.dev}</span>}
        </DetailRow>
      )}
      <ResolverLine snap={snap} m={m} />
      {pub && (
        <DetailRow k={tx("IP publique")}>
          <span className={MONO}>{pub.ip}</span><span className="text-dim">{PUBLIC_SOURCE[pub.source]}</span>
        </DetailRow>
      )}
      {gws.length > 0 && (
        <DetailRow k={tx("Passerelle")}>
          <span className="flex flex-col">{gws.map((g) => <span key={g.ip}><span className={MONO}>{g.ip}</span>{g.dev && <span className="ml-1.5 text-dim">{g.dev}</span>}</span>)}</span>
        </DetailRow>
      )}
      {missing && <DetailRow k={tx("Adresses")}><span className="text-dim">{missing}</span></DetailRow>}
      <IfaceTable rows={rows} />
    </DetailSection>
  );
}

const SOURCES: DnsSource[] = ["npm", "cloudflare", "adguard", "vhost", "machine", "ptr"];
const TONE_LABEL: Record<NetTone, string> = { ok: tx("résout"), info: tx("à noter"), warn: tx("à vérifier"), bad: tx("ne résout pas") };

/** Every DNS name that leads to the machine, sortable and filtered by where it comes from */
export function DnsCard({ snap, m }: Readonly<{ snap: Snapshot; m: Machine }>) {
  const rows = dnsRows(m, snap.data.hosts, snap.data.dns, snap.data.cloudflare_names);
  const [picked, setPicked] = useState<DnsSource | "all">("all");
  const keyOf = useCallback(dnsKey, []);
  const present = SOURCES.filter((s) => rows.some((r) => r.source === s));
  const filter = present.includes(picked as DnsSource) ? picked : "all";   // a filter picked on another machine without that source
  const sort = useSort(rows.filter((r) => filter === "all" || r.source === filter), keyOf, "tone");
  if (!rows.length) return null;
  const worst = worstTone(rows), tone = worst === "bad" || worst === "warn" ? worst : "link";
  return (
    <DetailSection sec="dns" icon={Globe} title="DNS" tone={tone} right={<a href="#dns" className={linkBtn}>{tx("Voir la page DNS")}</a>}>
      <div className="flex flex-col gap-2">
        {present.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            <FilterTag on={filter === "all"} count={rows.length} label={tx("Tout")} onClick={() => setPicked("all")} />
            {present.map((s) => <FilterTag key={s} on={filter === s} count={rows.filter((r) => r.source === s).length} label={DNS_SOURCE[s]} onClick={() => setPicked(filter === s ? "all" : s)} />)}
          </div>
        )}
        <div className="max-h-[32rem] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card">
              <tr>
                <SortTh k="name" sort={sort} className={TH}>{tx("Nom")}</SortTh>
                <SortTh k="source" sort={sort} className={TH}>{tx("Source")}</SortTh>
                <SortTh k="answer" sort={sort} className={TH}>{tx("Réponse DNS")}</SortTh>
                <SortTh k="tone" sort={sort} className={TH}>{tx("État")}</SortTh>
              </tr>
            </thead>
            <tbody>{sort.sorted.map((r) => <DnsLine key={r.key} r={r} />)}</tbody>
          </table>
        </div>
        <p className="text-xs text-dim"><Count n={rows.length} /> {tx("noms qui mènent à cette machine")}</p>
      </div>
    </DetailSection>
  );
}

function DnsLine({ r }: Readonly<{ r: DnsRow }>) {
  return (
    <tr className="border-t border-line/60">
      <td className={`${TD} whitespace-nowrap`}>{r.name}</td>
      <td className={`${TD} whitespace-nowrap text-muted`}>{DNS_SOURCE[r.source]}</td>
      <td className={`${TD} ${MONO} text-muted [overflow-wrap:anywhere]`}>{r.answer}</td>
      <td className={TD}>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Dot tone={r.tone} />{TONE_LABEL[r.tone]}</span>
        {r.note && <span className="block text-xs text-dim">{r.note}</span>}
      </td>
    </tr>
  );
}
