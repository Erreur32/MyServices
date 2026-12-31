// A Fail2ban / LogviewR source on Security › Fail2ban: its jails and the latest bans in a sortable table (Bans tab); the threats active
// now, of every source (Diagnostic tab).
import { Ban } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useSort } from "../lib/filter";
import { dateTime } from "../lib/format";
import { tx } from "../lib/i18n";
import type { SecurityConnector } from "../types";
import { FoldPanel } from "./FoldPanel";
import { InfoNote } from "./InfoNote";
import { Badge, Dim, TableCard } from "./ui";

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

/** The threats active now, of every source that counts (lib/fail2ban counted): on the Diagnostic tab */
export function Fail2banThreats({ sources }: Readonly<{ sources: SecurityConnector[] }>) {
  const threats = sources.flatMap((c) => (c.threats ?? []).map((t) => ({ ...t, id: `${c.name}/${t.key}` })));
  const { sorted, ...sort } = useSort(threats, threatKey, "last", false);
  const cells = (t: Threat): ReactNode[] => [
    <Badge key="k" tone="bad">{threatName(t)}</Badge>,
    <code key="i" className="flex flex-col gap-0.5 break-all font-mono text-xs">{t.ips.slice(0, IPS_SHOWN).map((ip) => <span key={ip}>{ip}</span>)}{t.ip_count > IPS_SHOWN && <span>+{t.ip_count - IPS_SHOWN}</span>}</code>,
    <JailBadges key="j" jails={t.jails} />, <span key="b" className="tabular-nums">{t.bans ?? "-"}</span>,
    <span key="l" className="text-xs text-dim">{t.last ? dateTime(t.last * 1000) : "-"}</span>,
  ];
  return <TableCard title={tx("Menaces actives")} tone="bad" tableWidth="min-w-[980px]" zebra sort={sort}
    cols={[{ label: tx("Menace"), k: "kind", className: "w-52" }, { label: tx("Adresses"), className: "w-44" }, { label: tx("Jails") }, { label: tx("Bannissements"), k: "bans", className: "w-36" }, { label: tx("Dernier"), k: "last", className: "w-36" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map((t) => t.id)} />;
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
