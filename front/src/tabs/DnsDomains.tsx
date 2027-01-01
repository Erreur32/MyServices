// DNS › Domains: each name with its verdict (the reason under it, only when there is one), the NPM it should lead to, what the servers answer (only the
// ones that are wrong are named) and its DNS host. Grouped by domain unless turned off, the domains with something to look at first.
import { Cloud } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { GroupBlocks, useByDomain } from "../components/GroupBlocks";
import { ListCard, useListFilters } from "../components/ListFilters";
import { PageFrame } from "../components/PageFrame";
import { Badge, Dim, type Tone } from "../components/ui";
import { dnsHostIcon } from "../lib/appIcons";
import { answerFits, compareKey, machineRanks, viewOfRow, type CloudState, type CompareRow, type DnsView } from "../lib/dnsCompare";
import { byDomain, type RowGroup } from "../lib/rowGroups";
import { useFilter, useSort, type Facet } from "../lib/filter";
import { plural, tx } from "../lib/i18n";
import type { Dns } from "../types";

// One blue family for the states of a name, the columns stay calm: only the verdicts that ask for an action are coloured
const CLOUD_TEXT: Record<CloudState, [string, string]> = { proxied: ["text-link", tx("proxifié")], dns: ["text-link/80", tx("DNS seul")], wildcard: ["font-bold text-txt", "*"], none: ["text-muted", tx("aucun enregistrement")], outside: ["text-muted", tx("hors Cloudflare")] };
const VERDICT: Partial<Record<CompareRow["tone"], [Tone, string]>> = { bad: ["bad", tx("À corriger")], warn: ["warn", tx("À vérifier")] };
const MACHINE_COLORS = ["text-apache", "text-npm", "text-loc", "text-accent"];   // the theme's colours that are neither a state nor the blue of the addresses
const QUIET: Partial<Record<CompareRow["tone"], string>> = { info: tx("Info"), ok: tx("OK") };

/** The orange cloud of Cloudflare: the traffic of the name goes through its proxy */
const ProxiedMark = () => <Cloud size={14} className="shrink-0 fill-current text-[#F38020]" aria-hidden />;

function CloudCell({ state }: Readonly<{ state: CloudState }>) {
  const [color, text] = CLOUD_TEXT[state];
  return <span className={`inline-flex items-center gap-1.5 ${color}`} title={state === "wildcard" ? tx("par joker") : undefined}>{state === "proxied" && <ProxiedMark />}{text}</span>;
}

/** Who runs the DNS, with its logo on a white tile: some brand colours would vanish on a dark theme */
function ManagerCell({ name }: Readonly<{ name: string }>) {
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-muted"><HostLogo name={name} />{name}</span>;
}

function HostLogo({ name }: Readonly<{ name: string }>) {
  const logo = dnsHostIcon(name);
  return logo && <img src={logo} alt="" className="h-5 w-5 shrink-0 rounded bg-white p-0.5" />;
}

function VerdictCell({ r }: Readonly<{ r: CompareRow }>) {
  const badge = VERDICT[r.tone];
  if (badge) return <Badge tone={badge[0]}>{badge[1]}</Badge>;
  return r.waiting ? <Badge tone="info">{tx("Attend la synchro")}</Badge> : <span className="text-xs text-muted">{QUIET[r.tone]}</span>;
}

const said = (got: string[] | null): string => {
  if (!got) return tx("pas de réponse");
  return got.length ? got.join(", ") : tx("aucune");
};

/** What the servers answer. All of them right: how many, and the address only when it is not the one of the NPM. Else the ones that are wrong, by name. The bubble tells them all */
function Answers({ r, g }: Readonly<{ r: CompareRow; g: Dns }>) {
  const all = Object.entries(r.servers ?? {});
  if (!all.length) return <Dim>-</Dim>;
  const name = (ip: string) => g.servers[ip]?.name ?? ip;
  const wrong = all.filter(([ip]) => !answerFits(r, ip));
  const tip = [tx("Réponses des serveurs DNS"), ...all.map(([ip, got]) => `${name(ip)}\t${said(got)}`)].join("\n");
  if (!wrong.length) return (
    <span className="block text-xs" title={tip}><span className="whitespace-nowrap text-ok">✓ {plural(all.length, "serveur")}</span>{r.answer !== r.npmIp && <span className="block break-words font-mono text-muted">{r.answer}</span>}</span>
  );
  return (
    <span className="block text-xs" title={tip}>
      {wrong.map(([ip, got]) => <span key={ip} className={`block break-words ${r.waiting ? "text-link" : "text-bad"}`}>≠ <b className="font-semibold">{name(ip)}</b> : <span className="font-mono">{said(got)}</span></span>)}
    </span>
  );
}

const VIEW_TONE: Record<DnsView, Tone> = { todo: "warn", waiting: "info", info: "off", ok: "ok", all: "off" };
const VIEW_LABEL: Record<DnsView, string> = { todo: tx("À traiter"), waiting: tx("Attend la synchro"), info: tx("Info"), ok: tx("OK"), all: tx("Tout") };
/** « LAN only »: the NPM host holds an access list or a LAN guard; a row that is about no NPM host has no answer */
function accessOf(r: CompareRow): string {
  if (r.lan === undefined) return "";
  return r.lan ? "lan" : "open";
}
const NAME_FACETS: Facet<CompareRow>[] = [
  { key: "view", label: tx("Verdict"), get: viewOfRow, name: (v) => VIEW_LABEL[v as DnsView], order: ["todo", "waiting", "info", "ok"], tone: (v) => VIEW_TONE[v as DnsView] },
  { key: "access", label: tx("Accès"), get: accessOf, name: (v) => (v === "lan" ? tx("LAN seulement") : tx("Sans garde LAN")), order: ["lan", "open"], tone: (v) => (v === "lan" ? "ok" : "info") },
  { key: "cloud", label: "Cloudflare", get: (r) => (r.cloud && r.cloud !== "outside" ? r.cloud : ""), name: (v) => (v === "wildcard" ? tx("par joker") : CLOUD_TEXT[v as CloudState][1]), order: ["proxied", "dns", "wildcard", "none"],
    mark: (v) => (v === "proxied" ? <ProxiedMark /> : undefined) },
  { key: "manager", label: tx("Hébergeur DNS"), get: (r) => (r.manager === "-" ? "" : r.manager), mark: (v) => <HostLogo name={v} /> },
  { key: "machine", label: tx("Machine"), get: (r) => (r.npmIp ? r.npm : "") },   // the one its NPM runs on
];
const nameText = (r: CompareRow) => [r.name, r.verdict, r.npm, r.answer].join(" ");

/** Next to the name of a domain: how many names, and its DNS host */
const aboutDomain = (d: RowGroup<CompareRow>): ReactNode => <><Badge tone="off">{plural(d.rows.length, "nom")}</Badge>{!d.key.startsWith("~") && <ManagerCell name={d.rows[0].manager} />}</>;

/** What the table shows of each name; grouped, the DNS host is said once, in the header of the domain */
function DomainsTable({ g, rows, colorOf, grouped }: Readonly<{ g: Dns; rows: CompareRow[]; colorOf: (r: CompareRow) => string; grouped: boolean }>) {
  const { sorted, ...sort } = useSort(rows, compareKey, "tone");
  const cells = (r: CompareRow): ReactNode[] => [
    <Fragment key="n"><b className="font-semibold text-txt">{r.name}</b>{r.note && <span className="block text-xs text-muted">{r.note}</span>}</Fragment>,
    <Fragment key="s"><VerdictCell r={r} />{r.verdict && <span className="mt-0.5 block text-xs text-muted">{r.verdict}</span>}</Fragment>,
    <Fragment key="w"><span className={`font-medium ${colorOf(r)}`}>{r.npm}</span>{r.npmIp && <span className="block font-mono text-xs text-link">{r.npmIp}</span>}</Fragment>,
    <Answers key="a" r={r} g={g} />, <HostCell key="h" r={r} grouped={grouped} />,
  ];
  return (
    <GroupBlocks rows={sorted} groups={grouped ? byDomain(sorted, (r) => (r.manager === "-" ? null : r.name), (r) => r.tone) : null} keyOf={(r) => r.key} cells={cells} sort={sort} minWidth="min-w-[960px]"
      cols={[{ k: "name", label: tx("Domaine"), width: "w-[25%]" }, { k: "tone", label: tx("État"), width: "w-[27%]" }, { k: "npm", label: tx("Attendu (NPM)"), width: "w-[17%]" }, { k: "answer", label: tx("Réponses"), width: "w-[17%]" },
        { k: "manager", label: grouped ? "Cloudflare" : tx("Hébergeur DNS") }]}
      about={aboutDomain} />
  );
}

/** Who runs the DNS of a name, and what Cloudflare does with it; under the header of its domain, the second alone */
function HostCell({ r, grouped }: Readonly<{ r: CompareRow; grouped: boolean }>) {
  const cloud = r.cloud && r.cloud !== "outside" ? <span className="text-xs"><CloudCell state={r.cloud} /></span> : null;
  if (grouped) return cloud ?? <Dim>-</Dim>;
  return <span className="flex flex-col gap-0.5"><ManagerCell name={r.manager} />{cloud}</span>;
}

/** It opens on what asks for an action, or on all the names when nothing does. lit: the page was opened on this list, outlined for a moment */
export function Domains({ head, g, rows, lit }: Readonly<{ head: ReactNode; g: Dns; rows: CompareRow[]; lit: boolean }>) {
  const { grouped, button } = useByDomain();
  const todo = rows.some((r) => viewOfRow(r) === "todo");
  const f = useFilter(rows, NAME_FACETS, nameText, todo ? { view: ["todo"] } : {});
  const filters = useListFilters(f, { placeholder: tx("Chercher un domaine"), aside: button });
  const ranks = machineRanks(rows);
  const colorOf = (r: CompareRow) => { const rank = ranks.get(r.npm); return rank === undefined ? "text-muted" : MACHINE_COLORS[rank % MACHINE_COLORS.length]; };
  return (
    <PageFrame head={head}>
      <div id="dns-domains" className={`scroll-mt-24 rounded-2xl transition-shadow duration-500 ${lit ? "ring-2 ring-link" : ""}`}>
        <ListCard title={tx("Domaines")} n={f.shown.length} tools={filters.tools} panel={filters.panel}>
          {f.shown.length ? <DomainsTable g={g} rows={f.shown} colorOf={colorOf} grouped={grouped} /> : <p className="px-4 py-3 text-sm text-dim">{f.active ? tx("Aucun domaine ne correspond.") : tx("Aucun domaine à contrôler.")}</p>}
        </ListCard>
      </div>
    </PageFrame>
  );
}
