// DNS in three sub-pages, on the common page frame. Diagnostic: what to look at (one line per cause), the figures and one line per DNS server; the
// synchronisation is detailed only when something is wrong with it. Domains: each name with what NPM, every server and Cloudflare say of it, and one
// verdict. Records: everything the servers hold, and the names of the followed machines.
// Without a DNS tool wired the page stays: the server asks the resolvers of the container.
import { Cloud, List, ListChecks, Monitor, Network as NetworkIcon, RefreshCw, Server } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Snapshot } from "../api";
import type { Dns, DnsRecord, DnsServer } from "../types";
import { dnsSync } from "../lib/status";
import { Badge, Count, Dim, Empty, TableCard, type Tone } from "../components/ui";
import { LABEL_BAND } from "../components/DetailSection";
import { appIcon, dnsHostIcon } from "../lib/appIcons";
import { plural, tx } from "../lib/i18n";
import { hm, ipKey } from "../lib/format";
import { goTo, usePageView, useRoute } from "../lib/route";
import { StatTile } from "../components/StatTile";
import { HistoryTile, useDnsHistory } from "../components/HistoryTile";
import { BandwidthTile } from "../components/BandwidthTile";
import { PeriodSwitch, usePeriod } from "../components/PeriodSwitch";
import type { Period, TilePoint } from "../lib/tileHistory";
import { useListFilters } from "../components/ListFilters";
import { NameCell, PageFrame, type Issue } from "../components/PageFrame";
import { dnsSources, type DnsSource, type SourceRole } from "../lib/dnsSources";
import { dnsFigures, serverUp, type DnsFigures } from "../lib/dnsState";
import { answerFits, compareKey, dnsRows, machineRanks, todoGroups, viewOfRow, type CloudState, type CompareRow, type DnsView } from "../lib/dnsCompare";
import { useFilter, useSort, type Facet, type Selected } from "../lib/filter";
import { openEditor } from "../lib/editors";
import { cloudflareZones } from "../lib/cloudflare";
import { HeadTags } from "../components/HeadTags";
import { ViewTabs, type TabDef } from "../components/ViewTabs";
import { ConnectorsLink, PageHead } from "../components/PageHead";
import { linkBtn } from "../lib/forms";

const DNS_CONNECTORS = ["adguard", "dns-agent", "pihole", "technitium"];

type RowTone = "ok" | "warn" | "bad";
type DnsSync = NonNullable<Dns["sync"]>[string];
type Row = [label: string, value: string, tone?: RowTone];
const TEXT: Record<RowTone, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad" };

/** Card of the page header (synchronisation, one per AdGuard server): coloured strip with icon, title, address and state, then label/value rows
 *  in two aligned columns separated by thin lines. */
function InfoCard({ icon, title, sub, tone, state, rows, note }: Readonly<{ icon: ReactNode; title: string; sub?: string; tone: RowTone; state?: string; rows: Row[]; note?: string }>) {
  const strip = "border-b border-line/60 bg-bg", frame = { ok: "border-line", warn: "border-warn/50", bad: "border-bad/50" }[tone];
  return (
    <section className={`overflow-hidden rounded-2xl border bg-card shadow-sm ${frame}`}>
      <div className={`flex items-center gap-3 px-4 py-3 ${strip}`}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-bg2">{icon}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-bold leading-tight">{title}</h3>
          {sub && <span className="block truncate font-mono text-xs text-dim">{sub}</span>}
        </div>
        {state && <Badge tone={tone}>{state}</Badge>}
      </div>
      <dl className="divide-y divide-line/60 text-sm">
        {rows.map(([k, v, t]) => (
          <div key={k} className="grid grid-cols-[minmax(0,42%)_minmax(0,1fr)]">
            <dt className={`${LABEL_BAND} px-4 py-2 text-muted`}>{k}</dt>
            <dd className={`min-w-0 break-words px-4 py-2 text-right font-semibold ${t ? TEXT[t] : "text-txt"}`}>{v}</dd>
          </div>
        ))}
      </dl>
      {note && <p className="border-t border-line/60 px-4 py-2 text-xs text-muted">{note}</p>}
    </section>
  );
}

/** TableCard that the home page can aim at (click on a counter): the page scrolls to it and it is outlined in blue for a moment. */
function DataCard({ id, lit, ...rest }: { id?: string; lit?: string } & Parameters<typeof TableCard>[0]) {
  return <div id={id && `dns-${id}`} className={`scroll-mt-24 rounded-2xl transition-shadow duration-500 ${id && lit === id ? "ring-2 ring-link" : ""}`}><TableCard {...rest} /></div>;
}

const code = (t: string) => <code className="rounded bg-bg2 px-1.5 py-0.5 font-mono text-xs">{t}</code>;

/** Tone of the error line: red while an error is open, orange once they are all closed, green without any */
function errorsTone(s: { errors_24h?: number; errors_open?: number }): RowTone {
  if (s.errors_open ?? s.errors_24h) return "bad";
  return s.errors_24h ? "warn" : "ok";
}

/** The error count of the sync log: how many in 24 h, how many are still open, and the last one's message */
function errorsText(s: { errors_24h?: number; errors_open?: number; last_error?: string | null }): string {
  const n = s.errors_24h || 0;
  if (!n) return "0";
  const open = s.errors_open ?? n;
  const msg = s.last_error ? ` · ${s.last_error.split("\t")[0]}` : "";
  return open ? `${n} (${tx("{0} en cours", open)})${msg}` : `${n} (${tx("close par une synchro réussie")})${msg}`;
}

const MACHINE_STATE: Record<string, [Tone, string]> = { ok: ["ok", tx("résout vers la machine")], ailleurs: ["warn", tx("résout ailleurs")], absent: ["off", tx("pas de nom DNS")] };

/** Share of the period the servers answered, « 99,9 »; null without a history */
function answeredShare(points: TilePoint[] | undefined): string | null {
  const answered = (points ?? []).reduce((n, p) => n + p[1], 0), asked = (points ?? []).reduce((n, p) => n + p[2], 0);
  return asked ? (Math.round((answered / asked) * 1000) / 10).toString().replace(".", ",") : null;
}

/** The figures: resolution, DNS servers, machine names, sync, latency. A click opens the page behind the figure */
function Figures({ g, fig, st, last, stamp, hours }: Readonly<{ g: Dns; fig: DnsFigures; st: { cls: RowTone; label: string }; last: number | null; stamp: string; hours: Period }>) {
  const hist = useDnsHistory(hours, stamp), now = Math.floor(Date.now() / 1000), share = answeredShare(hist?.local);
  const sources = (hist?.external ?? []).map((e, i) => ({ id: e.ip, name: `${e.name} ${e.ip}`, color: i ? "rgb(var(--link))" : "rgb(var(--bad))", points: e.ms.length ? e.ms : null }));
  const names = g.machines ?? [], named = names.filter((m) => m.state === "ok").length;
  let resTone: "ok" | "warn" | undefined;
  if (fig.domains) resTone = fig.domainsOk === fig.domains ? "ok" : "warn";
  let answers = share ? tx("ont répondu {0} % du temps", share) : tx("serveurs qui répondent");
  if (g.resolver) answers = tx("résolveur du conteneur, aucun outil branché");
  return (
    <>
      <StatTile n={fig.domains ? `${fig.domainsOk}/${fig.domains}` : "-"} label={tx("Résolution")} tone={resTone} sub={tx("domaines NPM qui résolvent comme attendu")} onClick={goTo("dns/domains")} />
      <HistoryTile n={`${fig.serversUp}/${fig.servers}`} label={tx("Serveurs DNS")} tone={fig.serversUp === fig.servers ? "ok" : "bad"} fact={answers} hint={tx("Test d'une vraie requête DNS à chaque collecte")} kind="strip" points={hist?.local ?? null} hours={hours} now={now} figure={(p) => p[2] - p[1]} fmt={(p) => tx("{0}/{1} répondent", p[1], p[2])} goodHigh />
      {names.length > 0 && <StatTile n={`${named}/${names.length}`} label={tx("Noms de machine")} tone={names.some((m) => m.state === "ailleurs") ? "warn" : undefined} sub={tx("résolvent vers la machine")} onClick={goTo("dns/records/machines")} />}
      {!g.resolver && <StatTile n={st.label} label={tx("Synchro")} tone={st.cls} sub={last ? tx("dernière : {0}", hm(last)) : tx("adguardhome-sync absent")} />}
      {sources.some((x) => x.points) && <BandwidthTile label={tx("Latence DNS externe")} sources={sources} hours={hours} now={now} format={(v) => `${v} ms`} best="min" storeKey="ms.dnslatency.hidden" />}
    </>
  );
}

const VIA = { agent: tx("Agent"), api: "API", ssh: "SSH" };
const FOUND: Record<string, string> = { adguard: "AdGuard Home", pihole: "Pi-hole", dnsmasq: "dnsmasq", unbound: "Unbound", bind: "BIND", coredns: "CoreDNS" };

/** The tool behind a server, by its name */
function toolName(v: DnsServer): string {
  if (v.resolver) return tx("résolveur du conteneur");
  if (isTechnitium(v)) return "Technitium DNS";
  if (isAdGuard(v)) return "AdGuard Home";
  return v.found?.map((t) => FOUND[t] ?? t).join(", ") || tx("DNS local");
}

/** The settings of this very server, opened over the page: its connector, or the machine that declares it */
function openSettings(ip: string, v: DnsServer): void {
  openEditor(v.set ? { kind: "connector", ...v.set } : { kind: "machine", ip, tab: v.via === "ssh" ? "ssh" : "agent" });
}

function syncText(ip: string, sync?: DnsSync): string {
  if (!sync) return tx("aucune");
  if (sync.origin === ip) return tx("origine");
  const done = sync.last_done?.[ip];
  return done ? tx("copie, à {0}", hm(new Date(done).getTime())) : tx("indépendant");
}

/** What a server does, in words */
function serverState(v: DnsServer): string {
  if (serverUp(v)) return tx("répond");
  if (v.refused) return tx("refuse de répondre");
  return v.readable || v.resolver ? tx("requêtes perdues") : tx("config illisible");
}

type ServerRow = [ip: string, v: DnsServer];

/** What a column of the servers sorts on: the servers in trouble first, the addresses in order */
function serverKey([ip, v]: ServerRow, key: string): string | number {
  if (key === "ip") return ipKey(ip);
  if (key === "state") return Number(serverUp(v));
  if (key === "ms") return v.ms ?? 0;
  return key === "records" ? v.rewrites ?? 0 : v.name.toLowerCase();
}

/** One line per DNS server, whatever its tool */
function Servers({ g, sync, admin, lit }: Readonly<{ g: Dns; sync?: DnsSync; admin: boolean; lit?: string }>) {
  const { sorted, ...sort } = useSort(Object.entries(g.servers), serverKey, "state");
  const cells = ([ip, v]: ServerRow): ReactNode[] => {
    return [
      <NameCell key="n" logo={serverLogo(v)} icon={NetworkIcon} name={v.name} sub={[toolName(v), v.via && VIA[v.via]].filter(Boolean).join(" · ")} />,
      <span key="i" className="font-mono text-xs">{ip}</span>,
      <span key="s" className="flex flex-wrap items-center gap-1.5"><Badge tone={serverUp(v) ? "ok" : "bad"}>{serverState(v)}</Badge>{!!v.silent && <span className="whitespace-nowrap text-xs text-bad">{tx("{0} sans réponse", v.silent)}</span>}</span>,
      <span key="m" className="whitespace-nowrap font-mono text-xs">{v.ms ? `${v.ms} ms` : "-"}</span>,
      <span key="r" className="font-mono text-xs">{v.readable && !v.resolver ? v.rewrites : "-"}</span>,
      <span key="y" className="text-xs text-muted">{v.resolver ? "-" : syncText(ip, sync)}</span>,
      <span key="a" className="flex justify-end gap-1.5">{!v.resolver && <a href={`#dns/records/${ip}`} className={linkBtn}>{tx("Voir")}</a>}{!v.resolver && admin && <button type="button" onClick={() => openSettings(ip, v)} className={linkBtn}>{tx("Régler")}</button>}</span>,
    ];
  };
  return <DataCard id="servers" lit={lit} title={tx("Serveurs DNS")} tone="info" tableWidth="min-w-[860px]" zebra sort={sort}
    cols={[{ label: tx("Serveur"), k: "name" }, { label: "IP", k: "ip", className: "w-36" }, { label: tx("État"), k: "state", className: "w-[20%]" }, { label: tx("Réponse"), k: "ms", className: "w-28" }, { label: tx("Enregistrements"), k: "records", className: "w-40" }, { label: tx("Synchro"), className: "w-40" }, { label: "", className: "w-40" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map(([ip]) => ip)} />;
}

/** Read by the AdGuard Home connector (an older collection that does not say is AdGuard too) */
const isAdGuard = (v: DnsServer): boolean => !v.resolver && (v.tool ?? "adguard") === "adguard";

const isTechnitium = (v: DnsServer): boolean => v.tool === "technitium";

function serverLogo(v: DnsServer): string | null {
  if (isAdGuard(v)) return appIcon(["AdGuard Home"]);
  return isTechnitium(v) ? appIcon(["Technitium DNS"]) : null;
}

/** The DNS tools of the page, by kind: « AdGuard Home ×2, Technitium DNS ×1, DNS local (agent) ×1 » */
function toolsText(g: Dns): string {
  const all = Object.values(g.servers), ad = all.filter(isAdGuard).length, tech = all.filter(isTechnitium).length, local = all.length - ad - tech;
  return [ad ? tx("AdGuard Home ×{0}", ad) : "", tech ? `Technitium DNS ×${tech}` : "", local ? tx("DNS local (agent) ×{0}", local) : ""].filter(Boolean).join(", ");
}

/** The synchronisation in detail (AdGuard instances): shown when it is late, failing, or leaves a difference */
function SyncCard({ g, st, last, content, diffCount }: Readonly<{ g: Dns; st: { cls: RowTone; label: string }; last: number | null; content: string; diffCount: number }>) {
  const sync = Object.values(g.sync || {})[0];
  const name = (ip?: string) => (ip && g.servers[ip]?.name) || ip || "?";
  const rows: Row[] = sync
    ? [[tx("Dernière synchro"), last ? hm(last) : tx("aucune en 24 h"), st.cls === "bad" ? "bad" : undefined],
       ...(sync.interval_min ? [[tx("Fréquence"), `${tx("toutes les")} ${sync.interval_min} ${tx("min")}`] as Row] : []),
       [tx("Erreurs (24 h)"), errorsText(sync), errorsTone(sync)]]
    : [["adguardhome-sync", Object.keys(g.servers).length > 1 ? tx("absent : contenus comparés") : tx("sans objet")]];
  return (
    <InfoCard icon={<RefreshCw size={18} className="text-muted" aria-hidden />} title={tx("Synchronisation")} sub={sync ? `${name(sync.origin)} → ${Object.keys(sync.last_done || {}).map(name).join(", ") || "?"}` : undefined}
      tone={st.cls} state={st.label} rows={[...rows, [tx("Contenu"), content, diffCount ? "warn" : "ok"]]} />
  );
}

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

/** What one server answers for a name: the address of the NPM is right, another one or none is not */
function AnswerCell({ r, ip }: Readonly<{ r: CompareRow; ip: string }>) {
  const got = r.servers?.[ip], fits = answerFits(r, ip);
  if (!r.servers) return <Dim>-</Dim>;
  if (!got) return <span className="text-xs text-warn">{tx("pas de réponse")}</span>;
  let color = r.waiting ? "text-link" : "text-bad";
  if (fits) color = "text-ok";
  return <span className={`block min-w-0 break-words font-mono text-xs ${color}`}>{fits ? "✓" : "≠"} {got.length ? got.join(", ") : tx("aucune")}</span>;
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
const MAX_COLUMNS = 3;   // servers shown in a column of their own; beyond, their answers share one

/** Every name with what NPM, each server and Cloudflare say of it: it opens on what asks for an action, or on all the names when nothing does */
function Domains({ head, g, rows, lit }: Readonly<{ head: ReactNode; g: Dns; rows: CompareRow[]; lit?: string }>) {
  const todo = rows.some((r) => viewOfRow(r) === "todo");
  const f = useFilter(rows, NAME_FACETS, nameText, todo ? { view: ["todo"] } : {}), filters = useListFilters(f, { placeholder: tx("Chercher un domaine") });
  const { sorted, ...sort } = useSort(f.shown, compareKey, "tone");
  const ranks = machineRanks(rows), servers = Object.entries(g.servers), split = servers.length <= MAX_COLUMNS;
  const colorOf = (r: CompareRow) => { const rank = ranks.get(r.npm); return rank === undefined ? "text-muted" : MACHINE_COLORS[rank % MACHINE_COLORS.length]; };
  const answers = split ? servers.map(([ip, v]) => ({ label: v.name, k: `srv:${ip}`, className: "w-[12%] truncate" })) : [{ label: tx("Réponses"), k: "answer", className: "w-[16%]" }];
  const cols = [{ label: tx("Domaine"), k: "name", className: "w-[20%]" }, { label: tx("Verdict"), k: "tone", className: "w-[10rem]" }, { label: tx("Pourquoi"), k: "why" }, { label: tx("Attendu (NPM)"), k: "npm", className: "w-[14%]" },
    ...answers, { label: tx("Hébergeur DNS"), k: "manager", className: "w-[12%]" }];
  const cells = (r: CompareRow): ReactNode[] => [
    <span key="n" className="block min-w-0 break-words"><b className="font-semibold text-txt">{r.name}</b>{r.note && <span className="block text-xs text-muted">{r.note}</span>}</span>,
    <VerdictCell key="v" r={r} />,
    <span key="y" className="text-xs text-muted">{r.verdict || tx("tout concorde")}</span>,
    <span key="w" className="block min-w-0 break-words"><span className={`font-medium ${colorOf(r)}`}>{r.npm}</span>{r.npmIp && <span className="block font-mono text-xs text-link">{r.npmIp}</span>}</span>,
    ...(split ? servers.map(([ip]) => <AnswerCell key={ip} r={r} ip={ip} />) : [<span key="a" className="block break-words font-mono text-xs">{r.answer}</span>]),
    <span key="m" className="flex flex-col gap-0.5"><ManagerCell name={r.manager} />{r.cloud && r.cloud !== "outside" && <span className="text-xs"><CloudCell state={r.cloud} /></span>}</span>,
  ];
  return (
    <PageFrame head={head}>
      <DataCard id="domains" lit={lit} title={tx("Domaines")} tone={todo ? "warn" : "ok"} tools={filters.tools} panel={filters.panel} tableWidth="min-w-[1040px]" zebra sort={sort} cols={cols}
        rows={sorted.map(cells)} rowKeys={sorted.map((r) => r.key)} empty={f.query ? tx("Aucun domaine ne correspond.") : tx("Aucune alerte DNS : tout répond et résout comme attendu.")} />
    </PageFrame>
  );
}

/** Where an alert is seen: a machine name and the rewrites with the records, a name on the Domains page; the servers and their sync are on this one */
function whereOf(key: string): string | undefined {
  if (key.startsWith("srv/") || key === "sync") return undefined;
  if (key.startsWith("m/")) return "#dns/records/machines";
  return ["diff", "orphans", "invalid"].includes(key) ? "#dns/records" : "#dns/domains";
}

/** What to look at, one line per cause: a hundred names that fail for the same reason are one thing to look at */
const dnsIssues = (rows: CompareRow[]): Issue[] => todoGroups(rows).map((x) => {
  const names = x.rows.map((r) => r.name).join(", "), many = x.rows.length > 1;
  return { key: x.key, sev: x.tone === "bad" ? "bad" : "warn", title: many ? plural(x.rows.length, "domaine") : names, detail: [x.verdict, many ? names : ""].filter(Boolean).join(" : "), href: whereOf(x.rows[0].key) };
});

const RECORD_STATE: Record<DnsRecord["state"], [Tone, string]> = {
  npm: ["ok", tx("vers NPM")], direct: ["off", tx("direct, sans NPM")], waiting: ["info", tx("attend la synchro")],
  diff: ["warn", tx("manque sur un serveur")], orphan: ["warn", tx("sans hôte NPM actif")], invalid: ["warn", tx("nom invalide")], off: ["off", tx("désactivé")],
};

const recordKey = (r: DnsRecord, key: string): string => {
  if (key === "answer") return r.answer;
  if (key === "on") return r.on.join();
  return key === "state" ? RECORD_STATE[r.state][1] : r.domain;
};

const recordText = (r: DnsRecord) => [r.domain, r.answer].join(" ");

/** Every record of the servers, filtered by server and state */
function Records({ g, start, lit }: Readonly<{ g: Dns; start: string; lit?: string }>) {
  const all = g.records ?? [], name = (ip: string) => g.servers[ip]?.name ?? ip;
  const facets = useMemo((): Facet<DnsRecord>[] => [
    { key: "server", label: tx("Serveur"), get: (r) => r.on, name: (ip) => g.servers[ip]?.name ?? ip },
    { key: "state", label: tx("État"), get: (r) => r.state, name: (v) => RECORD_STATE[v as DnsRecord["state"]][1], tone: (v) => RECORD_STATE[v as DnsRecord["state"]][0] },
  ], [g.servers]);
  const f = useFilter(all, facets, recordText, start ? { server: [start] } : {}), { setSel } = f, filters = useListFilters(f, { placeholder: tx("Chercher un nom ou une adresse") });
  useEffect(() => setSel(start ? { server: [start] } : {}), [start, setSel]);
  const { sorted, ...sort } = useSort(f.shown, recordKey, "domain");
  return (
    <DataCard id="records" lit={lit} title={tx("Enregistrements")} tone="info" tools={filters.tools} panel={filters.panel} tableWidth="min-w-[720px]" zebra sort={sort}
      cols={[{ label: tx("Nom"), k: "domain", className: "w-[36%]" }, { label: tx("Réponse"), k: "answer", className: "w-[20%]" }, { label: tx("Présent sur"), k: "on", className: "w-[22%]" }, { label: tx("État"), k: "state" }]}
      rows={sorted.map((r) => [<b key="d" className="font-medium">{r.domain}</b>, <span key="a">{code(r.answer)}</span>, <span key="o" className="text-muted">{r.on.map(name).join(", ")}</span>, <Badge key="s" tone={RECORD_STATE[r.state][0]} outline>{RECORD_STATE[r.state][1]}</Badge>])}
      rowKeys={sorted.map((r) => `${r.domain}/${r.answer}`)} empty={g.records ? tx("Aucun enregistrement.") : tx("Les enregistrements arrivent à la prochaine collecte.")} />
  );
}

const ROLE: Record<SourceRole, [string, typeof Server]> = { dns: [tx("Serveur DNS"), NetworkIcon], npm: [tx("Proxy (noms attendus)"), Server], cloud: [tx("DNS public"), Cloud] };
const ROLE_ORDER: SourceRole[] = ["dns", "npm", "cloud"];

const sourceKey = (r: DnsSource, k: string): string | number => {
  switch (k) {
    case "name": return r.name.toLowerCase();
    case "ip": return ipKey(r.ip);
    case "state": return Number(r.up ?? true);
    case "ms": return r.ms ?? -1;
    default: return ROLE_ORDER.indexOf(r.role);
  }
};

const sourceLogo = (r: DnsSource): string | null => {
  if (r.server) return serverLogo(r.server);
  return appIcon([r.role === "npm" ? "Nginx Proxy Manager" : "Cloudflare"]);
};

function sourceTool(r: DnsSource): string {
  if (r.server) return [toolName(r.server), r.server.via && VIA[r.server.via]].filter(Boolean).join(" · ");
  return r.role === "npm" ? "Nginx Proxy Manager" : tx("Connecteur");
}

function SourceState({ r }: Readonly<{ r: DnsSource }>) {
  if (r.server) return <Badge tone={r.up ? "ok" : "bad"}>{serverState(r.server)}</Badge>;
  if (r.up === null) return <Dim>-</Dim>;
  return <Badge tone={r.up ? "ok" : "bad"}>{r.up ? tx("lu") : tx("non lu")}</Badge>;
}

/** What the check asks and reads, one line per source; how it works under the table */
function Sources({ g, sources }: Readonly<{ g: Dns; sources: DnsSource[] }>) {
  const { sorted, ...sort } = useSort(sources, sourceKey, "role"), down = sources.some((r) => r.up === false);
  return <DataCard title={tx("Sources du contrôle")} tone={down ? "warn" : "info"} tableWidth="min-w-[820px]" zebra sort={sort}
    cols={[{ label: tx("Source"), k: "name" }, { label: tx("Rôle"), k: "role", className: "w-52" }, { label: "IP", k: "ip", className: "w-36" }, { label: tx("État"), k: "state", className: "w-40" }, { label: tx("Réponse"), k: "ms", className: "w-28" }, { label: tx("Ce qui est lu"), className: "w-[26%]" }]}
    rows={sorted.map((r) => [
      <NameCell key="n" logo={sourceLogo(r)} icon={ROLE[r.role][1]} name={r.name} sub={sourceTool(r)} />, <span key="r" className="whitespace-nowrap text-muted">{ROLE[r.role][0]}</span>,
      <span key="i" className="font-mono text-xs">{r.ip || "-"}</span>, <SourceState key="s" r={r} />,
      <span key="m" className="whitespace-nowrap font-mono text-xs">{r.ms ? `${r.ms} ms` : "-"}</span>, <span key="l">{r.reads}</span>,
    ])} rowKeys={sorted.map((r) => r.key)}
    footer={g.resolver ? tx("Chaque domaine des hosts NPM actifs est demandé au résolveur que MyServices utilise.") : tx("Chaque domaine des hosts NPM actifs est demandé à chaque serveur DNS ; réécritures et règles perso lues dans la configuration de chacun.")} />;
}

/** The custom rules only one of the servers holds */
function Rules({ g, rules }: Readonly<{ g: Dns; rules: Dns["user_rules_diff"] }>) {
  return <DataCard title={tx("Règles perso présentes sur un seul serveur")} tone={rules.length ? "warn" : "ok"} zebra cols={[{ label: tx("Règle"), className: "w-[65%]" }, { label: tx("Seulement sur") }]}
    rows={rules.map((x) => [<span key="r">{code(x.rule ?? "")}</span>, <b key="o" className="font-medium">{(x.only && g.servers[x.only]?.name) || x.only}</b>])} empty={tx("Les règles perso sont les mêmes sur chaque serveur.")} />;
}

const RECORD_TABS = [["list", tx("Enregistrements"), List], ["rules", tx("Règles perso"), ListChecks], ["machines", tx("Noms des machines"), Monitor], ["sources", tx("Sources du contrôle"), Server]] as const satisfies readonly TabDef<string>[];
type RecordTab = (typeof RECORD_TABS)[number][0];

/** The records page and its tabs. The open tab stays in the address (#dns/records/<tab>); an address of a server there opens its records */
function RecordsPage({ head, g, sources, part, lit }: Readonly<{ head: ReactNode; g: Dns; sources: DnsSource[]; part: string; lit?: string }>) {
  const views = g.resolver ? RECORD_TABS.filter(([id]) => id === "machines" || id === "sources") : RECORD_TABS;   // no DNS tool: neither records nor rules to read
  const wanted = lit === "machines" ? "machines" : part, tab: RecordTab = views.find(([id]) => id === wanted)?.[0] ?? views[0][0];
  const rules = g.user_rules_diff.filter((x) => !x.waiting);
  return (
    <PageFrame head={head} tabs={<ViewTabs label={tx("Rubriques des enregistrements")} views={views} view={tab} dots={rules.length ? { rules: "warn" } : {}}
        marks={{ list: <Count n={g.records?.length ?? 0} />, rules: rules.length ? <Count n={rules.length} tone="warn" /> : undefined, machines: <Count n={g.machines?.length ?? 0} />, sources: <Count n={sources.length} /> }}
        onPick={(v) => { location.hash = `dns/records/${v}`; }} />}>
      {tab === "list" && <Records g={g} start={g.servers[part] ? part : ""} lit={lit} />}
      {tab === "rules" && <Rules g={g} rules={rules} />}
      {tab === "machines" && <MachineNames g={g} lit={lit} />}
      {tab === "sources" && <Sources g={g} sources={sources} />}
    </PageFrame>
  );
}

/** The name of each followed machine, asked to the DNS servers */
function MachineNames({ g, lit }: Readonly<{ g: Dns; lit?: string }>) {
  const machines = g.machines ?? [];
  return (
    <DataCard id="machines" lit={lit} title={tx("Noms des machines suivies")} tone={machines.some((m) => m.state === "ailleurs") ? "warn" : "info"} cols={[{ label: tx("Machine"), className: "w-[32%]" }, { label: "IP", className: "w-[28%]" }, { label: tx("État") }]}
      rows={machines.map((m) => [<b key="n" className="font-medium">{m.name}</b>, <span key="ip">{code(m.ip)}</span>, <span key="s" className="flex flex-wrap items-center gap-1.5"><Badge tone={MACHINE_STATE[m.state][0]} outline plainText>{MACHINE_STATE[m.state][1]}</Badge>{m.state === "ailleurs" && <span className="font-mono text-xs">{m.answer.join(", ")}</span>}</span>])}
      empty={tx("Aucune machine suivie.")} note={tx("Le nom de chaque machine est demandé tel quel, puis avec les domaines de recherche du résolveur. Pas de nom DNS n'est pas une faute : beaucoup de réseaux n'en donnent pas aux machines.")} />
  );
}

/** Sub-pages of DNS in the side menu (#dns/<view>); « watch » and « all » are the former addresses of the domains and of the records */
const VIEWS = ["servers", "domains", "records", "watch", "all"] as const;
type View = (typeof VIEWS)[number];
/** The sub-page holding a section: the tables of a rewrite problem are now states of the records */
const VIEW_OF: Record<string, View> = { servers: "servers", domains: "domains" };
const viewOf = (anchor: string): View => VIEW_OF[anchor] ?? "records";
const LIT: Record<string, string> = { diff: "records", orphans: "records", invalid: "records" };

export function Dns({ snap, initial }: Readonly<{ snap: Snapshot; initial?: Selected }>) {
  const g = snap.data.dns;
  const [hours, setHours] = usePeriod();
  const asked = initial?.anchor?.[0], want = asked && (LIT[asked] ?? asked);
  const [lit, setLit] = useState(want);
  const at = Date.parse(snap.data.generated);
  const route = useRoute(), view = usePageView(route, "dns", VIEWS, want ? viewOf(want) : "servers");
  useEffect(() => {
    if (!want) return;
    document.getElementById(`dns-${want}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    const t = setTimeout(() => setLit(undefined), 2500);
    return () => clearTimeout(t);
  }, [want]);
  if (!g) return <Empty>{tx("Aucun serveur DNS joignable depuis MyServices : ni outil DNS branché, ni résolveur dans le conteneur.")}</Empty>;
  const admin = snap.me.role === "admin", st = dnsSync(g, at), sync = Object.values(g.sync || {})[0];
  const last = sync?.last_done ? Math.max(...Object.values(sync.last_done).map((t) => new Date(t).getTime())) : null;
  const all = [...g.rewrites_diff, ...g.user_rules_diff];
  const diff = all.filter((x) => !x.waiting), waiting = all.length - diff.length;   // a fresh difference waits one sync turn before it counts
  let content = tx("identique");
  if (diff.length) content = plural(diff.length, "différence");
  else if (waiting) content = tx("{0} en attente de la synchro", waiting);
  const fig = dnsFigures(g, snap.data.hosts, at);
  const tools = g.resolver ? tx("résolveur du conteneur : {0}", g.resolver.servers.join(", ")) : toolsText(g);
  const zones = cloudflareZones(snap);
  const rows = dnsRows(snap, g);
  const syncTrouble = !g.resolver && (st.cls !== "ok" || (!!sync && errorsTone(sync) !== "ok"));
  const head = <PageHead icon={NetworkIcon} title={tx("DNS")} tags={<HeadTags sources={[tools]} at={snap.data.generated} />}
    actions={<>{admin && <ConnectorsLink types={DNS_CONNECTORS} />}{view === "servers" && <PeriodSwitch value={hours} onChange={setHours} />}</>} />;
  if (view === "domains" || view === "watch") return <Domains head={head} g={g} rows={rows} lit={lit} />;
  if (view === "records" || view === "all") return <RecordsPage head={head} g={g} sources={dnsSources(g, snap.data, zones)} part={route.split("/")[2] ?? ""} lit={lit} />;
  return (
    <PageFrame head={head} issues={dnsIssues(rows)} figures={<Figures g={g} fig={fig} st={st} last={last} stamp={String(at ?? "")} hours={hours} />}>
      <Servers g={g} sync={sync} admin={admin} lit={lit} />
      {syncTrouble && <div className="max-w-2xl"><SyncCard g={g} st={st} last={last} content={content} diffCount={diff.length} /></div>}
    </PageFrame>
  );
}
