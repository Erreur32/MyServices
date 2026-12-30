// The « To look at » frame of Security › Diagnostic: a header in the colour of its worst state (title, count, a hint on the right), then the
// page's own table, whose rows unfold and act.
import type { ReactNode } from "react";
import { WATCH_FRAME } from "../lib/forms";
import { tx } from "../lib/i18n";
import { Badge } from "./ui";

export function WatchPanel({ tone, count, hint, children }: Readonly<{ tone: "warn" | "bad"; count: number; hint: string; children: ReactNode }>) {
  return (
    <section className={`overflow-hidden rounded-2xl border bg-card shadow-sm ${WATCH_FRAME[tone]}`} aria-label={tx("À regarder")}>
      <div className="flex flex-wrap items-center gap-3 border-b border-line/60 bg-bg px-4 py-3">
        <h2 className="font-bold">{tx("À regarder")}</h2>
        <Badge tone={tone}>{count}</Badge>
        <span className="ml-auto text-xs text-dim">{hint}</span>
      </div>
      {children}
    </section>
  );
}
