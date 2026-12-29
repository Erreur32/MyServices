// DNS in three sub-pages. Overview: the figures, what to look at (one line per cause) and a card per DNS server. Domains: each name with what
// NPM, every server and Cloudflare say of it, and one verdict. Records: everything the servers hold, and the names of the followed machines.
// Without a DNS tool wired the page stays: the server asks the resolvers of the container.
import { ChevronRight, Cloud, List, ListChecks, Monitor, Network as NetworkIcon, RefreshCw, Server } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Snapshot } from "../api";
import type { Dns, DnsRecord, DnsServer } from "../types";
import { dnsSync } from "../lib/status";
import type { Selected } from "../lib/filter";
import { Badge, ChipButton, Count, Dim, Empty, SearchBox, TableCard, type Tone } from "../components/ui";
import { LABEL_BAND } from "../components/DetailSection";
import { appIcon, dnsHostIcon } from "../lib/appIcons";
import { plural, tx } from "../lib/i18n";
import { hm } from "../lib/format";
import { usePageView, useRoute } from "../lib/route";
import { StatTile } from "../components/StatTile";
import { HistoryTile, useDnsHistory } from "../components/HistoryTile";
import { BandwidthTile } from "../components/BandwidthTile";
import { PeriodSwitch, usePeriod } from "../components/PeriodSwitch";
import type { Period } from "../lib/tileHistory";
import { dnsFigures, npmList, serverList, serverUp, type DnsFigures } from "../lib/dnsState";
import { answerFits, compareKey, dnsRows, isAlert, machineRanks, todoGroups, viewOfRow, type CloudState, type CompareRow, type DnsView } from "../lib/dnsCompare";
import { searchHit, useSort } from "../lib/filter";
import { openEditor } from "../lib/editors";
import { cloudflareZones } from "../lib/cloudflare";
import { HeadTags } from "../components/HeadTags";
import { ViewTabs, type TabDef } from "../components/ViewTabs";
import { ConnectorsLink, PageHead } from "../components/PageHead";

const DNS_CONNECTORS = ["adguard", "dns-agent", "pihole", "technitium"];

type RowTone = "ok" | "warn" | "bad";
type DnsSync = NonNullable<Dns["sync"]>[string];
type Row = [label: string, value: string, tone?: RowTone];
const TEXT: Record<RowTone, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad" };

/** Card of the page header (synchronisation, one per AdGuard server): coloured strip with icon, title, address and state, then label/value rows
 *  in two aligned columns separated by thin lines. */
function InfoCard({ icon, title, sub, tone, state, rows, note, footer }: Readonly<{ icon: ReactNode; title: string; sub?: string; tone: RowTone; state?: string; rows: Row[]; note?: string; footer?: ReactNode }>) {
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
      {footer && <div className="flex items-center justify-between gap-3 border-t border-line/60 px-4 py-2 text-sm">{footer}</div>}
    </section>
  );
}

/** TableCard that the home page can aim at (click on a counter): the page scrolls to it and it is outlined in blue for a moment. */
function DataCard({ id, lit, ...rest }: { id?: string; lit?: string } & Parameters<typeof TableCard>[0]) {
  return <Anchor id={id} lit={lit}><TableCard {...rest} /></Anchor>;
}

/** Bloc que l'accueil peut viser (clic sur un compteur) : la page défile jusqu'à lui et il s'entoure de bleu un instant */
function Anchor({ id, lit, children }: Readonly<{ id?: string; lit?: string; children: ReactNode }>) {
  return <div id={id && `dns-${id}`} className={`scroll-mt-24 rounded-2xl transition-shadow duration-500 ${id && lit === id ? "ring-2 ring-link" : ""}`}>{children}</div>;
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

/** The four figures: resolution, DNS servers, what to look at, sync */
function Figures({ g, fig, todo, st, last, stamp, hours }: Readonly<{ g: Dns; fig: DnsFigures; todo: { bad: number; warn: number }; st: { cls: RowTone; label: string }; last: number | null; stamp: string; hours: Period }>) {
  const hist = useDnsHistory(hours, stamp), now = Math.floor(Date.now() / 1000);
  const answered = (hist?.local ?? []).reduce((n, p) => n + p[1], 0), asked = (hist?.local ?? []).reduce((n, p) => n + p[2], 0);
  const sources = (hist?.external ?? []).map((e, i) => ({ id: e.ip, name: `${e.name} ${e.ip}`, color: i ? "rgb(var(--link))" : "rgb(var(--bad))", points: e.ms.length ? e.ms : null }));
  const names = g.machines ?? [], named = names.filter((m) => m.state === "ok").length;
  let resTone: "ok" | "warn" | undefined;
  if (fig.domains) resTone = fig.domainsOk === fig.domains ? "ok" : "warn";
  let syncSub = tx("adguardhome-sync absent");
  if (g.resolver) syncSub = tx("sans objet");
  else if (last) syncSub = tx("dernière : {0}", hm(last));
  const total = todo.bad + todo.warn;
  let todoTone: RowTone = "ok";
  if (total) todoTone = todo.bad ? "bad" : "warn";
  return (
    <>
    <div className="flex flex-wrap gap-2.5 pb-1">
      <StatTile n={fig.domains ? `${fig.domainsOk}/${fig.domains}` : "-"} label={tx("Résolution")} tone={resTone} sub={tx("domaines NPM qui résolvent comme attendu")} />
      <HistoryTile n={`${fig.serversUp}/${fig.servers}`} label={tx("Serveurs DNS")} tone={fig.serversUp === fig.servers ? "ok" : "bad"} fact={g.resolver ? tx("résolveur du conteneur, aucun outil branché") : tx("serveurs qui répondent")} kind="strip" points={hist?.local ?? null} hours={hours} now={now} figure={(p) => p[2] - p[1]} fmt={(p) => tx("{0}/{1} répondent", p[1], p[2])} goodHigh />
      <StatTile n={total} label={tx("À traiter")} tone={todoTone} sub={total ? tx("{0} à corriger, {1} à vérifier", todo.bad, todo.warn) : tx("rien à corriger")} />
      {names.length > 0 && <StatTile n={`${named}/${names.length}`} label={tx("Noms de machine")} tone={names.some((m) => m.state === "ailleurs") ? "warn" : undefined} sub={tx("résolvent vers la machine")} />}
      <StatTile n={st.label} label={tx("Synchro")} tone={g.resolver ? undefined : st.cls} sub={syncSub} />
      {sources.some((x) => x.points) && <BandwidthTile label={tx("Latence DNS externe")} sources={sources} hours={hours} now={now} format={(v) => `${v} ms`} best="min" storeKey="ms.dnslatency.hidden" />}
    </div>
    {asked > 0 && <Dim>{tx("Test d'une vraie requête DNS à chaque collecte : les serveurs ont répondu {0} % du temps sur la période.", (Math.round((answered / asked) * 1000) / 10).toString().replace(".", ","))}</Dim>}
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

/** One card per DNS server, whatever its tool */
function ServerCard({ ip, v, sync, admin }: Readonly<{ ip: string; v: DnsServer; sync?: DnsSync; admin: boolean }>) {
  const ok = serverUp(v), logo = serverLogo(v);
  let state = tx("config illisible");
  if (ok) state = tx("répond");
  else if (v.refused) state = tx("refuse de répondre");
  else if (v.readable || v.resolver) state = tx("requêtes perdues");
  const rows: Row[] = v.resolver ? [[tx("Rôle"), tx("lu dans resolv.conf")]]
    : [...(v.via ? [[tx("Lu par"), VIA[v.via]] as Row] : []), [tx("Enregistrements"), v.readable ? String(v.rewrites) : "-"], [tx("Synchro"), syncText(ip, sync)]];
  return (
    <InfoCard icon={logo ? <img src={logo} alt="" className="h-5 w-5" /> : <NetworkIcon size={18} className="text-muted" aria-hidden />} title={v.name} sub={`${toolName(v)} · ${ip}`}
      tone={ok ? "ok" : "bad"} state={state}
      rows={[...(v.ms ? [[tx("Réponse"), `${v.ms} ms`] as Row] : []), ...rows, [tx("Sans réponse"), String(v.silent), v.silent ? "bad" : "ok"]]}
      footer={!v.resolver && <>
        <a href={`#dns/records/${ip}`} className="text-link hover:underline">{tx("Ses enregistrements")}</a>
        {admin && <button type="button" onClick={() => openSettings(ip, v)} className="inline-flex items-center gap-0.5 text-link hover:underline">{tx("Régler")}<ChevronRight size={14} aria-hidden /></button>}
      </>} />
  );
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

/** The synchronisation card (AdGuard instances): only with adguardhome-sync, or several servers to compare */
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

function CloudCell({ state }: Readonly<{ state: CloudState }>) {
  const [color, text] = CLOUD_TEXT[state];
  return <span className={`inline-flex items-center gap-1.5 ${color}`} title={state === "wildcard" ? tx("par joker") : undefined}>{state === "proxied" && <Cloud size={14} className="shrink-0 fill-current text-[#F38020]" aria-hidden />}{text}</span>;
}

/** Who runs the DNS, with its logo on a white tile: some brand colours would vanish on a dark theme */
function ManagerCell({ name }: Readonly<{ name: string }>) {
  const logo = dnsHostIcon(name);
  return <span className="inline-flex items-center gap-1.5 text-muted">{logo && <img src={logo} alt="" className="h-5 w-5 shrink-0 rounded bg-white p-0.5" />}{name}</span>;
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

const VIEW_LABEL: Record<DnsView, string> = { todo: tx("À traiter"), waiting: tx("Attend la synchro"), info: tx("Info"), ok: tx("OK"), all: tx("Tout") };
const VIEW_ORDER: DnsView[] = ["todo", "waiting", "info", "ok", "all"];
const MAX_COLUMNS = 3;   // servers shown in a column of their own; beyond, their answers share one

/** Every name with what NPM, each server and Cloudflare say of it: it opens on what asks for an action, or on all the names when nothing does */
function Domains({ g, rows, cloud, lit }: Readonly<{ g: Dns; rows: CompareRow[]; cloud: boolean; lit?: string }>) {
  const [picked, setPicked] = useState<DnsView | null>(null), [query, setQuery] = useState("");
  const count = (v: DnsView) => (v === "all" ? rows.length : rows.filter((r) => viewOfRow(r) === v).length);
  const view = picked ?? (count("todo") ? "todo" : "all");
  const shown = rows.filter((r) => (view === "all" || viewOfRow(r) === view) && searchHit([r.name, r.verdict, r.npm, r.answer].join(" "), query));
  const { sorted, ...sort } = useSort(shown, compareKey, "tone");
  const ranks = machineRanks(rows), servers = Object.entries(g.servers), split = servers.length <= MAX_COLUMNS;
  const colorOf = (r: CompareRow) => { const rank = ranks.get(r.npm); return rank === undefined ? "text-muted" : MACHINE_COLORS[rank % MACHINE_COLORS.length]; };
  const answers = split ? servers.map(([ip, v]) => ({ label: v.name, k: `srv:${ip}`, className: "w-[12%] truncate" })) : [{ label: tx("Réponses"), k: "answer", className: "w-[16%]" }];
  const cols = [{ label: tx("Domaine"), k: "name", className: "w-[20%]" }, { label: tx("Verdict"), k: "tone", className: "w-[10rem]" }, { label: tx("Pourquoi"), k: "why" }, { label: tx("Attendu (NPM)"), k: "npm", className: "w-[14%]" },
    ...answers, { label: cloud ? "Cloudflare" : tx("DNS géré par"), k: cloud ? "cloud" : "manager", className: "w-[12%]" }];
  const cells = (r: CompareRow): ReactNode[] => [
    <span key="n" className="block min-w-0 break-words"><b className="font-semibold text-txt">{r.name}</b>{r.note && <span className="block text-xs text-muted">{r.note}</span>}</span>,
    <VerdictCell key="v" r={r} />,
    <span key="y" className="text-xs text-muted">{r.verdict || tx("tout concorde")}</span>,
    <span key="w" className="block min-w-0 break-words"><span className={`font-medium ${colorOf(r)}`}>{r.npm}</span>{r.npmIp && <span className="block font-mono text-xs text-link">{r.npmIp}</span>}</span>,
    ...(split ? servers.map(([ip]) => <AnswerCell key={ip} r={r} ip={ip} />) : [<span key="a" className="block break-words font-mono text-xs">{r.answer}</span>]),
    cloud && r.cloud && r.cloud !== "outside" ? <CloudCell key="c" state={r.cloud} /> : <ManagerCell key="m" name={r.manager} />,
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {VIEW_ORDER.filter((v) => v === "todo" || v === "all" || count(v) > 0).map((v) => <ChipButton key={v} on={view === v} count={count(v)} label={VIEW_LABEL[v]} onClick={() => setPicked(v)} />)}
        <SearchBox value={query} onChange={setQuery} placeholder={tx("Chercher un domaine")} className="ml-auto" />
      </div>
      <DataCard id="domains" lit={lit} title={tx("Domaines")} tone={count("todo") ? "warn" : "ok"} tableWidth="min-w-[1040px]" zebra sort={sort} cols={cols}
        rows={sorted.map(cells)} rowKeys={sorted.map((r) => r.key)} empty={query ? tx("Aucun domaine ne correspond.") : tx("Aucune alerte DNS : tout répond et résout comme attendu.")} />
    </div>
  );
}

/** What to look at, one line per cause (not drawn when there is nothing: its tile says so); the names behind it are on the Domains page */
function Todo({ rows }: Readonly<{ rows: CompareRow[] }>) {
  const groups = todoGroups(rows);
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
      <h3 className="border-b border-line/60 bg-bg px-4 py-3 font-bold">{tx("À traiter")}</h3>
      <ul className="divide-y divide-line/60 [&>li:nth-child(even)]:bg-bg/50">
        {groups.map((x) => (
          <li key={x.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
            <span className="w-24 shrink-0"><Badge tone={x.tone === "bad" ? "bad" : "warn"}>{x.tone === "bad" ? tx("À corriger") : tx("À vérifier")}</Badge></span>
            <span className="min-w-0 flex-1">
              <b className="font-semibold">{x.rows.length > 1 ? plural(x.rows.length, "domaine") : x.rows[0].name}</b>{x.verdict && ` : ${x.verdict}`}
              {x.rows.length > 1 && <span className="block truncate text-xs text-muted" title={x.rows.map((r) => r.name).join(", ")}>{x.rows.map((r) => r.name).join(", ")}</span>}
            </span>
            <a href="#dns/domains" className="shrink-0 whitespace-nowrap text-link hover:underline">{tx("Voir les domaines")}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const RECORD_STATE: Record<DnsRecord["state"], [Tone, string]> = {
  npm: ["ok", tx("vers NPM")], direct: ["off", tx("direct, sans NPM")], waiting: ["info", tx("attend la synchro")],
  diff: ["warn", tx("manque sur un serveur")], orphan: ["warn", tx("sans hôte NPM actif")], invalid: ["warn", tx("nom invalide")], off: ["off", tx("désactivé")],
};

const recordKey = (r: DnsRecord, key: string): string => {
  if (key === "answer") return r.answer;
  if (key === "on") return r.on.join();
  return key === "state" ? RECORD_STATE[r.state][1] : r.domain;
};

/** Every record of the servers, filtered by server */
function Records({ g, start, lit }: Readonly<{ g: Dns; start: string; lit?: string }>) {
  const [server, setServer] = useState(start), [query, setQuery] = useState("");
  useEffect(() => setServer(start), [start]);
  const all = g.records ?? [], name = (ip: string) => g.servers[ip]?.name ?? ip;
  const { sorted, ...sort } = useSort(all.filter((r) => (!server || r.on.includes(server)) && searchHit([r.domain, r.answer].join(" "), query)), recordKey, "domain");
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <ChipButton on={!server} count={all.length} label={tx("Tous les serveurs")} onClick={() => setServer("")} />
        {Object.keys(g.servers).map((ip) => <ChipButton key={ip} on={server === ip} count={all.filter((r) => r.on.includes(ip)).length} label={name(ip)} onClick={() => setServer(ip)} />)}
        <SearchBox value={query} onChange={setQuery} placeholder={tx("Chercher un nom ou une adresse")} className="ml-auto" />
      </div>
      <DataCard id="records" lit={lit} title={tx("Enregistrements")} tone="info" tableWidth="min-w-[720px]" zebra sort={sort}
        cols={[{ label: tx("Nom"), k: "domain", className: "w-[36%]" }, { label: tx("Réponse"), k: "answer", className: "w-[20%]" }, { label: tx("Présent sur"), k: "on", className: "w-[22%]" }, { label: tx("État"), k: "state" }]}
        rows={sorted.map((r) => [<b key="d" className="font-medium">{r.domain}</b>, <span key="a">{code(r.answer)}</span>, <span key="o" className="text-muted">{r.on.map(name).join(", ")}</span>, <Badge key="s" tone={RECORD_STATE[r.state][0]} outline>{RECORD_STATE[r.state][1]}</Badge>])}
        rowKeys={sorted.map((r) => `${r.domain}/${r.answer}`)} empty={g.records ? tx("Aucun enregistrement.") : tx("Les enregistrements arrivent à la prochaine collecte.")} />
    </>
  );
}

/** What the check asks and reads */
function SourcesCard({ g, machineList }: Readonly<{ g: Dns; machineList: { ip: string; name: string }[] }>) {
  const npm = npmList(g, machineList);
  return <InfoCard icon={<Server size={18} className="text-muted" aria-hidden />} title={tx("Sources du contrôle")} sub={tx("ce qui est interrogé et lu")} tone="ok"
    rows={[[tx("Serveurs DNS"), serverList(g)], ...(npm ? [[tx("NPM lus"), npm] as Row] : [])]}
    note={g.resolver ? tx("Chaque domaine des hosts NPM actifs est demandé au résolveur que MyServices utilise.") : tx("Chaque domaine des hosts NPM actifs est demandé à chaque serveur DNS ; réécritures et règles perso lues dans la configuration de chacun.")} />;
}

/** The custom rules only one of the servers holds */
function Rules({ g, rules }: Readonly<{ g: Dns; rules: Dns["user_rules_diff"] }>) {
  return <DataCard title={tx("Règles perso présentes sur un seul serveur")} tone={rules.length ? "warn" : "ok"} zebra cols={[{ label: tx("Règle"), className: "w-[65%]" }, { label: tx("Seulement sur") }]}
    rows={rules.map((x) => [<span key="r">{code(x.rule ?? "")}</span>, <b key="o" className="font-medium">{(x.only && g.servers[x.only]?.name) || x.only}</b>])} empty={tx("Les règles perso sont les mêmes sur chaque serveur.")} />;
}

const RECORD_TABS = [["list", tx("Enregistrements"), List], ["rules", tx("Règles perso"), ListChecks], ["machines", tx("Noms des machines"), Monitor], ["sources", tx("Sources du contrôle"), Server]] as const satisfies readonly TabDef<string>[];
type RecordTab = (typeof RECORD_TABS)[number][0];

/** The records page and its tabs. The open tab stays in the address (#dns/records/<tab>); an address of a server there opens its records */
function RecordsPage({ g, machineList, part, lit }: Readonly<{ g: Dns; machineList: { ip: string; name: string }[]; part: string; lit?: string }>) {
  const views = g.resolver ? RECORD_TABS.filter(([id]) => id === "machines" || id === "sources") : RECORD_TABS;   // no DNS tool: neither records nor rules to read
  const wanted = lit === "machines" ? "machines" : part, tab: RecordTab = views.find(([id]) => id === wanted)?.[0] ?? views[0][0];
  const rules = g.user_rules_diff.filter((x) => !x.waiting);
  return (
    <>
      <ViewTabs label={tx("Rubriques des enregistrements")} views={views} view={tab} dots={rules.length ? { rules: "warn" } : {}}
        marks={{ list: <Count n={g.records?.length ?? 0} />, rules: rules.length ? <Count n={rules.length} tone="warn" /> : undefined, machines: <Count n={g.machines?.length ?? 0} /> }}
        onPick={(v) => { location.hash = `dns/records/${v}`; }} />
      {tab === "list" && <Records g={g} start={g.servers[part] ? part : ""} lit={lit} />}
      {tab === "rules" && <Rules g={g} rules={rules} />}
      {tab === "machines" && <MachineNames g={g} lit={lit} />}
      {tab === "sources" && <SourcesCard g={g} machineList={machineList} />}
    </>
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
  const alerts = rows.filter(isAlert), bad = alerts.filter((r) => r.tone === "bad").length;
  const synced = !g.resolver && (!!sync || Object.keys(g.servers).length > 1);
  return (
    <div className="flex flex-col gap-4 py-4">
      <PageHead icon={NetworkIcon} title={tx("DNS")} tags={<HeadTags sources={[tools]} at={snap.data.generated} />}
        actions={<>{admin && <ConnectorsLink types={DNS_CONNECTORS} />}{view === "servers" && <PeriodSwitch value={hours} onChange={setHours} />}</>} />
      {view === "servers" && <>
        <Figures g={g} fig={fig} todo={{ bad, warn: alerts.length - bad }} st={st} last={last} stamp={String(at ?? "")} hours={hours} />
        {alerts.length > 0 && <Todo rows={rows} />}
        <Anchor id="servers" lit={lit}><div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Object.entries(g.servers).map(([ip, v]) => <ServerCard key={ip} ip={ip} v={v} sync={sync} admin={admin} />)}
          {synced && <SyncCard g={g} st={st} last={last} content={content} diffCount={diff.length} />}
        </div></Anchor>
      </>}
      {(view === "domains" || view === "watch") && <Domains g={g} rows={rows} cloud={zones.length > 0} lit={lit} />}
      {(view === "records" || view === "all") && <RecordsPage g={g} machineList={snap.data.machine_list} part={route.split("/")[2] ?? ""} lit={lit} />}
    </div>
  );
}
