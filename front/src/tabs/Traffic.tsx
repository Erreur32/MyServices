// The Web traffic pages (Infrastructure), from the Nginx Proxy Manager logs each machine's agent or SSH reads, on the common page frame. Four
// sub-pages of the side menu: #traffic/overview (Diagnostic: what to look at, the figures, the requests per hour of each machine against its
// usual hour with its load beside, the limits of the alerts), visitors (people counted by Rybbit or Umami, in Visitors.tsx), sites, ips (the
// busiest addresses of the last hour).
import { Activity, Globe, SlidersHorizontal, Users } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import type { Snapshot } from "../api";
import { lastTwo } from "../lib/availability";
import { useFilter, useSort, type Facet } from "../lib/filter";
import { nameLink } from "../lib/forms";
import { plural, tx } from "../lib/i18n";
import { goTo, usePageView } from "../lib/route";
import { serverText } from "../lib/serverText";
import { kept, trafficFindings, type Finding } from "../lib/securityFindings";
import { bareDomain, collectedSites, distinctSites, hasVisitors, webFollowers, type Follower } from "../lib/visitors";
import { LOAD_DISK, loadReading, toLook, topIps, VERDICT_ORDER, webMachines, type SiteRow, type SiteVerdict, type WebMachine } from "../lib/webTraffic";
import type { ApacheDay, Host } from "../types";
import { DetailRow, DetailSection } from "../components/DetailSection";
import { FoldPanel } from "../components/FoldPanel";
import { HeadTags } from "../components/HeadTags";
import { useListFilters } from "../components/ListFilters";
import { PageFrame, type Issue } from "../components/PageFrame";
import { ConnectorsLink, PageHead } from "../components/PageHead";
import { SiteIcon } from "../components/SiteIcon";
import { StatTile } from "../components/StatTile";
import { Badge, Dim, Empty, TableCard } from "../components/ui";
import { Visitors } from "./Visitors";
import { int } from "../lib/format";

const VIEWS = ["overview", "visitors", "sites", "ips"] as const;
/** What the sub-pages of the NPM logs share: their head and what to look at */
interface Frame { head: ReactNode; issues: Issue[] }
export type HostOf = (site: string) => Host | undefined;

const VERDICT: Record<SiteVerdict, [string, "warn" | "off"]> = {
  diffuse: [tx("Aspiration diffuse"), "warn"], errors: [tx("Erreurs 5xx"), "warn"], usual: [tx("Habituel"), "off"],
};
const READING = {
  peak: [tx("Pic de trafic : plus de 3 fois l'heure habituelle"), "text-warn"],
  disk: [tx("Charge due au disque, pas au web : des copies ou sauvegardes tournent"), "text-muted"],
  high: [tx("Charge haute sans pic de trafic : regarder les processus de la machine"), "text-warn"],
  calm: [tx("Charge normale"), "text-ok"],
} as const;

/** 24 bars, one per hour up to the current one, and the dashed line of the usual hour */
function HourChart({ m }: Readonly<{ m: WebMachine }>) {
  const usual = m.web.usual ?? null, max = Math.max(1, usual ?? 0, ...m.hours), cur = Math.floor(m.web.at / 3600) * 3600;
  const hour = (i: number) => new Date((cur - (23 - i) * 3600) * 1000).getHours();
  return (
    <div className="min-w-0 flex-1">
      <div className="relative flex h-40 items-end gap-0.5" role="img" aria-label={tx("Requêtes par heure sur 24 h")}>
        {m.hours.map((n, i) => (
          <span key={`h${hour(i)}`} title={tx("{0} h : {1} requêtes", hour(i), int(n))}
            className={`flex-1 rounded-sm ${usual && n >= 3 * usual ? "bg-warn" : "bg-link/60"} ${i === 23 ? "opacity-50" : ""}`} style={{ height: `${Math.max(2, (n / max) * 100)}%` }} />
        ))}
        {usual != null && (
          <span className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-txt/50" style={{ bottom: `${(usual / max) * 100}%` }}>
            <span className="absolute -top-5 right-0 rounded bg-bg px-1 text-[11px] text-muted">{tx("habituel {0}/h", int(usual))}</span>
          </span>
        )}
      </div>
      <div className="mt-1 flex justify-between text-[10px] uppercase tracking-wide text-dim"><span>{tx("il y a 24 h")}</span><span>{tx("max {0}", int(max))}</span><span>{tx("maintenant")}</span></div>
    </div>
  );
}

interface SiteLine extends SiteRow { machine: string; domain: string; visitors: number | null }   // visitors: null = no analytics tool follows this site
type SiteKey = "site" | "domain" | "visitors" | "last" | "usual" | "total" | "ips" | "share" | "errors" | "look";
/** What a column of the sites sorts on */
const siteKey = (r: SiteLine, k: string): string | number => {
  if (k === "site") return r.site;
  if (k === "domain") return `${r.domain} ${r.site}`;   // the sites of a domain together, by name
  if (k === "look") return VERDICT_ORDER.indexOf(r.verdict) * 1e9 - r.total;   // to look at first, then the busiest
  return r[k as Exclude<SiteKey, "site" | "look">] ?? -1;
};

/** The last hour against the usual one: « +48 % », in orange from 3 times the usual */
function Delta({ r }: Readonly<{ r: SiteRow }>) {
  if (!r.usual) return null;
  const pct = Math.round(((r.last - r.usual) / r.usual) * 100);
  return <span className={`ml-1.5 text-[11px] ${pct >= 200 ? "font-semibold text-warn" : "text-dim"}`}>{pct > 0 ? "+" : ""}{pct} %</span>;
}

/** A share shown as a short bar beside its figure */
function Meter({ pct, hot }: Readonly<{ pct: number; hot: boolean }>) {
  return (
    <span className="inline-flex items-center justify-end gap-2">
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-line/60" aria-hidden><span className={`block h-full rounded-full ${hot ? "bg-warn" : "bg-link/50"}`} style={{ width: `${Math.min(100, pct)}%` }} /></span>
      <span className={hot ? "font-semibold text-warn" : ""}>{pct} %</span>
    </span>
  );
}

function VerdictCell({ r }: Readonly<{ r: SiteRow }>) {
  const [label, tone] = VERDICT[r.verdict];
  return <Badge tone={tone} title={r.verdict === "diffuse" ? tx("{0} IP à 50 à 400 requêtes chacune ; Fail2ban ne les voit pas", r.dip) : undefined}>{label}</Badge>;
}

const DOMAIN: Facet<SiteLine> = { key: "domain", label: tx("Domaine"), get: (r) => r.domain };
const LOOK: Facet<SiteLine> = { key: "look", label: tx("Seulement"), get: (r) => (toLook(r) ? "on" : ""), name: () => tx("À regarder"), tone: () => "warn" };
const SITE_FACETS: Facet<SiteLine>[] = [LOOK, DOMAIN, { key: "machine", label: tx("Machine"), get: (r) => r.machine }];
const ONE_MACHINE = [LOOK, DOMAIN];
const siteText = (r: SiteLine) => r.site;

/** Sites: every site the NPM of each machine serves, the ones to look at first, to search, filter and sort */
function Sites({ snap, frame, machines, hostOf }: Readonly<{ snap: Snapshot; frame: Frame; machines: WebMachine[]; hostOf: HostOf }>) {
  const counted = hasVisitors(snap);
  const rows = useMemo(() => {
    const people = new Map(distinctSites(collectedSites(snap)).map((s) => [bareDomain(s.domain ?? s.name), s.visitors]));
    return machines.flatMap((m) => m.sites.map((r): SiteLine => ({ ...r, machine: m.name, domain: lastTwo(r.site), visitors: people.get(bareDomain(r.site)) ?? null })));
  }, [machines, snap]);
  const several = machines.length > 1;
  const f = useFilter(rows, several ? SITE_FACETS : ONE_MACHINE, siteText), filters = useListFilters(f, { placeholder: tx("Chercher un site") });
  const { sorted, ...sort } = useSort(f.shown, siteKey, "look");
  const cells = (r: SiteLine): ReactNode[] => [
    <span key="s" className="flex min-w-0 items-center gap-2"><SiteIcon site={r.site} host={hostOf(r.site)} /><span className="min-w-0"><b className="block truncate font-semibold" title={r.site}>{r.site}</b>{several && <span className="block truncate text-xs text-dim">{r.machine}</span>}</span></span>,
    <span key="d" className="block truncate text-muted" title={r.domain}>{r.domain}</span>,
    <span key="l" className="whitespace-nowrap tabular-nums"><b>{int(r.last)}</b><Delta r={r} /></span>,
    <span key="u" className="tabular-nums text-muted">{r.usual == null ? "-" : int(r.usual)}</span>,
    <span key="t" className="tabular-nums text-muted">{int(r.total)}</span>,
    ...(counted ? [r.visitors == null ? <Dim key="w">-</Dim> : <b key="w" className="tabular-nums">{int(r.visitors)}</b>] : []),
    <span key="i" className="tabular-nums">{int(r.ips)}</span>,
    <Meter key="p" pct={r.share} hot={r.verdict === "diffuse"} />,
    r.errors ? <span key="e" className="tabular-nums text-warn">{int(r.errors)}</span> : <Dim key="e">0</Dim>,
    <VerdictCell key="v" r={r} />,
  ];
  return (
    <PageFrame head={frame.head} issues={frame.issues}>
      <TableCard title={tx("Sites")} tone="info" tableWidth={counted ? "min-w-[1400px]" : "min-w-[1260px]"} zebra sort={sort} tools={filters.tools} panel={filters.panel} empty={<Dim>{tx("Aucun site avec ces filtres.")}</Dim>}
        cols={[{ label: tx("Site"), k: "site", className: "w-[17%]" }, { label: tx("Domaine"), k: "domain", className: "w-[12%]" }, { label: tx("Dernière heure"), k: "last", className: "w-[12%]" }, { label: tx("Habituel"), k: "usual", className: "w-[9%]" }, { label: tx("24 h"), k: "total", className: "w-[7%]" },
          ...(counted ? [{ label: tx("Visiteurs"), k: "visitors", className: "w-[9%]" }] : []), { label: tx("IP 24 h"), k: "ips", className: "w-[8%]" },   // shares of the width: the columns spread evenly on a wide screen
          { label: tx("Part diffuse"), k: "share", className: "w-[11%]" }, { label: tx("5xx 24 h"), k: "errors", className: "w-[8%]" }, { label: tx("Verdict"), k: "look", className: "w-[12%]" }]}
        rows={sorted.map(cells)} rowKeys={sorted.map((r) => `${r.machine}/${r.site}`)}
        footer={tx("Habituel : moyenne par heure des jours d'avant. Part diffuse : requêtes venues d'IP qui restent sous les seuils de Fail2ban (50 à 400 par jour chacune).") + (counted ? ` ${tx("Visiteurs : personnes comptées sur 24 h par Rybbit ou Umami ; - : site non suivi.")}` : "")} />
    </PageFrame>
  );
}

function MachinePanel({ m }: Readonly<{ m: WebMachine }>) {
  const reading = READING[loadReading(m)];
  return (
    <FoldPanel id={`security.traffic.${m.id}`} icon={Activity} title={tx("Nginx Proxy Manager de {0}", m.name)} tone={m.web.rising ? "warn" : undefined}
      end={<Dim>{tx("{0}, toutes machines confondues · journaux lus par {1}", plural(m.sites.length, "site servi", "sites servis"), m.via === "agent" ? tx("l'agent") : "SSH")}</Dim>}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
        <HourChart m={m} />
        <div className="lg:w-72">
          <DetailSection title={tx("Machine du NPM : {0}", m.name)} tone={m.web.rising ? "warn" : "link"}>
            <DetailRow k={tx("Charge maintenant")}>{m.load == null ? <Dim>-</Dim> : <b>{m.load.toFixed(1)}</b>}<Dim>{tx("pour {0}", plural(m.ncpu, "cœur"))}</Dim></DetailRow>
            <DetailRow k={tx("Attente disque")}>{m.iowait == null ? <Dim>-</Dim> : <b className={m.iowait >= LOAD_DISK ? "text-warn" : ""}>{m.iowait} %</b>}</DetailRow>
            <DetailRow k={tx("Lecture")}><span className={reading[1]}>{reading[0]}</span></DetailRow>
          </DetailSection>
        </div>
      </div>
    </FoldPanel>
  );
}

type TopRow = ReturnType<typeof topIps>[number];
const topKey = (r: TopRow, k: string): string | number => (k === "n" ? r.n : r[k as "ip" | "site" | "machine"]);

/** Active addresses: the busiest ones of the last hour, every machine together */
function Addresses({ frame, machines, hostOf }: Readonly<{ frame: Frame; machines: WebMachine[]; hostOf: HostOf }>) {
  const rows = useMemo(() => topIps(machines), [machines]), several = machines.length > 1, max = Math.max(1, ...rows.map((r) => r.n));
  const { sorted, ...sort } = useSort(rows, topKey, "n", false);
  const cells = (r: TopRow): ReactNode[] => [
    <code key="i" className="block truncate font-mono text-[13px]" title={r.ip}>{r.ip}</code>,
    <span key="s" className="flex min-w-0 items-center gap-2"><SiteIcon site={r.site} host={hostOf(r.site)} /><span className="truncate" title={r.site}>{r.site}</span></span>,
    ...(several ? [<span key="m" className="block truncate text-muted">{r.machine}</span>] : []),
    <span key="n" className="flex items-center gap-2"><span className="h-1.5 w-20 overflow-hidden rounded-full bg-line/60" aria-hidden><span className="block h-full rounded-full bg-link/60" style={{ width: `${(100 * r.n) / max}%` }} /></span><b className="tabular-nums">{int(r.n)}</b></span>,
  ];
  return (
    <PageFrame head={frame.head} issues={frame.issues}>
      <TableCard title={tx("IP les plus actives, dernière heure")} tone="info" tableWidth="min-w-[620px]" zebra sort={sort} empty={<Dim>{tx("Aucune adresse lue sur la dernière heure.")}</Dim>}
        cols={[{ label: tx("Adresse"), k: "ip", className: "w-[30%]" }, { label: tx("Site"), k: "site" }, ...(several ? [{ label: tx("Machine"), k: "machine", className: "w-[18%]" }] : []), { label: tx("Requêtes"), k: "n", className: "w-52" }]}
        rows={sorted.map(cells)} rowKeys={sorted.map((r) => `${r.ip}/${r.site}/${r.machine}`)} />
    </PageFrame>
  );
}

const LIMITS: [string, string, boolean][] = [   // label, limit, sent as an alert (web_pic, aspiration) or shown on the page only
  [tx("Pic de trafic"), tx("3 fois l'heure habituelle et au moins 1 000 requêtes en une heure"), true],
  [tx("Aspiration diffuse"), tx("plus de 40 % des requêtes d'un site, venues d'au moins 30 IP à 50 à 400 requêtes chacune"), true],
  [tx("Erreurs 5xx"), tx("plus de 5 % d'au moins 50 requêtes sur 10 min"), false],
  [tx("Robots connus"), tx("comptés à part, hors de l'aspiration diffuse"), false],
  [tx("Charge haute"), tx("affichée à côté du trafic, jamais seule"), false],
];

function Limits() {
  return (
    <DetailSection icon={SlidersHorizontal} title={tx("Seuils des alertes")} tone="link" right={<a href="#settings/alerts/messages">{tx("Notifications")}</a>}>
      {LIMITS.map(([k, v, sent]) => (
        <DetailRow key={k} k={k}>
          <span className="min-w-0 flex-1">{v}</span>
          {sent ? <Badge tone="warn">{tx("Alerte envoyée")}</Badge> : <Badge tone="off">{tx("Page seulement")}</Badge>}
        </DetailRow>
      ))}
    </DetailSection>
  );
}

/** What a follower reads: its sites, and the people it counted */
function followed(f: Follower): string {
  if (f.sites == null) return tx("Sites connus à la prochaine lecture");
  const sites = f.name === "Cloudflare" ? plural(f.sites, "domaine", "domaines") : plural(f.sites, "site", "sites");
  return f.visitors == null ? sites : `${sites} · ${plural(f.visitors, "visiteur", "visiteurs")}, ${tx("24 h")}`;
}

/** Web tracking: the tools that follow the sites (Umami, Rybbit, Cloudflare) beside the NPM logs, each with its state and the way to its page */
function Tracking({ snap, machines }: Readonly<{ snap: Snapshot; machines: WebMachine[] }>) {
  const tools = webFollowers(snap);
  return (
    <DetailSection icon={Users} title={tx("Suivi web")} tone="link" right={snap.me.role === "admin" && <ConnectorsLink types={["rybbit", "umami", "cloudflare"]} />}>
      <DetailRow k="Nginx Proxy Manager"><a href="#traffic/sites" className={`${nameLink} min-w-0 flex-1`}>{plural(machines.reduce((n, m) => n + m.sites.length, 0), "site", "sites")}</a><Badge tone="ok">{tx("Actif")}</Badge></DetailRow>
      {tools.map((f) => (
        <DetailRow key={f.key} k={f.name}>
          <a href={f.href} className={`${nameLink} min-w-0 flex-1`}>{followed(f)}</a>
          {f.ok ? <Badge tone="ok">{tx("Actif")}</Badge> : <Badge tone="warn" title={serverText(f.message)}>{tx("Ne répond pas")}</Badge>}
        </DetailRow>
      ))}
      {!hasVisitors(snap) && <DetailRow k={tx("Visiteurs")}><Dim>{tx("Aucun outil de statistiques relié : ajoute Rybbit ou Umami dans Connecteurs.")}</Dim></DetailRow>}
    </DetailSection>
  );
}

/** What to look at, one line per kind of trouble (a peak, sites scraped, sites answering 5xx), with the way to the page that shows it (`here`: the one open) */
export function trafficIssues(findings: Finding[], here = ""): Issue[] {
  const by = new Map<string, Finding[]>();
  for (const f of findings) by.set(f.detail, [...(by.get(f.detail) ?? []), f]);
  return [...by].map(([detail, list]) => ({ key: detail, sev: list[0].sev, title: detail.charAt(0).toUpperCase() + detail.slice(1), detail: list.map((f) => f.title).join(", "), href: list[0].href === here ? undefined : list[0].href }));
}

const apacheKey = (r: ApacheDay, k: string): string | number => (k === "machine" ? r.machine.toLowerCase() : r[k as "requests" | "ips" | "s4xx" | "s5xx"]);

/** Apache's traffic of the day, as LogviewR counts it: a frame of its own, never added to the NPM figures (the same request may go through both) */
function Apache({ snap }: Readonly<{ snap: Snapshot }>) {
  const rows = (snap.data.security ?? []).filter((c) => c.ok && !c.stale).flatMap((c) => c.log_watch?.apache ?? []);
  const sort = useSort(rows, apacheKey, "requests", false);
  return (
    <TableCard zebra vivid title={tx("Apache, aujourd'hui (UTC)")} tone="info" sort={sort} note={tx("Lu par LogviewR dans les journaux d'Apache. À part du trafic de Nginx Proxy Manager, jamais additionné.")}
      cols={[{ label: tx("Machine"), k: "machine" }, { label: tx("Requêtes"), className: "w-32", k: "requests" }, { label: tx("IP distinctes"), className: "w-36", k: "ips" }, { label: "4xx", className: "w-24", k: "s4xx" }, { label: "5xx", className: "w-24", k: "s5xx" }]}
      rows={sort.sorted.map((r) => [<span key="m" className="flex min-w-0 items-center gap-2"><b className="truncate font-semibold" title={r.machine}>{r.machine}</b>{r.partial && <Badge tone="off">{tx("partiel")}</Badge>}</span>,
        ...[r.requests, r.ips, r.s4xx].map((n, i) => <span key={["r", "i", "4"][i]} className="tabular-nums">{int(n)}</span>),
        <span key="5" className={`tabular-nums ${r.s5xx ? "font-semibold text-bad" : "text-dim"}`}>{int(r.s5xx)}</span>])} />
  );
}

/** The figures of every machine together */
function Figures({ machines }: Readonly<{ machines: WebMachine[] }>) {
  const last = machines.reduce((n, m) => n + (m.web.last ?? 0), 0), ips = machines.reduce((n, m) => n + m.web.ips, 0);
  const usual = machines.every((m) => m.web.usual != null) ? machines.reduce((n, m) => n + (m.web.usual ?? 0), 0) : null;
  const scrapers = machines.reduce((n, m) => n + m.sites.filter((r) => r.verdict === "diffuse").reduce((a, r) => a + r.dip, 0), 0);
  return (
    <>
      <StatTile n={int(last)} label={tx("Requêtes, dernière heure")} tone={machines.some((m) => m.web.rising) ? "warn" : undefined} />
      <StatTile n={usual == null ? "-" : int(usual)} label={tx("Heure habituelle")} sub={usual == null ? tx("connue après 6 h d'historique") : undefined} />
      <StatTile n={int(ips)} onClick={goTo("traffic/ips")} label={tx("IP distinctes, 24 h")} />
      <StatTile n={int(scrapers)} onClick={goTo("traffic/sites")} label={tx("IP d'aspiration diffuse")} tone={scrapers ? "warn" : undefined} />
    </>
  );
}

export function Traffic({ snap, route }: Readonly<{ snap: Snapshot; route: string }>) {
  const view = usePageView(route, "traffic", VIEWS, "overview");
  const machines = useMemo(() => webMachines(snap.health), [snap.health]), hosts = snap.data.hosts;
  const byDomain = useMemo(() => new Map(hosts.flatMap((h) => h.domains.map((d): [string, Host] => [d.toLowerCase(), h]))), [hosts]);
  const hostOf: HostOf = (site) => byDomain.get(site.toLowerCase());
  const head = <PageHead icon={Activity} title={tx("Trafic web")} tags={<HeadTags counts={[plural(machines.length, "machine lue", "machines lues")]} at={snap.data.generated} />} />;
  if (view === "visitors") return <Visitors snap={snap} machines={machines} hostOf={hostOf} />;
  if (!machines.length) return <PageFrame head={head}><Empty>{tx("Aucun journal de Nginx Proxy Manager lu : il faut un agent Linux en version 11, ou l'accès SSH, sur la machine qui le fait tourner, avec Docker lisible par son compte.")}</Empty><Apache snap={snap} /></PageFrame>;
  const frame: Frame = { head, issues: trafficIssues(kept(snap, trafficFindings(snap)), `#traffic/${view}`) };
  if (view === "sites") return <Sites snap={snap} frame={frame} machines={machines} hostOf={hostOf} />;
  if (view === "ips") return <Addresses frame={frame} machines={machines} hostOf={hostOf} />;
  return (
    <PageFrame {...frame} figures={<Figures machines={machines} />}>
      {machines.map((m) => <MachinePanel key={m.id} m={m} />)}
      <Apache snap={snap} />
      <div className="grid items-start gap-4 xl:grid-cols-2"><Tracking snap={snap} machines={machines} /><Limits /></div>
      <p className="flex items-center gap-1.5 text-xs text-dim"><Globe size={12} aria-hidden />{tx("Lu dans les journaux de Nginx Proxy Manager de chaque machine, par son agent ou par SSH, toutes les 10 à 15 min.")}</p>
    </PageFrame>
  );
}
