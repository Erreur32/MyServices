// A row of tabs over a page (a machine's page, Security › Fail2ban): one tab shown at a time, a red or yellow dot on the tab with a trouble,
// like the side menu. The page keeps the chosen tab in its address; this bar only draws the tabs and reports the click.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { tabClass, tabMark } from "../lib/forms";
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
            className={tabClass(view === id)}>
            <Icon size={15} strokeWidth={1.75} aria-hidden />{name}{marks[id] && <span className={tabMark(view === id)}>{marks[id]}</span>}
            {dot && <span className={`h-2 w-2 rounded-full ${view === id ? "ring-2 ring-card " : ""}${dot === "crit" ? "bg-bad" : "bg-warn"}`} title={dot === "crit" ? tx("problème à regarder") : tx("à surveiller")} />}
          </button>
        );
      })}
    </div>
  );
}
