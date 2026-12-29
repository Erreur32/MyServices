// The applications that moved from the agent (or SSH) to a connector: what was taken over, what is left to do, the root rights a machine can take
// back. The page of the agents shows it all, the dashboard only what is left to do, until « Noted » is clicked. Admin only.
import { Check, Info, ListChecks } from "lucide-react";
import { useEffect, useState } from "react";
import { read } from "../api";
import { changeCommand } from "../lib/agentAdd";
import type { AgentTls } from "../lib/agentCommand";
import { openConnector } from "../lib/connectorPrefill";
import { quiet } from "../lib/forms";
import { hideHint, useHints } from "../lib/hints";
import { plural, tx } from "../lib/i18n";
import { Copyable } from "./form";

interface Machine { name: string; ip: string }
export interface Moves {
  done: (Machine & { via: "agent" | "ssh" })[]; proxmox: (Machine & { via: "agent" | "ssh" })[];
  unused: (Machine & { url?: string | null; drop: string[] })[]; tls?: AgentTls | null;
}

const RIGHT: Record<string, string> = { dns: tx("DNS local"), npm: "Nginx Proxy Manager", pve: "Proxmox VE" };
const how = (via: string) => (via === "agent" ? tx("par l'agent") : tx("par SSH"));

export const movesCount = (m: Moves) => m.done.length + m.proxmox.length + m.unused.length;
/** Without what was taken over by itself */
export const movesToDo = (m: Moves): Moves => ({ ...m, done: [] });

/** The three lists; an empty one is not shown */
export function MovesList({ m }: Readonly<{ m: Moves }>) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      {m.done.length > 0 && <section>
        <h3 className="font-bold text-ok">✓ {tx("Repris, rien à faire")}</h3>
        <ul className="mt-1 flex flex-col gap-1">{m.done.map((d) => (
          <li key={d.ip}><a href={`#settings/connectors/adguard/${encodeURIComponent(d.name)}`} className="text-link hover:underline">AdGuard Home · {d.name}</a> <span className="text-dim">{d.ip}, {tx("lu {0} comme avant", how(d.via))}</span></li>
        ))}</ul>
      </section>}
      {m.proxmox.length > 0 && <section>
        <h3 className="font-bold text-warn">{tx("Conseillé : lire Proxmox par son API")}</h3>
        <p className="mt-1 text-muted">{tx("Un jeton en lecture seule remplace le script root. Rien n'est coupé tant que l'API ne répond pas. L'API ne donne ni la température ni les ventilateurs.")}</p>
        <ul className="mt-1 flex flex-col gap-1.5">{m.proxmox.map((p) => (
          <li key={p.ip} className="flex flex-wrap items-center gap-2"><b>{p.name}</b><span className="text-dim">{p.ip}, {tx("lu {0}", how(p.via))}</span>
            <button type="button" className={quiet} onClick={() => openConnector({ type: "proxmox", name: p.name, url: `https://${p.ip}:8006` })}>{tx("Créer le connecteur")}</button></li>
        ))}</ul>
      </section>}
      {m.unused.length > 0 && <section>
        <h3 className="font-bold">{tx("Facultatif : retirer les droits devenus inutiles")}</h3>
        <p className="mt-1 text-muted">{tx("L'agent ne lit plus ces applications, mais garde le droit de le faire. Pour le retirer, collez la commande sur la machine, en root ou avec sudo. Le reste est gardé.")}</p>
        <ul className="mt-1 flex flex-col gap-2">{m.unused.map((u) => {
          const command = changeCommand(u.url || location.origin, `MSV_DROP=${u.drop.join(",")}`, m.tls);
          return (
            <li key={u.ip}>
              <details><summary className="cursor-pointer"><b>{u.name}</b> <span className="text-dim">{u.ip} · {u.drop.map((d) => RIGHT[d] ?? d).join(", ")}</span></summary>
                {command && <div className="mt-1.5"><Copyable text={command} /></div>}</details>
            </li>
          );
        })}</ul>
      </section>}
    </div>
  );
}

export function useMoves(): Moves | null {
  const [moves, setMoves] = useState<Moves | null>(null);
  useEffect(() => { read<Moves>("agents/moves").then(setMoves).catch(() => setMoves(null)); }, []);
  return moves;
}

const HINT = "apps-moved";   // validated once, it leaves both pages in this browser; Appearance shows it again with the other hints

function Noted() {
  return <button type="button" className={`${quiet} shrink-0`} onClick={() => hideHint(HINT)}><Check size={14} aria-hidden />{tx("C'est noté")}</button>;
}

/** On Agents and SSH › Agents: a hint of one line (the look of InfoNote), opened for the detail; it is no section of the page */
export function MovesNote({ m }: Readonly<{ m: Moves }>) {
  const { hidden } = useHints(HINT), todo = movesCount(movesToDo(m));
  if (hidden || !movesCount(m)) return null;
  return (
    <div role="note" className="flex items-start gap-3 rounded-lg border border-l-4 border-link/40 border-l-link bg-link/5 px-3 py-2 text-xs text-muted">
      <details className="min-w-0 flex-1 py-1">
        <summary className="cursor-pointer">
          <Info size={14} className="mx-1 inline text-link" aria-hidden />{tx("Applications passées aux connecteurs")}{" · "}{todo ? <b className="text-txt">{plural(todo, "conseil")}</b> : tx("rien à faire")}
        </summary>
        <div className="mt-2"><MovesList m={m} /></div>
      </details>
      <Noted />
    </div>
  );
}

export function AppsMovedBanner() {
  const { hidden } = useHints(HINT), moves = useMoves();
  const todo = moves && movesToDo(moves);
  if (hidden || !todo || !movesCount(todo)) return null;
  return (
    <aside className="rounded-2xl border border-link/50 bg-link/5 px-4 py-3" aria-label={tx("À faire après la mise à jour")}>
      <div className="mb-2 flex items-center gap-3">
        <ListChecks size={18} className="shrink-0 text-link" aria-hidden />
        <b className="min-w-0 flex-1 text-sm">{tx("À faire après la mise à jour")}</b>
        <Noted />
      </div>
      <MovesList m={todo} />
    </aside>
  );
}
