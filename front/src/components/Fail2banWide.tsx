// Security › Fail2ban: BanviewR's own figures over 30 days (/all/stats), beyond the week the page counts from the history: totals, the
// countries and network owners of the banned addresses, their places (with BanviewR's city database), and each jail with its failures.
import { CalendarRange } from "lucide-react";
import { useSort } from "../lib/filter";
import { countryName } from "../lib/cloudflare";
import { CountryFlag } from "./CountryFlag";
import { plural, tx } from "../lib/i18n";
import type { Fail2banWide } from "../types";
import { FoldPanel } from "./FoldPanel";
import { StatTile } from "./StatTile";
import { Dim, TableCard } from "./ui";

type Count = { label: string; sub?: string; flag?: string; bans: number; ips: number };
const COUNT_KEY: Record<string, (r: Count) => string | number> = { bans: (r) => r.bans, ips: (r) => r.ips };
const countKey = (r: Count, k: string): string | number => COUNT_KEY[k]?.(r) ?? r.label.toLowerCase();
type Jail = Fail2banWide["jails"][number];
const JAIL_KEY: Record<string, (r: Jail) => string | number> = { bans: (r) => r.bans, failures: (r) => r.failures };
const jailKey = (r: Jail, k: string): string | number => JAIL_KEY[k]?.(r) ?? r.jail.toLowerCase();
const num = (n: number) => <span className="tabular-nums">{n.toLocaleString()}</span>;
/** A count in the colour of what it means: bans in yellow, failures in red, a zero dimmed */
const HOT = { warn: "font-semibold text-warn", bad: "font-semibold text-bad" };
const hot = (n: number, tone: keyof typeof HOT) => <span className={`tabular-nums ${n ? HOT[tone] : "text-dim"}`}>{n.toLocaleString()}</span>;

/** One sortable top list: a name, its bans, its distinct addresses */
function CountTable({ title, first, rows }: Readonly<{ title: string; first: string; rows: Count[] }>) {
  const sort = useSort(rows, countKey, "bans", false);
  return (
    <TableCard zebra vivid title={title} tone="info" sort={sort} cols={[{ label: first, k: "label" }, { label: tx("Bannissements"), className: "w-32", k: "bans" }, { label: tx("Adresses"), className: "w-24", k: "ips" }]}
      rows={sort.sorted.map((r) => [<span key="l" className="flex min-w-0 items-center gap-1.5" title={r.sub ? `${r.label} · ${r.sub}` : r.label}><CountryFlag code={r.flag} /><span className="truncate"><b className="font-semibold">{r.label}</b>{r.sub && <Dim> · {r.sub}</Dim>}</span></span>, hot(r.bans, "warn"), num(r.ips)])} />
  );
}

function JailTable({ rows }: Readonly<{ rows: Jail[] }>) {
  const sort = useSort(rows, jailKey, "bans", false);
  return (
    <TableCard zebra vivid title={tx("Jails : bannissements et échecs")} tone="info" sort={sort}
      cols={[{ label: tx("Jail"), k: "jail" }, { label: tx("Bannissements"), className: "w-32", k: "bans" }, { label: tx("Échecs"), className: "w-24", k: "failures" }]}
      rows={sort.sorted.map((r) => [<b key="j" className="block truncate font-semibold" title={r.jail}>{r.jail}</b>, hot(r.bans, "warn"), hot(r.failures, "bad")])} />
  );
}

export function Fail2banWideStats({ w }: Readonly<{ w: Fail2banWide }>) {
  const countries = w.countries.map((c) => ({ label: countryName(c.country), sub: c.country, flag: c.country, bans: c.bans, ips: c.ips }));
  const orgs = w.orgs.map((o) => ({ label: o.org, bans: o.bans, ips: o.ips }));
  const places = w.places.map((p) => ({ label: p.city ?? (p.country ? countryName(p.country) : "?"), sub: p.city && p.country ? p.country : undefined, flag: p.country ?? undefined, bans: p.bans, ips: p.ips }));
  return (
    <FoldPanel id="f2b.wide" icon={CalendarRange} title={tx("Sur {0} jours (BanviewR)", w.days)}>
      <div className="flex flex-col gap-3">
        <div className="flex gap-2.5 overflow-x-auto pb-1">
          <StatTile n={w.bans} label={tx("bannissements en {0} jours", w.days)} tone={w.bans ? "warn" : "ok"} />
          <StatTile n={w.ips} label={tx("adresses différentes en {0} jours", w.days)} tone="ok" />
          <StatTile n={w.countries.length} label={tx("pays d'origine")} tone="ok" sub={w.countries[0] ? tx("en tête : {0}", countryName(w.countries[0].country)) : undefined} />
        </div>
        <div className="grid items-start gap-3 lg:grid-cols-2">
          {countries.length > 0 && <CountTable title={tx("Pays")} first={tx("Pays")} rows={countries} />}
          {orgs.length > 0 && <CountTable title={tx("Opérateurs réseau")} first={tx("Opérateur")} rows={orgs} />}
          {places.length > 0 && <CountTable title={tx("Villes")} first={tx("Ville")} rows={places} />}
          {w.jails.length > 0 && <JailTable rows={w.jails} />}
        </div>
        {w.first_ban != null && <Dim>{tx("Historique de BanviewR depuis le {0} : {1}.", new Date(w.first_ban * 1000).toLocaleDateString(), plural(w.bans, "bannissement"))}</Dim>}
      </div>
    </FoldPanel>
  );
}
