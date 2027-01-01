// Availability (#history/availability, and its second tab #history/figures), on the common page frame: how often each machine, service, domain and
// Uptime Kuma probe answered, read at each collection (availability.py, SQLite). One cell per quarter of an hour (24 h) or per day.
import { Activity, Boxes, Globe, Monitor, Power, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { read, type Snapshot } from "../api";
import { outageText, rootDomain, rowKind, type Outage, type RowKind } from "../lib/availability";
import { useFilter, useSort, type Facet, type Selected } from "../lib/filter";
import { dateTime, hm, longDay } from "../lib/format";
import { linkBtn } from "../lib/forms";
import { openUrl } from "../lib/status";
import { LANG, plural, tx } from "../lib/i18n";
import { useListFilters } from "../components/ListFilters";
import { PageFrame, type Issue } from "../components/PageFrame";
import { HeadTags } from "../components/HeadTags";
import { OutageWindow } from "../components/OutageWindow";
import { PageHead } from "../components/PageHead";
import { StatTile } from "../components/StatTile";
import { ChipButton, Dim, Empty, TableCard } from "../components/ui";

export interface Cell { t: number; pct: number | null; boot?: boolean; planned?: boolean }   // boot: the machine restarted in it (counted as up); planned: a stop said planned (not counted)
export interface Item { key: string; kind: "service" | "machine" | "kuma"; label: string | null; machine: string | null; target: string | null;
  uptime: number; samples: number; down: number; ms: number | null; last: { ts: number; up: boolean } | null; last_down?: number | null;
  outages?: number | null; down_s?: number; events?: Outage[];   // outages: null when only their total length is known
  restarts?: number; last_restart?: number | null; planned_now?: boolean; markable?: boolean; off?: boolean; cells: Cell[] }   // off: a machine often off, out of the averages
export interface Report { days: number; step: "hour" | "day"; items: Item[] }

const PERIODS: [number, string][] = [[1, tx("24 h")], [7, tx("7 jours")], [30, tx("30 jours")], [90, tx("90 jours")]];
const KIND: Record<RowKind, [string, typeof Globe, string]> = { machine: [tx("Machine"), Monitor, tx("Machines")], service: [tx("Service"), Boxes, tx("Services")], domain: [tx("Domaine"), Globe, tx("Domaines")], kuma: ["Uptime Kuma", Activity, "Uptime Kuma"] };
const KINDS = Object.keys(KIND) as RowKind[];
const STATES = { bad: tx("En panne maintenant"), low: tx("Sous 95 %"), warn: tx("De 95 à 99,9 %"), ok: tx("Sans souci"), off: tx("Souvent éteinte") };
type State = keyof typeof STATES;
const STATE_DOT: Record<State, "bad" | "warn" | "info" | "ok" | "off"> = { bad: "bad", low: "warn", warn: "info", ok: "ok", off: "off" };
const STALE = 6 * 3600;   // a last reading older than the freshest one by this much (s): the thing is no longer read (removed, paused)

/** The moment of the freshest reading of the report (s) */
const freshest = (items: Item[]): number => items.reduce((t, x) => Math.max(t, x.last?.ts ?? 0), 0);

/** Whether it answers now: null when it is no longer read, its last answer says nothing of today */
const answers = (x: Item, latest: number): boolean | null => (x.last && latest - x.last.ts < STALE ? x.last.up : null);

/** Where a row stands: not answering now, else by its availability over the period */
export function stateOf(x: Item, latest: number): State {
  if (x.off) return "off";
  if (answers(x, latest) === false && !x.planned_now) return "bad";
  if (x.uptime < 95) return "low";
  return x.uptime < 99.9 ? "warn" : "ok";
}
const NOW_COLOR = { true: "bg-ok", false: "bg-bad", null: "bg-dim" };
const lastSeen = (x: Item) => {
  if (!x.last) return "";
  return tx("dernier relevé {0} : {1}", dateTime(x.last.ts * 1000), x.last.up ? tx("répond") : tx("ne répond pas"));
};
const DAYS_KEY = "ms.availability.days", FILTERS_KEY = "ms.availability.filters";
/** The machines first; what the user picks after that is kept in this browser */
const FIRST_FILTERS: Selected = { kind: ["machine"] };
const savedFilters = (): Selected => {
  try {
    const got: unknown = JSON.parse(localStorage.getItem(FILTERS_KEY) ?? "null");
    return got && typeof got === "object" && Object.values(got).every(Array.isArray) ? got as Selected : FIRST_FILTERS;
  } catch { return FIRST_FILTERS; }
};

/** A cell where the machine restarted: grey, a restart is not an outage; one of a planned stop: blue */
const BOOT_COLOR = "bg-dim", PLANNED_COLOR = "bg-link/40";
const cellText = (c: Cell): string => {
  if (c.planned) return c.pct == null ? tx("arrêt prévu") : tx("{0}, arrêt prévu", pct(c.pct));
  if (c.pct == null) return tx("pas de relevé");
  return c.boot ? tx("{0}, redémarrage", pct(c.pct)) : pct(c.pct);
};

/** The colour of a cell in the list: a real outage shows first, then a planned stop, then a restart */
function stripColor(c: Cell): string {
  if (c.pct != null && c.pct < 100) return cellColor(c.pct);
  if (c.planned) return PLANNED_COLOR;
  return c.boot ? BOOT_COLOR : cellColor(c.pct);
}

export const cellColor = (p: number | null) => (p == null ? "bg-bg2" : p >= 100 ? "bg-ok" : p >= 95 ? "bg-ok/60" : p >= 80 ? "bg-warn" : "bg-bad");
export const pctTone = (p: number) => (p >= 99.9 ? "text-ok" : p >= 95 ? "text-warn" : "text-bad");
export const pct = (p: number) => `${p >= 99.995 ? "100" : p.toFixed(p >= 99 ? 2 : 1).replace(".", LANG === "fr" ? "," : ".")} %`;

function Strip({ cells, step }: Readonly<{ cells: Cell[]; step: Report["step"] }>) {
  return (
    <span className="flex h-5 min-w-[9rem] flex-1 items-stretch gap-px" aria-hidden>
      {cells.map((c) => (
        <span key={c.t} className={`flex-1 rounded-[2px] ${stripColor(c)}`}
          title={`${step === "hour" ? hm(c.t * 1000) : longDay(new Date(c.t * 1000))} : ${cellText(c)}`} />
      ))}
    </span>
  );
}

/** Colour of an availability in a figure */
export const tileTone = (p: number): "ok" | "warn" | "bad" => {
  if (p >= 99.9) return "ok";
  return p >= 95 ? "warn" : "bad";
};

/** Where Uptime Kuma opens, when it is one of the services */
const kumaUrl = (hosts: Snapshot["data"]["hosts"]): string | null => {
  const r = hosts.find((h) => h.app?.key === "uptime-kuma" && openUrl(h));
  return r ? openUrl(r) : null;
};

const nameOf = (x: Item): string => x.label || x.key;

/** What to look at, one line per kind: what does not answer now, what answered less than 95 % of the time */
export function availabilityIssues(items: Item[], open: (state: State) => void): Issue[] {
  const latest = freshest(items), inState = (s: State) => items.filter((x) => stateOf(x, latest) === s);
  const down = inState("bad"), low = inState("low"), out: Issue[] = [];
  if (down.length) out.push({ key: "down", sev: "bad", title: plural(down.length, "en panne maintenant", "en panne maintenant"), detail: down.map(nameOf).join(", "), open: () => open("bad") });
  if (low.length) out.push({ key: "low", sev: "warn", title: tx("{0} sous 95 % sur la période", low.length), detail: low.map((x) => `${nameOf(x)} (${pct(x.uptime)})`).join(", "), open: () => open("low") });
  return out;
}

/** The average of each kind over the period, then what is down now and what stayed low; each filters the list */
function Figures({ items, sel, show }: Readonly<{ items: Item[]; sel: Selected; show: (sel: Selected) => void }>) {
  const latest = freshest(items), count = (s: State) => items.filter((x) => stateOf(x, latest) === s).length, down = count("bad"), low = count("low");
  const alone = (key: string, value: string) => Object.keys(sel).length === 1 && sel[key]?.length === 1 && sel[key][0] === value;
  const avg = (k: RowKind) => {
    const l = items.filter((x) => rowKind(x) === k && !x.off), n = l.reduce((s, x) => s + x.samples, 0);
    return n ? (100 * l.reduce((s, x) => s + x.samples - x.down, 0)) / n : null;
  };
  return (
    <>
      {KINDS.map((k) => { const a = avg(k); return a == null ? null : <StatTile key={k} n={pct(a)} label={KIND[k][2]} tone={tileTone(a)} sub={tx("moyenne sur la période")} pressed={alone("kind", k)} onClick={() => show({ kind: [k] })} />; })}
      <StatTile n={down} label={STATES.bad} tone={down ? "bad" : "ok"} pressed={alone("state", "bad")} onClick={down ? () => show({ state: ["bad"] }) : undefined} />
      <StatTile n={low} label={STATES.low} tone={low ? "warn" : "ok"} sub={tx("sur la période")} pressed={alone("state", "low")} onClick={low ? () => show({ state: ["low"] }) : undefined} />
    </>
  );
}

const rowKey = (x: Item, k: string): string | number => {
  switch (k) {
    case "uptime": return x.uptime;
    case "down": return x.off ? -1 : x.down_s ?? 0;
    case "last": return x.off ? 0 : x.last_down ?? 0;
    default: return nameOf(x).toLowerCase();
  }
};

const LEGEND = [[100, tx("répond")], [85, tx("coupure courte")], [50, tx("en panne")], [null, tx("pas de relevé")]] as const;
function Legend() {
  const mark = (color: string, label: string) => <span key={label} className="inline-flex items-center gap-1.5"><i className={`h-2.5 w-2.5 rounded-[2px] ${color}`} aria-hidden />{label}</span>;
  return <span className="flex flex-wrap gap-3">{LEGEND.map(([v, l]) => mark(cellColor(v), l))}{mark(BOOT_COLOR, tx("redémarrage"))}{mark(PLANNED_COLOR, tx("arrêt prévu"))}</span>;
}

/** The rows, the lowest availability first until a column is picked */
function List({ rows, step, latest, filters, open }: Readonly<{ rows: Item[]; step: Report["step"]; latest: number; filters: ReturnType<typeof useListFilters>; open: (key: string) => void }>) {
  const { sorted, ...sort } = useSort(rows, rowKey, "uptime");
  const cells = (x: Item): ReactNode[] => {
    const [kind, Icon] = KIND[rowKind(x)], sub = [x.machine, x.target].filter(Boolean).join(" · "), now = `${answers(x, latest)}` as const;
    return [
      <span key="n" className="flex min-w-0 items-center gap-2">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${NOW_COLOR[now]}`} title={lastSeen(x)} />
        <span className="min-w-0 flex-1"><b className="block truncate font-semibold" title={nameOf(x)}>{nameOf(x)}</b><span className="block truncate text-xs text-dim" title={sub}>{sub}</span></span>
        <span title={kind} className="shrink-0 text-dim"><Icon size={14} aria-label={kind} /></span>
      </span>,
      x.off || !x.samples ? <Dim key="u">-</Dim> : <b key="u" className={`whitespace-nowrap font-mono tabular-nums ${pctTone(x.uptime)}`}>{pct(x.uptime)}</b>,
      <Outages key="d" x={x} open={() => open(x.key)} />,
      <span key="l" className="whitespace-nowrap text-xs tabular-nums text-muted">{x.last_down && !x.off ? dateTime(x.last_down * 1000) : <Dim>-</Dim>}</span>,
      <Strip key="s" cells={x.cells} step={step} />,
      <button key="o" type="button" className={linkBtn} onClick={() => open(x.key)} title={tx("Coupures et réglages de {0}", nameOf(x))} aria-label={tx("Coupures et réglages de {0}", nameOf(x))}><SlidersHorizontal size={14} aria-hidden /></button>,
    ];
  };
  return (
    <TableCard title={tx("Disponibilité")} tone="info" tableWidth="min-w-[960px]" zebra sort={sort} tools={filters.tools} panel={filters.panel} empty={<Dim>{tx("Rien pour ce filtre.")}</Dim>}
      cols={[{ label: tx("Nom"), k: "name", className: "w-[27%]" }, { label: tx("Dispo."), k: "uptime", className: "w-28" }, { label: tx("Coupures"), k: "down", className: "w-48" }, { label: tx("Dernière"), k: "last", className: "w-36" }, { label: step === "hour" ? tx("Par quart d'heure") : tx("Par jour") }, { label: "", className: "w-16" }]}
      rows={sorted.map(cells)} rowKeys={sorted.map((x) => x.key)} footer={<Legend />} />
  );
}

export function Availability({ snap, tabs, instead }: Readonly<{ snap: Snapshot; tabs: ReactNode; instead?: ReactNode }>) {
  const [days, setDays] = useState(() => { try { const v = Number(localStorage.getItem(DAYS_KEY)); return PERIODS.some(([d]) => d === v) ? v : 7; } catch { return 7; } });
  const [rep, setRep] = useState<Report | null>(null), [error, setError] = useState("");
  const load = useCallback(() => read<Report>(`availability?days=${days}`).then((r) => { setRep(r); setError(""); }).catch((e) => setError(String(e.message || e))), [days]);
  useEffect(() => { void load(); }, [load, snap.data.generated]);
  const pick = (d: number) => { setDays(d); try { localStorage.setItem(DAYS_KEY, String(d)); } catch { /* stockage refusé */ } };
  return <AvailabilityPage rep={rep?.days === days ? rep : null} error={error} at={snap.data.generated} tabs={tabs} instead={instead} admin={snap.me.role === "admin"} kuma={kumaUrl(snap.data.hosts)} reload={load} period={
    <fieldset className="m-0 inline-flex gap-1.5 border-0 p-0" aria-label={tx("Période")}>
      {PERIODS.map(([d, l]) => <ChipButton key={d} on={days === d} label={l} onClick={() => pick(d)} />)}
    </fieldset>} />;
}

/** The page once its report is read (null: not yet); `instead`: the content of the second tab, shown in place of the list */
export function AvailabilityPage({ rep, error = "", at, period, tabs, instead, admin = false, kuma = null, reload }: Readonly<{
  rep: Report | null; error?: string; at: string; period?: ReactNode; tabs?: ReactNode; instead?: ReactNode; admin?: boolean; kuma?: string | null; reload?: () => Promise<void>;
}>) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const items = useMemo(() => rep?.items ?? [], [rep]), latest = useMemo(() => freshest(items), [items]);
  const facets = useMemo((): Facet<Item>[] => [
    { key: "kind", label: tx("Voir"), get: rowKind, name: (v) => KIND[v as RowKind][2], order: KINDS },
    { key: "state", label: tx("État"), get: (x) => stateOf(x, latest), name: (v) => STATES[v as State], order: Object.keys(STATES), tone: (v) => STATE_DOT[v as State] },
    { key: "machine", label: tx("Machine"), get: (x) => x.machine || "" },
    { key: "domain", label: tx("Domaine"), get: (x) => rootDomain(x) },
  ], [latest]);
  const text = useCallback((x: Item) => [x.label, x.machine, x.target].join(" "), []);
  const [firstFilters] = useState(savedFilters);
  const f = useFilter(items, facets, text, firstFilters);
  useEffect(() => { try { localStorage.setItem(FILTERS_KEY, JSON.stringify(f.sel)); } catch { /* stockage refusé */ } }, [f.sel]);
  const show = (sel: Selected) => { f.setQuery(""); f.setSel(sel); if (instead) location.hash = "history/availability"; };   // a figure clicked on the other tab: back to the list
  const filters = useListFilters(f, { placeholder: tx("Nom, machine, adresse…"), menus: ["machine", "domain"] });
  let content = instead;
  if (!content && rep && items.length) content = <List rows={f.shown} step={rep.step} latest={latest} filters={filters} open={setOpenKey} />;
  else if (!content && rep) content = <Empty>{tx("Pas encore de relevé : la disponibilité se remplit à chaque collecte (toutes les 15 minutes par défaut).")}</Empty>;
  else if (!content && error) content = <Empty>{tx("Disponibilité illisible :")} {error}</Empty>;
  const opened = items.find((x) => x.key === openKey);
  return (
    <PageFrame head={<PageHead icon={Activity} title={tx("Disponibilité")} tags={<HeadTags at={at} />} actions={period} />} issues={availabilityIssues(items, (s) => show({ state: [s] }))}
      figures={items.length > 0 && <Figures items={items} sel={f.sel} show={show} />} tabs={tabs}>
      {content ?? <p className="py-8 text-muted">{tx("Chargement…")}</p>}
      {opened && <OutageWindow x={opened} name={nameOf(opened)} admin={admin} kuma={kuma} onClose={() => setOpenKey(null)} reload={reload} />}
    </PageFrame>
  );
}

/** The outages of a row: how many and how long in all, then its restarts apart; a click lists them */
function Outages({ x, open }: Readonly<{ x: Item; open: () => void }>) {
  if (x.off) return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-dim" title={tx("Ses arrêts ne comptent ni dans les moyennes ni dans les alertes")}><Power size={13} aria-hidden />{tx("souvent éteinte")}</span>;
  const n = x.restarts ?? 0, down = x.down > 0;
  if (!down && !n) return <Dim>{tx("aucune")}</Dim>;
  return (
    <button type="button" onClick={open} title={tx("Voir chaque coupure")} className="inline-flex items-center gap-2.5 whitespace-nowrap text-xs tabular-nums hover:brightness-125">
      {down ? <span className="text-bad">{outageText(x.outages, x.down_s ?? 0)}</span> : <Dim>{tx("aucune")}</Dim>}
      {n > 0 && <span className="inline-flex items-center gap-1 text-dim" title={plural(n, "redémarrage", "redémarrages")}><RotateCcw size={12} aria-hidden />{n}</span>}
    </button>
  );
}
