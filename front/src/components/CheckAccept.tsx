import { Check as CheckIcon, Globe, House, Undo2 } from "lucide-react";
import { useState } from "react";
import { send } from "../api";
import { NoteLine } from "./form";
import { act, quiet, type Note } from "../lib/forms";
import { ACCEPTABLE, CHECK, type Check } from "../lib/status";
import type { Host } from "../types";
import { tx } from "../lib/i18n";

const SMALL = `${quiet} py-0.5 text-xs`;
const hostKey = (r: Host) => `${r.type}:${r.id}`;   // the server's key of a host (new_services._key)
const accept = (r: Host, check: Check, accepted: boolean) => send("PUT", "services/accepted", { key: hostKey(r), check, accepted });

/** The buttons of one « to check » point (admin): a host without access list is public on purpose or not exposed; any other point that is a
 *  setting is « normal ». An outage, a certificate or a cleanup point has none: it is a fact of the moment, or has its own action. */
export function CheckAccept({ r, k }: Readonly<{ r: Host; k: Check }>) {
  const [note, setNote] = useState<Note>(null);
  if (!ACCEPTABLE.includes(k)) return null;
  const said = (fn: () => Promise<unknown>) => void act(fn, tx("validé : il quitte les alertes tant que l'hôte ne change pas"), setNote);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 align-middle">
      {k === "open" && r.domains[0] && <button type="button" className={SMALL} onClick={() => said(() => send("PUT", "services/public", { domain: r.domains[0], public: true }))}
        title={tx("Ouvert à Internet volontairement (site, blog, page de contact) : ne plus le signaler")}><Globe size={13} aria-hidden />{tx("Site public voulu")}</button>}
      {k === "open" && <button type="button" className={SMALL} onClick={() => said(() => accept(r, k, true))}
        title={tx("Pas joignable depuis Internet (pas de redirection de port, DNS privé ailleurs que chez Cloudflare) : ne plus le signaler")}><House size={13} aria-hidden />{tx("Pas exposé")}</button>}
      {k !== "open" && <button type="button" className={SMALL} onClick={() => said(() => accept(r, k, true))}
        title={tx("C'est voulu : ne plus le signaler tant que l'hôte ne change pas (cible, domaines)")}><CheckIcon size={13} aria-hidden />{tx("C'est normal")}</button>}
      <NoteLine note={note} />
    </span>
  );
}

/** The points of a host said normal, each with the way back (admin) */
export function AcceptedList({ r, admin }: Readonly<{ r: Host; admin: boolean }>) {
  const [note, setNote] = useState<Note>(null);
  const back = (k: Check) => void act(() => accept(r, k, false), tx("de nouveau signalé"), setNote);
  return (
    <span className="flex flex-col gap-1">
      {(r.accepted ?? []).filter((k): k is Check => k in CHECK).map((k) => <span key={k} className="flex flex-wrap items-center gap-2">
        <span className="text-dim">✓ {CHECK[k][0]}</span>
        {admin && <button type="button" className={SMALL} onClick={() => back(k)} title={tx("Le signaler de nouveau dans « À vérifier »")}><Undo2 size={13} aria-hidden />{tx("Annuler")}</button>}
      </span>)}
      <NoteLine note={note} />
    </span>
  );
}
