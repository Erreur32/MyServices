// The cameras on « Domotique et caméras › Diagnostic »: their figures, one line per video service, then the last 24 h of the recorders.
import { BarChart3, Clock, ScanEye, Video as VideoIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { FamilyTable } from "../components/FamilyCards";
import { FoldPanel } from "../components/FoldPanel";
import { HeadTags } from "../components/HeadTags";
import { StatTile } from "../components/StatTile";
import { Dim, GradientFill } from "../components/ui";
import { bytes, hm } from "../lib/format";
import { plural, tx } from "../lib/i18n";
import { sinceText } from "../lib/last24h";
import { goTo } from "../lib/route";
import { SLOW_DETECTOR_MS, STORAGE_FULL, streamFigures, streamHourly, streamRecent, type CameraRow, type StreamCard, type StreamRole } from "../lib/video";

const ROLE: Record<StreamRole, string> = { nvr: tx("enregistreur"), relay: tx("relais"), live: tx("direct"), other: tx("autre") };

/** The line under the title of a page: its counts, the video services read, the ones that are not */
export function VideoTags({ cards, counts, at }: Readonly<{ cards: StreamCard[]; counts: string[]; at: string }>) {
  const read = [...new Set(cards.filter((c) => !c.unread && c.conn?.ok).map((c) => c.conn!.label))];
  return <HeadTags counts={counts} sources={read} others={[...new Set(cards.filter((c) => c.unread).map((c) => c.title))]} at={at} />;
}

const barColor = (n: number, peak: boolean): string => {
  if (n === 0) return "bg-line";
  return peak ? "bg-warn" : "bg-link";
};

function HourlyPanel({ hourly, peak, hourOf }: Readonly<{ hourly: number[]; peak: number; hourOf: (i: number) => number }>) {
  return (
    <Panel icon={BarChart3} title={tx("Événements des 24 dernières heures")} aside={tx("par heure")}>
      <div className="grid h-28 grid-cols-[repeat(24,minmax(0,1fr))] items-end gap-[3px] border-b border-line" role="img" aria-label={tx("Histogramme des événements par heure")}>
        {hourly.map((n, i) => <i key={hourOf(i)} title={tx("{0} h : {1}", hourOf(i), plural(n, "événement"))} className={`block min-h-[2px] rounded-t-sm ${barColor(n, i === peak)}`} style={{ height: `${Math.max(2, (100 * n) / Math.max(1, hourly[peak]))}%` }} />)}
      </div>
      <div className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-[3px] text-center text-[10px] tabular-nums text-dim" aria-hidden>
        {hourly.map((_, i) => <span key={hourOf(i)} className={i % 4 === 0 ? "" : "invisible"}>{hourOf(i)}</span>)}
      </div>
    </Panel>
  );
}

function ObjectsPanel({ labels }: Readonly<{ labels: [string, number][] }>) {
  const top = labels[0][1];
  return (
    <Panel icon={ScanEye} title={tx("Objets détectés")} aside="24 h">
      <ul className="flex flex-col gap-2">
        {labels.slice(0, 6).map(([k, n]) => (
          <li key={k} className="grid grid-cols-[5.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-sm">
            <span className="truncate">{k}</span><span className="h-2 overflow-hidden rounded-full bg-bg2"><GradientFill pct={(100 * n) / top} /></span><span className="text-right font-mono text-xs tabular-nums">{n}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function RecentPanel({ recent }: Readonly<{ recent: ReturnType<typeof streamRecent> }>) {
  return (
    <Panel icon={Clock} title={tx("Derniers événements")} aside={tx("les {0} plus récents", recent.length)}>
      <ul className="flex flex-col gap-1.5 text-sm">
        {recent.map((e) => <li key={`${e.t}/${e.camera}/${e.label}`} className="grid grid-cols-[3.2rem_minmax(0,1fr)] gap-2"><time className="font-mono text-xs text-dim">{hm(e.t * 1000)}</time><span className="truncate">{e.label} · <b>{e.camera}</b></span></li>)}
      </ul>
      <Dim>{tx("Les images ne sont pas gardées : seuls l'objet, la caméra et l'heure sont montrés.")}</Dim>
    </Panel>
  );
}

/** A block of the Diagnostic in the same frame as the Services page (dark header strip with icon and title, a note or link on its right) */
function Panel({ icon, title, aside, children }: Readonly<{ icon: LucideIcon; title: string; aside?: ReactNode; children: ReactNode }>) {
  return (
    <div className="min-w-0">
      <FoldPanel id="stream-overview" icon={icon} title={title} pinned extra={aside && <span className="ml-auto text-xs font-normal text-dim">{aside}</span>}>
        <div className="flex flex-col gap-2.5">{children}</div>
      </FoldPanel>
    </div>
  );
}

/** The line under the filming tile: how many are silent */
const filmingSub = (silent: number): string => (silent ? plural(silent, "muette") : tx("toutes"));

/** What a service holds, in one line: only what was read */
function contentText(c: StreamCard): string {
  const s = c.conn?.stream;
  if (c.unread || !s) return tx("non lu");
  const out: string[] = [];
  if (s.cameras) out.push(tx("{0} caméras actives sur {1}", s.cameras.filter((x) => x.up !== false).length, s.cameras.length));
  if (s.events != null) out.push(tx("{0} événements en 24 h", s.events));
  if (s.storage?.total) out.push(tx("{0} sur {1}", bytes(s.storage.used), bytes(s.storage.total)));
  if (s.streams) out.push(tx("{0} flux prêts sur {1}", s.streams.filter((x) => x.ready !== false).length, s.streams.length), plural(s.streams.reduce((t, x) => t + x.readers, 0), "lecteur"));
  if (s.live) out.push(s.live.online ? tx("à l'antenne, {0}", plural(s.live.viewers, "spectateur")) : tx("hors antenne"));
  return out.join(" · ") || "-";
}

/** The events of the last 24 h by hour, and the hour each bar stands for (bin 23 is the hour just gone) */
function dayOf(cards: StreamCard[], at: string) {
  const hourly = streamHourly(cards), stamp = Date.parse(at) || Date.now();
  return { hourly, peak: hourly ? hourly.indexOf(Math.max(...hourly)) : -1, hourOf: (i: number) => new Date(stamp - (23 - i) * 3_600_000).getHours() };
}

/** A tile only for what is read: a relay alone (go2rtc, MediaMTX) records and detects nothing */
export function VideoFigures({ cards, cams, at }: Readonly<{ cards: StreamCard[]; cams: CameraRow[]; at: string }>) {
  const f = streamFigures(cards, cams), { hourly, peak, hourOf } = dayOf(cards, at), last = streamRecent(cards)[0];
  const nvr = cards.some((c) => c.role === "nvr"), slowest = Math.max(0, ...cards.map((c) => c.conn?.stream?.detector_ms ?? 0));
  return (
    <>
      {f.cameras > 0 && <StatTile n={`${f.filming}/${f.cameras}`} onClick={goTo("stream/cameras")} label={tx("Caméras qui filment")} tone={f.filming < f.cameras ? "warn" : undefined} sub={filmingSub(f.cameras - f.filming)} />}
      {nvr && <StatTile n={f.detecting} onClick={goTo("stream/cameras")} label={tx("En détection")} sub={slowest ? tx("détecteur {0} ms", Math.round(slowest)) : tx("{0} enregistrent", f.recording)} tone={slowest > SLOW_DETECTOR_MS ? "warn" : undefined} />}
      {f.events != null && <StatTile n={f.events} label={tx("Événements 24 h")} sub={hourly && hourly[peak] > 0 ? tx("pic à {0} h : {1}", hourOf(peak), hourly[peak]) : undefined} />}
      {last && <StatTile n={sinceText(last.t * 1000, Date.now())} label={tx("Dernier événement")} sub={`${last.label} · ${last.camera}`} />}
      {f.fullest && <StatTile n={`${f.fullest.pct} %`} onClick={goTo("stream/recordings")} label={tx("Stockage")} tone={f.fullest.pct >= STORAGE_FULL ? "warn" : undefined} sub={f.fullest.card.title} />}
    </>
  );
}

export function VideoServices({ cards, admin, at }: Readonly<{ cards: StreamCard[]; admin: boolean; at: string }>) {
  const { hourly, ...day } = dayOf(cards, at), recent = streamRecent(cards);
  const labels = Object.entries(streamFigures(cards).labels).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <FamilyTable title={tx("Services vidéo")} cards={cards} roles={ROLE} content={contentText} icon={VideoIcon} admin={admin} />
      <div className="grid items-start gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr))]">
        {hourly && <HourlyPanel hourly={hourly} {...day} />}
        {labels.length > 0 && <ObjectsPanel labels={labels} />}
        {recent.length > 0 && <RecentPanel recent={recent} />}
      </div>
    </>
  );
}
