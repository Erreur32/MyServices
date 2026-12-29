// The compact cards of Notifications (a channel, a rule, a message, an example): the same width everywhere, side by side over
// the page, since each says little and a line across the page would be mostly empty. Its name and switch on top, its facts, then its buttons.
import { Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { danger, quiet, type Note } from "../lib/forms";
import { tx } from "../lib/i18n";
import { NoteLine, Switch } from "./form";

const SMALL = "px-2.5 py-1 text-xs";
/** The buttons at the foot of a card */
export const tileButton = `${quiet} ${SMALL}`;

export function TileGrid({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,23rem),1fr))] gap-4" aria-label={label}>{children}</ul>;
}

/** The dashed tile that adds one more */
export function AddTile({ label, hint, disabled, onClick }: Readonly<{ label: string; hint: string; disabled?: boolean; onClick: () => void }>) {
  return (
    <li>
      <button type="button" onClick={onClick} disabled={disabled}
        className="flex h-full min-h-[11rem] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line p-4 text-sm text-muted transition-colors enabled:hover:border-link enabled:hover:bg-link/5 enabled:hover:text-txt disabled:opacity-60">
        <Plus size={20} aria-hidden /><b>{label}</b><span className="text-xs text-dim">{hint}</span>
      </button>
    </li>
  );
}

/** One fact of a card: its label, its value, never cut */
export function Fact({ label, title, children }: Readonly<{ label: string; title?: string; children: ReactNode }>) {
  return <><dt className="whitespace-nowrap text-dim">{label}</dt><dd className="min-w-0 break-words" title={title}>{children}</dd></>;
}

/** A list of a card (kinds of events, readings): small tags over its whole width, all of them shown */
export function TagsFact({ label, tags }: Readonly<{ label: string; tags: string[] }>) {
  return (
    <div className="col-span-2 flex flex-col gap-1.5">
      <dt className="text-dim">{label}</dt>
      <dd className="flex flex-wrap gap-1">{tags.map((t) => <span key={t} className="rounded-md border border-line/60 bg-bg2/60 px-1.5 py-0.5 text-xs">{t}</span>)}</dd>
    </div>
  );
}

export function TileCard({ icon, name, kind, on = true, toggle, busy, facts, actions, remove, note, children }: Readonly<{
  icon: ReactNode; name: string; kind: string; on?: boolean; toggle?: { label: string; run: (on: boolean) => void }; busy?: boolean;
  facts: ReactNode; actions: ReactNode; remove?: { ask: string; run: () => void }; note?: Note; children?: ReactNode;   // children: the window it opens
}>) {
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="flex min-h-[11rem] flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
      <div className="flex items-center gap-3 border-b border-line/60 bg-bg px-4 py-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-bg2 [&>*]:h-5 [&>*]:w-5 ${on ? "" : "opacity-50 grayscale"}`}>{icon}</span>
        <div className="min-w-0 flex-1"><b className="block truncate" title={name}>{name}</b><span className="block truncate text-xs text-dim">{kind}</span></div>
        {toggle && <Switch on={on} disabled={busy} label={toggle.label} onChange={toggle.run} />}
      </div>
      <dl className={`grid flex-1 grid-cols-[auto_minmax(0,1fr)] content-start gap-x-4 gap-y-1.5 px-4 py-3 text-sm ${on ? "" : "opacity-60"}`}>{facts}</dl>
      <div className="flex items-center gap-1.5 border-t border-line/60 px-4 py-2.5">
        {confirm && remove ? <>
          <span className="mr-auto truncate text-sm">{remove.ask}</span>
          <button type="button" className={`${danger} ${SMALL}`} disabled={busy} onClick={remove.run}>{tx("Supprimer")}</button>
          <button type="button" className={tileButton} onClick={() => setConfirm(false)}>{tx("Annuler")}</button>
        </> : <>
          {actions}
          {remove && <button type="button" className="ml-auto rounded-md p-1.5 text-dim hover:bg-bad/10 hover:text-bad" onClick={() => setConfirm(true)}
            aria-label={tx("Supprimer {0}", name)} title={tx("Supprimer {0}", name)}><Trash2 size={15} aria-hidden /></button>}
        </>}
      </div>
      {note && <div className="px-4 pb-2.5"><NoteLine note={note} /></div>}
      {children}
    </li>
  );
}
