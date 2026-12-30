// Security › Wazuh, on the common page frame: what to look at (agents cut off, critical vulnerabilities), the figures, one row per machine
// (state, compliance, vulnerabilities as a bar), then the alerts per hour and the serious rules.
import { ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import type { Snapshot } from "../api";
import { hm } from "../lib/format";
import { plural, tx } from "../lib/i18n";
import { scoreTone } from "../lib/wazuh";
import { averageScore, wazuhRows, type WazuhRow } from "../lib/wazuhPage";
import type { ServiceStatus } from "../types";
import { HeadTags } from "./HeadTags";
import { COLOR, StatTile } from "./StatTile";
import { InfoNote } from "./InfoNote";
import { PageFrame, type Issue } from "./PageFrame";
import { ConnectorsLink, PageHead } from "./PageHead";
import { Dim, Empty, TableCard } from "./ui";
import { useSort } from "../lib/filter";

type Alerts = NonNullable<ServiceStatus["alerts"]>;
const SCORE_BAR = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad" };

/** Alerts per hour over 24 h: one bar per hour, its serious part in red; a label every 6 hours */
function AlertsChart({ a }: Readonly<{ a: Alerts }>) {
  const max = Math.max(1, ...a.hours.map((h) => h.n)), W = 100 / Math.max(1, a.hours.length);
  return (
    <section className="rounded-xl border border-line bg-card p-4 shadow-sm" aria-label={tx("Alertes par heure, 24 h")}>
      <h2 className="flex flex-wrap items-baseline gap-x-3 font-bold">{tx("Alertes par heure, 24 h")}
        <span className="text-xs font-normal text-dim"><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-link/60" />{tx("toutes")}
          <span className="ml-3 mr-1 inline-block h-2 w-2 rounded-sm bg-bad" />{tx("graves (niveau {0} et plus)", a.level)}</span>
      </h2>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="mt-3 h-28 w-full" role="img" aria-label={tx("{0} alertes en 24 h, dont {1} graves", a.total, a.serious)}>
        {a.hours.map((h, i) => {
          const all = (h.n / max) * 40, bad = (h.serious / max) * 40;
          return (
            <g key={h.t}>
              <title>{`${hm(h.t * 1000)} : ${tx("{0} alertes, dont {1} graves", h.n, h.serious)}`}</title>
              <rect x={i * W + W * 0.1} width={W * 0.8} y={40 - all} height={all} className="fill-link/60" />
              {bad > 0 && <rect x={i * W + W * 0.1} width={W * 0.8} y={40 - Math.max(bad, 1)} height={Math.max(bad, 1)} className="fill-bad" />}
            </g>
          );
        })}
      </svg>
      <div className="relative mt-1 h-4 text-[10px] text-dim">
        {a.hours.map((h, i) => i % 6 === 0 && <span key={h.t} className="absolute" style={{ left: `${i * W}%` }}>{hm(h.t * 1000)}</span>)}
        <span className="absolute right-0">{tx("max {0}/h", max)}</span>
      </div>
    </section>
  );
}

/** The vulnerabilities of a machine as one bar, its length against the machine with the most, split by severity */
function VulnBar({ v, max }: Readonly<{ v: NonNullable<WazuhRow["m"]["vulns"]>; max: number }>) {
  const parts: [number, string, string][] = [[v.critical, "bg-bad", tx("critiques")], [v.high, "bg-warn", tx("hautes")], [v.medium, "bg-warn/40", tx("moyennes")], [v.low, "bg-line", tx("basses")]];
  const total = v.critical + v.high + v.medium + v.low;
  return (
    <div className="flex min-w-[10rem] items-center gap-2">
      <div className="flex h-2.5 flex-1 overflow-hidden rounded-sm bg-bg2" role="img" aria-label={parts.map(([n, , l]) => `${n} ${l}`).join(", ")}
        title={parts.map(([n, , l]) => `${n} ${l}`).join(" · ")}>
        <div className="flex h-full" style={{ width: `${(total / Math.max(1, max)) * 100}%` }}>
          {parts.map(([n, cls, l]) => n > 0 && <span key={l} className={`h-full ${cls}`} style={{ width: `${(n / total) * 100}%` }} />)}
        </div>
      </div>
      <span className="w-24 shrink-0 text-right text-xs tabular-nums"><b className={v.critical ? COLOR.bad : ""}>{v.critical}</b> / <span className={v.high ? COLOR.warn : ""}>{v.high}</span> <span className="text-dim">/ {total}</span></span>
    </div>
  );
}

const wazuhKey = (r: WazuhRow, k: string): string | number => {
  if (k === "name") return (r.machine?.name ?? r.m.agent ?? r.ip).toLowerCase();
  if (k === "status") return r.m.status ?? "";
  if (k === "score") return r.score ?? -1;
  return r.m.vulns ? r.m.vulns.critical * 1e6 + r.m.vulns.high * 1e3 + r.vulns : -1;   // the critical first, then the high, then the total
};

/** The compliance of a machine: a short bar and its lowest score, every policy on hover */
function Score({ r }: Readonly<{ r: WazuhRow }>) {
  if (r.score == null) return <Dim>-</Dim>;
  const tone = scoreTone(r.score);
  return (
    <span className="flex min-w-[6rem] items-center gap-2" title={(r.m.sca ?? []).map((p) => `${p.name} : ${p.score} %`).join("\n")}>
      <span className="h-1.5 w-12 overflow-hidden rounded-sm bg-bg2"><span className={`block h-full ${SCORE_BAR[tone]}`} style={{ width: `${r.score}%` }} /></span>
      <span className={`tabular-nums ${COLOR[tone]}`}>{r.score} %</span>
    </span>
  );
}

/** The vulnerabilities of a machine, the worst ones unfolding under the bar */
function Vulns({ r, max }: Readonly<{ r: WazuhRow; max: number }>) {
  const worst = r.m.vulns?.worst ?? [];
  if (!r.m.vulns) return <Dim>-</Dim>;
  return (
    <>
      <VulnBar v={r.m.vulns} max={max} />
      {worst.length > 0 && (
        <details className="mt-1 text-xs"><summary className="cursor-pointer text-muted">{tx("Les plus graves")}</summary>
          <ul className="mt-1 flex flex-col gap-0.5">{worst.map((c) => <li key={c.id}><span className={c.severity === "Critical" ? COLOR.bad : COLOR.warn}>{c.id}</span>{c.package && <span className="text-muted"> · {c.package}</span>}</li>)}</ul>
        </details>
      )}
    </>
  );
}

const rowName = (r: WazuhRow): string => r.machine?.name ?? r.m.agent ?? r.ip;
const isActive = (r: WazuhRow): boolean => r.m.status === "active";

function MachinesTable({ rows }: Readonly<{ rows: WazuhRow[] }>) {
  const max = Math.max(0, ...rows.map((r) => r.vulns));
  const { sorted, ...sort } = useSort(rows, wazuhKey, "");   // as given: the most critical first
  const cells = (r: WazuhRow): ReactNode[] => [
    <span key="n" className="block min-w-0">{r.machine ? <a href={`#machines/${r.machine.ip}`} className="block truncate font-semibold text-txt hover:text-link">{rowName(r)}</a> : <b className="block truncate font-semibold">{rowName(r)}</b>}
      <span className="block font-mono text-[11px] text-dim">{r.ip}</span></span>,
    <span key="a" className={isActive(r) ? COLOR.ok : COLOR.warn}>{isActive(r) ? tx("actif") : (r.m.status ?? "?")}</span>,
    <Score key="s" r={r} />, <Vulns key="v" r={r} max={max} />,
  ];
  return <TableCard title={tx("Machines vues par Wazuh")} tone="info" tableWidth="min-w-[820px]" zebra sort={sort}
    cols={[{ label: tx("Machine"), k: "name" }, { label: tx("Agent"), k: "status", className: "w-32" }, { label: tx("Conformité"), k: "score", className: "w-40" }, { label: tx("Vulnérabilités"), k: "vulns", className: "w-[44%]" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map((r) => r.ip)}
    footer={tx("Vulnérabilités : critiques / hautes / total. Conformité : le score le plus bas des contrôles de configuration (SCA).")} />;
}

type Rule = Alerts["rules"][number];
const ruleKey = (r: Rule, k: string): string | number => (k === "name" ? r.name.toLowerCase() : r[k as "count" | "level"]);

function RulesTable({ rules }: Readonly<{ rules: Rule[] }>) {
  const { sorted, ...sort } = useSort(rules, ruleKey, "count", false);
  return <TableCard title={tx("Alertes graves, 24 h")} tone="info" tableWidth="min-w-[480px]" zebra sort={sort}
    cols={[{ label: tx("Règle"), k: "name" }, { label: tx("Niveau"), k: "level", className: "w-28" }, { label: tx("Alertes"), k: "count", className: "w-28" }]}
    rows={sorted.map((r) => [r.name, <span key="l" className="tabular-nums">{r.level}</span>, <b key="c" className={`tabular-nums ${COLOR.bad}`}>{r.count}</b>])} rowKeys={sorted.map((r) => r.name)} />;
}

/** What to look at: agents cut off, critical vulnerabilities, a reading that is too old; one line per kind */
export function wazuhIssues(w: ServiceStatus, rows: WazuhRow[]): Issue[] {
  const out: Issue[] = [], off = w.agents?.disconnected ?? 0, critical = rows.filter((r) => r.m.vulns?.critical);
  if (off) out.push({ key: "agents", sev: "bad", title: plural(off, "agent déconnecté", "agents déconnectés"), detail: rows.filter((r) => r.m.status === "disconnected").map(rowName).join(", ") });
  if (critical.length) out.push({ key: "vulns", sev: "bad", title: tx("Vulnérabilités critiques sur {0}", plural(critical.length, "machine")), detail: critical.map((r) => `${rowName(r)} (${r.m.vulns!.critical})`).join(", ") });
  if (w.stale) out.push({ key: "stale", sev: "warn", title: tx("relevé périmé"), detail: w.message });
  return out;
}

/** The figures of Wazuh; without its indexer, no tile for what it alone knows */
function Figures({ w, rows }: Readonly<{ w: ServiceStatus; rows: WazuhRow[] }>) {
  const sum = (k: "critical" | "high") => rows.reduce((n, r) => n + (r.m.vulns?.[k] ?? 0), 0);
  const crit = sum("critical"), avg = averageScore(rows), a = w.alerts, ag = w.agents;
  return (
    <>
      {ag && <StatTile n={`${ag.active}/${ag.total}`} label={tx("Agents actifs")} tone={ag.disconnected ? "bad" : undefined} sub={ag.disconnected ? plural(ag.disconnected, "déconnecté") : tx("tous connectés")} />}
      {a && <StatTile n={a.total} label={tx("Alertes 24 h")} />}
      {a && <StatTile n={a.serious} label={tx("Alertes graves 24 h")} tone={a.serious ? "bad" : undefined} sub={tx("niveau {0} et plus", a.level)} />}
      {rows.some((r) => r.m.vulns) && <StatTile n={crit} label={tx("Vulnérabilités critiques")} tone={crit ? "bad" : undefined} sub={tx("{0} hautes", sum("high"))} />}
      {avg != null && <StatTile n={`${avg} %`} label={tx("Conformité moyenne")} tone={scoreTone(avg)} sub={tx("contrôles de configuration (SCA)")} />}
    </>
  );
}

export function WazuhPage({ snap, admin }: Readonly<{ snap: Snapshot; admin: boolean }>) {
  const list = (snap.data.services_status ?? []).filter((s) => s.connector === "wazuh");
  const w = list[0], rows = wazuhRows(list, snap.data.machine_list), a = w?.alerts;
  const version = w?.version ? ` ${w.version}` : "";
  const head = <PageHead icon={ShieldCheck} title="Wazuh" tags={w && <HeadTags sources={[`${w.instance ?? w.name}${version}`]} others={w.stale ? [tx("relevé périmé")] : []} at={snap.data.generated} />}
    actions={admin && <ConnectorsLink types={["wazuh"]} />} />;
  if (!w) return <PageFrame head={head}><Empty>{tx("Aucun Wazuh n'est relié : ajoutez le connecteur Wazuh dans Réglages, Connecteurs.")}</Empty></PageFrame>;
  return (
    <PageFrame head={head} issues={wazuhIssues(w, rows)} figures={<Figures w={w} rows={rows} />}>
      {rows.length > 0 && <MachinesTable rows={rows} />}
      {a && a.hours.length > 0 && <AlertsChart a={a} />}
      {a && a.rules.length > 0 && <RulesTable rules={a.rules} />}
      {!a && <InfoNote>{tx("Alertes et vulnérabilités non lues : elles demandent l'indexeur de Wazuh, à régler dans son connecteur.")}</InfoNote>}
    </PageFrame>
  );
}
