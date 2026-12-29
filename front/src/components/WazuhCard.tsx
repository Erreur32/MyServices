// The Wazuh cards of a machine page: what Wazuh knows of the machine through its agent (agent, configuration score, inventory), then every
// critical, high and medium vulnerability it lists, in a sortable table. Left out when no Wazuh instance has an agent on this machine.
import { Bug, ShieldCheck } from "lucide-react";
import { useCallback } from "react";
import type { Snapshot } from "../api";
import type { WazuhMachine } from "../types";
import { useSort } from "../lib/filter";
import { tx } from "../lib/i18n";
import { scoreTone, vulnTone, wazuhOf } from "../lib/wazuh";
import { DetailRow, DetailSection } from "./DetailSection";
import { COLOR } from "./StatTile";
import { SortTh } from "./ui";
import { nameLink } from "../lib/forms";

type Cve = NonNullable<WazuhMachine["vulns"]>["worst"][number];

const RANK: Record<string, number> = { Critical: 0, High: 1, Medium: 2 };
const SEVERITY: Record<string, [string, string]> = { Critical: [tx("critique"), COLOR.bad], High: [tx("haute"), COLOR.warn], Medium: [tx("moyenne"), "text-muted"] };
const NVD = "https://nvd.nist.gov/vuln/detail/";

/** Every vulnerability listed for the machine: its CVE (a link to its sheet), how serious, the package it is in; sorted by the worst first */
function VulnTable({ list, total, low }: Readonly<{ list: Cve[]; total: number; low: number }>) {
  const keyOf = useCallback((c: Cve, k: string): string | number => {
    if (k === "sev") return RANK[c.severity ?? ""] ?? 3;
    return k === "pkg" ? (c.package ?? "").toLowerCase() : c.id;
  }, []);
  const sort = useSort(list, keyOf, "sev");
  const th = "py-1.5 pr-3 text-left text-[11px] font-bold text-dim";
  return (
    <div className="flex flex-col gap-2 px-3 py-2.5">
      <div className="max-h-[32rem] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-card">
            <tr><SortTh k="sev" sort={sort} className={th}>{tx("Gravité")}</SortTh><SortTh k="id" sort={sort} className={th}>{tx("Faille")}</SortTh><SortTh k="pkg" sort={sort} className={th}>{tx("Paquet")}</SortTh></tr>
          </thead>
          <tbody>
            {sort.sorted.map((c) => {
              const [label, color] = SEVERITY[c.severity ?? ""] ?? [c.severity ?? "?", "text-dim"];
              return (
                <tr key={c.id} className="border-t border-line/60">
                  <td className={`whitespace-nowrap py-1 pr-3 font-semibold ${color}`}>{label}</td>
                  <td className="whitespace-nowrap py-1 pr-3"><a href={`${NVD}${encodeURIComponent(c.id)}`} target="_blank" rel="noopener noreferrer" className={`${nameLink} font-mono`}>{c.id}</a></td>
                  <td className="py-1 pr-3 text-muted [overflow-wrap:anywhere]">{c.package ?? "?"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(list.length < total || low > 0) && (
        <p className="text-xs text-dim">
          {list.length < total && tx("{0} premières sur {1}. ", list.length, total)}
          {low > 0 && tx("{0} basses non listées.", low)}
        </p>
      )}
    </div>
  );
}

export function WazuhCard({ snap, ip, name }: Readonly<{ snap: Snapshot; ip: string; name: string }>) {
  const w = wazuhOf(snap.data.services_status, ip, name, new Set(snap.data.machine_list.map((x) => x.ip)));
  if (!w) return null;
  const { m } = w, v = m.vulns, hw = m.hardware;
  const active = m.status === "active";
  return (
    <>
      <DetailSection sec="wazuh" icon={ShieldCheck} title="Wazuh" tone={active ? "ok" : "warn"} right={<span className="text-dim">{w.instance}{w.stale && ` · ${tx("relevé périmé")}`}</span>}>
        <DetailRow k={tx("Agent Wazuh")}>
          <span className={active ? COLOR.ok : COLOR.warn}>{m.agent ?? "?"} · {active ? tx("actif") : (m.status ?? "?")}</span>
        </DetailRow>
        {v && (
          <DetailRow k={tx("Vulnérabilités")}>
            <span className={`font-semibold ${COLOR[vulnTone(v)]}`}>{tx("{0} critiques, {1} hautes", v.critical, v.high)}</span>
            <span className="text-dim">{tx("{0} moyennes, {1} basses", v.medium, v.low)}</span>
          </DetailRow>
        )}
        {m.sca?.map((p) => (
          <DetailRow key={p.name} k={tx("Conformité")} title={tx("Contrôle de configuration Wazuh (SCA)")}>
            <span className={`font-semibold ${COLOR[scoreTone(p.score)]}`}>{p.score} %</span>
            <span className="text-dim">{p.name} · {tx("{0} réussis, {1} en échec", p.pass, p.fail)}</span>
          </DetailRow>
        ))}
        {hw && <DetailRow k={tx("Matériel")}>{[hw.cpu, hw.cores && tx("{0} cœurs", hw.cores), hw.ram_gb && `${hw.ram_gb} Go`].filter(Boolean).join(" · ")}</DetailRow>}
        {m.packages != null && <DetailRow k={tx("Paquets")}>{m.packages}</DetailRow>}
        {!!m.ports?.length && <DetailRow k={tx("Ports en écoute")}>{tx("{0}, dans l'onglet Services (Ports ouverts)", m.ports.length)}</DetailRow>}
      </DetailSection>
      {v && v.worst.length > 0 && (
        <DetailSection sec="wazuh-vulns" icon={Bug} title={tx("Failles ({0})", v.worst.length)} tone={v.critical ? "bad" : "warn"} right={<span className="text-dim">Wazuh</span>}>
          <VulnTable list={v.worst} total={v.critical + v.high + v.medium} low={v.low} />
        </DetailSection>
      )}
    </>
  );
}
