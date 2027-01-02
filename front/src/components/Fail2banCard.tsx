// A Fail2ban / LogviewR source on Security › Fail2ban: its jails and the latest bans in a sortable table (Bans tab); the threats active
// now, of every source (Diagnostic tab).
import { Ban, ChevronDown, ChevronUp } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { countryName } from "../lib/cloudflare";
import { useSort } from "../lib/filter";
import { dateTime } from "../lib/format";
import { quiet } from "../lib/forms";
import { tx } from "../lib/i18n";
import type { SecurityConnector } from "../types";
import { CountryFlag } from "./CountryFlag";
import { FoldPanel } from "./FoldPanel";
import { InfoNote } from "./InfoNote";
import { Badge, Dim, TableCard } from "./ui";

/** An address and the country it comes from */
export const IpCell = ({ ip, country }: Readonly<{ ip: string; country?: string | null }>) => (
  <span className="flex min-w-0 items-center gap-1.5"><code className="truncate font-mono text-xs" title={ip}>{ip}</code>
    {country && <Badge outline tone="off" title={countryName(country)}><CountryFlag code={country} className="h-2.5 w-[15px]" />{country}</Badge>}</span>
);

/** Every jail of a row, each with its whole name */
export const JailBadges = ({ jails }: Readonly<{ jails: string[] }>) => <span className="flex flex-wrap gap-1.5">{jails.map((j) => <Badge key={j} outline tone="off">{j}</Badge>)}</span>;

const BANS_SHOWN = 15, BANS_KEPT = 50;

type Ban = NonNullable<SecurityConnector["bans"]>[number];
const rowId = (b: Ban): string => `${b.ip}/${b.jail}/${b.time ?? 0}/${b.failures ?? 0}`;

function banKey(b: Ban, k: string): string | number {
  if (k === "time") return b.time ?? 0;
  if (k === "failures") return b.failures ?? 0;
  return k === "jail" ? b.jail.toLowerCase() : b.ip;
}

/** The latest bans, newest first: the first ones in view, the others on a click */
function LastBans({ bans }: Readonly<{ bans: Ban[] }>) {
  const [all, setAll] = useState(false);
  const latest = useMemo(() => [...bans].sort((a, b) => (b.time ?? 0) - (a.time ?? 0)).slice(0, BANS_KEPT), [bans]);
  const { sorted, ...sort } = useSort(latest, banKey, "time", false);
  const shown = all ? sorted : sorted.slice(0, BANS_SHOWN), more = sorted.length - shown.length;
  const cells = (b: Ban): ReactNode[] => [
    <code key="i" className="block truncate font-mono text-xs">{b.ip}</code>, <Badge key="j" outline tone="off">{b.jail}</Badge>,
    b.failures ? <span key="f" className="font-semibold text-bad">{b.failures}</span> : <Dim key="f">-</Dim>,
    <span key="t" className="text-xs text-dim">{b.time ? dateTime(b.time * 1000) : "-"}</span>,
  ];
  return <TableCard className="mt-4" title={tx("Derniers bannissements")} tone="info" count={bans.length} tableWidth="min-w-[820px]" zebra sort={sort}
    cols={[{ label: tx("Adresse"), k: "ip", className: "w-64" }, { label: tx("Jail"), k: "jail" }, { label: tx("Échecs"), k: "failures", className: "w-28" }, { label: tx("Quand"), k: "time", className: "w-44" }]}
    rows={shown.map(cells)} rowKeys={shown.map(rowId)}
    footer={more > 0 && <button type="button" className="font-semibold text-muted hover:text-txt" onClick={() => setAll(true)}>{tx("Voir les {0} suivants", more)}</button>} />;
}

type Threat = NonNullable<SecurityConnector["threats"]>[number];
const IPS_SHOWN = 5;

const threatName = (t: Threat): string => (t.kind === "ip_escalation" ? tx("IP sur plusieurs jails") : tx("campagne {0}", t.asn ?? ""));

function threatKey(t: Threat, k: string): string | number {
  if (k === "bans") return t.bans ?? 0;
  return k === "last" ? t.last ?? 0 : threatName(t).toLowerCase();
}

type ThreatRow = Threat & { id: string };

/** The cells of one threat, or of several of a kind added up: the first addresses, every jail, all the bans, the latest date */
function threatCells(first: ReactNode, list: Threat[]): ReactNode[] {
  const all = [...new Set(list.flatMap((t) => t.ips))], ips = all.slice(0, IPS_SHOWN);
  const unnamed = list.reduce((n, t) => n + Math.max(0, t.ip_count - t.ips.length), 0), more = all.length - ips.length + unnamed;   // unnamed: counted by the source, not listed
  const known = list.filter((t) => t.bans != null), last = Math.max(0, ...list.map((t) => t.last ?? 0));
  return [
    first, <code key="i" className="flex flex-col gap-0.5 break-all font-mono text-xs">{ips.map((ip) => <span key={ip}>{ip}</span>)}{more > 0 && <span>+{more}</span>}</code>,
    <JailBadges key="j" jails={[...new Set(list.flatMap((t) => t.jails))]} />, <span key="b" className="tabular-nums">{known.length ? known.reduce((n, t) => n + t.bans!, 0) : "-"}</span>,
    <span key="l" className="text-xs text-dim">{last ? dateTime(last * 1000) : "-"}</span>,
  ];
}

/** The threats active now, of every source that counts (lib/fail2ban counted), on the Diagnostic tab: one row per kind, each threat of it on a click */
export function Fail2banThreats({ sources }: Readonly<{ sources: SecurityConnector[] }>) {
  const [open, setOpen] = useState<string[]>([]);
  const threats = sources.flatMap((c) => (c.threats ?? []).map((t): ThreatRow => ({ ...t, id: `${c.name}/${t.key}` })));
  const { sorted, ...sort } = useSort(threats, threatKey, "last", false);
  const kinds = new Map<string, ThreatRow[]>();
  for (const t of sorted) { const k = t.kind === "ip_escalation" ? threatName(t) : tx("Campagnes d'attaque"); kinds.set(k, [...(kinds.get(k) ?? []), t]); }
  const rows = [...kinds].flatMap(([kind, list]): { id: string; cells: ReactNode[] }[] => {
    if (list.length === 1) return [{ id: list[0].id, cells: threatCells(<Badge key="k" tone="bad">{threatName(list[0])}</Badge>, list) }];
    const on = open.includes(kind), turn = () => setOpen(on ? open.filter((k) => k !== kind) : [...open, kind]);
    const head = (
      <span key="k" className="flex flex-col items-start gap-1.5"><Badge tone="bad">{kind} · {list.length}</Badge>
        <button type="button" aria-expanded={on} onClick={turn} className={`${quiet} py-1`}>{on ? tx("Replier") : tx("Détail")}{on ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}</button></span>
    );
    return [{ id: kind, cells: threatCells(head, list) }, ...(on ? list.map((t) => ({ id: t.id, cells: threatCells(<span key="k" className="block border-l-2 border-bad/50 pl-3 text-muted">{threatName(t)}</span>, [t]) })) : [])];
  });
  return <TableCard title={tx("Menaces actives")} tone="bad" count={threats.length} tableWidth="min-w-[980px]" zebra sort={sort}
    cols={[{ label: tx("Menace"), k: "kind", className: "w-60" }, { label: tx("Adresses"), className: "w-44" }, { label: tx("Jails") }, { label: tx("Bannissements"), k: "bans", className: "w-36" }, { label: tx("Dernier"), k: "last", className: "w-36" }]}
    rows={rows.map((r) => r.cells)} rowKeys={rows.map((r) => r.id)} />;
}

/** One Fail2ban connector (BanviewR): its jails and the latest bans, on the Bans tab (its threats are on the Diagnostic tab) */
export function Fail2banCard({ c }: Readonly<{ c: SecurityConnector }>) {
  const byJail = new Map<string, number>();
  (c.bans ?? []).forEach((b) => byJail.set(b.jail, (byJail.get(b.jail) ?? 0) + 1));
  return (
    <FoldPanel id={`f2b.source.${c.name}`} icon={Ban} title={tx("Fail2ban")} extra={<>
      <Dim>· {c.label} {c.name}</Dim>
      <Badge tone={c.ok ? "ok" : "bad"}>{c.ok ? tx("en ligne") : tx("illisible")}</Badge>{c.stale && <Badge tone="warn">{tx("relevé périmé")}</Badge>}
    </>}>
      {!c.ok && !c.stale ? <p className="rounded-lg bg-bad/10 px-3 py-2 text-sm text-bad">{c.message}</p> : <>
        {c.f2b_shadow && <InfoNote className="mb-2">{tx("Ce fail2ban est aussi lu par {0} : ses chiffres restent ici, mais seuls ceux de {0} comptent dans les totaux, les statistiques et les alertes.", c.f2b_shadow)}</InfoNote>}
        {(c.jails ?? []).length > 0 && <p className="flex flex-wrap items-center gap-1.5 text-sm">{c.jails!.map((j) => <Badge key={j} tone={byJail.has(j) ? "warn" : "off"}>{j}{byJail.has(j) && ` · ${byJail.get(j)}`}</Badge>)}</p>}
        {(c.bans ?? []).length > 0 && <LastBans bans={c.bans!} />}
      </>}
    </FoldPanel>
  );
}
