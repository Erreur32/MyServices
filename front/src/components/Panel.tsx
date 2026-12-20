// The frame of a settings page with columns of cards (Profile): the dark title strip of every section, lines « label | field » whose dark
// label column runs on from one line to the next, then the notes, then the buttons on a strip at the foot. Side by side in a grid, the
// frames have the same height and their buttons sit on the same line.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { LABEL_BAND } from "./DetailSection";

export function Panel({ icon: Icon, title, right, foot, onSubmit, children }: Readonly<{
  icon: LucideIcon; title: string; right?: ReactNode; foot?: ReactNode; onSubmit?: (e: { preventDefault: () => void }) => void; children: ReactNode;
}>) {
  const inside = <>
    {children}
    {foot && <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line/60 bg-bg/50 px-4 py-3">{foot}</div>}
  </>;
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card text-sm shadow-sm">
      <h2 className="flex min-h-11 items-center gap-2 border-b border-line/60 bg-bg px-4 py-2 font-semibold">
        <Icon size={16} aria-hidden className="shrink-0 text-link" /><span className="truncate">{title}</span>{right && <span className="ml-auto flex shrink-0 items-center gap-2 text-xs font-normal">{right}</span>}
      </h2>
      {onSubmit ? <form onSubmit={onSubmit} className="flex flex-1 flex-col">{inside}</form> : <div className="flex flex-1 flex-col">{inside}</div>}
    </section>
  );
}

const ROW = "grid min-h-12 grid-cols-[8.5rem_minmax(0,1fr)] border-b border-line/40 sm:grid-cols-[13rem_minmax(0,1fr)]";

/** One line of a Panel. `field`: the label belongs to the field on the right (a click on it goes there) */
export function PanelRow({ label, field = false, children }: Readonly<{ label: string; field?: boolean; children: ReactNode }>) {
  const inside = <>
    <span className={`${LABEL_BAND} flex min-w-0 items-center px-4 text-muted`} title={label}><span className="truncate">{label}</span></span>
    <span className="flex min-w-0 flex-wrap items-center gap-2 px-4 py-2">{children}</span>
  </>;
  return field ? <label className={ROW}>{inside}</label> : <div className={ROW}>{inside}</div>;
}

/** What is said under the lines: help, warnings, the answer of an action */
export function PanelNotes({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="flex flex-col gap-3 p-4">{children}</div>;
}
