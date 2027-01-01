// The window of one row of Availability: each time it did not answer, what it was (an outage, a restart, a planned stop), and for an
// admin the way to say so, or to set the machine « often off ». Nothing is erased: a mark only changes how the outage is counted.
import { useState } from "react";
import { refreshSnapshot, send } from "../api";
import { eventsHref, lasted, RESTART_MAX, type Outage } from "../lib/availability";
import { dateTime } from "../lib/format";
import { act, linkBtn, type Note } from "../lib/forms";
import { tx } from "../lib/i18n";
import type { Item } from "../tabs/Availability";
import { NoteLine, Switch } from "./form";
import { Overlay } from "./Overlay";
import { Badge } from "./ui";

const KIND = { down: [tx("Coupure"), "bad"], restart: [tx("Redémarrage"), "off"], planned: [tx("Prévue"), "info"] } as const;
type Mark = "planned" | "restart" | null;

/** What an admin can say of one outage; its machine's mark is changed on the machine */
function Actions({ e, busy, mark }: Readonly<{ e: Outage; busy: boolean; mark: (kind: Mark) => void }>) {
  if (e.machine) return <span className="text-xs text-dim">{tx("réglé sur sa machine")}</span>;
  const button = (label: string, kind: Mark) => <button type="button" disabled={busy} className={linkBtn} onClick={() => mark(kind)}>{label}</button>;
  if (e.kind === "planned") return button(tx("Annuler"), null);
  return (
    <>
      {button(tx("C'était prévu"), "planned")}
      {e.kind === "down" && e.t1 - e.t0 <= RESTART_MAX && button(tx("C'était un redémarrage"), "restart")}
    </>
  );
}

export function OutageWindow({ x, name, admin, kuma, onClose, reload }: Readonly<{ x: Item; name: string; admin: boolean; kuma: string | null; onClose: () => void; reload?: () => Promise<void> }>) {
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const events = x.events ?? [], href = eventsHref(x);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    if (await act(fn, done, setNote)) await reload?.();
    setBusy(false);
  };
  const mark = (e: Outage, kind: Mark) => run(() => send("POST", "availability/mark", { key: x.key, t0: e.t0, t1: e.t1, kind, label: name }), tx("Coupure mise à jour"));
  const setOff = (off: boolean) => run(async () => { await send("POST", "availability/often-off", { ip: x.target, off }); refreshSnapshot(); }, off ? tx("Réglée « souvent éteinte »") : tx("Suivie comme une machine toujours allumée"));
  return (
    <Overlay medium title={name} onClose={onClose}>
      {admin && x.kind === "machine" && (
        <div className="mt-3 flex items-center gap-3 rounded-xl border border-line bg-bg2 px-3 py-2.5">
          <span className="min-w-0 flex-1 text-sm"><b className="block font-semibold">{tx("Souvent éteinte")}</b><span className="text-xs text-muted">{tx("Pour un portable ou un PC : hors des moyennes et des alertes, coupures passées comprises.")}</span></span>
          <Switch on={!!x.off} disabled={busy} onChange={setOff} label={tx("Souvent éteinte")} />
        </div>
      )}
      {events.length > 0 ? (
        <ul className="mt-3 max-h-[50vh] divide-y divide-line/60 overflow-y-auto rounded-xl border border-line text-sm [&>li:nth-child(even)]:bg-bg/50">
          {events.map((e) => (
            <li key={e.t0} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
              <span className="w-28 shrink-0"><Badge tone={KIND[e.kind][1]}>{KIND[e.kind][0]}</Badge></span>
              <span className="whitespace-nowrap tabular-nums">{dateTime(e.t0 * 1000)}</span>
              <b className="whitespace-nowrap font-semibold tabular-nums">{lasted(e.s)}</b>
              {e.open && <span className="whitespace-nowrap text-xs text-bad">{tx("en cours")}</span>}
              {admin && x.markable && !x.off && <span className="ml-auto flex flex-wrap gap-1.5"><Actions e={e} busy={busy} mark={(kind) => { void mark(e, kind); }} /></span>}
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-sm text-muted">{x.down > 0 ? tx("Le détail de ces coupures n'est plus gardé, seulement leur durée.") : tx("Aucune coupure sur la période.")}</p>}
      <p className="mt-3 text-xs text-dim">{tx("Un redémarrage de 30 minutes au plus ne compte pas comme une coupure. Une coupure prévue sort du calcul.")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {href && <a href={href} className={linkBtn}>{tx("Voir ses événements")}</a>}
        {x.kind === "kuma" && kuma && <a href={kuma} target="_blank" rel="noopener noreferrer" className={linkBtn}>{tx("Ouvrir Uptime Kuma")}</a>}
      </div>
      <NoteLine note={note} />
    </Overlay>
  );
}
