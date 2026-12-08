// Security › Fail2ban: the firewall of each instance BanviewR follows (read every 15 minutes): what it can read (iptables, ipset, nftables),
// how each jail bans, the problems it finds (their fix to run on the machine), and the ipset and nft sets with their entries. A set no rule
// uses blocks nothing: BanviewR reports it as a problem, which the overview lists too (lib/securityFindings).
import { BrickWall } from "lucide-react";
import { useSort } from "../lib/filter";
import { ISSUE_TEXT } from "../lib/fail2ban";
import { plural, tx } from "../lib/i18n";
import type { FirewallHost, SecurityConnector } from "../types";
import { Copyable } from "./form";
import { FoldPanel } from "./FoldPanel";
import { Badge, Dim, TableCard } from "./ui";

type Issue = NonNullable<FirewallHost["issues"]>[number] & { host: string };
type FwSet = NonNullable<FirewallHost["sets"]>[number] & { host: string };

const OWNER: Record<string, string> = { banviewr: "BanviewR", fail2ban: "fail2ban", docker: "Docker", other: tx("autre") };
const TOOLS = ["iptables", "ipset", "nftables"] as const;

const HOST_KEY: Record<string, (h: FirewallHost) => string | number> = { sets: (h) => h.sets?.length ?? 0, entries: (h) => entriesOf(h), issues: (h) => h.issues?.length ?? 0 };
const hostKey = (h: FirewallHost, k: string): string | number => HOST_KEY[k]?.(h) ?? h.host.toLowerCase();
const ISSUE_KEY: Record<string, (r: Issue) => string> = { sev: (r) => r.severity, kind: (r) => r.kind };
const issueKey = (r: Issue, k: string): string => ISSUE_KEY[k]?.(r) ?? r.host.toLowerCase();
const SET_KEY: Record<string, (r: FwSet) => string | number> = { name: (r) => r.name.toLowerCase(), entries: (r) => r.entries, hooked: (r) => Number(r.hooked), owner: (r) => r.owner };
const setKey = (r: FwSet, k: string): string | number => SET_KEY[k]?.(r) ?? r.host.toLowerCase();
const entriesOf = (h: FirewallHost) => (h.sets ?? []).reduce((n, s) => n + s.entries, 0);

function Readable({ h }: Readonly<{ h: FirewallHost }>) {
  if (h.error) return <Badge tone="bad" title={h.error}>{tx("illisible")}</Badge>;
  return <span className="flex flex-wrap gap-1">{TOOLS.map((t) => <Badge key={t} tone={h.readable?.[t] ? "ok" : "off"} outline>{t}</Badge>)}</span>;
}

function IssueCount({ h }: Readonly<{ h: FirewallHost }>) {
  const n = h.issues?.length ?? 0;
  if (!n) return <Dim>0</Dim>;
  const critical = h.issues!.some((i) => i.severity === "critical");
  return <Badge tone={critical ? "bad" : "warn"}>{n}</Badge>;
}

/** A set a rule uses blocks (or lets through, an allow list); one no rule uses blocks nothing */
function Hooked({ r }: Readonly<{ r: FwSet }>) {
  if (!r.hooked) return <Badge tone={r.entries ? "warn" : "off"}>{tx("non branché")}</Badge>;
  return r.allows ? <Badge tone="info">{tx("autorise")}</Badge> : <Badge tone="ok">{tx("bloque")}</Badge>;
}

function Hosts({ hosts }: Readonly<{ hosts: FirewallHost[] }>) {
  const sort = useSort(hosts, hostKey, "host");
  return (
    <TableCard zebra vivid title={tx("Machines")} tone="info" sort={sort}
      cols={[{ label: tx("Machine"), className: "w-[18%]", k: "host" }, { label: tx("Lisible par BanviewR") }, { label: tx("Ensembles"), className: "w-24", k: "sets" },
        { label: tx("Entrées"), className: "w-24", k: "entries" }, { label: tx("Problèmes"), className: "w-24", k: "issues" }]}
      rows={sort.sorted.map((h) => [<b key="h" className="block truncate font-semibold" title={h.host}>{h.host}</b>, <Readable key="r" h={h} />,
        <span key="s" className="tabular-nums">{h.sets?.length ?? 0}</span>, <span key="e" className="tabular-nums">{entriesOf(h).toLocaleString()}</span>,
        <IssueCount key="i" h={h} />])} />
  );
}

function Issues({ rows }: Readonly<{ rows: Issue[] }>) {
  const sort = useSort(rows, issueKey, "sev");
  return (
    <TableCard zebra vivid title={tx("Problèmes du pare-feu")} tone={rows.some((r) => r.severity === "critical") ? "bad" : "warn"} sort={sort}
      cols={[{ label: tx("Machine"), className: "w-[14%]", k: "host" }, { label: tx("Gravité"), className: "w-24", k: "sev" }, { label: tx("Problème"), k: "kind" }, { label: tx("Commande") }]}
      rows={sort.sorted.map((r) => [<b key="h" className="block truncate font-semibold" title={r.host}>{r.host}</b>,
        <Badge key="g" tone={r.severity === "critical" ? "bad" : "warn"}>{r.severity === "critical" ? tx("critique") : tx("à voir")}</Badge>,
        <span key="k"><span className="block">{ISSUE_TEXT[r.kind] ?? r.kind}</span><Dim>{[r.jail, r.target, r.ip].filter(Boolean).join(" · ")}</Dim></span>,
        r.fix ? <Copyable key="f" text={r.fix} /> : <Dim key="f">-</Dim>])} />
  );
}

function Sets({ rows }: Readonly<{ rows: FwSet[] }>) {
  const sort = useSort(rows, setKey, "entries", false);
  return (
    <TableCard zebra vivid foldable title={tx("Ensembles ipset et nft")} tone="info" sort={sort}
      cols={[{ label: tx("Machine"), className: "w-[14%]", k: "host" }, { label: tx("Ensemble"), k: "name" }, { label: tx("Entrées"), className: "w-24", k: "entries" },
        { label: tx("Branché"), className: "w-24", k: "hooked" }, { label: tx("Rempli par"), className: "w-32", k: "owner" }]}
      rows={sort.sorted.map((r) => [<b key="h" className="block truncate font-semibold" title={r.host}>{r.host}</b>,
        <span key="n" className="block min-w-0"><code className="break-all font-mono text-xs">{r.name}</code> <Dim>{[r.source, r.table, r.family].filter(Boolean).join(" · ")}</Dim></span>,
        <span key="e" className={`tabular-nums ${r.entries ? "font-semibold text-txt" : "text-dim"}`}>{r.entries.toLocaleString()}</span>,
        <Hooked key="k" r={r} />,
        <span key="o" className="block min-w-0"><span className="block truncate">{OWNER[r.owner] ?? r.owner}</span>{r.owner_label && <span className="block truncate text-xs text-dim">{r.owner_label}</span>}</span>])} />
  );
}

export function Fail2banFirewall({ sources }: Readonly<{ sources: SecurityConnector[] }>) {
  const hosts = sources.flatMap((c) => c.firewall ?? []), errors = sources.filter((c) => c.firewall_error);
  if (!hosts.length && !errors.length) return null;
  const issues = hosts.flatMap((h) => (h.issues ?? []).map((i) => ({ ...i, host: h.host })));
  const sets = hosts.flatMap((h) => (h.sets ?? []).map((s) => ({ ...s, host: h.host })));
  return (
    <FoldPanel id="f2b.firewall" icon={BrickWall} title={tx("Pare-feu et ipset (BanviewR)")} count={hosts.length}>
      <div className="flex flex-col gap-3">
        {errors.map((c) => <p key={c.name} className="text-sm text-warn">{tx("Pare-feu non lu par {0} : {1}", c.label ?? c.name, c.firewall_error!)}</p>)}
        {hosts.length > 0 && <Hosts hosts={hosts} />}
        {issues.length > 0 && <Issues rows={issues} />}
        {sets.length > 0 && <Sets rows={sets} />}
        {hosts.length > 0 && <Dim>{tx("Relu toutes les 15 minutes au plus · {0}", plural(sets.length, "ensemble"))}</Dim>}
      </div>
    </FoldPanel>
  );
}
