// Security › Fail2ban: the statistics of the bans of the last 7 days (worked out by the connector), one piece per tab: the figures and the bans
// per hour and per day (Diagnostic), per jail and the domains aimed at (Statistics), the IPs banned most (Bans).
import { CountryFlag } from "./CountryFlag";
import { SiteFavicon } from "./SiteFavicon";
import { countryName } from "../lib/cloudflare";
import { CalendarDays, Clock, Globe, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { DomainBans, Fail2banStats as Stats, SecurityConnector } from "../types";
import { dateTime } from "../lib/format";
import { byCount, plural, tx } from "../lib/i18n";
import { InfoNote } from "./InfoNote";
import { ChartToggle } from "./ChartToggle";
import { FoldPanel } from "./FoldPanel";
import { MiniBars } from "./MiniBars";
import { useSort } from "../lib/filter";
import { Badge, TableCard } from "./ui";
import { StatTile } from "./StatTile";
import { BarsTile } from "./HistoryTile";
import { Fail2banWideStats } from "./Fail2banWide";

const add = (a?: number, b?: number) => (a == null && b == null ? undefined : (a ?? 0) + (b ?? 0));

/** The same domain seen by several sources counts once, with the numbers added; the details are the first source's that has them */
function mergeDomains(rows: DomainBans[]): DomainBans[] {
  const by = new Map<string, DomainBans>();
  for (const r of rows) {
    const cur = by.get(r.domain);
    by.set(r.domain, cur ? { ...r, ...cur, hits: cur.hits + r.hits, ips: cur.ips + r.ips, bans_1d: add(cur.bans_1d, r.bans_1d), bans_7d: add(cur.bans_7d, r.bans_7d),
      bans_30d: add(cur.bans_30d, r.bans_30d), last: Math.max(cur.last ?? 0, r.last ?? 0) || cur.last || r.last } : r);
  }
  return [...by.values()].sort((a, b) => b.ips - a.ips || b.hits - a.hits);
}

/** Several LogviewR / BanviewR / Fail2ban sources: their numbers add up (the IP and jail lists are merged) */
export function mergeStats(list: Stats[]): Stats {
  const sumOf = (lists: number[][]): number[] => lists.reduce<number[]>((acc, l) => acc.map((n, i) => n + (l[i] ?? 0)), lists[0].map(() => 0));
  const jails = new Map<string, { jail: string; d1: number; d7: number }>();
  for (const j of list.flatMap((s) => s.by_jail)) {
    const cur = jails.get(j.jail) ?? { jail: j.jail, d1: 0, d7: 0 };
    jails.set(j.jail, { jail: j.jail, d1: cur.d1 + j.d1, d7: cur.d7 + j.d7 });
  }
  return {
    hours: sumOf(list.map((s) => s.hours)), days: sumOf(list.map((s) => s.days)),
    by_jail: [...jails.values()].sort((a, b) => b.d7 - a.d7),
    top_ips: list.flatMap((s) => s.top_ips).sort((a, b) => b.bans - a.bans).slice(0, 10),
    unique_1d: list.reduce((n, s) => n + s.unique_1d, 0), unique_7d: list.reduce((n, s) => n + s.unique_7d, 0),
    repeat: list.reduce((n, s) => n + s.repeat, 0), failures_1d: list.reduce((n, s) => n + s.failures_1d, 0),
    by_domain: mergeDomains(list.flatMap((s) => s.by_domain ?? [])),
  };
}

function JailBars({ jails }: Readonly<{ jails: Stats["by_jail"] }>) {
  const max = Math.max(1, ...jails.map((j) => j.d7));
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {jails.map((j) => (
        <li key={j.jail} className="grid grid-cols-[8rem_minmax(0,1fr)_auto] items-center gap-3">
          <span className="truncate font-semibold">{j.jail}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-line/60" title={tx("{0} sur 7 jours, {1} sur 24 h", j.d7, j.d1)}>
            <span className="block h-full rounded-full bg-warn/70" style={{ width: `${(j.d7 / max) * 100}%` }} />
          </span>
          <span className="whitespace-nowrap text-xs text-dim"><b className="text-txt">{j.d7}</b> {tx("sur 7 j")} · {j.d1} {tx("sur 24 h")}</span>
        </li>
      ))}
    </ul>
  );
}

/** BanviewR's details of a domain: bans over 1, 7 and 30 days, last ban, jails, the paths asked for and the most active addresses */
function DomainDetail({ r }: Readonly<{ r: DomainBans }>) {
  const windows = ([["24 h", r.bans_1d], [tx("7 j"), r.bans_7d], [tx("30 j"), r.bans_30d]] as const).filter(([, n]) => n != null);
  if (!windows.length && !r.jails?.length && !r.top_ips?.length) return null;
  return (
    <span className="col-span-full flex flex-wrap items-center gap-1.5 text-xs text-dim">
      {windows.map(([w, n]) => <span key={w} className="whitespace-nowrap">{w} : <b className="text-txt">{n}</b></span>)}
      {r.last && <span className="whitespace-nowrap">· {tx("dernier {0}", dateTime(r.last * 1000))}</span>}
      {(r.jails ?? []).map((j) => <Badge key={j} outline tone="off">{j}</Badge>)}
      {(r.paths ?? []).map((p) => <Badge key={p.path} outline tone="off" title={plural(p.bans, "ban")}><code className="max-w-[14rem] truncate">{p.path}</code></Badge>)}
      {(r.top_ips ?? []).map((w) => <Badge key={w.ip} outline tone="off" title={plural(w.count, "ban")}><CountryFlag code={w.country} className="h-2.5 w-[15px]" /><code>{w.ip}</code></Badge>)}
    </span>
  );
}

/** The domains the banned addresses went after: how many addresses and how many bans or log lines each, with BanviewR's details */
function Domains({ rows, bans }: Readonly<{ rows: DomainBans[]; bans: boolean }>) {
  const max = Math.max(1, ...rows.map((r) => r.hits));
  return (
    <ul className="flex flex-col divide-y divide-line/50 text-sm [&>li:nth-child(even)]:bg-bg/50">
      {rows.map((r) => (
        <li key={r.domain} className="grid grid-cols-[minmax(0,1fr)_minmax(0,8rem)_auto] items-center gap-x-4 gap-y-1 px-2 py-1.5 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_auto]">
          <span className="flex min-w-0 items-center gap-1.5"><SiteFavicon name={r.domain} /><span className="truncate font-semibold">{r.domain}</span></span>
          <span className="h-2 overflow-hidden rounded-full bg-line/60"><span className="block h-full rounded-full bg-bad/70" style={{ width: `${(r.hits / max) * 100}%` }} /></span>
          <span className="whitespace-nowrap text-xs text-dim"><b className="text-txt">{r.ips}</b> {byCount(r.ips, tx("adresse"), tx("adresses"))} · {r.hits} {bans ? byCount(r.hits, tx("ban"), tx("bans")) : byCount(r.hits, tx("ligne"), tx("lignes"))}</span>
          <DomainDetail r={r} />
        </li>
      ))}
    </ul>
  );
}

type TopIp = Stats["top_ips"][number];

function topIpKey(w: TopIp, k: string): string | number {
  switch (k) {
    case "bans": return w.bans;
    case "failures": return w.failures ?? 0;
    case "last": return w.last;
    case "org": return (w.org ?? w.asn ?? "").toLowerCase();
    default: return w.ip;
  }
}

function TopIps({ ips }: Readonly<{ ips: TopIp[] }>) {
  const { sorted, ...sort } = useSort(ips, topIpKey, "bans", false);
  const cells = (w: TopIp): ReactNode[] => [
    <span key="i" className="flex min-w-0 items-center gap-1.5"><code className="truncate font-mono text-xs" title={w.ip}>{w.ip}</code>
      {w.country && <Badge outline tone="off" title={countryName(w.country)}><CountryFlag code={w.country} className="h-2.5 w-[15px]" />{w.country}</Badge>}</span>,
    <Badge key="b" tone={w.bans > 2 ? "bad" : "warn"}>{w.bans}</Badge>,
    <span key="f" className="tabular-nums">{w.failures || "-"}</span>,
    <span key="j" className="flex flex-wrap gap-1">{w.jails.map((j) => <Badge key={j} outline tone="off">{j}</Badge>)}</span>,
    <span key="d" className="flex flex-col gap-0.5">{(w.domains ?? []).map((d) => <span key={d.domain} className="flex min-w-0 items-center gap-1.5" title={plural(d.hits, "ligne de journal", "lignes de journal")}><SiteFavicon name={d.domain} /><span className="truncate">{d.domain}</span></span>)}</span>,
    <span key="o" className="block truncate text-muted" title={[w.asn, w.org].filter(Boolean).join(" · ")}>{w.org ?? w.asn ?? "-"}</span>,
    <span key="l" className="text-xs text-dim">{dateTime(w.last * 1000)}</span>,
  ];
  return <TableCard title={tx("Adresses les plus bannies")} tone="info" tableWidth="min-w-[1040px]" zebra sort={sort}
    cols={[{ label: tx("Adresse"), k: "ip", className: "w-[19%]" }, { label: tx("Bannissements"), k: "bans", className: "w-36" }, { label: tx("Échecs"), k: "failures", className: "w-24" }, { label: tx("Jails") }, { label: tx("Domaines visés"), className: "w-[19%]" }, { label: tx("Opérateur"), k: "org", className: "w-[15%]" }, { label: tx("Dernier"), k: "last", className: "w-36" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map((w) => w.ip)} />;
}

type Merged = Stats & { by_domain: NonNullable<Stats["by_domain"]> };

/** The statistics of the sources that count (lib/fail2ban counted), merged; `all`: every source, for what only one knows (LogviewR the domains
 *  aimed at, from its web logs, even when BanviewR counts the bans). Null when no source sent any. */
export function mergedStats(sources: SecurityConnector[], all: SecurityConnector[] = sources): Merged | null {
  const stats = sources.map((c) => c.stats).filter((s): s is Stats => !!s);
  if (!stats.length) return null;
  const merged = stats.length > 1 ? mergeStats(stats) : stats[0];
  const domainsBy = all.some((c) => c.stats?.domains_by === "banviewr") ? "banviewr" as const : undefined;   // counted in bans, not in log lines
  return { ...merged, by_domain: mergeDomains(all.flatMap((c) => c.stats?.by_domain ?? [])), domains_by: domainsBy, wide: stats.find((x) => x.wide)?.wide };
}

/** Whether the Statistics tab has something to show: the jails, the domains aimed at, BanviewR's 30 days */
export const hasDeepStats = (s: Merged | null): boolean => !!s && (s.by_jail.length > 0 || s.by_domain.length > 0 || !!s.wide);

const NO_STATS = tx("Pas de statistiques : elles demandent LogviewR ou BanviewR avec l'historique des bannissements (7 jours).");

const total = (values: number[]): number => values.reduce((n, v) => n + v, 0);

/** The five figures above the tabs; nothing without statistics */
export function Fail2banFigures({ sources }: Readonly<{ sources: SecurityConnector[] }>) {
  const s = mergedStats(sources);
  if (!s) return null;
  const bans24 = total(s.hours), bans7 = total(s.days);
  return (
    <>
      <BarsTile n={bans24} label={tx("bannissements en 24 h")} tone={bans24 ? "warn" : undefined} sub={tx("par heure")} values={s.hours} />
      <BarsTile n={bans7} label={tx("bannissements en 7 jours")} tone={bans7 ? "warn" : undefined} sub={tx("par jour")} values={s.days} perDay />
      <StatTile n={s.unique_1d} label={tx("adresses différentes en 24 h")} />
      <StatTile n={s.repeat} label={tx("adresses revenues (7 jours)")} tone={s.repeat ? "bad" : undefined} />
      <StatTile n={s.failures_1d} label={tx("échecs de connexion en 24 h")} tone={s.failures_1d ? "warn" : undefined} />
    </>
  );
}

/** The Diagnostic tab: the bans per hour over 24 h and per day over 7 days */
export function Fail2banCurves({ sources }: Readonly<{ sources: SecurityConnector[] }>) {
  const s = mergedStats(sources);
  if (!s) return <InfoNote>{NO_STATS}</InfoNote>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <FoldPanel id="f2b.hours" icon={Clock} title={tx("Par heure, sur 24 h")}>
        <MiniBars values={s.hours} color="bg-warn" label={tx("Bannissements par heure sur 24 h")} from={tx("il y a 24 h")} to={tx("maintenant")}
          titleOf={(i, n) => tx("{0}, il y a {1} h", plural(n, "bannissement"), 23 - i)} />
      </FoldPanel>
      <FoldPanel id="f2b.days" icon={CalendarDays} title={tx("Par jour, sur 7 jours")}>
        <MiniBars values={s.days} color="bg-bad/80" label={tx("Bannissements par jour sur 7 jours")} from={tx("il y a 7 j")} to={tx("aujourd'hui")}
          titleOf={(i, n) => tx("{0}, il y a {1} j", plural(n, "bannissement"), 6 - i)} />
      </FoldPanel>
    </div>
  );
}

/** The Statistics tab: per jail, the domains aimed at, BanviewR's 30 days (countries, network owners, places, jails) */
export function Fail2banStats({ sources, all = sources }: Readonly<{ sources: SecurityConnector[]; all?: SecurityConnector[] }>) {
  const s = mergedStats(sources, all);
  if (!s) return <InfoNote>{NO_STATS}</InfoNote>;
  return (
    <div className="flex flex-col gap-4">
      {(s.by_jail.length > 0 || s.by_domain.length > 0) && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {s.by_jail.length > 0 && (
            <ChartToggle id="f2b.jails" icon={ShieldAlert} title={tx("Par jail")} rows={s.by_jail.map((j) => ({ key: j.jail, label: j.jail, value: j.d7, detail: tx("{0} sur 7 jours, {1} sur 24 h", j.d7, j.d1) }))}
              list={<JailBars jails={s.by_jail} />} />
          )}
          {s.by_domain.length > 0 && (
            <ChartToggle id="f2b.domains" icon={Globe} title={tx("Domaines visés")} rows={s.by_domain.map((d) => ({ key: d.domain, label: d.domain, value: d.hits }))} list={<Domains rows={s.by_domain} bans={s.domains_by === "banviewr"} />} />
          )}
        </div>
      )}
      {s.by_domain.length === 0 && s.top_ips.length > 0 && <InfoNote>{tx("Domaine visé inconnu : BanviewR le lit lui-même à partir de sa version 0.54.0 ; sinon LogviewR, s'il lit les journaux de Nginx Proxy Manager ou d'Apache.")}</InfoNote>}
      {s.wide && <Fail2banWideStats w={s.wide} />}
    </div>
  );
}

/** The Bans tab: the addresses banned most over 7 days, with their country, network owner and the domains they went after */
export function Fail2banTopIps({ sources, all = sources }: Readonly<{ sources: SecurityConnector[]; all?: SecurityConnector[] }>) {
  const s = mergedStats(sources, all);
  if (!s?.top_ips.length) return null;
  return <TopIps ips={s.top_ips} />;
}
