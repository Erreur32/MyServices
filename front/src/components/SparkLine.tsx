// The last 24 hours of one measure, a line filled below, beside its figure in a table.
import { linePath, scaleOf, type Point } from "../lib/domotique";

const W = 160, H = 32;   // the box the line is computed in, stretched to the room it has

/** `label` tells the lowest and highest values; a dash below two points */
export function SparkLine({ points = [], label }: Readonly<{ points?: Point[]; label: (lo: number, hi: number) => string }>) {
  const scale = scaleOf([points]);
  if (!scale) return <span className="text-dim">-</span>;
  const line = linePath(points, scale, W, H, 3), text = label(Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[1])));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-8 w-full min-w-20 text-link" role="img" aria-label={text}>
      <title>{text}</title>
      <path d={`${line} L${W} ${H} L0 ${H} Z`} fill="currentColor" opacity={0.14} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
