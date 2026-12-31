// Réseau : statistiques du scan de MynetworK (compteurs, adresses hors ligne, pires latences) et volume de données par client.
// Les compteurs viennent de MynetworK quand il les donne (0.11.2+), sinon ils sont comptés d'après son inventaire ; le volume par client
// n'apparaît qu'avec sa route top-traffic (0.11.2+). Lecture seule, relue toutes les 30 s.
import { StatTile } from "../components/StatTile";
import { Activity, CircleOff, Radar, Timer } from "lucide-react";
import { useCallback, useState } from "react";
import { read } from "../api";
import { ChipButton, Dim, SortTh, type ColumnSort, type Tone } from "../components/ui";
import { useSort } from "../lib/filter";
import { bytes, dateTime, hm, ipKey, rate } from "../lib/format";
import { tx } from "../lib/i18n";
import { pingText, pingTone } from "../lib/ping";
import { usePoll } from "../lib/polling";

type Mode = "live" | "today" | "alltime";
interface Row { ip: string; name: string | null; ping_ms: number | null; last: string | null }
interface Traffic { name: string | null; ip: string | null; mac: string | null; vendor: string | null; rx: number | null; tx: number | null; total: number | null; unit: "rate" | "volume" }
interface StatsDoc {
  scan: { counters: { total: number; online: number; offline: number; unknown: number; last_scan?: string | number | null; source: string }; offline: Row[]; worst_latency: Row[] } | null;
  traffic: { mode: Mode; items: Traffic[] } | null;
  at: number; error: string;
}

const NO_TRAFFIC: Traffic[] = [];
const MODES: [Mode, string][] = [["live", tx("En direct")], ["today", tx("Aujourd'hui")], ["alltime", tx("Depuis toujours")]];

/** The time of an address' last reading, else the time we read MynetworK's inventory */
const readTime = (when: number | string | null | undefined, doc: { at: number } | null): string => {
  if (when) return dateTime(when);
  return doc ? `${tx("lu à")} ${hm(doc.at * 1000)}` : "-";
};

interface Col { k: string; label: string; className?: string }
const CELL = "px-3 py-1.5 align-baseline", RIGHT = "text-right tabular-nums";

/** An inner frame: icon and title strip (with room for a control on the right), then a striped table whose every column sorts */
function Panel({ icon: Icon, title, cols, sort, control, empty, children }: Readonly<{ icon: typeof Radar; title: string; cols: Col[]; sort: ColumnSort; control?: React.ReactNode; empty: string; children: React.ReactNode[] }>) {
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border-2 border-line bg-bg2/30">{/* as tall as its list: nothing scrolls inside */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-bg px-3 py-2">
        <Icon size={15} className="text-link" aria-hidden />
        <h4 className="text-xs font-bold uppercase tracking-wider text-muted">{title}</h4>
        {control && <div className="ml-auto">{control}</div>}
      </div>
      {children.length ? (
        <table className="w-full table-fixed border-collapse text-sm">
          <thead>
            <tr className="border-b border-line/60 bg-bg/60 text-left text-[11px] text-dim">
              {cols.map((c) => <SortTh key={c.k} k={c.k} sort={sort} className={`whitespace-nowrap px-3 py-1 font-semibold tracking-wide ${c.className ?? ""}`}>{c.label}</SortTh>)}
            </tr>
          </thead>
          <tbody className="[&>tr:nth-child(even)]:bg-bg/50">{children}</tbody>
        </table>
      ) : <p className="px-3 py-3 text-sm text-dim">{empty}</p>}
    </div>
  );
}

const PING_COLOR: Partial<Record<Tone, string>> = { warn: "text-warn", bad: "text-bad" };   // the worst ones only: a list of latencies all in green would say nothing
const timeKey = (when: string | null): number => (when ? new Date(when).getTime() || 0 : 0);
const rowKey = (r: Row, k: string): string | number => {
  switch (k) {
    case "name": return r.name?.toLowerCase() ?? "\uffff";   // no name last
    case "last": return timeKey(r.last);
    case "ping": return r.ping_ms ?? -1;
    default: return ipKey(r.ip);
  }
};
const clientName = (t: Traffic): string => t.name ?? t.ip ?? "-";
const trafficKey = (t: Traffic, k: string): string | number => {
  switch (k) {
    case "rx": return t.rx ?? -1;
    case "tx": return t.tx ?? -1;
    case "total": return t.total ?? -1;
    default: return clientName(t).toLowerCase();
  }
};

const ADDRESS: Col = { k: "ip", label: tx("Adresse") }, NAME: Col = { k: "name", label: tx("Nom") };
const OFFLINE_COLS: Col[] = [ADDRESS, NAME, { k: "last", label: tx("Dernier relevé"), className: "w-36 text-right" }];
const LATENCY_COLS: Col[] = [ADDRESS, NAME, { k: "last", label: tx("Relevé"), className: "w-28 text-right" }, { k: "ping", label: tx("Latence"), className: "w-24 text-right" }];
const TRAFFIC_COLS: Col[] = [{ k: "name", label: tx("Client") }, { k: "rx", label: tx("Reçu"), className: "w-24 text-right" }, { k: "tx", label: tx("Envoyé"), className: "w-24 text-right" }, { k: "total", label: tx("Total"), className: "w-24 text-right" }];

function AddressCells({ r }: Readonly<{ r: Row }>) {
  return <><td className={`${CELL} truncate font-mono text-xs`} title={r.ip}>{r.ip}</td><td className={`${CELL} truncate text-muted`} title={r.name ?? undefined}>{r.name ?? "-"}</td></>;
}

export function OfflinePanel({ rows }: Readonly<{ rows: Row[] }>) {
  const { sorted, ...sort } = useSort(rows, rowKey, "ip");
  return (
    <Panel icon={CircleOff} title={tx("Adresses hors ligne")} empty={tx("Aucune.")} cols={OFFLINE_COLS} sort={sort}>
      {sorted.map((r) => (
        <tr key={r.ip}>
          <AddressCells r={r} />
          <td className={`${CELL} ${RIGHT} whitespace-nowrap text-xs text-dim`} title={tx("Dernier relevé de cette adresse")}>{r.last ? dateTime(r.last) : "-"}</td>
        </tr>
      ))}
    </Panel>
  );
}

export function LatencyPanel({ rows, lastScan, doc }: Readonly<{ rows: Row[]; lastScan?: string | number | null; doc: { at: number } | null }>) {
  const { sorted, ...sort } = useSort(rows, rowKey, "ping", false);
  return (
    <Panel icon={Timer} title={tx("Pires latences")} empty={tx("Aucune mesure.")} cols={LATENCY_COLS} sort={sort}>
      {sorted.map((r) => {
        const when = r.last ?? lastScan;   // MynetworK 0.11.1 gives no time per address: the time we read its inventory stands in
        return (
          <tr key={r.ip}>
            <AddressCells r={r} />
            <td className={`${CELL} ${RIGHT} whitespace-nowrap text-xs text-dim`} title={when ? tx("Dernier relevé de cette adresse") : tx("Heure de notre lecture de l'inventaire de MynetworK (il ne donne pas celle de la mesure)")}>{readTime(when, doc)}</td>
            <td className={`${CELL} ${RIGHT} whitespace-nowrap font-bold ${PING_COLOR[pingTone(r.ping_ms)] ?? ""}`}>{pingText(r.ping_ms)}</td>
          </tr>
        );
      })}
    </Panel>
  );
}

/** The clients by volume: name over address, then the two directions and the total (rates in bits, volumes in bytes) */
export function TrafficPanel({ items, empty, control }: Readonly<{ items: Traffic[]; empty: string; control?: React.ReactNode }>) {
  const { sorted, ...sort } = useSort(items, trafficKey, "total", false);
  return (
    <Panel icon={Activity} title={tx("Volume par client")} empty={empty} control={control} cols={TRAFFIC_COLS} sort={sort}>
      {sorted.map((t) => {
        const fmt = t.unit === "rate" ? rate : bytes;   // live: a speed in bits per second ; today, all time: a volume in bytes
        const shown = (n: number | null) => (n == null ? "-" : fmt(n));
        return (
          <tr key={`${t.mac ?? ""}${t.ip ?? ""}${t.name ?? ""}`}>
            <td className={CELL} title={t.vendor ?? undefined}><span className="block truncate">{clientName(t)}</span>{t.ip && t.name && <span className="block truncate font-mono text-xs text-dim">{t.ip}</span>}</td>
            <td className={`${CELL} ${RIGHT} whitespace-nowrap text-xs text-muted`} title={tx("Reçu (téléchargement)")}>{shown(t.rx)}</td>
            <td className={`${CELL} ${RIGHT} whitespace-nowrap text-xs text-muted`} title={tx("Envoyé")}>{shown(t.tx)}</td>
            <td className={`${CELL} ${RIGHT} whitespace-nowrap font-bold`}>{shown(t.total)}</td>
          </tr>
        );
      })}
    </Panel>
  );
}

function ModeButtons({ mode, setMode }: Readonly<{ mode: Mode; setMode: (m: Mode) => void }>) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {MODES.map(([m, label]) => (
        <ChipButton key={m} on={mode === m} label={label} onClick={() => setMode(m)} />
      ))}
    </div>
  );
}

export function NetworkScanStats() {
  const [mode, setMode] = useState<Mode>("live"), [doc, setDoc] = useState<StatsDoc | null>(null);
  const load = useCallback(() => { read<StatsDoc>(`network/stats?traffic=${mode}`).then(setDoc).catch(() => undefined); }, [mode]);
  usePoll(load, mode === "live" ? 20_000 : 30_000);   // the live volume follows the traffic; the rest hardly moves
  const scan = doc?.scan;
  if (!scan) return null;   // no MynetworK (or not readable): nothing to show
  const c = scan?.counters;
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-line/60 bg-bg px-4 py-3">
        <h3 className="font-bold">{tx("Scan du réseau")}</h3>
        {c && <Dim>{c.source === "mynetwork" ? tx("compteurs de MynetworK") : tx("comptés d'après l'inventaire de MynetworK")}</Dim>}
        {c?.last_scan && <Dim>· {tx("dernier scan")} {dateTime(c.last_scan)}</Dim>}
      </div>
      {c && <><div className="flex gap-2.5 overflow-x-auto p-4">
        <StatTile n={c.total} label={tx("adresses vues")} />
        <StatTile n={c.online} label={tx("en ligne")} tone="ok" />
        <StatTile n={c.offline} label={tx("hors ligne")} tone={c.offline ? "warn" : undefined} />
        <StatTile n={c.unknown} label={tx("inconnues")} />
      </div>
      <div className="grid items-start gap-3 px-4 pb-4 lg:grid-cols-3">
        <OfflinePanel rows={scan.offline} />
        <LatencyPanel rows={scan.worst_latency} lastScan={c.last_scan} doc={doc} />
        <TrafficPanel items={doc?.traffic?.items ?? NO_TRAFFIC} empty={doc?.traffic ? tx("Aucun trafic.") : tx("Disponible avec MynetworK 0.11.2 ou plus.")} control={<ModeButtons mode={mode} setMode={setMode} />} />
      </div></>}
    </section>
  );
}
