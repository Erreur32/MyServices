// The rates of the Internet link over the period, both directions on one shared scale. The pointer reads one moment of each curve.
import { useState } from "react";
import { rateText, topOf } from "../lib/bandwidth";
import { tx } from "../lib/i18n";
import { curve, inPeriod, nearest, niceTop, type Period, type TilePoint } from "../lib/tileHistory";

export interface RateSeries { id: string; label: string; color: string; points: TilePoint[] }

const W = 600, H = 160;   // the box the curves are computed in, stretched to the width of the card
const stamp = (t: number) => new Date(t * 1000).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" });

export function RateChart({ series, hours, now }: Readonly<{ series: RateSeries[]; hours: Period; now: number }>) {
  const [at, setAt] = useState<number | null>(null);
  const shown = series.map((s) => ({ ...s, points: inPeriod(s.points, hours, now) })).filter((s) => s.points.length >= 2);
  if (!shown.length) return <p className="py-6 text-center text-sm text-dim">{tx("Pas encore de courbe : il faut au moins deux relevés.")}</p>;
  const from = Math.min(...shown.map((s) => s.points[0][0])), top = niceTop(topOf(shown.map((s) => s.points)));
  const read = (points: TilePoint[]) => (at === null ? points.at(-1)! : nearest(points, hours, now, at, true, from));
  const moment = at === null ? null : from + at * (now - from);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        {shown.map((s) => {
          const p = read(s.points);
          return <span key={s.id} className="inline-flex items-center gap-2 whitespace-nowrap text-muted"><i className="inline-block size-2.5 rounded-full" style={{ background: s.color }} />{s.label}<b className="font-mono font-semibold text-txt">{p ? rateText(p[1]) : "-"}</b></span>;
        })}
        <span className="ml-auto whitespace-nowrap text-xs text-dim">{moment === null ? tx("maintenant") : stamp(moment)}</span>
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-xs text-dim">
        <div className="flex h-40 flex-col justify-between text-right font-mono leading-none"><span>{rateText(top)}</span><span>{rateText(top / 2)}</span><span>0</span></div>
        <div className="relative h-40">
          <svg role="img" aria-label={tx("Débits")} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full cursor-crosshair"
            onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))); }} onMouseLeave={() => setAt(null)}>
            {[2, H / 2, H - 2].map((y) => <path key={y} d={`M0 ${y}H${W}`} stroke="rgb(var(--line))" vectorEffect="non-scaling-stroke" />)}
            {shown.map((s) => {
              const c = curve(s.points, hours, now, W, H, { scale: top, from, hold: true });
              return (
                <g key={s.id} style={{ color: s.color }}>
                  <path d={c.area} fill="currentColor" opacity="0.14" />
                  <path d={c.line} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
                </g>
              );
            })}
          </svg>
          {at !== null && <span aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-muted" style={{ left: `${at * 100}%` }} />}
        </div>
        <span />
        <div className="flex justify-between pt-1"><span>{stamp(from)}</span><span>{tx("maintenant")}</span></div>
      </div>
    </div>
  );
}
