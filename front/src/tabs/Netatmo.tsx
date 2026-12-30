// « Domotique › Netatmo » (or Home Assistant when it is the only source), on the common brand page: the sensors room by room, their curves of
// the last 24 hours, the shutters and blinds, the heating. The figures of the house are on the Diagnostic.
import { Blinds, ChartLine, Cpu, Flame, Thermometer } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { read, type Snapshot } from "../api";
import { BrandPage } from "../components/BrandPage";
import { NameCell } from "../components/PageFrame";
import { SparkLine } from "../components/SparkLine";
import { Badge, Empty, GradientFill, TableCard } from "../components/ui";
import { co2Tone, house, houseIssues, houseSource, linePath, measures, moduleState, scaleOf, shutterState, type HouseTone, type Point } from "../lib/domotique";
import { useSort } from "../lib/filter";
import { dateTime } from "../lib/format";
import { LOCALE, tx } from "../lib/i18n";
import type { HouseCurves, HouseRead, NetatmoModule } from "../types";

const ANCHOR = ["start", "middle", "middle", "middle", "end"] as const;
const COLORS = ["#ff8d15", "#4aa8ff", "#c792ea", "#4cd07f", "#e8a33d", "#f06a6a", "#4acbd6", "#a3e635"];
const TONE_ORDER: HouseTone[] = ["bad", "warn", "ok"];
const TONE_TEXT: Record<HouseTone, string> = { ok: "", warn: "font-bold text-warn", bad: "font-bold text-bad" };

type Curves = Record<string, HouseCurves>;

/** The 24 hours of every sensor, read once when the page opens (the connector keeps them 10 minutes): through Home Assistant, from its own history */
function useCurves(sensors: NetatmoModule[]): Curves {
  const [all, setAll] = useState<Curves>({});
  const wanted = sensors.filter((m) => m.id && (m.source?.connector === "netatmo" || Object.keys(m.entities ?? {}).length > 0)), key = wanted.map((m) => m.id).join(",");
  useEffect(() => {
    let live = true;
    for (const m of wanted) {
      const q = new URLSearchParams({ connector: m.source?.connector ?? "", name: m.source?.name ?? "", module: m.id ?? "" });
      read<{ series: HouseCurves }>(`domotique/curves?${q}`).then((r) => live && setAll((x) => ({ ...x, [m.id ?? ""]: r.series })), () => undefined);
    }
    return () => { live = false; };
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps -- the ids tell when the devices change
  return all;
}

const hhmm = (t: number) => new Date(t * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** The curves worth a chart of their own: each on its own scale, in a column of the page grid */
const METRICS = [
  { key: "temperature", unit: "°", round: 2, title: () => tx("Températures sur 24 h"), note: () => tx("toutes les pièces, même échelle") },
  { key: "humidity", unit: " %", round: 10, title: () => tx("Humidité sur 24 h"), note: () => tx("confort entre 40 et 60 %") },
  { key: "co2", unit: " ppm", round: 200, title: () => tx("CO2 sur 24 h"), note: () => tx("à aérer au-dessus de 1 000") },
];

/** One measure of every sensor that has it on one scale: a coloured line each, a legend that switches a line on or off */
function Chart({ metric, sensors, curves, colors }: Readonly<{ metric: (typeof METRICS)[number]; sensors: NetatmoModule[]; curves: Curves; colors: Map<string, string> }>) {
  const lines = sensors.map((m) => ({ m, pts: (curves[m.id ?? ""]?.[metric.key] ?? []) as Point[] })).filter((l) => l.pts.length > 1);
  const [off, setOff] = useState<Set<string>>(new Set());
  const shown = lines.filter((l) => !off.has(l.m.id ?? ""));
  const sc = useMemo(() => scaleOf(shown.map((l) => l.pts), metric.round), [shown.map((l) => l.m.id).join(","), curves]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!lines.length) return null;
  const W = 560, H = 230, L = 42, R = 10, T = 10, B = 24, w = W - L - R, h = H - T - B;
  const step = sc ? metric.round * Math.max(1, Math.ceil((sc.hi - sc.lo) / metric.round / 5)) : 1;
  const ticks = sc ? Array.from({ length: Math.floor((sc.hi - sc.lo) / step) + 1 }, (_, i) => sc.lo + i * step) : [];
  const toggle = (id: string) => setOff((x) => {
    const n = new Set(x);
    if (!n.delete(id)) {
      n.add(id);
    }
    return n;
  });
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-card shadow-sm" aria-label={metric.title()}>
      <div className="flex items-baseline justify-between gap-3 border-b border-line/60 bg-bg px-4 py-3"><h3 className="font-bold">{metric.title()}</h3><span className="text-xs text-muted">{metric.note()}</span></div>
      <div className="flex flex-wrap gap-1.5 px-4 pt-3">
        {lines.map(({ m }) => {
          const id = m.id ?? "", on = !off.has(id);
          return (
            <button key={id} type="button" aria-pressed={on} onClick={() => toggle(id)} className={`inline-flex items-center gap-1.5 rounded-full border border-line bg-bg2 px-2 py-0.5 text-[11.5px] font-semibold ${on ? "" : "opacity-40"}`}>
              <i className="h-[3px] w-2.5 rounded-sm" style={{ background: colors.get(id) }} />{m.name}
            </button>
          );
        })}
      </div>
      <div className="px-3 py-3">
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={metric.title()}>
          {sc && ticks.map((v) => {
            const y = T + h - ((v - sc.lo) / (sc.hi - sc.lo)) * h;
            return <g key={v}><line x1={L} x2={W - R} y1={y} y2={y} className="stroke-line" /><text x={L - 6} y={y + 4} textAnchor="end" className="fill-muted font-mono text-[10px]">{v}{metric.unit.trim()}</text></g>;
          })}
          {sc && [0, 1, 2, 3, 4].map((i) => <text key={i} x={L + (i / 4) * w} y={H - 7} textAnchor={ANCHOR[i]} className="fill-muted font-mono text-[10px]">{hhmm(sc.t0 + (i / 4) * (sc.t1 - sc.t0))}</text>)}
          {sc && shown.map(({ m, pts }) => {
            const last = pts.at(-1) ?? pts[0], c = colors.get(m.id ?? "");
            return (
              <g key={m.id} transform={`translate(${L} ${T})`}>
                <path d={linePath(pts, sc, w, h)} fill="none" stroke={c} strokeWidth={2} strokeLinejoin="round" />
                <circle cx={((last[0] - sc.t0) / (sc.t1 - sc.t0 || 1)) * w} cy={h - ((last[1] - sc.lo) / (sc.hi - sc.lo)) * h} r={3.2} fill={c} />
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}

const keyOf = (m: NetatmoModule): string => m.id ?? m.name;
const numberOf = (m: NetatmoModule, key: string): number | null => (typeof m.values[key] === "number" ? m.values[key] : null);

/** What a column of the devices sorts on: the ones in trouble first, what is not measured last */
function moduleKey(m: NetatmoModule, k: string): string | number {
  if (k === "state") return TONE_ORDER.indexOf(moduleState(m).tone);
  if (k === "battery") return m.battery ?? 101;
  if (k === "room") return (m.room ?? "").toLowerCase();
  return k === "name" ? m.name.toLowerCase() : numberOf(m, k) ?? -999;
}

/** The state of a device, with its last signal when it no longer answers */
function State({ m }: Readonly<{ m: NetatmoModule }>) {
  const st = moduleState(m);
  return <Badge tone={st.tone} title={!m.reachable && m.last_seen ? tx("Dernier signal : {0}", dateTime(m.last_seen * 1000)) : undefined}>{st.label}</Badge>;
}

const battery = (m: NetatmoModule): string => (m.battery == null ? "-" : `${Math.round(m.battery)} %`);
const OWN_COLUMN = ["temperature", "humidity", "co2"];

function Sensors({ list, curves }: Readonly<{ list: NetatmoModule[]; curves: Curves }>) {
  const { sorted, ...sort } = useSort(list, moduleKey, "");
  const cells = (m: NetatmoModule): ReactNode[] => {
    const said = new Map(measures(m).map((x) => [x.key, x.value])), co2 = numberOf(m, "co2");
    return [
      <NameCell key="n" icon={Thermometer} name={m.name} sub={m.room} />,
      <b key="t" className="font-mono text-base tabular-nums">{said.get("temperature") ?? "-"}</b>,
      <SparkLine key="c" points={curves[m.id ?? ""]?.temperature} label={(lo, hi) => tx("{0} sur 24 h : de {1} à {2}", m.name, lo, hi)} />,
      said.get("humidity") ?? "-",
      <span key="o" className={co2 === null ? "" : TONE_TEXT[co2Tone(co2)]}>{said.get("co2") ?? "-"}</span>,
      <span key="r" className="text-xs text-muted">{measures(m).filter((x) => !OWN_COLUMN.includes(x.key)).map((x) => `${x.label} ${x.value}`).join(" · ") || "-"}</span>,
      battery(m), <State key="s" m={m} />,
    ];
  };
  return <TableCard title={tx("Pièce par pièce")} tone="info" zebra sort={sort} tableWidth="min-w-[960px]"
    cols={[{ label: tx("Capteur"), k: "name", className: "w-[18%]" }, { label: tx("Température"), k: "temperature", className: "w-32" }, { label: tx("Courbe 24 h") }, { label: tx("Humidité"), k: "humidity", className: "w-28" },
      { label: "CO2", k: "co2", className: "w-28" }, { label: tx("Autres mesures"), className: "w-[20%]" }, { label: tx("Pile"), k: "battery", className: "w-20" }, { label: tx("État"), k: "state", className: "w-28" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map(keyOf)} />;
}

/** Shutters and blinds: how far each one is open */
function Covers({ shutters, blinds }: Readonly<{ shutters: NetatmoModule[]; blinds: NetatmoModule[] }>) {
  const list = useMemo(() => [...shutters, ...blinds], [shutters, blinds]);
  const { sorted, ...sort } = useSort(list, moduleKey, "");
  const cells = (m: NetatmoModule): ReactNode[] => {
    const open = numberOf(m, "current_position");
    return [
      <NameCell key="n" icon={Blinds} name={m.name} />, blinds.includes(m) ? tx("Store extérieur") : tx("Volet roulant"), m.room || "-",
      <span key="p" className="flex items-center gap-3"><span className="block h-2 min-w-20 flex-1 overflow-hidden rounded-full bg-bg2">{open !== null && <GradientFill pct={open} />}</span><span className="w-32 whitespace-nowrap">{shutterState(m)}</span></span>,
      <State key="s" m={m} />,
    ];
  };
  return <TableCard title={tx("Volets et stores")} tone="info" zebra sort={sort} tableWidth="min-w-[720px]"
    cols={[{ label: tx("Nom"), k: "name", className: "w-[26%]" }, { label: tx("Type"), className: "w-36" }, { label: tx("Pièce"), k: "room", className: "w-40" }, { label: tx("Ouverture"), k: "current_position" }, { label: tx("État"), k: "state", className: "w-28" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map(keyOf)} />;
}

type HeatedRoom = HouseRead["rooms"][number];
const degrees = (v: number | null): string => (v == null ? "-" : `${v.toLocaleString(LOCALE, { maximumFractionDigits: 1 })}°`);
const gapOf = (r: HeatedRoom): number | null => (r.temperature == null || r.setpoint == null ? null : r.temperature - r.setpoint);

function heatingKey(r: HeatedRoom, k: string): string | number {
  if (k === "gap") return gapOf(r) ?? -999;
  return k === "temperature" || k === "setpoint" ? r[k] ?? -999 : r.name.toLowerCase();
}

function Heating({ rooms }: Readonly<{ rooms: HeatedRoom[] }>) {
  const { sorted, ...sort } = useSort(rooms, heatingKey, "");
  return <TableCard title={tx("Chauffage")} tone="info" zebra sort={sort}
    cols={[{ label: tx("Pièce"), k: "name" }, { label: tx("Température"), k: "temperature" }, { label: tx("Consigne"), k: "setpoint" }, { label: tx("Écart"), k: "gap" }]}
    rows={sorted.map((r) => [<NameCell key="n" icon={Flame} name={r.name} />, <b key="t" className="font-mono text-base tabular-nums">{degrees(r.temperature)}</b>, degrees(r.setpoint), degrees(gapOf(r))])} rowKeys={sorted.map((r) => r.name)} />;
}

function Others({ list }: Readonly<{ list: NetatmoModule[] }>) {
  const { sorted, ...sort } = useSort(list, moduleKey, "");
  return <TableCard title={tx("Autres appareils")} tone="info" zebra sort={sort}
    cols={[{ label: tx("Appareil"), k: "name" }, { label: tx("Pièce"), k: "room" }, { label: tx("Pile"), k: "battery" }, { label: tx("État"), k: "state" }]}
    rows={sorted.map((m) => [<NameCell key="n" icon={Cpu} name={m.name} />, m.room || "-", battery(m), <State key="s" m={m} />])} rowKeys={sorted.map(keyOf)} />;
}

export function Netatmo({ snap, part = "" }: Readonly<{ snap: Snapshot; part?: string }>) {
  const h = house(snap), curves = useCurves(h.sensors), src = houseSource(snap) ?? { name: "Netatmo", logo: "netatmo" };   // Home Assistant when it is the only source
  const colors = new Map(h.sensors.map((m, i) => [keyOf(m), COLORS[i % COLORS.length]]));
  const measured = METRICS.filter((mt) => h.sensors.some((m) => numberOf(m, mt.key) !== null));
  const covers = h.shutters.length + h.blinds.length;
  return (
    <BrandPage snap={snap} name={src.name} logo={src.logo} connector="netatmo" base="domotique/netatmo" part={part} issues={houseIssues(h)}
      devices={h.sensors.length + covers + h.others.length} cameras={h.cameras.length}
      tabs={[
        { id: "sensors", label: tx("Capteurs"), icon: Thermometer, n: h.sensors.length, body: () => <Sensors list={h.sensors} curves={curves} /> },
        { id: "curves", label: tx("Courbes sur 24 h"), icon: ChartLine, n: measured.length, body: () => (
          <div className="grid items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3">{measured.map((mt) => <Chart key={mt.key} metric={mt} sensors={h.sensors.filter((m) => numberOf(m, mt.key) !== null)} curves={curves} colors={colors} />)}</div>) },
        { id: "covers", label: tx("Volets et stores"), icon: Blinds, n: covers, body: () => <Covers shutters={h.shutters} blinds={h.blinds} /> },
        { id: "heating", label: tx("Chauffage"), icon: Flame, n: h.rooms.length, body: () => <Heating rooms={h.rooms} /> },
        { id: "others", label: tx("Autres appareils"), icon: Cpu, n: h.others.length, body: () => <Others list={h.others} /> },
      ]}
      empty={<Empty>{tx("Aucun appareil lu : relie le connecteur Netatmo ou Home Assistant dans Connecteurs.")}</Empty>} />
  );
}
