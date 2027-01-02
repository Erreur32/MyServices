// Security › Fail2ban: what BanviewR says of itself from the version after 0.74.1 on (connectors/banviewr.py summary_of, attempt_row): the day in one
// word with its trend (a tile), the state of each machine it follows (Machines tab), the addresses about to be banned (Bans tab), and the alerts
// only its admins can read. An older BanviewR sends none of it, and nothing shows.
import { useSort } from "../lib/filter";
import { dateTime } from "../lib/format";
import { plural, tx } from "../lib/i18n";
import type { BanviewrAttempt, BanviewrPeriod, BanviewrSummary, SecurityConnector } from "../types";
import { IpCell, JailBadges } from "./Fail2banCard";
import { StatTile } from "./StatTile";
import { Badge, Dim, TableCard } from "./ui";

type Verdict = NonNullable<BanviewrSummary["verdict"]>;
type Machine = BanviewrSummary["hosts"][number] & { id: string };
type Attempt = BanviewrAttempt & { id: string };

const VERDICT: Record<Verdict, [string, "ok" | "warn" | "bad"]> = { calm: [tx("Calme"), "ok"], rising: [tx("En hausse"), "warn"], busy: [tx("Chargé"), "bad"] };
const LEVEL: [keyof BanviewrSummary["levels"], string][] = [
  ["critical", tx("critique")], ["high", tx("élevé")], ["medium", tx("moyen")], ["low", tx("peu élevé")], ["info", tx("une seule fois")],
];

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

/** The trend against the period before; the plain number of bans when BanviewR has nothing to compare with */
export function trendText(p: BanviewrPeriod, before: string): string {
  return p.change == null ? plural(p.bans, "bannissement") : tx("{0} % par rapport à {1}", signed(p.change), before);
}

function verdictHint(s: BanviewrSummary): string {
  const levels = LEVEL.filter(([k]) => s.levels[k] > 0).map(([k, name]) => `${name} : ${s.levels[k]}`).join(", ");
  return [tx("Adresses bannies en 24 h, selon leurs retours"), levels, `${tx("7 jours")} : ${trendText(s.week, tx("la semaine d'avant"))}`].filter(Boolean).join("\n");
}

/** One tile per BanviewR: « Calme », « En hausse » or « Chargé » */
export function BanviewrVerdict({ sources }: Readonly<{ sources: SecurityConnector[] }>) {
  return sources.map(({ connector, name, summary }) => {
    if (!summary?.verdict) return null;
    const [word, tone] = VERDICT[summary.verdict];
    return <StatTile key={`${connector}/${name}`} n={word} tone={tone} label={tx("bilan sur 24 h")} sub={trendText(summary.day, tx("la veille"))} hint={verdictHint(summary)} />;
  });
}

/** The machines the BanviewR sources follow, as their summary gives them */
export const banviewrMachines = (sources: SecurityConnector[]): Machine[] =>
  sources.flatMap((c) => (c.summary?.hosts ?? []).map((h) => ({ ...h, id: `${c.name}/${h.name}` })));

const MACHINE_KEY: Record<string, (m: Machine) => string | number> = {
  state: (m) => Number(m.answers), banned: (m) => m.banned_now ?? -1, jails: (m) => m.jails?.running ?? -1, day: (m) => m.bans_24h, week: (m) => m.bans_7d, last: (m) => m.last_ban ?? 0,
  agent: (m) => m.agent?.version ?? "",
};
const machineKey = (m: Machine, k: string): string | number => MACHINE_KEY[k]?.(m) ?? m.name.toLowerCase();

function JailCount({ jails }: Readonly<{ jails: Machine["jails"] }>) {
  if (!jails) return <Dim>-</Dim>;
  const stopped = jails.total - jails.running;
  return <span className={`tabular-nums ${stopped > 0 ? "font-semibold text-warn" : ""}`} title={stopped > 0 ? plural(stopped, "jail arrêtée", "jails arrêtées") : undefined}>{jails.running}/{jails.total}</span>;
}

/** An instance without an agent is read by BanviewR itself */
function Agent({ agent }: Readonly<{ agent: Machine["agent"] }>) {
  if (!agent) return <Dim>{tx("sans agent")}</Dim>;
  return <Badge outline tone={agent.online ? "ok" : "bad"} title={agent.online ? tx("en ligne") : tx("hors ligne")}>{agent.version ?? (agent.online ? tx("en ligne") : tx("hors ligne"))}</Badge>;
}

export function BanviewrMachines({ sources }: Readonly<{ sources: SecurityConnector[] }>) {
  const rows = banviewrMachines(sources), sort = useSort(rows, machineKey, "state");
  const num = (n: number | null) => <span className={`tabular-nums ${n ? "" : "text-dim"}`}>{n?.toLocaleString() ?? "-"}</span>;
  return (
    <TableCard zebra vivid title={tx("Machines suivies par BanviewR")} tone={rows.every((m) => m.answers) ? "info" : "bad"} tableWidth="min-w-[980px]" sort={sort}
      cols={[{ label: tx("Machine"), k: "name" }, { label: tx("Fail2ban"), k: "state", className: "w-36" }, { label: tx("Bannies"), k: "banned", className: "w-28" }, { label: tx("Jails"), k: "jails", className: "w-24" },
        { label: tx("24 h"), k: "day", className: "w-24" }, { label: tx("7 jours"), k: "week", className: "w-28" }, { label: tx("Dernier"), k: "last", className: "w-36" }, { label: tx("Agent"), k: "agent", className: "w-32" }]}
      rowKeys={sort.sorted.map((m) => m.id)}
      rows={sort.sorted.map((m) => [<b key="n" className="block truncate font-semibold" title={m.name}>{m.name}</b>,
        <Badge key="s" tone={m.answers ? "ok" : "bad"}>{m.answers ? tx("répond") : tx("ne répond pas")}</Badge>, num(m.banned_now), <JailCount key="j" jails={m.jails} />, num(m.bans_24h), num(m.bans_7d),
        <span key="l" className="text-xs text-dim">{m.last_ban ? dateTime(m.last_ban * 1000) : "-"}</span>, <Agent key="a" agent={m.agent} />])} />
  );
}

const left = (a: BanviewrAttempt): number => a.max - a.count;
const ATTEMPT_KEY: Record<string, (a: Attempt) => string | number> = { left, jail: (a) => a.jail.toLowerCase(), org: (a) => (a.org ?? a.asn ?? "").toLowerCase(), last: (a) => a.last ?? 0 };
const attemptKey = (a: Attempt, k: string): string | number => ATTEMPT_KEY[k]?.(a) ?? a.ip;

/** The addresses about to be banned, the closest first; nothing when there is none */
export function BanviewrAttempts({ sources }: Readonly<{ sources: SecurityConnector[] }>) {
  const rows = sources.flatMap((c) => (c.attempts ?? []).map((a): Attempt => ({ ...a, id: `${c.name}/${a.jail}/${a.ip}` })));
  const sort = useSort(rows, attemptKey, "left"), unread = sources.flatMap((c) => c.attempts_unread ?? []);
  return (
    <TableCard zebra vivid title={tx("Bientôt bannies")} tone="warn" tableWidth="min-w-[860px]" sort={sort} note={unread.length > 0 && tx("Essais illisibles sur : {0}", unread.join(", "))}
      cols={[{ label: tx("Adresse"), k: "ip", className: "w-60" }, { label: tx("Jail"), k: "jail" }, { label: tx("Essais"), k: "left", className: "w-36" }, { label: tx("Opérateur"), k: "org", className: "w-[24%]" }, { label: tx("Dernier"), k: "last", className: "w-36" }]}
      rowKeys={sort.sorted.map((a) => a.id)}
      rows={sort.sorted.map((a) => [<IpCell key="i" ip={a.ip} country={a.country} />, <JailBadges key="j" jails={[a.jail]} />,
        <Badge key="c" tone={left(a) <= 1 ? "bad" : "warn"}>{tx("{0} sur {1} essais", a.count, a.max)}</Badge>,
        <span key="o" className="block truncate text-muted" title={[a.asn, a.org].filter(Boolean).join(" · ")}>{a.org ?? a.asn ?? "-"}</span>,
        <span key="l" className="text-xs text-dim">{a.last ? dateTime(a.last * 1000) : "-"}</span>])} />
  );
}

/** How many alerts BanviewR keeps for its admins (sites, notifications, geolocation): counted only, a token never gets them */
export function BanviewrReserved({ sources }: Readonly<{ sources: SecurityConnector[] }>) {
  const n = sources.reduce((sum, c) => sum + (c.alerts_reserved ?? 0), 0);
  return n > 0 && <p className="text-xs text-dim">{tx("{0}, à lire dans BanviewR.", plural(n, "alerte réservée à ses admins", "alertes réservées à ses admins"))}</p>;
}
