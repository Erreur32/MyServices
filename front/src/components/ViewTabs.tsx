// A row of tabs over a page (a machine's page, Security › Fail2ban): one tab shown at a time, a red or yellow dot on the tab with a trouble,
// like the side menu. The page keeps the chosen tab in its address; this bar only draws the tabs and reports the click.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { tx } from "../lib/i18n";

export type TabDot = "crit" | "warn";
export type TabDef<V extends string> = readonly [V, string, LucideIcon];

export const worseDot = (a: TabDot | undefined, b: TabDot | undefined): TabDot | undefined => (a === "crit" || b === "crit" ? "crit" : a ?? b);

export function ViewTabs<V extends string>({ label, views, view, dots = {}, marks = {}, onPick }: Readonly<{
  label: string; views: readonly TabDef<V>[]; view: V; dots?: Partial<Record<V, TabDot>>; marks?: Partial<Record<V, ReactNode>>; onPick: (v: V) => void;
}>) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line">
      {views.map(([id, name, Icon]) => {
        const dot = dots[id];
        return (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => onPick(id)}
            className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-lg px-3.5 py-2 text-sm font-semibold transition-colors ${view === id ? "bg-card text-txt shadow-[inset_0_-1.5px_0_rgb(var(--link))]" : "text-muted hover:bg-bg2 hover:text-txt"}`}>
            <Icon size={15} strokeWidth={1.75} aria-hidden />{name}{marks[id]}
            {dot && <span className={`h-2 w-2 rounded-full ${dot === "crit" ? "bg-bad" : "bg-warn"}`} title={dot === "crit" ? tx("problème à regarder") : tx("à surveiller")} />}
          </button>
        );
      })}
    </div>
  );
}
