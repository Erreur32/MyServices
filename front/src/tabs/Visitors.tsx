// « Web traffic › Visitors »: the people Rybbit and Umami count on each site, beside the requests its Nginx Proxy Manager received (robots
// included). A click on a site tells what its visits are made of. The 24 hours of the last collection show at once, the rest is read on opening.
import { Users } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { read, type Snapshot } from "../api";
import { DetailSection } from "../components/DetailSection";
import { HeadTags } from "../components/HeadTags";
import { useListFilters } from "../components/ListFilters";
import { PageFrame, type Issue } from "../components/PageFrame";
import { ConnectorsLink, PageHead } from "../components/PageHead";
import { SiteIcon } from "../components/SiteIcon";
import { StatTile } from "../components/StatTile";
import { Badge, Card, ChipButton, Dim, Empty, Loading, TableCard } from "../components/ui";
import { countryName } from "../lib/cloudflare";
import { useFilter, useSort, type Facet } from "../lib/filter";
import { LOCALE, plural, tx } from "../lib/i18n";
import { serverText } from "../lib/serverText";
import { bareDomain, collectedSites, distinctSites, hasVisitors, requestsBySite, linkedTools, siteId, sumBefore, sumOf, toolName, totalCurve, trend, untracked, VISIT_PERIODS,
  type Breakdown, type VisitorsAnswer, type VisitorSite, type VisitPeriod, type VisitPoint } from "../lib/visitors";
import type { WebMachine } from "../lib/webTraffic";
import type { HostOf } from "./Traffic";

const int = (n: number): string => n.toLocaleString();
const PERIOD: Record<VisitPeriod, string> = { "24h": tx("24 h"), "7d": tx("7 j"), "30d": tx("30 j") };
const BEFORE: Record<VisitPeriod, string> = { "24h": tx("sur les 24 h d'avant"), "7d": tx("sur les 7 jours d'avant"), "30d": tx("sur les 30 jours d'avant") };
const DEVICES: Record<string, string> = { desktop: tx("Ordinateur"), laptop: tx("Portable"), mobile: tx("Téléphone"), tablet: tx("Tablette") };
const PARTS: { key: keyof Breakdown; title: string; name: (n: string) => string }[] = [
  { key: "pages", title: tx("Pages les plus vues"), name: (n) => n || "-" },
  { key: "sources", title: tx("D'où ils viennent"), name: (n) => n || tx("Accès direct") },
  { key: "countries", title: tx("Pays"), name: (n) => (n ? countryName(n) : tx("Inconnu")) },
  { key: "devices", title: tx("Appareils"), name: (n) => DEVICES[n.toLowerCase()] ?? (n || tx("Inconnu")) },
];

const signed = (pct: number): string => `${pct > 0 ? "+" : ""}${pct} %`;
const lasting = (s: number): string => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}`);

/** An answer of the server, read again when `key` changes (the site, the period, a new collection), and the reason when it failed; the last
 *  good answer stays while the next one comes */
function useRead<T>(path: string | null, key: string): { value: T | null; error: string } {
  const [got, setGot] = useState<{ path: string; value: T | null; error: string }>({ path: "", value: null, error: "" });
  useEffect(() => {
    if (!path) return;
    let live = true;
    read<T>(path).then((value) => live && setGot({ path, value, error: "" }), (e: Error) => live && setGot({ path, value: null, error: serverText(e.message) }));
    return () => { live = false; };
  }, [path, key]);
  return got.path === path ? got : { value: null, error: "" };
}

/** One bar per hour (24 h) or per day, every site together */
function Curve({ points, period }: Readonly<{ points: VisitPoint[]; period: VisitPeriod }>) {
  const hourly = period === "24h", max = Math.max(1, ...points.map((p) => p.n));
  const day = (t: number) => new Date(t * 1000).toLocaleDateString(LOCALE, { day: "numeric", month: "short", timeZone: "UTC" });   // the days are cut in UTC, as asked to the tools
  const when = (t: number) => (hourly ? new Date(t * 1000).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }) : day(t));
  const title = hourly ? tx("Visiteurs par heure") : tx("Visiteurs par jour");
  return (
    <Card>
      <h2>{title}</h2>
      <div className="flex h-36 items-end gap-0.5" role="img" aria-label={title}>
        {points.map((p, i) => (
          <span key={p.t} title={`${when(p.t)} : ${plural(p.n, "visiteur", "visiteurs")}`}
            className={`flex-1 rounded-sm bg-link/60 ${i === points.length - 1 ? "opacity-50" : ""}`} style={{ height: `${Math.max(2, (p.n / max) * 100)}%` }} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] uppercase tracking-wide text-dim"><span>{hourly ? tx("il y a 24 h") : day(points[0].t)}</span><span>{tx("max {0}", int(max))}</span><span>{tx("maintenant")}</span></div>
    </Card>
  );
}

/** What the visits of a site are made of: pages, sources, countries, devices */
function SiteDetail({ site, period, at }: Readonly<{ site: VisitorSite; period: VisitPeriod; at: string }>) {
  const q = new URLSearchParams({ connector: site.connector, name: site.instance, site: site.id, period });
  const { value, error } = useRead<Breakdown>(`visitors/site?${q}`, at);
  return (
    <Card>
      <h2>{tx("Détail de {0}", site.domain ?? site.name)} <Badge tone="off">{toolName(site.connector)}</Badge> <Badge tone="off">{PERIOD[period]}</Badge></h2>
      {value ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {PARTS.map((p) => (
            <DetailSection key={p.key} title={p.title} tone="link">
              {value[p.key].length ? (
                <ul className="flex flex-col gap-1.5">
                  {value[p.key].map((l) => (
                    <li key={l.name} className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate" title={p.name(l.name)}>{p.name(l.name)}</span><b className="tabular-nums">{int(l.count)}</b></li>
                  ))}
                </ul>
              ) : <Dim>{tx("Aucune visite sur la période.")}</Dim>}
            </DetailSection>
          ))}
        </div>
      ) : <Loading error={error} />}
    </Card>
  );
}

interface Line extends VisitorSite { requests: number | null }
const TOOL_FACET: Facet<Line>[] = [{ key: "tool", label: tx("Outil"), get: (r) => r.connector, name: toolName }];
const siteText = (r: Line): string => `${r.name} ${r.domain ?? ""}`;
/** What a column sorts on; an unknown figure goes under every known one */
const siteKey = (r: Line, k: string): string | number => {
  if (k === "site") return (r.domain ?? r.name).toLowerCase();
  if (k === "tool") return toolName(r.connector);
  if (k === "trend") return trend(r.visitors, r.before) ?? -101;
  return r[k as "now" | "visitors" | "pageviews" | "bounce" | "duration" | "requests"] ?? -1;
};

function Trend({ r }: Readonly<{ r: Line }>) {
  const pct = trend(r.visitors, r.before);
  if (pct == null) return <Dim>-</Dim>;
  return <span className={`tabular-nums ${pct > 0 ? "text-ok" : "text-muted"}`}>{signed(pct)}</span>;
}

const figure = (v: number | null | undefined, show: (n: number) => string = int): ReactNode => (v == null ? <Dim>-</Dim> : <span className="tabular-nums">{show(v)}</span>);

/** Every site, to search, filter by tool and sort; a click opens its detail */
function SitesTable({ rows, period, chosen, choose, hostOf, withRequests }: Readonly<{ rows: Line[]; period: VisitPeriod; chosen: string; choose: (id: string) => void; hostOf: HostOf; withRequests: boolean }>) {
  const f = useFilter(rows, TOOL_FACET, siteText), filters = useListFilters(f, { placeholder: tx("Chercher un site") });
  const { sorted, ...sort } = useSort(f.shown, siteKey, "visitors", false);
  const cells = (r: Line): ReactNode[] => {
    const id = siteId(r), domain = r.domain ?? r.name;
    return [
      <button key="s" type="button" onClick={() => choose(id)} aria-pressed={id === chosen} title={domain} className={`flex w-full min-w-0 items-center gap-2 text-left hover:text-link ${id === chosen ? "text-link" : ""}`}>
        <SiteIcon site={domain} host={hostOf(bareDomain(domain))} /><span className="min-w-0"><b className="block truncate font-semibold">{domain}</b>{r.name !== domain && <span className="block truncate text-xs text-dim">{r.name}</span>}</span>
      </button>,
      <Badge key="o" tone="off">{toolName(r.connector)}</Badge>,
      r.now ? <b key="n" className="tabular-nums text-ok">{int(r.now)}</b> : <Dim key="n">{r.now ?? "-"}</Dim>,
      <b key="v" className="tabular-nums">{int(r.visitors)}</b>,
      <Trend key="t" r={r} />,
      <span key="p">{figure(r.pageviews)}</span>,
      <span key="b">{figure(r.bounce, (n) => `${n} %`)}</span>,
      <span key="d" className="whitespace-nowrap">{figure(r.duration, lasting)}</span>,
      ...(withRequests ? [<span key="r">{figure(r.requests)}</span>] : []),
    ];
  };
  return (
    <TableCard title={tx("Sites")} tone="info" tableWidth="min-w-[1180px]" zebra sort={sort} tools={filters.tools} panel={filters.panel} empty={<Dim>{tx("Aucun site avec ces filtres.")}</Dim>}
      cols={[{ label: tx("Site"), k: "site", className: "w-[21%]" }, { label: tx("Outil"), k: "tool", className: "w-[8%]" }, { label: tx("En ce moment"), k: "now", className: "w-[12%]" }, { label: tx("Visiteurs"), k: "visitors", className: "w-[10%]" },
        { label: tx("Tendance"), k: "trend", className: "w-[10%]" }, { label: tx("Pages vues"), k: "pageviews", className: "w-[10%]" }, { label: tx("Rebond"), k: "bounce", className: "w-[8%]" }, { label: tx("Durée"), k: "duration", className: "w-[9%]" },
        ...(withRequests ? [{ label: tx("Requêtes 24 h"), k: "requests", className: "w-[12%]" }] : [])]}
      rows={sorted.map(cells)} rowKeys={sorted.map(siteId)}
      footer={tx("Tendance : {0}. Rebond : visites d'une seule page. Durée : moyenne d'une visite. Requêtes : tout ce que Nginx Proxy Manager a reçu sur 24 h, robots compris.", BEFORE[period])} />
  );
}

function Figures({ sites, period, requests }: Readonly<{ sites: VisitorSite[]; period: VisitPeriod; requests: number | null }>) {
  const visitors = sumOf(sites, "visitors"), views = sumOf(sites, "pageviews"), pct = trend(visitors, sumBefore(sites));
  const live = sites.some((s) => s.now != null), busy = sites.filter((s) => s.now).length;
  return (
    <>
      <StatTile n={live ? int(sumOf(sites, "now")) : "-"} label={tx("En ce moment")} sub={busy ? tx("sur {0}", plural(busy, "site", "sites")) : undefined} hint={tx("Visiteurs vus ces 5 dernières minutes")} />
      <StatTile n={int(visitors)} label={`${tx("Visiteurs")}, ${PERIOD[period]}`} sub={pct == null ? undefined : `${signed(pct)} ${BEFORE[period]}`} />
      <StatTile n={int(views)} label={`${tx("Pages vues")}, ${PERIOD[period]}`} sub={visitors ? tx("{0} par visiteur", (views / visitors).toLocaleString(LOCALE, { maximumFractionDigits: 1 })) : undefined} />
      {requests != null && <StatTile n={int(requests)} label={tx("Requêtes reçues, 24 h")} sub={tx("robots compris")} />}
    </>
  );
}

/** The sites without a visitor though they receive requests, then the tools that did not answer */
function issuesOf(silent: VisitorSite[], errors: VisitorsAnswer["errors"]): Issue[] {
  return [
    ...silent.map((s): Issue => ({ key: siteId(s), sev: "warn", title: s.domain ?? s.name, detail: tx("reçoit des requêtes, mais {0} ne voit aucun visiteur sur 24 h : script de suivi absent ?", toolName(s.connector)) })),
    ...errors.map((e): Issue => ({ key: `${e.connector}/${e.instance}`, sev: "warn", title: toolName(e.connector), detail: serverText(e.message), href: "#settings/connectors" })),
  ];
}

export function Visitors({ snap, machines, hostOf }: Readonly<{ snap: Snapshot; machines: WebMachine[]; hostOf: HostOf }>) {
  const [period, setPeriod] = useState<VisitPeriod>("24h"), [picked, setPicked] = useState("");
  const at = snap.data.generated, known = useMemo(() => collectedSites(snap), [snap]);
  const { value, error } = useRead<VisitorsAnswer>(hasVisitors(snap) ? `visitors?period=${period}` : null, at);
  const sites = value?.sites ?? (period === "24h" ? known : []);
  const requests = useMemo(() => requestsBySite(machines), [machines]);
  const rows = useMemo(() => sites.map((s): Line => ({ ...s, requests: requests(s) })), [sites, requests]);
  const once = distinctSites(sites), points = totalCurve(once);
  const best = [...sites].sort((a, b) => b.visitors - a.visitors)[0], open = sites.find((s) => siteId(s) === picked) ?? best;
  const periods = (
    <fieldset className="m-0 inline-flex min-w-0 gap-1.5 border-0 p-0">
      <legend className="sr-only">{tx("Période")}</legend>
      {VISIT_PERIODS.map((p) => <ChipButton key={p} on={p === period} label={PERIOD[p]} onClick={() => setPeriod(p)} />)}
    </fieldset>
  );
  const head = <PageHead icon={Users} title={tx("Visiteurs")} tags={<HeadTags counts={[plural(known.length || sites.length, "site", "sites")]} sources={linkedTools(snap)} at={at} />}
    actions={<>{snap.me.role === "admin" && <ConnectorsLink types={["rybbit", "umami"]} />}{periods}</>} />;
  if (!hasVisitors(snap)) return <PageFrame head={head}><Empty>{tx("Aucun outil de statistiques relié : ajoute Rybbit ou Umami dans Connecteurs.")}</Empty></PageFrame>;
  return (
    <PageFrame head={head} issues={issuesOf(untracked(known.length || period !== "24h" ? known : sites, requests), value?.errors ?? [])}
      figures={sites.length ? <Figures sites={once} period={period} requests={machines.length ? distinctSites(rows).reduce((n, s) => n + (requests(s) ?? 0), 0) : null} /> : undefined}>
      {!value && <Loading error={error} />}
      {points.length > 0 && <Curve points={points} period={period} />}
      {sites.length > 0 && <SitesTable rows={rows} period={period} chosen={open ? siteId(open) : ""} choose={setPicked} hostOf={hostOf} withRequests={machines.length > 0} />}
      {value && sites.length === 0 && !value.errors.length && <Empty>{tx("Aucun site suivi : ajoute un site dans Rybbit ou Umami.")}</Empty>}
      {value && open && <SiteDetail site={open} period={period} at={at} />}
    </PageFrame>
  );
}
