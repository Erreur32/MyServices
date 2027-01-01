// The « To look at » frame of Security › Diagnostic: a header in the colour of its worst state (title, count, a hint on the right), then the
// page's own table, whose rows unfold and act.
import type { ReactNode } from "react";
import { WATCH_FRAME } from "../lib/forms";
import { Badge } from "./ui";

export function WatchPanel({ title, tone, count, hint, children }: Readonly<{ title: string; tone: "warn" | "bad"; count: number; hint: string; children: ReactNode }>) {
  return (
    <section className={`overflow-hidden rounded-2xl border bg-card shadow-sm ${WATCH_FRAME[tone]}`} aria-label={title}>
      <div className="flex flex-wrap items-center gap-3 border-b border-line/60 bg-bg px-4 py-3">
        <h2 className="font-bold">{title}</h2>
        <Badge tone={tone}>{count}</Badge>
        <span className="ml-auto text-xs text-dim">{hint}</span>
      </div>
      {children}
    </section>
  );
}
